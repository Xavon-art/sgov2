-- 20261205020000 -- Account lifecycle: OTP-gated deactivation/deletion and
-- self-service account deletion with a 3-day countdown and an undo window.
--
-- Two flows live here:
--
--   1. A USG owner retires an account *under* them (a USG officer or an LSG
--      council account). The owner must first confirm with a one-time passcode
--      mailed to the owner's own address, so a stolen session cannot quietly
--      remove people.
--
--   2. The owner deletes their own account. That takes the whole organization
--      with it. The request is staged for three days, every dashboard in the
--      organization is locked behind a countdown, and the owner may ask for an
--      undo link while the first two days are still running. The actual purge
--      happens lazily on the scheduler tick / next authentication after the
--      countdown, matching the rest of this schema's "sweep on read" style.
--
-- Everything is `add column if not exists` / `create or replace`, so the file
-- may be re-applied without disturbing an existing database.

-- ---------------------------------------------------------------------------
-- 1. Organization deletion state and the undo token.
-- ---------------------------------------------------------------------------
alter table public.organizations
  add column if not exists deletion_requested_at timestamptz,
  add column if not exists deletion_requested_by uuid,
  add column if not exists deletion_scheduled_for timestamptz,
  add column if not exists deletion_undo_token_hash text,
  add column if not exists deletion_undo_expires_at timestamptz;

do $$ begin
  alter table public.organizations
    add constraint organizations_deletion_order_check
    check (
      deletion_scheduled_for is null
      or deletion_requested_at is null
      or deletion_scheduled_for > deletion_requested_at
    );
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- 2. OTP challenges for acting on a managed account.
--
-- One live challenge per actor/target/action; starting a new one supersedes
-- the old one. The digest is stored, never the code, exactly like the invite
-- OTP path.
-- ---------------------------------------------------------------------------
create table if not exists smartgov.account_action_challenges (
  id              uuid primary key default gen_random_uuid(),
  actor_id        uuid not null references smartgov.accounts (id) on delete cascade,
  organization_id uuid not null,
  target_id       uuid not null references smartgov.accounts (id) on delete cascade,
  action          text not null,
  code_hash       text not null,
  expires_at      timestamptz not null,
  attempts        smallint not null default 0,
  consumed_at     timestamptz,
  created_at      timestamptz not null default now(),
  constraint account_action_challenges_action_check
    check (action in ('deactivate', 'delete'))
);

create index if not exists account_action_challenges_live_idx
  on smartgov.account_action_challenges (actor_id, target_id, action)
  where consumed_at is null;

-- ---------------------------------------------------------------------------
-- 3. RPC: list_managed_accounts
--    Every non-owner account in the caller's organization: USG officers and
--    the LSG council accounts under the umbrella. Owner-gated.
-- ---------------------------------------------------------------------------
create or replace function smartgov.list_managed_accounts(p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
begin
  v_account := smartgov.authenticate(p_session_token);

  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  if v_account.account_scope <> 'owner' or coalesce(v_account.is_unit_account, false) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  if v_account.organization_id is null then
    return jsonb_build_object('ok', false, 'reason', 'no_organization');
  end if;

  return jsonb_build_object(
    'ok', true,
    'accounts', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', a.id,
          'email', a.email,
          'displayName', a.display_name,
          'accountKind', a.account_kind,
          'isUnitAccount', coalesce(a.is_unit_account, false),
          'status', a.status,
          'statusLabel', case
            when a.deactivated_at is not null then 'deactivated'
            when a.status = 'pending' then 'invited'
            when a.status = 'suspended' then 'suspended'
            else 'active'
          end,
          'unitName', (
            select g.name
            from public.governance_units g
            where g.id = a.unit_id
          ),
          'deactivatedAt', a.deactivated_at,
          'createdAt', a.created_at
        )
        order by coalesce(a.is_unit_account, false) desc,
                 a.display_name nulls last,
                 a.email
      )
      from smartgov.accounts a
      where a.organization_id = v_account.organization_id
        and a.account_scope <> 'owner'
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function smartgov.list_managed_accounts(text) from public;

-- ---------------------------------------------------------------------------
-- 4. RPC: begin_managed_account_action
--    Mints a challenge row and hands the caller everything the mailer needs.
--    The raw code is generated by the route handler; only its digest arrives
--    here.
-- ---------------------------------------------------------------------------
create or replace function smartgov.begin_managed_account_action(
  p_session_token text,
  p_target_id     uuid,
  p_action        text,
  p_code_hash     text,
  p_expires_at    timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_actor     smartgov.accounts%rowtype;
  v_target    smartgov.accounts%rowtype;
  v_action    text := lower(trim(coalesce(p_action, '')));
  v_org_name  text;
  v_challenge uuid;
begin
  v_actor := smartgov.authenticate(p_session_token);

  if v_actor.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  if v_actor.account_scope <> 'owner' or coalesce(v_actor.is_unit_account, false) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  if v_action not in ('deactivate', 'delete') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_action');
  end if;

  if p_code_hash is null or p_code_hash = '' or p_expires_at is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;

  select * into v_target
  from smartgov.accounts
  where id = p_target_id
    and organization_id = v_actor.organization_id;

  if v_target.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  -- An owner cannot be retired this way; self-deletion has its own flow.
  if v_target.id = v_actor.id or v_target.account_scope = 'owner' then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  if not smartgov.consume_rate_limit(
       'account-action:' || v_actor.id::text, 20, interval '1 hour') then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited');
  end if;

  -- Supersede any earlier live challenge for the same operation.
  update smartgov.account_action_challenges
     set consumed_at = now()
   where actor_id = v_actor.id
     and target_id = v_target.id
     and action = v_action
     and consumed_at is null;

  insert into smartgov.account_action_challenges (
    actor_id, organization_id, target_id, action, code_hash, expires_at
  )
  values (
    v_actor.id, v_actor.organization_id, v_target.id, v_action,
    p_code_hash, p_expires_at
  )
  returning id into v_challenge;

  select coalesce(o.name, '') into v_org_name
  from public.organizations o
  where o.id = v_actor.organization_id;

  return jsonb_build_object(
    'ok', true,
    'challengeId', v_challenge,
    'action', v_action,
    'actorEmail', v_actor.email,
    'actorName', v_actor.display_name,
    'targetEmail', v_target.email,
    'targetName', v_target.display_name,
    'organizationName', v_org_name
  );
end;
$$;

revoke all on function smartgov.begin_managed_account_action(text, uuid, text, text, timestamptz) from public;

-- ---------------------------------------------------------------------------
-- 5. RPC: confirm_managed_account_action
--    Verifies the passcode and performs the action. Deactivation suspends the
--    account and keeps its history. Deletion reuses purge_officer, which
--    re-points authored history at the acting owner and frees the seat.
-- ---------------------------------------------------------------------------
create or replace function smartgov.confirm_managed_account_action(
  p_session_token text,
  p_challenge_id  uuid,
  p_code_hash     text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_actor     smartgov.accounts%rowtype;
  v_challenge smartgov.account_action_challenges%rowtype;
  v_target    smartgov.accounts%rowtype;
  v_result    jsonb;
begin
  v_actor := smartgov.authenticate(p_session_token);

  if v_actor.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  if v_actor.account_scope <> 'owner' or coalesce(v_actor.is_unit_account, false) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  select * into v_challenge
  from smartgov.account_action_challenges
  where id = p_challenge_id
    and actor_id = v_actor.id
  for update;

  if v_challenge.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  if v_challenge.consumed_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'already_used');
  end if;

  if v_challenge.expires_at <= now() then
    return jsonb_build_object('ok', false, 'reason', 'expired_code');
  end if;

  if v_challenge.attempts >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'too_many_attempts');
  end if;

  if v_challenge.code_hash <> p_code_hash then
    update smartgov.account_action_challenges
       set attempts = attempts + 1
     where id = v_challenge.id;
    return jsonb_build_object('ok', false, 'reason', 'invalid_code');
  end if;

  update smartgov.account_action_challenges
     set consumed_at = now()
   where id = v_challenge.id;

  select * into v_target
  from smartgov.accounts
  where id = v_challenge.target_id
    and organization_id = v_actor.organization_id;

  if v_target.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  if v_challenge.action = 'deactivate' then
    update smartgov.accounts
       set status = 'suspended',
           deactivated_by = v_actor.id,
           deactivated_at = now(),
           deactivation_reason = 'Deactivated by the USG administrator',
           deactivated_email = v_target.email
     where id = v_target.id;

    v_result := jsonb_build_object(
      'ok', true,
      'action', 'deactivate',
      'targetId', v_target.id,
      'targetEmail', v_target.email,
      'targetName', v_target.display_name
    );
  else
    v_result := smartgov.purge_officer(p_session_token, v_target.id, v_target.email);
    if not coalesce((v_result ->> 'ok')::boolean, false) then
      return v_result;
    end if;
    v_result := v_result || jsonb_build_object(
      'action', 'delete',
      'targetId', v_target.id,
      'targetEmail', v_target.email,
      'targetName', v_target.display_name
    );
  end if;

  perform smartgov.log_audit(
    p_session_token,
    case when v_challenge.action = 'delete' then 'account.delete' else 'account.deactivate' end,
    'account',
    v_target.id,
    jsonb_build_object(
      'targetEmail', v_target.email,
      'targetName', v_target.display_name,
      'action', v_challenge.action
    )
  );

  return v_result;
end;
$$;

revoke all on function smartgov.confirm_managed_account_action(text, uuid, text) from public;

-- ---------------------------------------------------------------------------
-- 6. RPC: reactivate_managed_account
--    Undo a plain deactivation. Deleted accounts cannot be resurrected.
-- ---------------------------------------------------------------------------
create or replace function smartgov.reactivate_managed_account(
  p_session_token text,
  p_target_id     uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_actor  smartgov.accounts%rowtype;
  v_target smartgov.accounts%rowtype;
begin
  v_actor := smartgov.authenticate(p_session_token);

  if v_actor.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  if v_actor.account_scope <> 'owner' or coalesce(v_actor.is_unit_account, false) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  select * into v_target
  from smartgov.accounts
  where id = p_target_id
    and organization_id = v_actor.organization_id
    and account_scope <> 'owner';

  if v_target.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  update smartgov.accounts
     set status = 'active',
         deactivated_by = null,
         deactivated_at = null,
         deactivation_reason = null,
         deactivated_email = null
   where id = v_target.id;

  perform smartgov.log_audit(
    p_session_token, 'account.reactivate', 'account', v_target.id,
    jsonb_build_object('targetEmail', v_target.email)
  );

  return jsonb_build_object(
    'ok', true,
    'targetId', v_target.id,
    'targetEmail', v_target.email,
    'targetName', v_target.display_name
  );
end;
$$;

revoke all on function smartgov.reactivate_managed_account(text, uuid) from public;

-- ---------------------------------------------------------------------------
-- 7. RPC: request_self_deletion
--    Stages the whole-organization deletion three days out. The confirmation
--    payload is deliberately strict: the UI asks several questions, and the
--    database refuses the request unless every acknowledgement is present.
-- ---------------------------------------------------------------------------
create or replace function smartgov.request_self_deletion(
  p_session_token text,
  p_confirmation  jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account   smartgov.accounts%rowtype;
  v_org       public.organizations%rowtype;
  v_phrase    text;
  v_scheduled timestamptz;
begin
  v_account := smartgov.authenticate(p_session_token);

  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  if v_account.account_scope <> 'owner' or coalesce(v_account.is_unit_account, false) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  if v_account.organization_id is null then
    return jsonb_build_object('ok', false, 'reason', 'no_organization');
  end if;

  select * into v_org
  from public.organizations
  where id = v_account.organization_id;

  if v_org.id is null then
    return jsonb_build_object('ok', false, 'reason', 'no_organization');
  end if;

  -- Already staged: answer with the live schedule so the UI can just render it.
  if v_org.deletion_scheduled_for is not null then
    return jsonb_build_object(
      'ok', true,
      'alreadyScheduled', true,
      'scheduledFor', v_org.deletion_scheduled_for,
      'requestedAt', v_org.deletion_requested_at,
      'organizationName', v_org.name
    );
  end if;

  if not coalesce((p_confirmation ->> 'understandIrreversible')::boolean, false)
     or not coalesce((p_confirmation ->> 'understandEveryone')::boolean, false)
     or not coalesce((p_confirmation ->> 'understandData')::boolean, false) then
    return jsonb_build_object('ok', false, 'reason', 'confirmation_incomplete');
  end if;

  v_phrase := upper(trim(coalesce(p_confirmation ->> 'confirmPhrase', '')));
  if v_phrase <> 'DELETE MY ACCOUNT' then
    return jsonb_build_object('ok', false, 'reason', 'confirm_mismatch');
  end if;

  v_scheduled := now() + interval '3 days';

  update public.organizations
     set deletion_requested_at = now(),
         deletion_requested_by = v_account.id,
         deletion_scheduled_for = v_scheduled,
         deletion_undo_token_hash = null,
         deletion_undo_expires_at = null
   where id = v_org.id;

  perform smartgov.log_audit(
    p_session_token, 'organization.delete.scheduled', 'organization', v_org.id,
    jsonb_build_object(
      'scheduledFor', v_scheduled,
      'requestedBy', v_account.email
    )
  );

  return jsonb_build_object(
    'ok', true,
    'scheduledFor', v_scheduled,
    'requestedAt', now(),
    'organizationName', v_org.name,
    'ownerEmail', v_account.email,
    'ownerName', v_account.display_name
  );
end;
$$;

revoke all on function smartgov.request_self_deletion(text, jsonb) from public;

-- ---------------------------------------------------------------------------
-- 8. RPC: self_deletion_state
--    The lock payload the portal shell reads. Works for every account in the
--    organization, not only the owner, because everyone's dashboard locks.
-- ---------------------------------------------------------------------------
create or replace function smartgov.self_deletion_state(p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_org     public.organizations%rowtype;
begin
  v_account := smartgov.authenticate(p_session_token);

  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  select * into v_org
  from public.organizations
  where id = v_account.organization_id;

  if v_org.id is null or v_org.deletion_scheduled_for is null then
    return jsonb_build_object('ok', true, 'locked', false);
  end if;

  return jsonb_build_object(
    'ok', true,
    'locked', true,
    'organizationName', v_org.name,
    'requestedAt', v_org.deletion_requested_at,
    'scheduledFor', v_org.deletion_scheduled_for,
    'undoDeadline', v_org.deletion_requested_at + interval '2 days',
    'canUndo', now() < v_org.deletion_requested_at + interval '2 days',
    'isOwner', v_account.account_scope = 'owner'
  );
end;
$$;

revoke all on function smartgov.self_deletion_state(text) from public;

-- ---------------------------------------------------------------------------
-- 9. RPC: request_deletion_undo
--    Mints the reactivation letter. This does NOT cancel the deletion by
--    itself -- the owner has to open the mailed link, so an accidental click
--    on "undo" cannot reverse the decision silently.
-- ---------------------------------------------------------------------------
create or replace function smartgov.request_deletion_undo(p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account  smartgov.accounts%rowtype;
  v_org      public.organizations%rowtype;
  v_raw      text;
  v_deadline timestamptz;
begin
  v_account := smartgov.authenticate(p_session_token);

  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;

  if v_account.account_scope <> 'owner' or coalesce(v_account.is_unit_account, false) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  select * into v_org
  from public.organizations
  where id = v_account.organization_id;

  if v_org.id is null or v_org.deletion_scheduled_for is null then
    return jsonb_build_object('ok', false, 'reason', 'not_scheduled');
  end if;

  v_deadline := v_org.deletion_requested_at + interval '2 days';
  if now() >= v_deadline then
    return jsonb_build_object('ok', false, 'reason', 'undo_window_closed');
  end if;

  v_raw := encode(extensions.gen_random_bytes(24), 'hex');

  update public.organizations
     set deletion_undo_token_hash = smartgov.sha256(v_raw),
         deletion_undo_expires_at = v_deadline
   where id = v_org.id;

  perform smartgov.log_audit(
    p_session_token, 'organization.delete.undo_requested', 'organization', v_org.id,
    jsonb_build_object('undoDeadline', v_deadline)
  );

  return jsonb_build_object(
    'ok', true,
    'token', v_raw,
    'organizationName', v_org.name,
    'ownerEmail', v_account.email,
    'ownerName', v_account.display_name,
    'undoDeadline', v_deadline
  );
end;
$$;

revoke all on function smartgov.request_deletion_undo(text) from public;

-- ---------------------------------------------------------------------------
-- 10. RPC: reactivate_self_deletion
--     Public: the token itself is the credential. Clears the schedule and the
--     undo token, which unlocks every dashboard in the organization.
-- ---------------------------------------------------------------------------
create or replace function smartgov.reactivate_self_deletion(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_org public.organizations%rowtype;
begin
  if p_token is null or p_token = '' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_token');
  end if;

  select * into v_org
  from public.organizations
  where deletion_undo_token_hash = smartgov.sha256(p_token)
    and deletion_scheduled_for is not null
    and deletion_undo_expires_at > now();

  if v_org.id is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid_token');
  end if;

  update public.organizations
     set deletion_requested_at = null,
         deletion_requested_by = null,
         deletion_scheduled_for = null,
         deletion_undo_token_hash = null,
         deletion_undo_expires_at = null
   where id = v_org.id;

  insert into smartgov.audit_log (organization_id, actor_id, action, target_type, target_id, detail)
  values (
    v_org.id, null, 'organization.delete.cancelled', 'organization', v_org.id,
    jsonb_build_object('cancelledAt', now())
  );

  return jsonb_build_object(
    'ok', true,
    'organizationName', v_org.name,
    'reactivatedAt', now()
  );
end;
$$;

revoke all on function smartgov.reactivate_self_deletion(text) from public;

-- ---------------------------------------------------------------------------
-- 11. Whole-organization purge.
--
--     The organization row cascades most organization-scoped tables. A handful
--     of author columns are plain NO ACTION references, so the rows that can
--     still point at the departing accounts are cleared first. The accounts go
--     last, which cascades sessions, notifications and the rest.
-- ---------------------------------------------------------------------------
create or replace function smartgov.purge_organization(p_organization_id uuid)
returns void
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_ids uuid[];
begin
  if p_organization_id is null then
    return;
  end if;

  select coalesce(array_agg(a.id), '{}'::uuid[])
    into v_ids
    from smartgov.accounts a
   where a.organization_id = p_organization_id;

  -- Blocking author references that are not reached by the organization
  -- cascade. Children first so their own cascades stay happy.
  delete from smartgov.task_messages
   where author_id = any(v_ids);
  delete from smartgov.task_extensions
   where requested_by = any(v_ids);
  delete from smartgov.task_requirement_reviews
   where reviewer_id = any(v_ids);
  delete from smartgov.submission_verifications
   where verified_by = any(v_ids);
  delete from smartgov.reviews
   where decided_by = any(v_ids);
  delete from smartgov.proposal_requirements
   where created_by = any(v_ids);
  delete from smartgov.proposal_versions
   where submitted_by = any(v_ids);

  -- Organization-scoped data first; every remaining organization_id foreign
  -- key is ON DELETE CASCADE.
  delete from public.organizations where id = p_organization_id;

  -- The root owner has no unit, so it survives the unit cascade above.
  delete from smartgov.accounts where organization_id = p_organization_id;
end;
$$;

revoke all on function smartgov.purge_organization(uuid) from public;

-- ---------------------------------------------------------------------------
-- 12. Due-organization sweep, called by the scheduler and by authenticate.
-- ---------------------------------------------------------------------------
create or replace function smartgov.purge_due_organizations()
returns integer
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_org  record;
  v_done integer := 0;
begin
  for v_org in
    select o.id
      from public.organizations o
     where o.deletion_scheduled_for is not null
       and o.deletion_scheduled_for <= now()
  loop
    begin
      perform smartgov.purge_organization(v_org.id);
      v_done := v_done + 1;
    exception when others then
      -- Leave the schedule in place so the next tick retries rather than
      -- losing the request. The warning lands in Postgres logs.
      raise warning 'purge_due_organizations failed for %: %', v_org.id, sqlerrm;
    end;
  end loop;

  return v_done;
end;
$$;

revoke all on function smartgov.purge_due_organizations() from public;

-- ---------------------------------------------------------------------------
-- 13. Redeclare authenticate so a due purge happens even if cron is down.
--     The account that owned the organization disappears, so the very next
--     request from anyone in it resolves to no session.
-- ---------------------------------------------------------------------------
create or replace function smartgov.authenticate(p_token text)
returns smartgov.accounts
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
begin
  perform smartgov.purge_due_organizations();

  perform smartgov.apply_scheduled_deactivation((
    select s.account_id
      from smartgov.sessions s
     where s.token_hash = smartgov.sha256(p_token)
       and s.expires_at > now()
  ));

  update smartgov.sessions s
     set last_seen_at = now()
   where s.token_hash = smartgov.sha256(p_token)
     and s.expires_at > now()
     and exists (
       select 1
         from smartgov.accounts a
        where a.id = s.account_id
          and a.status = 'active'
          and (
            not coalesce(a.is_unit_account, false)
            or exists (
              select 1 from public.governance_units u
               where u.id = a.unit_id and u.organization_id = a.organization_id
            )
          )
     );

  select a.* into v_account
    from smartgov.sessions s
    join smartgov.accounts a on a.id = s.account_id
   where s.token_hash = smartgov.sha256(p_token)
     and s.expires_at > now()
     and a.status = 'active'
     and (
       not coalesce(a.is_unit_account, false)
       or exists (
         select 1 from public.governance_units u
          where u.id = a.unit_id and u.organization_id = a.organization_id
       )
     );

  if not found then
    return null;
  end if;

  return v_account;
end;
$$;

-- ---------------------------------------------------------------------------
-- 14. Redeclare sweep with the due-organization pass in front.
-- ---------------------------------------------------------------------------
do $$ begin
  if to_regprocedure('smartgov.sweep()') is not null
     and to_regprocedure('smartgov.sweep_accounts_base()') is null then
    alter function smartgov.sweep() rename to sweep_accounts_base;
  end if;
end $$;

create or replace function smartgov.sweep()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_purged integer;
  v_result jsonb;
begin
  v_purged := smartgov.purge_due_organizations();
  v_result := smartgov.sweep_accounts_base();
  return coalesce(v_result, '{}'::jsonb) || jsonb_build_object('organizationsPurged', v_purged);
end;
$$;

revoke all on function smartgov.sweep() from public;

-- ---------------------------------------------------------------------------
-- 15. PostgREST forwarders.
-- ---------------------------------------------------------------------------
create or replace function public.list_managed_accounts(p_session_token text)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.list_managed_accounts(p_session_token); $$;
revoke all on function public.list_managed_accounts(text) from public;
grant execute on function public.list_managed_accounts(text) to anon, authenticated;

create or replace function public.begin_managed_account_action(
  p_session_token text, p_target_id uuid, p_action text,
  p_code_hash text, p_expires_at timestamptz
)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.begin_managed_account_action(
  p_session_token, p_target_id, p_action, p_code_hash, p_expires_at); $$;
revoke all on function public.begin_managed_account_action(text, uuid, text, text, timestamptz) from public;
grant execute on function public.begin_managed_account_action(text, uuid, text, text, timestamptz)
  to anon, authenticated;

create or replace function public.confirm_managed_account_action(
  p_session_token text, p_challenge_id uuid, p_code_hash text
)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.confirm_managed_account_action(
  p_session_token, p_challenge_id, p_code_hash); $$;
revoke all on function public.confirm_managed_account_action(text, uuid, text) from public;
grant execute on function public.confirm_managed_account_action(text, uuid, text)
  to anon, authenticated;

create or replace function public.reactivate_managed_account(
  p_session_token text, p_target_id uuid
)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.reactivate_managed_account(p_session_token, p_target_id); $$;
revoke all on function public.reactivate_managed_account(text, uuid) from public;
grant execute on function public.reactivate_managed_account(text, uuid) to anon, authenticated;

create or replace function public.request_self_deletion(
  p_session_token text, p_confirmation jsonb
)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.request_self_deletion(p_session_token, p_confirmation); $$;
revoke all on function public.request_self_deletion(text, jsonb) from public;
grant execute on function public.request_self_deletion(text, jsonb) to anon, authenticated;

create or replace function public.self_deletion_state(p_session_token text)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.self_deletion_state(p_session_token); $$;
revoke all on function public.self_deletion_state(text) from public;
grant execute on function public.self_deletion_state(text) to anon, authenticated;

create or replace function public.request_deletion_undo(p_session_token text)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.request_deletion_undo(p_session_token); $$;
revoke all on function public.request_deletion_undo(text) from public;
grant execute on function public.request_deletion_undo(text) to anon, authenticated;

create or replace function public.reactivate_self_deletion(p_token text)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.reactivate_self_deletion(p_token); $$;
revoke all on function public.reactivate_self_deletion(text) from public;
grant execute on function public.reactivate_self_deletion(text) to anon, authenticated;
