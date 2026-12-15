alter table agenda_private.accounts add column revoked_before timestamptz;

create or replace function public.agenda_active() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from agenda_private.accounts a where a.id=auth.uid() and not a.suspended
    and (a.revoked_before is null or exists(
      select 1 from auth.sessions s where s.id=(auth.jwt()->>'session_id')::uuid
        and s.user_id=a.id and s.created_at>a.revoked_before)))
$$;

create or replace function public.agenda_access() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('role',case when public.agenda_active() then role else 'USER' end,
    'suspended',suspended,'revoked',not suspended and not public.agenda_active(),
    'manage_roles',public.agenda_active() and manage_roles,'manage_settings',public.agenda_active() and manage_settings,
    'flags',(select jsonb_object_agg(name,enabled) from agenda_private.switches))
  from agenda_private.accounts where id=auth.uid()
$$;

create or replace function agenda_private.require_admin(capability text default '') returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.agenda_active() or not exists(select 1 from agenda_private.accounts where id=auth.uid() and role='ADMIN'
    and case capability when 'roles' then manage_roles when 'settings' then manage_settings else capability='' end) then
    raise insufficient_privilege using message='Acesso negado';
  end if;
end $$;

create function public.agenda_revoke(target_id uuid, justification text) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform agenda_private.require_admin('roles');
  if target_id=auth.uid() then raise insufficient_privilege; end if;
  update agenda_private.accounts set revoked_before=clock_timestamp() where id=target_id;
  if not found then raise exception 'Conta não encontrada'; end if;
  insert into agenda_private.audit(actor,action,target,reason)
    values(auth.uid(),'revoke',target_id,trim(justification));
end $$;
revoke execute on function public.agenda_revoke(uuid,text) from public,anon;
grant execute on function public.agenda_revoke(uuid,text) to authenticated;

create or replace function public.agenda_console(section text, query_text text default '', page_no integer default 0, filter_by text default '')
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  perform agenda_private.require_admin();
  if page_no is null or page_no not between 0 and 100000 or length(query_text)>120 then raise exception 'Filtro inválido'; end if;
  case section
  when 'users','users_name','users_oldest' then
    select jsonb_agg(r) into result from (
      select a.id,a.role,a.suspended,a.manage_roles,a.manage_settings,u.email,u.created_at,u.last_sign_in_at,p.display_name
      from agenda_private.accounts a join auth.users u using(id) left join public.profiles p using(id)
      where (filter_by='' or filter_by=a.role or filter_by=case when a.suspended then 'suspended' else 'active' end)
        and strpos(lower(concat_ws(' ',u.email,p.display_name,a.id)),lower(query_text))>0
      order by case when section='users_name' then lower(coalesce(nullif(p.display_name,''),u.email)) end,
        case when section='users_oldest' then u.created_at end, u.created_at desc,a.id limit 20 offset page_no*20
    ) r;
  when 'audit' then
    select jsonb_agg(r) into result from (
      select * from agenda_private.audit where strpos(lower(concat_ws(' ',actor,action,target)),lower(query_text))>0
      order by id desc limit 20 offset page_no*20
    ) r;
  when 'metrics' then
    select jsonb_build_object('total',count(*),'enabled',count(*) filter(where not suspended),
      'new',count(*) filter(where created_at>=now()-interval '7 days'),
      'logins',count(*) filter(where last_sign_in_at>=now()-interval '7 days'),
      'admins',count(*) filter(where a.role='ADMIN' and not suspended),
      'feedback',(select count(*) from public.requests where status<>'Encerrado'),
      'checked',now()) into result from agenda_private.accounts a join auth.users using(id);
  when 'flags' then select jsonb_agg(s order by name) into result from agenda_private.switches s;
  else raise exception 'Seção inválida';
  end case;
  return coalesce(result,'[]'::jsonb);
end $$;


notify pgrst,'reload schema';
