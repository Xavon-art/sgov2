-- Budget pool deposits: USG adds money to a period pool with optional
-- supporting document(s). The period's total_amount is the sum of deposits so
-- the pool can only be increased through recorded, evidenced additions.
--
-- We also add a spend window to the period so allocations and events can be
-- validated against the period's scope (month range).

alter table smartgov.budget_periods
  add column if not exists spend_from date,
  add column if not exists spend_to date;

-- Backfill spend window from existing dates so every period has a scope.
update smartgov.budget_periods
   set spend_from = coalesce(spend_from, starts_on),
       spend_to   = coalesce(spend_to, ends_on)
 where spend_from is null or spend_to is null;

create table if not exists smartgov.budget_pool_deposits (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  period_id uuid not null references smartgov.budget_periods (id) on delete cascade,
  amount numeric(14,2) not null check (amount > 0),
  note text not null default '',
  spend_from date,
  spend_to date,
  recorded_by uuid references smartgov.accounts (id) on delete set null,
  recorded_at timestamptz not null default now()
);

create table if not exists smartgov.budget_pool_deposit_files (
  id uuid primary key default gen_random_uuid(),
  deposit_id uuid not null references smartgov.budget_pool_deposits (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  storage_path text not null,
  original_name text not null check (length(original_name) between 1 and 200),
  mime_type text not null default 'application/octet-stream',
  size_bytes bigint not null check (size_bytes between 1 and 26214400),
  uploaded_by uuid references smartgov.accounts (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (deposit_id, storage_path)
);

create index if not exists budget_pool_deposits_period_idx
  on smartgov.budget_pool_deposits (period_id, recorded_at desc);
create index if not exists budget_pool_deposit_files_deposit_idx
  on smartgov.budget_pool_deposit_files (deposit_id, created_at);

revoke all on smartgov.budget_pool_deposits from public, anon, authenticated;
revoke all on smartgov.budget_pool_deposit_files from public, anon, authenticated;

-- Backfill one opening deposit per existing non-zero pool so history is honest.
insert into smartgov.budget_pool_deposits
  (organization_id, period_id, amount, note, spend_from, spend_to, recorded_at)
select bp.organization_id, bp.id, bp.total_amount,
       'Opening pool balance',
       coalesce(bp.spend_from, bp.starts_on), coalesce(bp.spend_to, bp.ends_on),
       bp.created_at
  from smartgov.budget_periods bp
 where bp.total_amount > 0
   and not exists (select 1 from smartgov.budget_pool_deposits d where d.period_id = bp.id);

-- List pool deposits (USG only).
create or replace function smartgov.list_budget_pool_deposits(
  p_session_token text,
  p_period_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_period uuid;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.budget_is_usg(v_account) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  v_period := coalesce(p_period_id, smartgov.budget_default_period_id(v_account.organization_id));
  if not exists (select 1 from smartgov.budget_periods bp where bp.id = v_period and bp.organization_id = v_account.organization_id) then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  return jsonb_build_object(
    'ok', true,
    'periodId', v_period,
    'deposits', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id,
        'amount', d.amount,
        'note', d.note,
        'spendFrom', d.spend_from,
        'spendTo', d.spend_to,
        'recordedAt', d.recorded_at,
        'recordedBy', a.email,
        'files', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', f.id, 'storagePath', f.storage_path, 'name', f.original_name,
            'mimeType', f.mime_type, 'sizeBytes', f.size_bytes, 'createdAt', f.created_at
          ) order by f.created_at)
            from smartgov.budget_pool_deposit_files f where f.deposit_id = d.id
        ), '[]'::jsonb)
      ) order by d.recorded_at desc)
        from smartgov.budget_pool_deposits d
        left join smartgov.accounts a on a.id = d.recorded_by
       where d.period_id = v_period
    ), '[]'::jsonb)
  );
end;
$$;

-- Add money to a period's pool (USG only). Supporting files are optional but
-- when present must already exist in document_uploads.
create or replace function smartgov.add_budget_pool_deposit(
  p_session_token text,
  p_period_id uuid,
  p_amount numeric,
  p_note text,
  p_spend_from date,
  p_spend_to date
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_period smartgov.budget_periods%rowtype;
  v_note text := btrim(coalesce(p_note, ''));
  v_id uuid;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.budget_is_usg(v_account) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_amount is null or p_amount <= 0 then return jsonb_build_object('ok', false, 'reason', 'invalid_amount'); end if;
  if p_spend_from is not null and p_spend_to is not null and p_spend_to < p_spend_from then
    return jsonb_build_object('ok', false, 'reason', 'invalid_dates');
  end if;

  select bp.* into v_period from smartgov.budget_periods bp
   where bp.id = p_period_id and bp.organization_id = v_account.organization_id;
  if v_period.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  insert into smartgov.budget_pool_deposits
    (organization_id, period_id, amount, note, spend_from, spend_to, recorded_by)
  values
    (v_account.organization_id, v_period.id, p_amount, v_note, p_spend_from, p_spend_to, v_account.id)
  returning id into v_id;

  update smartgov.budget_periods
     set total_amount = total_amount + p_amount,
         spend_from = case
           when p_spend_from is null then spend_from
           when spend_from is null then p_spend_from
           else least(spend_from, p_spend_from)
         end,
         spend_to = case
           when p_spend_to is null then spend_to
           when spend_to is null then p_spend_to
           else greatest(spend_to, p_spend_to)
         end
   where id = v_period.id;

  perform smartgov.budget_audit(v_account, 'budget_pool.deposit', 'budget_period', v_period.id,
    jsonb_build_object('amount', p_amount, 'depositId', v_id, 'note', v_note));

  return jsonb_build_object('ok', true, 'id', v_id, 'totalAmount', v_period.total_amount + p_amount);
end;
$$;

create or replace function smartgov.add_budget_pool_deposit_file(
  p_session_token text,
  p_deposit_id uuid,
  p_storage_path text,
  p_original_name text,
  p_mime_type text,
  p_size_bytes bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_deposit smartgov.budget_pool_deposits%rowtype;
  v_id uuid;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.budget_is_usg(v_account) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select d.* into v_deposit from smartgov.budget_pool_deposits d
   where d.id = p_deposit_id and d.organization_id = v_account.organization_id;
  if v_deposit.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if p_size_bytes is null or p_size_bytes < 1 or p_size_bytes > 26214400 then
    return jsonb_build_object('ok', false, 'reason', 'file_too_large');
  end if;
  if not exists (select 1 from smartgov.document_uploads du
                  where du.storage_path = p_storage_path
                    and du.organization_id = v_account.organization_id
                    and du.confirmed_at is not null) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_file');
  end if;
  insert into smartgov.budget_pool_deposit_files
    (deposit_id, organization_id, storage_path, original_name, mime_type, size_bytes, uploaded_by)
  values
    (v_deposit.id, v_account.organization_id, p_storage_path, p_original_name,
     coalesce(p_mime_type, 'application/octet-stream'), p_size_bytes, v_account.id)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

create or replace function smartgov.delete_budget_pool_deposit_file(
  p_session_token text,
  p_file_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_file smartgov.budget_pool_deposit_files%rowtype;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then return jsonb_build_object('ok', false, 'reason', 'unauthenticated'); end if;
  if not smartgov.budget_is_usg(v_account) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select f.* into v_file from smartgov.budget_pool_deposit_files f
   where f.id = p_file_id and f.organization_id = v_account.organization_id;
  if v_file.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  delete from smartgov.budget_pool_deposit_files where id = v_file.id;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function smartgov.list_budget_pool_deposits(text, uuid) from public;
revoke all on function smartgov.add_budget_pool_deposit(text, uuid, numeric, text, date, date) from public;
revoke all on function smartgov.add_budget_pool_deposit_file(text, uuid, text, text, text, bigint) from public;
revoke all on function smartgov.delete_budget_pool_deposit_file(text, uuid) from public;
notify pgrst, 'reload schema';
