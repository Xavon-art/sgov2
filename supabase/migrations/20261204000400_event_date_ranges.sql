-- 20261204000400_event_date_ranges.sql
-- Multi-day events: an end date, an end time, and optional per-day times.
-- Existing rows treat a null end date as a same-day event, so no data is
-- rewritten here.

alter table smartgov.events
  add column if not exists event_end_date date,
  add column if not exists event_end_time time;

create table if not exists smartgov.event_day_times (
  event_id uuid not null references smartgov.events(id) on delete cascade,
  day_date date not null,
  start_time time not null,
  end_time time,
  created_at timestamptz not null default now(),
  primary key (event_id, day_date)
);

create index if not exists event_day_times_event_idx
  on smartgov.event_day_times (event_id);

revoke all on smartgov.event_day_times from public, anon, authenticated;
alter table smartgov.event_day_times enable row level security;

-- New writer. Delegates the audited insert to create_event_v2_base, then
-- stores the schedule. Validation runs before the insert so a rejected range
-- never leaves a half-created event behind.
create or replace function smartgov.create_event_v3(
  p_session_token text,
  p_title text,
  p_description text,
  p_event_date date,
  p_event_end_date date,
  p_event_time time,
  p_event_end_time time,
  p_day_times jsonb,
  p_timezone text,
  p_venue text,
  p_scope text,
  p_unit_ids uuid[],
  p_unit_types text[],
  p_files jsonb,
  p_link_request uuid,
  p_claim_note text
) returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_result jsonb;
  v_id uuid;
  v_end date := coalesce(p_event_end_date, p_event_date);
  v_entry jsonb;
  v_day date;
  v_start time;
  v_stop time;
begin
  if p_event_date is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;
  if v_end < p_event_date then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;
  if p_event_end_time is not null and p_event_time is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;
  -- Same-day events must end after they start. A multi-day event may close at
  -- any clock time because the end date carries the rest of the range.
  if v_end = p_event_date
     and p_event_time is not null
     and p_event_end_time is not null
     and p_event_end_time <= p_event_time then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;

  if p_day_times is not null and jsonb_typeof(p_day_times) = 'array' then
    for v_entry in select value from jsonb_array_elements(p_day_times) loop
      v_day := nullif(btrim(coalesce(v_entry->>'date', '')), '')::date;
      v_start := nullif(btrim(coalesce(v_entry->>'start', '')), '')::time;
      v_stop := nullif(btrim(coalesce(v_entry->>'end', '')), '')::time;
      if v_day is null or v_day < p_event_date or v_day > v_end or v_start is null then
        return jsonb_build_object('ok', false, 'reason', 'invalid_request');
      end if;
      if v_stop is not null and v_stop <= v_start then
        return jsonb_build_object('ok', false, 'reason', 'invalid_request');
      end if;
    end loop;
  end if;

  v_result := smartgov.create_event_v2_base(
    p_session_token, p_title, p_description, p_event_date, p_event_time,
    p_timezone, p_venue, p_scope, p_unit_ids, p_unit_types, p_files,
    p_link_request, p_claim_note
  );

  if not coalesce((v_result ->> 'ok')::boolean, false) then
    return v_result;
  end if;

  v_id := nullif(v_result ->> 'eventId', '')::uuid;

  update smartgov.events
     set event_end_date = p_event_end_date,
         event_end_time = p_event_end_time
   where id = v_id;

  if p_day_times is not null and jsonb_typeof(p_day_times) = 'array' then
    for v_entry in select value from jsonb_array_elements(p_day_times) loop
      insert into smartgov.event_day_times (event_id, day_date, start_time, end_time)
      values (
        v_id,
        (v_entry ->> 'date')::date,
        (v_entry ->> 'start')::time,
        nullif(btrim(coalesce(v_entry ->> 'end', '')), '')::time
      )
      on conflict (event_id, day_date) do update
        set start_time = excluded.start_time,
            end_time = excluded.end_time;
    end loop;
  end if;

  perform smartgov.sync_event_report_requirements(v_id);

  return v_result;
end;
$$;

revoke all on function smartgov.create_event_v3(
  text, text, text, date, date, time, time, jsonb, text, text, text,
  uuid[], text[], jsonb, uuid, text
) from public;

-- New reader. Wraps the existing list_events enrichment so no large function
-- body has to be recreated, and appends the schedule fields.
create or replace function smartgov.list_events_v3(p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_result jsonb;
  v_events jsonb;
begin
  v_result := smartgov.list_events(p_session_token);
  if not coalesce((v_result ->> 'ok')::boolean, false) then
    return v_result;
  end if;

  select jsonb_agg(
           e.value || jsonb_build_object(
             'eventEndDate', coalesce(ev.event_end_date, ev.event_date),
             'eventEndTime', ev.event_end_time,
             'dayTimes', coalesce((
               select jsonb_agg(jsonb_build_object(
                        'date', d.day_date,
                        'start', d.start_time,
                        'end', d.end_time
                      ) order by d.day_date)
                 from smartgov.event_day_times d
                where d.event_id = ev.id
             ), '[]'::jsonb)
           )
           order by e.ord
         )
    into v_events
    from jsonb_array_elements(coalesce(v_result -> 'events', '[]'::jsonb))
         with ordinality as e(value, ord)
    join smartgov.events ev on ev.id = (e.value ->> 'id')::uuid;

  return jsonb_build_object('ok', true, 'events', coalesce(v_events, '[]'::jsonb));
end;
$$;

revoke all on function smartgov.list_events_v3(text) from public;

-- Public wrappers keep the publishable key on the same narrow entry points.
create or replace function public.create_event_v3(
  p_session_token text,
  p_title text,
  p_description text,
  p_event_date date,
  p_event_end_date date,
  p_event_time time,
  p_event_end_time time,
  p_day_times jsonb,
  p_timezone text,
  p_venue text,
  p_scope text,
  p_unit_ids uuid[],
  p_unit_types text[],
  p_files jsonb,
  p_link_request uuid,
  p_claim_note text
) returns jsonb
language sql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
  select smartgov.create_event_v3(
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16
  );
$$;

create or replace function public.list_events_v3(p_session_token text)
returns jsonb
language sql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
  select smartgov.list_events_v3($1);
$$;

revoke all on function public.create_event_v3(
  text, text, text, date, date, time, time, jsonb, text, text, text,
  uuid[], text[], jsonb, uuid, text
) from public;
revoke all on function public.list_events_v3(text) from public;
grant execute on function public.create_event_v3(
  text, text, text, date, date, time, time, jsonb, text, text, text,
  uuid[], text[], jsonb, uuid, text
) to anon, authenticated;
grant execute on function public.list_events_v3(text) to anon, authenticated;

notify pgrst, 'reload schema';
