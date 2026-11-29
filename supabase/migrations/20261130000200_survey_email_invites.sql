-- Email invite flow for public surveys.
-- A respondent enters an email, receives a branded invite, and the link works
-- exactly once: after submitting, the invite is consumed and the link shows
-- "already answered".

create table if not exists smartgov.survey_invites (
  id uuid primary key default gen_random_uuid(),
  survey_id uuid not null references smartgov.surveys(id) on delete cascade,
  email text not null,
  token_hash text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  unique (survey_id, email)
);

create index if not exists survey_invites_token_idx
  on smartgov.survey_invites (survey_id, token_hash);

create or replace function smartgov.create_survey_invite(p_survey_id uuid, p_email text)
returns jsonb language plpgsql security definer
set search_path=public,extensions,smartgov,pg_temp as $$
declare
  v_survey smartgov.surveys%rowtype;
  v_email text := lower(trim(coalesce(p_email, '')));
  v_token text;
begin
  if v_email = '' or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_email');
  end if;

  select * into v_survey from smartgov.surveys where id = p_survey_id;
  if v_survey.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_survey.status <> 'open' then
    return jsonb_build_object('ok', false, 'reason', 'proposal_not_open');
  end if;
  if v_survey.deadline is not null and v_survey.deadline < now() then
    return jsonb_build_object('ok', false, 'reason', 'past_deadline');
  end if;
  if v_survey.access_mode = 'authenticated' then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if v_survey.access_mode = 'email_list' and not (v_email = any (v_survey.allowed_emails)) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  if exists (
    select 1 from smartgov.survey_responses r
     where r.survey_id = v_survey.id and lower(r.respondent_email) = v_email
  ) then
    return jsonb_build_object('ok', false, 'reason', 'already_submitted');
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');

  insert into smartgov.survey_invites (survey_id, email, token_hash, expires_at, used_at)
  values (v_survey.id, v_email, smartgov.sha256(v_token), now() + interval '7 days', null)
  on conflict (survey_id, email) do update
    set token_hash = excluded.token_hash,
        expires_at = excluded.expires_at,
        used_at = null,
        created_at = now();

  return jsonb_build_object(
    'ok', true,
    'token', v_token,
    'survey', jsonb_build_object('id', v_survey.id, 'title', v_survey.title, 'description', v_survey.description)
  );
end $$;

create or replace function public.create_survey_invite(p_survey_id uuid, p_email text)
returns jsonb language sql security definer
set search_path=public,extensions,smartgov,pg_temp as $$
  select smartgov.create_survey_invite(p_survey_id, p_email); $$;

create or replace function public.get_survey(p_session_token text, p_survey_id uuid, p_access_email text, p_access_proof text)
returns jsonb language plpgsql security definer
set search_path=public,extensions,smartgov,pg_temp as $$
declare
  v_mode text;
  v_inv smartgov.survey_invites%rowtype;
begin
  select access_mode into v_mode from smartgov.surveys where id = p_survey_id;
  if coalesce(p_access_proof, '') <> '' and v_mode in ('public', 'email_list') then
    select * into v_inv from smartgov.survey_invites
     where survey_id = p_survey_id and token_hash = smartgov.sha256(p_access_proof)
     order by created_at desc limit 1;
    if v_inv.id is null or v_inv.expires_at <= now() then
      return jsonb_build_object('ok', false, 'reason', 'invite_invalid');
    end if;
    if v_inv.used_at is not null then
      return jsonb_build_object('ok', true, 'needsOtp', false, 'alreadySubmitted', true,
        'viewerEmail', v_inv.email, 'questions', '[]'::jsonb);
    end if;
    return smartgov.get_survey(p_session_token, p_survey_id, v_inv.email, null);
  end if;
  return smartgov.get_survey(p_session_token, p_survey_id, p_access_email, p_access_proof);
end $$;

create or replace function public.submit_survey_response(p_session_token text, p_survey_id uuid, p_access_email text, p_answers jsonb, p_access_proof text)
returns jsonb language plpgsql security definer
set search_path=public,extensions,smartgov,pg_temp as $$
declare
  v_mode text;
  v_inv smartgov.survey_invites%rowtype;
  v_res jsonb;
begin
  select access_mode into v_mode from smartgov.surveys where id = p_survey_id;
  if coalesce(p_access_proof, '') <> '' and v_mode in ('public', 'email_list') then
    select * into v_inv from smartgov.survey_invites
     where survey_id = p_survey_id and token_hash = smartgov.sha256(p_access_proof)
     order by created_at desc limit 1;
    if v_inv.id is null or v_inv.expires_at <= now() then
      return jsonb_build_object('ok', false, 'reason', 'invite_invalid');
    end if;
    if v_inv.used_at is not null then
      return jsonb_build_object('ok', false, 'reason', 'already_submitted');
    end if;
    v_res := smartgov.submit_survey_response(p_session_token, p_survey_id, v_inv.email, p_answers, null);
    if coalesce((v_res ->> 'ok')::boolean, false) then
      update smartgov.survey_invites set used_at = now() where id = v_inv.id and used_at is null;
    end if;
    return v_res;
  end if;
  return smartgov.submit_survey_response(p_session_token, p_survey_id, p_access_email, p_answers, p_access_proof);
end $$;
