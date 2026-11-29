-- Google Forms-style respondent fields: name, age, email, etc. are stored in
-- survey_questions with section = 'identity' so they travel with the response
-- but are not treated as answer charts.

alter table smartgov.survey_questions
  add column if not exists section text not null default 'question';

-- Respondent fields need number/email inputs, which the original qtype check
-- did not allow.
alter table smartgov.survey_questions drop constraint if exists survey_questions_qtype_check;
alter table smartgov.survey_questions add constraint survey_questions_qtype_check
  check (qtype = any (array['short_text','long_text','multiple_choice','checkbox','dropdown','linear_scale','date','time','number','email']));

create or replace function smartgov.add_survey_field(
  p_session_token text,
  p_survey_id uuid,
  p_title text,
  p_field_type text,
  p_required boolean,
  p_order_index integer
) returns jsonb
language plpgsql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_survey smartgov.surveys%rowtype;
  v_id uuid;
  v_type text := coalesce(nullif(trim(p_field_type), ''), 'short_text');
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;
  select * into v_survey from smartgov.surveys
   where id = p_survey_id and organization_id = v_account.organization_id;
  if v_survey.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_survey.created_by <> v_account.id and v_account.account_scope <> 'owner' then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if v_survey.status <> 'draft' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;
  if v_type not in ('short_text', 'number', 'email', 'date', 'long_text') then
    v_type := 'short_text';
  end if;
  if p_title is null or length(trim(p_title)) < 1 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_title');
  end if;

  insert into smartgov.survey_questions (
    survey_id, order_index, qtype, title, description, required, options, section
  )
  values (
    v_survey.id, coalesce(p_order_index, 0), v_type, trim(p_title), null,
    coalesce(p_required, false), '[]'::jsonb, 'identity'
  )
  returning id into v_id;

  return jsonb_build_object('ok', true, 'questionId', v_id);
end;
$$;

create or replace function public.add_survey_field(
  p_session_token text,
  p_survey_id uuid,
  p_title text,
  p_field_type text,
  p_required boolean,
  p_order_index integer
) returns jsonb
language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.add_survey_field(p_session_token, p_survey_id, p_title, p_field_type, p_required, p_order_index); $$;

-- Expose the section on every read path.
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'smartgov' and p.proname = 'get_survey';
  if position('''section''' in d) = 0 then
    d := replace(d, '''showIf'', q.show_if', '''showIf'', q.show_if, ''section'', q.section');
    execute d;
  end if;
end $$;

do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'smartgov' and p.proname = 'survey_results';
  if position('''section''' in d) = 0 then
    d := replace(d, '''counts'', (', '''section'', q.section, ''counts'', (');
    execute d;
  end if;
end $$;
