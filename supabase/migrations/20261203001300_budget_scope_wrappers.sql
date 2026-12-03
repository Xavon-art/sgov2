-- Public wrappers (callRpc targets the public schema).

create or replace function public.list_budget_fund_events(p_session_token text)
returns jsonb language sql security definer
as $$ select smartgov.list_budget_fund_events($1); $$;

create or replace function public.list_budget_pool_deposits(p_session_token text, p_period_id uuid)
returns jsonb language sql security definer
as $$ select smartgov.list_budget_pool_deposits($1, $2); $$;

create or replace function public.add_budget_pool_deposit(
  p_session_token text, p_period_id uuid, p_amount numeric, p_note text,
  p_spend_from date, p_spend_to date)
returns jsonb language sql security definer
as $$ select smartgov.add_budget_pool_deposit($1, $2, $3, $4, $5, $6); $$;

create or replace function public.add_budget_pool_deposit_file(
  p_session_token text, p_deposit_id uuid, p_storage_path text,
  p_original_name text, p_mime_type text, p_size_bytes bigint)
returns jsonb language sql security definer
as $$ select smartgov.add_budget_pool_deposit_file($1, $2, $3, $4, $5, $6); $$;

create or replace function public.delete_budget_pool_deposit_file(
  p_session_token text, p_file_id uuid)
returns jsonb language sql security definer
as $$ select smartgov.delete_budget_pool_deposit_file($1, $2); $$;

create or replace function public.add_budget_fund_allocation_v2(
  p_session_token text, p_period_id uuid, p_unit_id uuid, p_amount numeric,
  p_spend_from date, p_spend_to date, p_note text, p_event_id uuid)
returns jsonb language sql security definer
as $$ select smartgov.add_budget_fund_allocation_v2($1, $2, $3, $4, $5, $6, $7, $8); $$;

-- Realtime on every write path that changes the pool or its ledger.
create or replace function smartgov.trg_budget_ledger_signal()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
begin
  perform smartgov.sgov_broadcast_budget_signal(
    COALESCE(NEW.organization_id, OLD.organization_id), 'budget');
  return COALESCE(NEW, OLD);
end;
$$;

drop trigger if exists trg_budget_allocation_entry_signal on smartgov.budget_allocation_entries;
create trigger trg_budget_allocation_entry_signal
after insert or update or delete on smartgov.budget_allocation_entries
for each row execute function smartgov.trg_budget_ledger_signal();

drop trigger if exists trg_budget_pool_deposit_signal on smartgov.budget_pool_deposits;
create trigger trg_budget_pool_deposit_signal
after insert or update or delete on smartgov.budget_pool_deposits
for each row execute function smartgov.trg_budget_ledger_signal();

drop trigger if exists trg_budget_liquidation_signal on smartgov.budget_liquidations;
create trigger trg_budget_liquidation_signal
after insert or update or delete on smartgov.budget_liquidations
for each row execute function smartgov.trg_budget_ledger_signal();

drop trigger if exists trg_budget_period_signal on smartgov.budget_periods;
create trigger trg_budget_period_signal
after insert or update or delete on smartgov.budget_periods
for each row execute function smartgov.trg_budget_ledger_signal();

notify pgrst, 'reload schema';
