-- Roles never come from public profiles or registration metadata.
create schema if not exists agenda_private;
revoke all on schema agenda_private from public, anon, authenticated;

create table agenda_private.accounts (
  id uuid primary key references auth.users on delete cascade,
  role text not null default 'USER' check (role in ('USER','ADMIN')),
  suspended boolean not null default false,
  manage_roles boolean not null default false,
  manage_settings boolean not null default false,
  check (role='ADMIN' or not (manage_roles or manage_settings))
);
create table agenda_private.audit (
  id bigint generated always as identity primary key,
  actor uuid, action text not null, target text not null,
  reason text not null check (length(reason) between 3 and 240 and reason !~ '[[:cntrl:]]'),
  created_at timestamptz not null default now()
);
create index audit_by_target on agenda_private.audit(target,id desc);
create table agenda_private.switches (
  name text primary key, enabled boolean not null default true,
  changed_at timestamptz not null default now()
);
insert into agenda_private.switches(name) values
 ('registration'),('habits'),('goals'),('focus'),('notes'),('reports'),('search');

create function agenda_private.enroll() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if not (select enabled from agenda_private.switches where name='registration') then
    raise exception 'Registration closed';
  end if;
  insert into agenda_private.accounts(id) values(new.id);
  return new;
end $$;
create trigger agenda_enroll after insert on auth.users for each row execute function agenda_private.enroll();
insert into agenda_private.accounts(id) select id from auth.users on conflict do nothing;

create function public.agenda_active() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from agenda_private.accounts where id=auth.uid() and not suspended)
$$;
create function public.agenda_access() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('role',role,'suspended',suspended,
    'manage_roles',manage_roles,'manage_settings',manage_settings,
    'flags',(select jsonb_object_agg(name,enabled) from agenda_private.switches))
  from agenda_private.accounts where id=auth.uid()
$$;
revoke execute on function public.agenda_active(),public.agenda_access() from public,anon;
grant execute on function public.agenda_active(),public.agenda_access() to authenticated;

do $$
declare t text;
begin
  foreach t in array array['profiles','events','holiday_dates','calendars','routine_rules','routine_exceptions'] loop
    execute format('create policy active_only on public.%I as restrictive to authenticated using ((select public.agenda_active())) with check ((select public.agenda_active()))',t);
    execute format('revoke truncate, references, trigger on public.%I from authenticated',t);
  end loop;
end $$;
create policy own_calendar on public.events as restrictive to authenticated
  using (true) with check (calendar_id is null or exists(select 1 from public.calendars c where c.id=calendar_id and c.user_id=auth.uid()));
create policy own_calendar on public.routine_rules as restrictive to authenticated
  using (true) with check (calendar_id is null or exists(select 1 from public.calendars c where c.id=calendar_id and c.user_id=auth.uid()));

create function agenda_private.require_admin(capability text default '') returns void
language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from agenda_private.accounts where id=auth.uid() and not suspended and role='ADMIN'
    and case capability when 'roles' then manage_roles when 'settings' then manage_settings else capability='' end) then
    raise insufficient_privilege using message='Acesso negado';
  end if;
end $$;

-- Only the database operator may run this once with an explicitly chosen UUID.
create function agenda_private.bootstrap(account_id uuid) returns void
language plpgsql set search_path='' as $$
begin
  lock table agenda_private.accounts in share row exclusive mode;
  if exists(select 1 from agenda_private.accounts where manage_roles and not suspended) then
    raise exception 'Administrador já configurado';
  end if;
  update agenda_private.accounts set role='ADMIN',manage_roles=true,manage_settings=true
    where id=account_id and not suspended and exists(select 1 from auth.users where id=account_id and email_confirmed_at is not null);
  if not found then raise exception 'Conta indisponível'; end if;
  insert into agenda_private.audit(action,target,reason) values('bootstrap',account_id,'Provisionamento inicial pelo operador');
end $$;

create function public.agenda_manage(target_id uuid, operation text, justification text) returns void
language plpgsql security definer set search_path='' as $$
declare subject agenda_private.accounts;
begin
  perform agenda_private.require_admin();
  lock table agenda_private.accounts in share row exclusive mode;
  select * into strict subject from agenda_private.accounts where id=target_id;
  if target_id=auth.uid() then raise insufficient_privilege using message='Alteração da própria conta bloqueada'; end if;
  if subject.role='ADMIN' or operation not in ('suspend','restore') then
    perform agenda_private.require_admin('roles');
  end if;
  if operation in ('allow_settings','deny_settings') or (subject.manage_settings and operation in ('demote','suspend','restore')) then
    perform agenda_private.require_admin('settings');
  end if;
  case operation
    when 'suspend','restore' then update agenda_private.accounts set suspended=operation='suspend' where id=target_id;
    when 'promote' then update agenda_private.accounts set role='ADMIN' where id=target_id;
    when 'demote' then update agenda_private.accounts set role='USER',manage_roles=false,manage_settings=false where id=target_id;
    when 'allow_roles','deny_roles' then update agenda_private.accounts set manage_roles=operation='allow_roles' where id=target_id;
    when 'allow_settings','deny_settings' then update agenda_private.accounts set manage_settings=operation='allow_settings' where id=target_id;
    else raise exception 'Operação inválida';
  end case;
  if not exists(select 1 from agenda_private.accounts where not suspended and manage_roles)
    or not exists(select 1 from agenda_private.accounts where not suspended and manage_settings)
    then raise exception 'Último gestor protegido'; end if;
  insert into agenda_private.audit(actor,action,target,reason) values(auth.uid(),operation,target_id,trim(justification));
end $$;
revoke execute on function public.agenda_manage(uuid,text,text) from public,anon;
grant execute on function public.agenda_manage(uuid,text,text) to authenticated;
revoke all on all functions in schema agenda_private from public,anon,authenticated;
