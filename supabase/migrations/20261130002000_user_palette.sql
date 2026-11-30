-- Per-account dashboard palette. Stored by name, never as raw CSS.

create table if not exists smartgov.user_palettes (
  account_id uuid primary key references smartgov.accounts (id) on delete cascade,
  organization_id uuid,
  palette text not null default 'navy' check (palette in ('navy', 'slate', 'forest', 'plum')),
  updated_at timestamptz not null default now()
);

create or replace function smartgov.get_my_palette(p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_palette text := 'navy';
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;
  select palette into v_palette from smartgov.user_palettes where account_id = v_account.id;
  return jsonb_build_object('ok', true, 'palette', coalesce(v_palette, 'navy'));
end;
$$;

create or replace function smartgov.save_my_palette(p_session_token text, p_palette text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, smartgov, pg_temp
as $$
declare
  v_account smartgov.accounts%rowtype;
  v_palette text := btrim(coalesce(p_palette, ''));
begin
  v_account := smartgov.authenticate(p_session_token);
  if v_account.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthenticated');
  end if;
  if v_palette not in ('navy', 'slate', 'forest', 'plum') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_request');
  end if;
  insert into smartgov.user_palettes (account_id, organization_id, palette)
  values (v_account.id, v_account.organization_id, v_palette)
  on conflict (account_id) do update
    set palette = excluded.palette, updated_at = now();
  return jsonb_build_object('ok', true, 'palette', v_palette);
end;
$$;

create or replace function public.get_my_palette(p_session_token text)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.get_my_palette($1); $$;

create or replace function public.save_my_palette(p_session_token text, p_palette text)
returns jsonb language sql security definer
set search_path = public, extensions, smartgov, pg_temp
as $$ select smartgov.save_my_palette($1, $2); $$;

revoke all on function public.get_my_palette(text) from public;
revoke all on function public.save_my_palette(text, text) from public;
grant execute on function public.get_my_palette(text) to anon, authenticated, service_role;
grant execute on function public.save_my_palette(text, text) to anon, authenticated, service_role;
