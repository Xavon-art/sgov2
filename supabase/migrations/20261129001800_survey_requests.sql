-- LSG survey requests: a council asks USG for permission before creating a
-- survey. USG reviews the reason, scope, and supporting documents, then
-- approves or denies with a reason.

create table if not exists smartgov.survey_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  unit_id uuid not null,
  created_by uuid not null,
  title text not null,
  reason text not null,
  scope text not null,
  status text not null default 'submitted'
    check (status in ('submitted','under_review','under_decision','approved','denied')),
  decision_note text not null default '',
  review_started_at timestamptz,
  decision_started_at timestamptz,
  decided_at timestamptz,
  decided_by uuid,
  survey_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists smartgov.survey_request_files (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references smartgov.survey_requests(id) on delete cascade,
  storage_path text not null,
  original_name text not null,
  mime_type text not null default 'application/octet-stream',
  size_bytes bigint not null default 0,
  uploaded_by uuid not null,
  created_at timestamptz not null default now(),
  unique (request_id, storage_path)
);

create index if not exists survey_requests_org_idx on smartgov.survey_requests (organization_id, created_at desc);
create index if not exists survey_requests_unit_idx on smartgov.survey_requests (unit_id, created_at desc);
create index if not exists survey_request_files_req_idx on smartgov.survey_request_files (request_id);

create or replace function smartgov.create_survey_request(p_session_token text,p_title text,p_reason text,p_scope text)
returns jsonb language plpgsql security definer set search_path=public,extensions,smartgov,pg_temp as $$
declare a smartgov.accounts%rowtype; v_id uuid;
begin
 a:=smartgov.authenticate(p_session_token);
 if a.id is null then return jsonb_build_object('ok',false,'reason','unauthenticated'); end if;
 if a.unit_id is null then return jsonb_build_object('ok',false,'reason','no_unit'); end if;
 if length(trim(coalesce(p_title,'')))<1 or length(trim(coalesce(p_reason,'')))<1 or length(trim(coalesce(p_scope,'')))<1 then
  return jsonb_build_object('ok',false,'reason','invalid_request'); end if;
 insert into smartgov.survey_requests(organization_id,unit_id,created_by,title,reason,scope)
 values(a.organization_id,a.unit_id,a.id,trim(p_title),trim(p_reason),trim(p_scope)) returning id into v_id;
 return jsonb_build_object('ok',true,'requestId',v_id);
end $$;

create or replace function smartgov.update_survey_request(p_session_token text,p_request_id uuid,p_title text,p_reason text,p_scope text)
returns jsonb language plpgsql security definer set search_path=public,extensions,smartgov,pg_temp as $$
declare a smartgov.accounts%rowtype; r smartgov.survey_requests%rowtype;
begin
 a:=smartgov.authenticate(p_session_token);
 if a.id is null then return jsonb_build_object('ok',false,'reason','unauthenticated'); end if;
 select * into r from smartgov.survey_requests where id=p_request_id and organization_id=a.organization_id;
 if r.id is null then return jsonb_build_object('ok',false,'reason','not_found'); end if;
 if r.created_by<>a.id and a.account_scope<>'owner' then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 if r.status not in ('submitted','denied') then return jsonb_build_object('ok',false,'reason','invalid_request'); end if;
 if length(trim(coalesce(p_title,'')))<1 or length(trim(coalesce(p_reason,'')))<1 or length(trim(coalesce(p_scope,'')))<1 then
  return jsonb_build_object('ok',false,'reason','invalid_request'); end if;
 update smartgov.survey_requests set title=trim(p_title),reason=trim(p_reason),scope=trim(p_scope),
  status='submitted',decision_note='',review_started_at=null,decision_started_at=null,decided_at=null,decided_by=null,updated_at=now()
 where id=r.id;
 return jsonb_build_object('ok',true);
end $$;

create or replace function smartgov.list_survey_requests(p_session_token text)
returns jsonb language plpgsql security definer set search_path=public,extensions,smartgov,pg_temp as $$
declare a smartgov.accounts%rowtype;
begin
 a:=smartgov.authenticate(p_session_token);
 if a.id is null then return jsonb_build_object('ok',false,'reason','unauthenticated'); end if;
 return jsonb_build_object('ok',true,'isOwner',a.account_scope='owner','requests',coalesce((
  select jsonb_agg(jsonb_build_object(
   'id',r.id,'title',r.title,'status',r.status,'createdAt',r.created_at,
   'updatedAt',r.updated_at,'reviewStartedAt',r.review_started_at,
   'decisionStartedAt',r.decision_started_at,'decidedAt',r.decided_at,
   'decisionNote',r.decision_note,'surveyId',r.survey_id,
   'createdBy',r.created_by,'createdByName',ca.display_name,'createdByEmail',ca.email,
   'unitId',r.unit_id,'unitName',gu.name,
   'fileCount',(select count(*)::int from smartgov.survey_request_files f where f.request_id=r.id)
  ) order by r.created_at desc)
  from smartgov.survey_requests r
  left join smartgov.accounts ca on ca.id=r.created_by
  left join public.governance_units gu on gu.id=r.unit_id
  where r.organization_id=a.organization_id
    and (a.account_scope='owner' or r.unit_id=a.unit_id or r.created_by=a.id)
 ),'[]'::jsonb));
end $$;

create or replace function smartgov.get_survey_request(p_session_token text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=public,extensions,smartgov,pg_temp as $$
declare a smartgov.accounts%rowtype; r smartgov.survey_requests%rowtype;
begin
 a:=smartgov.authenticate(p_session_token);
 if a.id is null then return jsonb_build_object('ok',false,'reason','unauthenticated'); end if;
 select * into r from smartgov.survey_requests where id=p_request_id and organization_id=a.organization_id;
 if r.id is null then return jsonb_build_object('ok',false,'reason','not_found'); end if;
 if a.account_scope<>'owner' and r.unit_id<>a.unit_id and r.created_by<>a.id then
  return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 return jsonb_build_object('ok',true,'canReview',a.account_scope='owner',
  'request',jsonb_build_object(
   'id',r.id,'title',r.title,'reason',r.reason,'scope',r.scope,'status',r.status,
   'decisionNote',r.decision_note,'createdAt',r.created_at,'updatedAt',r.updated_at,
   'reviewStartedAt',r.review_started_at,'decisionStartedAt',r.decision_started_at,
   'decidedAt',r.decided_at,'surveyId',r.survey_id,
   'createdBy',r.created_by,'createdByName',(select display_name from smartgov.accounts where id=r.created_by),
   'createdByEmail',(select email from smartgov.accounts where id=r.created_by),
   'unitId',r.unit_id,'unitName',(select name from public.governance_units where id=r.unit_id),
   'surveyTitle',(select title from smartgov.surveys where id=r.survey_id),
   'surveyStatus',(select status from smartgov.surveys where id=r.survey_id)),
  'files',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'storagePath',f.storage_path,
   'originalName',f.original_name,'mimeType',f.mime_type,'sizeBytes',f.size_bytes,'createdAt',f.created_at)
   order by f.created_at) from smartgov.survey_request_files f where f.request_id=r.id),'[]'::jsonb));
end $$;

create or replace function smartgov.attach_survey_request_file(p_session_token text,p_request_id uuid,p_storage_path text,p_original_name text,p_mime_type text,p_size_bytes bigint)
returns jsonb language plpgsql security definer set search_path=public,extensions,smartgov,pg_temp as $$
declare a smartgov.accounts%rowtype; r smartgov.survey_requests%rowtype;
begin
 a:=smartgov.authenticate(p_session_token);
 if a.id is null then return jsonb_build_object('ok',false,'reason','unauthenticated'); end if;
 select * into r from smartgov.survey_requests where id=p_request_id and organization_id=a.organization_id;
 if r.id is null then return jsonb_build_object('ok',false,'reason','not_found'); end if;
 if r.created_by<>a.id and a.account_scope<>'owner' then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 if r.status not in ('submitted','denied') then return jsonb_build_object('ok',false,'reason','invalid_request'); end if;
 if coalesce(p_storage_path,'')='' or coalesce(p_original_name,'')='' or coalesce(p_size_bytes,0)<=0 then
  return jsonb_build_object('ok',false,'reason','invalid_request'); end if;
 if p_size_bytes>26214400 then return jsonb_build_object('ok',false,'reason','invalid_request'); end if;
 insert into smartgov.survey_request_files(request_id,storage_path,original_name,mime_type,size_bytes,uploaded_by)
 values(r.id,p_storage_path,p_original_name,coalesce(nullif(p_mime_type,''),'application/octet-stream'),p_size_bytes,a.id)
 on conflict (request_id,storage_path) do update set original_name=excluded.original_name,mime_type=excluded.mime_type,size_bytes=excluded.size_bytes;
 update smartgov.survey_requests set updated_at=now() where id=r.id;
 return jsonb_build_object('ok',true);
end $$;

create or replace function smartgov.delete_survey_request_file(p_session_token text,p_request_id uuid,p_storage_path text)
returns jsonb language plpgsql security definer set search_path=public,extensions,smartgov,pg_temp as $$
declare a smartgov.accounts%rowtype; r smartgov.survey_requests%rowtype;
begin
 a:=smartgov.authenticate(p_session_token);
 if a.id is null then return jsonb_build_object('ok',false,'reason','unauthenticated'); end if;
 select * into r from smartgov.survey_requests where id=p_request_id and organization_id=a.organization_id;
 if r.id is null then return jsonb_build_object('ok',false,'reason','not_found'); end if;
 if r.created_by<>a.id and a.account_scope<>'owner' then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 if r.status not in ('submitted','denied') then return jsonb_build_object('ok',false,'reason','invalid_request'); end if;
 delete from smartgov.survey_request_files where request_id=r.id and storage_path=p_storage_path;
 update smartgov.survey_requests set updated_at=now() where id=r.id;
 return jsonb_build_object('ok',true);
end $$;

create or replace function smartgov.start_survey_request_review(p_session_token text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=public,extensions,smartgov,pg_temp as $$
declare a smartgov.accounts%rowtype; r smartgov.survey_requests%rowtype;
begin
 a:=smartgov.authenticate(p_session_token);
 if a.id is null then return jsonb_build_object('ok',false,'reason','unauthenticated'); end if;
 if a.account_scope<>'owner' then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 select * into r from smartgov.survey_requests where id=p_request_id and organization_id=a.organization_id;
 if r.id is null then return jsonb_build_object('ok',false,'reason','not_found'); end if;
 if r.status<>'submitted' then return jsonb_build_object('ok',false,'reason','invalid_request'); end if;
 update smartgov.survey_requests set status='under_review',review_started_at=now(),updated_at=now() where id=r.id;
 return jsonb_build_object('ok',true,'status','under_review');
end $$;

create or replace function smartgov.start_survey_request_decision(p_session_token text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=public,extensions,smartgov,pg_temp as $$
declare a smartgov.accounts%rowtype; r smartgov.survey_requests%rowtype;
begin
 a:=smartgov.authenticate(p_session_token);
 if a.id is null then return jsonb_build_object('ok',false,'reason','unauthenticated'); end if;
 if a.account_scope<>'owner' then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 select * into r from smartgov.survey_requests where id=p_request_id and organization_id=a.organization_id;
 if r.id is null then return jsonb_build_object('ok',false,'reason','not_found'); end if;
 if r.status<>'under_review' then return jsonb_build_object('ok',false,'reason','invalid_request'); end if;
 update smartgov.survey_requests set status='under_decision',decision_started_at=now(),updated_at=now() where id=r.id;
 return jsonb_build_object('ok',true,'status','under_decision');
end $$;

create or replace function smartgov.decide_survey_request(p_session_token text,p_request_id uuid,p_approve boolean,p_note text)
returns jsonb language plpgsql security definer set search_path=public,extensions,smartgov,pg_temp as $$
declare a smartgov.accounts%rowtype; r smartgov.survey_requests%rowtype; v_note text:=trim(coalesce(p_note,''));
begin
 a:=smartgov.authenticate(p_session_token);
 if a.id is null then return jsonb_build_object('ok',false,'reason','unauthenticated'); end if;
 if a.account_scope<>'owner' then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 select * into r from smartgov.survey_requests where id=p_request_id and organization_id=a.organization_id;
 if r.id is null then return jsonb_build_object('ok',false,'reason','not_found'); end if;
 if r.status<>'under_decision' then return jsonb_build_object('ok',false,'reason','invalid_request'); end if;
 if not coalesce(p_approve,false) and length(v_note)<1 then return jsonb_build_object('ok',false,'reason','note_required'); end if;
 update smartgov.survey_requests set status=case when p_approve then 'approved' else 'denied' end,
  decision_note=v_note,decided_at=now(),decided_by=a.id,updated_at=now() where id=r.id;
 return jsonb_build_object('ok',true,'status',case when p_approve then 'approved' else 'denied' end);
end $$;

create or replace function smartgov.link_survey_request(p_session_token text,p_request_id uuid,p_survey_id uuid)
returns jsonb language plpgsql security definer set search_path=public,extensions,smartgov,pg_temp as $$
declare a smartgov.accounts%rowtype; r smartgov.survey_requests%rowtype;
begin
 a:=smartgov.authenticate(p_session_token);
 if a.id is null then return jsonb_build_object('ok',false,'reason','unauthenticated'); end if;
 select * into r from smartgov.survey_requests where id=p_request_id and organization_id=a.organization_id;
 if r.id is null then return jsonb_build_object('ok',false,'reason','not_found'); end if;
 if r.created_by<>a.id and a.account_scope<>'owner' then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 if r.status<>'approved' then return jsonb_build_object('ok',false,'reason','invalid_request'); end if;
 if not exists(select 1 from smartgov.surveys where id=p_survey_id and organization_id=a.organization_id) then
  return jsonb_build_object('ok',false,'reason','not_found'); end if;
 update smartgov.survey_requests set survey_id=p_survey_id,updated_at=now() where id=r.id;
 return jsonb_build_object('ok',true);
end $$;

create or replace function smartgov.survey_request_broadcast() returns trigger language plpgsql security definer set search_path=public,extensions,smartgov,pg_temp as $$
declare o uuid;
begin
 if tg_table_name='survey_requests' then o:=coalesce(new.organization_id,old.organization_id);
 else select organization_id into o from smartgov.survey_requests where id=coalesce(new.request_id,old.request_id); end if;
 perform public.sgov_broadcast_org_signal(o,'survey');
 return coalesce(new,old);
exception when others then return coalesce(new,old);
end $$;

drop trigger if exists survey_requests_broadcast on smartgov.survey_requests;
create trigger survey_requests_broadcast after insert or update or delete on smartgov.survey_requests
for each row execute function smartgov.survey_request_broadcast();
drop trigger if exists survey_request_files_broadcast on smartgov.survey_request_files;
create trigger survey_request_files_broadcast after insert or update or delete on smartgov.survey_request_files
for each row execute function smartgov.survey_request_broadcast();

create or replace function public.create_survey_request(p_session_token text,p_title text,p_reason text,p_scope text)
returns jsonb language sql security definer set search_path=public,extensions,smartgov,pg_temp as $$
 select smartgov.create_survey_request(p_session_token,p_title,p_reason,p_scope); $$;

create or replace function public.update_survey_request(p_session_token text,p_request_id uuid,p_title text,p_reason text,p_scope text)
returns jsonb language sql security definer set search_path=public,extensions,smartgov,pg_temp as $$
 select smartgov.update_survey_request(p_session_token,p_request_id,p_title,p_reason,p_scope); $$;

create or replace function public.list_survey_requests(p_session_token text)
returns jsonb language sql security definer set search_path=public,extensions,smartgov,pg_temp as $$
 select smartgov.list_survey_requests(p_session_token); $$;

create or replace function public.get_survey_request(p_session_token text,p_request_id uuid)
returns jsonb language sql security definer set search_path=public,extensions,smartgov,pg_temp as $$
 select smartgov.get_survey_request(p_session_token,p_request_id); $$;

create or replace function public.attach_survey_request_file(p_session_token text,p_request_id uuid,p_storage_path text,p_original_name text,p_mime_type text,p_size_bytes bigint)
returns jsonb language sql security definer set search_path=public,extensions,smartgov,pg_temp as $$
 select smartgov.attach_survey_request_file(p_session_token,p_request_id,p_storage_path,p_original_name,p_mime_type,p_size_bytes); $$;

create or replace function public.delete_survey_request_file(p_session_token text,p_request_id uuid,p_storage_path text)
returns jsonb language sql security definer set search_path=public,extensions,smartgov,pg_temp as $$
 select smartgov.delete_survey_request_file(p_session_token,p_request_id,p_storage_path); $$;

create or replace function public.start_survey_request_review(p_session_token text,p_request_id uuid)
returns jsonb language sql security definer set search_path=public,extensions,smartgov,pg_temp as $$
 select smartgov.start_survey_request_review(p_session_token,p_request_id); $$;

create or replace function public.start_survey_request_decision(p_session_token text,p_request_id uuid)
returns jsonb language sql security definer set search_path=public,extensions,smartgov,pg_temp as $$
 select smartgov.start_survey_request_decision(p_session_token,p_request_id); $$;

create or replace function public.decide_survey_request(p_session_token text,p_request_id uuid,p_approve boolean,p_note text)
returns jsonb language sql security definer set search_path=public,extensions,smartgov,pg_temp as $$
 select smartgov.decide_survey_request(p_session_token,p_request_id,p_approve,p_note); $$;

create or replace function public.link_survey_request(p_session_token text,p_request_id uuid,p_survey_id uuid)
returns jsonb language sql security definer set search_path=public,extensions,smartgov,pg_temp as $$
 select smartgov.link_survey_request(p_session_token,p_request_id,p_survey_id); $$;
