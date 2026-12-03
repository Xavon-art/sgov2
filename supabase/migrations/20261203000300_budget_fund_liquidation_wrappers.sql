-- Public wrappers so `callRpc` (which calls public.<fn>) can reach the new
-- smartgov fund and liquidation functions.

create or replace function public.list_budget_fund_allocations(p_session_token text, p_period_id uuid)
returns jsonb language sql security definer
as $$ select smartgov.list_budget_fund_allocations($1, $2); $$;

create or replace function public.add_budget_fund_allocation(
  p_session_token text, p_period_id uuid, p_unit_id uuid, p_amount numeric,
  p_spend_from date, p_spend_to date, p_note text)
returns jsonb language sql security definer
as $$ select smartgov.add_budget_fund_allocation($1, $2, $3, $4, $5, $6, $7); $$;

create or replace function public.delete_budget_fund_allocation(p_session_token text, p_entry_id uuid)
returns jsonb language sql security definer
as $$ select smartgov.delete_budget_fund_allocation($1, $2); $$;

create or replace function public.list_budget_liquidations(p_session_token text, p_period_id uuid)
returns jsonb language sql security definer
as $$ select smartgov.list_budget_liquidations($1, $2); $$;

create or replace function public.create_budget_liquidation(
  p_session_token text, p_period_id uuid, p_unit_id uuid, p_title text,
  p_note text, p_amount numeric, p_due_on date)
returns jsonb language sql security definer
as $$ select smartgov.create_budget_liquidation($1, $2, $3, $4, $5, $6, $7); $$;

create or replace function public.submit_budget_liquidation(
  p_session_token text, p_liquidation_id uuid, p_note text)
returns jsonb language sql security definer
as $$ select smartgov.submit_budget_liquidation($1, $2, $3); $$;

create or replace function public.decide_budget_liquidation(
  p_session_token text, p_liquidation_id uuid, p_decision text, p_remark text)
returns jsonb language sql security definer
as $$ select smartgov.decide_budget_liquidation($1, $2, $3, $4); $$;

create or replace function public.add_budget_liquidation_file(
  p_session_token text, p_liquidation_id uuid, p_storage_path text,
  p_original_name text, p_mime_type text, p_size_bytes bigint)
returns jsonb language sql security definer
as $$ select smartgov.add_budget_liquidation_file($1, $2, $3, $4, $5, $6); $$;

create or replace function public.delete_budget_liquidation_file(p_session_token text, p_file_id uuid)
returns jsonb language sql security definer
as $$ select smartgov.delete_budget_liquidation_file($1, $2); $$;

notify pgrst, 'reload schema';
