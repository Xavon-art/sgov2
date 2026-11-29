-- Survey response integrity + accurate result statistics.
--
-- 1) One response per respondent. When the respondent is signed in, the
--    account email is captured automatically. Anonymous public respondents
--    must provide an email once.
-- 2) survey_results now counts each option (including checkbox arrays) and
--    reports how many respondents answered each question.

create unique index if not exists survey_responses_email_uniq
  on smartgov.survey_responses (survey_id, lower(respondent_email))
  where respondent_email is not null and btrim(respondent_email) <> '';

create unique index if not exists survey_responses_account_uniq
  on smartgov.survey_responses (survey_id, respondent_account_id)
  where respondent_account_id is not null;

create or replace function smartgov.submit_survey_response(
  p_session_token text,
  p_survey_id uuid,
  p_access_email text,
  p_answers jsonb,
  p_access_proof text
) returns jsonb language plpgsql security definer
set search_path=public,extensions,smartgov,pg_temp as $$
declare
  v_account smartgov.accounts%rowtype;
  v_survey smartgov.surveys%rowtype;
  v_email text := lower(trim(coalesce(p_access_email, '')));
  v_proof_id uuid;
  v_count integer;
begin
  if p_session_token is not null and p_session_token <> '' then
    v_account := smartgov.authenticate(p_session_token);
  end if;

  select * into v_survey from smartgov.surveys where id = p_survey_id;
  if v_survey.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  -- Capture the signed-in respondent's email automatically.
  if v_email = '' and v_account.id is not null then
    v_email := lower(trim(coalesce(v_account.email, '')));
  end if;

  if v_survey.access_mode = 'authenticated' then
    if v_account.id is null or v_account.organization_id <> v_survey.organization_id then
      return jsonb_build_object('ok', false, 'reason', 'forbidden');
    end if;
  elsif v_survey.access_mode = 'email_list' then
    if v_email = '' or not (v_email = any (v_survey.allowed_emails)) then
      return jsonb_build_object('ok', false, 'reason', 'forbidden');
    end if;
  elsif v_survey.access_mode = 'email_otp' then
    if v_email = '' or coalesce(p_access_proof, '') = '' then
      return jsonb_build_object('ok', false, 'reason', 'otp_required');
    end if;

    select o.id into v_proof_id
      from smartgov.survey_access_otps o
     where o.survey_id = v_survey.id
       and o.email = v_email
       and o.proof_token_hash = smartgov.sha256(p_access_proof)
       and o.proof_expires_at > now()
       and o.proof_used_at is null
     order by o.proof_expires_at desc
     limit 1
     for update skip locked;
    if v_proof_id is null then
      return jsonb_build_object('ok', false, 'reason', 'otp_required');
    end if;
  elsif v_survey.access_mode = 'public' then
    if v_email = '' and v_account.id is null then
      return jsonb_build_object('ok', false, 'reason', 'email_required');
    end if;
  end if;

  if v_survey.status <> 'open' then
    return jsonb_build_object('ok', false, 'reason', 'proposal_not_open');
  end if;
  if v_survey.deadline is not null and v_survey.deadline < now() then
    return jsonb_build_object('ok', false, 'reason', 'past_deadline');
  end if;
  if v_survey.response_limit is not null then
    select count(*) into v_count from smartgov.survey_responses where survey_id = v_survey.id;
    if v_count >= v_survey.response_limit then
      return jsonb_build_object('ok', false, 'reason', 'already_reviewed');
    end if;
  end if;

  -- One response per account or email per survey.
  if exists (
    select 1 from smartgov.survey_responses r
     where r.survey_id = v_survey.id
       and ((v_account.id is not null and r.respondent_account_id = v_account.id)
         or (v_email <> '' and lower(r.respondent_email) = v_email))
  ) then
    return jsonb_build_object('ok', false, 'reason', 'already_submitted');
  end if;

  begin
    insert into smartgov.survey_responses (survey_id, respondent_email, respondent_account_id, answers)
    values (v_survey.id, nullif(v_email, ''), v_account.id, coalesce(p_answers, '{}'::jsonb));
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'reason', 'already_submitted');
  end;

  if v_proof_id is not null then
    update smartgov.survey_access_otps
       set proof_used_at = now()
     where id = v_proof_id and proof_used_at is null;
  end if;

  return jsonb_build_object('ok', true);
end $$;

create or replace function smartgov.get_survey(
  p_session_token text,
  p_survey_id uuid,
  p_access_email text,
  p_access_proof text
) returns jsonb language plpgsql security definer
set search_path=public,extensions,smartgov,pg_temp as $$
declare
  v_account smartgov.accounts%rowtype;
  v_survey smartgov.surveys%rowtype;
  v_email text := lower(trim(coalesce(p_access_email, '')));
  v_is_owner boolean := false;
  v_proof_id uuid;
  v_already boolean := false;
begin
  if p_session_token is not null and p_session_token <> '' then
    v_account := smartgov.authenticate(p_session_token);
  end if;

  select * into v_survey from smartgov.surveys where id = p_survey_id;
  if v_survey.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  if v_email = '' and v_account.id is not null then
    v_email := lower(trim(coalesce(v_account.email, '')));
  end if;

  if v_account.id is not null and v_account.organization_id = v_survey.organization_id then
    v_is_owner := v_account.account_scope = 'owner'
      or v_account.id = v_survey.created_by
      or v_account.id = any(v_survey.result_viewer_ids);
  end if;

  select exists (
    select 1 from smartgov.survey_responses r
     where r.survey_id = v_survey.id
       and ((v_account.id is not null and r.respondent_account_id = v_account.id)
         or (v_email <> '' and lower(r.respondent_email) = v_email))
  ) into v_already;

  if v_survey.access_mode = 'authenticated' then
    if v_account.id is null or v_account.organization_id <> v_survey.organization_id then
      return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
    end if;
  elsif v_survey.access_mode = 'email_list' then
    if not v_is_owner then
      if v_email = '' then
        return jsonb_build_object('ok', false, 'reason', 'invalid_email');
      end if;
      if not (v_email = any (v_survey.allowed_emails)) then
        return jsonb_build_object('ok', false, 'reason', 'forbidden');
      end if;
    end if;
  elsif v_survey.access_mode = 'email_otp' and not v_is_owner then
    if v_email = '' or coalesce(p_access_proof, '') = '' then
      return jsonb_build_object(
        'ok', true, 'needsOtp', true,
        'viewerEmail', nullif(v_email, ''),
        'alreadySubmitted', v_already,
        'survey', jsonb_build_object(
          'id', v_survey.id,
          'title', v_survey.title,
          'description', v_survey.description,
          'accessMode', v_survey.access_mode,
          'status', v_survey.status,
          'responseLimit', v_survey.response_limit,
          'deadline', v_survey.deadline,
          'resultViewerIds', v_survey.result_viewer_ids
        ),
        'questions', '[]'::jsonb
      );
    end if;

    select o.id into v_proof_id
      from smartgov.survey_access_otps o
     where o.survey_id = v_survey.id
       and o.email = v_email
       and o.proof_token_hash = smartgov.sha256(p_access_proof)
       and o.proof_expires_at > now()
       and o.proof_used_at is null
     order by o.proof_expires_at desc
     limit 1;
    if v_proof_id is null then
      return jsonb_build_object('ok', false, 'reason', 'otp_required');
    end if;
  end if;

  if v_survey.status = 'draft' and not v_is_owner then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  return jsonb_build_object(
    'ok', true,
    'needsOtp', false,
    'needsEmail', (v_survey.access_mode = 'public' and v_email = '' and v_account.id is null and not v_is_owner),
    'viewerEmail', nullif(v_email, ''),
    'alreadySubmitted', v_already,
    'survey', jsonb_build_object(
      'id', v_survey.id,
      'title', v_survey.title,
      'description', v_survey.description,
      'accessMode', v_survey.access_mode,
      'status', v_survey.status,
      'responseLimit', v_survey.response_limit,
      'deadline', v_survey.deadline,
      'resultViewerIds', v_survey.result_viewer_ids
    ),
    'questions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id,
        'orderIndex', q.order_index,
        'type', q.qtype,
        'title', q.title,
        'description', q.description,
        'required', q.required,
        'options', q.options,
        'scaleMin', q.scale_min,
        'scaleMax', q.scale_max,
        'scaleLabelLow', q.scale_label_low,
        'scaleLabelHigh', q.scale_label_high,
        'showIf', q.show_if, 'section', q.section
      ) order by q.order_index, q.id)
      from smartgov.survey_questions q
      where q.survey_id = v_survey.id
    ), '[]'::jsonb)
  );
end $$;

create or replace function smartgov.survey_results(p_session_token text, p_survey_id uuid)
returns jsonb language plpgsql security definer
set search_path=public,extensions,smartgov,pg_temp as $$
declare
  v_account smartgov.accounts%rowtype;
  v_survey smartgov.surveys%rowtype;
  v_total integer;
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;
  select * into v_survey from smartgov.surveys where id = p_survey_id and organization_id = v_account.organization_id;
  if v_survey.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if not (v_account.account_scope = 'owner' or v_account.id = v_survey.created_by or v_account.id = any(v_survey.result_viewer_ids)) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  select count(*) into v_total from smartgov.survey_responses where survey_id = v_survey.id;

  return jsonb_build_object(
    'ok', true,
    'totalResponses', v_total,
    'questions', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', q.id,
          'title', q.title,
          'type', q.qtype,
          'options', q.options,
          'scaleMin', q.scale_min,
          'scaleMax', q.scale_max,
          'scaleLabelLow', q.scale_label_low,
          'scaleLabelHigh', q.scale_label_high,
          'section', q.section,
          'answered', (
            select count(*)::int
            from smartgov.survey_responses r
            where r.survey_id = v_survey.id
              and r.answers ? q.id::text
              and not (jsonb_typeof(r.answers -> q.id::text) = 'array'
                       and jsonb_array_length(r.answers -> q.id::text) = 0)
              and coalesce(r.answers ->> q.id::text, '') <> ''
          ),
          'counts', (
            select coalesce(jsonb_object_agg(key, cnt), '{}'::jsonb)
            from (
              select x.key, count(*)::int as cnt
              from smartgov.survey_responses r
              cross join lateral (
                select jsonb_array_elements_text(r.answers -> q.id::text) as key
                 where jsonb_typeof(r.answers -> q.id::text) = 'array'
                union all
                select nullif(btrim(r.answers ->> q.id::text), '') as key
                 where jsonb_typeof(r.answers -> q.id::text) is distinct from 'array'
              ) x
              where r.survey_id = v_survey.id
                and r.answers ? q.id::text
                and x.key is not null
              group by x.key
            ) t
          )
        ) order by q.order_index, q.id
      )
      from smartgov.survey_questions q
      where q.survey_id = v_survey.id
    ), '[]'::jsonb)
  );
end $$;
