-- Trackers read review/decision timestamps from the task payload, but the
-- underlying functions never exposed them. These wrappers add the missing
-- timestamps to the same JSON without changing authorization logic.

create or replace function public.task_detail(p_session_token text, p_task_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_result jsonb;
  v_assignments jsonb;
begin
  v_result := smartgov.task_detail(p_session_token, p_task_id);
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    return v_result;
  end if;

  select coalesce(jsonb_agg(a || jsonb_build_object(
      'reviewStartedAt', ta.review_opened_at,
      'decisionStartedAt', ta.decision_started_at,
      'assignedAt', ta.assigned_at,
      'late', ta.late
    )), '[]'::jsonb)
    into v_assignments
    from jsonb_array_elements(coalesce(v_result->'assignments', '[]'::jsonb)) a
    left join smartgov.task_assignments ta
      on ta.task_id = p_task_id
     and ta.unit_id = (a->>'unitId')::uuid;

  return jsonb_set(v_result, '{assignments}', coalesce(v_assignments, '[]'::jsonb), true);
end;
$$;

grant execute on function public.task_detail(text, uuid) to anon, authenticated, service_role;

create or replace function public.list_unit_tasks(
  p_session_token text, p_status text, p_due_from date, p_due_to date,
  p_overdue boolean, p_search text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_result jsonb;
  v_rows jsonb;
  v_account smartgov.accounts%rowtype;
begin
  v_result := smartgov.list_unit_tasks(p_session_token, p_status, p_due_from, p_due_to, p_overdue, p_search);
  if jsonb_typeof(v_result) <> 'array' then
    return v_result;
  end if;

  v_account := smartgov.authenticate(p_session_token);

  select coalesce(jsonb_agg(r || jsonb_build_object(
      'reviewStartedAt', ta.review_opened_at,
      'decisionStartedAt', ta.decision_started_at,
      'assignedAt', ta.assigned_at
    )), '[]'::jsonb)
    into v_rows
    from jsonb_array_elements(v_result) r
    left join smartgov.task_assignments ta
      on ta.task_id = (r->>'task_id')::uuid
     and ta.unit_id = v_account.unit_id;

  return coalesce(v_rows, '[]'::jsonb);
end;
$$;

grant execute on function public.list_unit_tasks(text, text, date, date, boolean, text)
  to anon, authenticated, service_role;

create or replace function public.list_tasks(p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_result jsonb;
  v_tasks jsonb;
begin
  v_result := smartgov.list_tasks(p_session_token);
  if coalesce(v_result->>'ok', 'false') <> 'true' then
    return v_result;
  end if;

  select coalesce(jsonb_agg(
      t || jsonb_build_object('assignments', coalesce((
        select jsonb_agg(a || jsonb_build_object(
            'reviewStartedAt', ta.review_opened_at,
            'decisionStartedAt', ta.decision_started_at,
            'assignedAt', ta.assigned_at,
            'late', ta.late
          ))
          from jsonb_array_elements(coalesce(t->'assignments', '[]'::jsonb)) a
          left join smartgov.task_assignments ta
            on ta.task_id = (t->>'id')::uuid
           and ta.unit_id = (a->>'unitId')::uuid
      ), '[]'::jsonb))
    ), '[]'::jsonb)
    into v_tasks
    from jsonb_array_elements(coalesce(v_result->'tasks', '[]'::jsonb)) t;

  return jsonb_set(v_result, '{tasks}', coalesce(v_tasks, '[]'::jsonb), true);
end;
$$;

grant execute on function public.list_tasks(text) to anon, authenticated, service_role;


