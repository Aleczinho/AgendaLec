begin;
-- Roles never come from public profiles or registration metadata.
create schema if not exists agenda_private;
revoke all on schema agenda_private from public;

create table agenda_private.accounts (
  id uuid primary key references public.users on delete cascade,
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
language plpgsql security invoker set search_path='' as $$
begin
  if not (select enabled from agenda_private.switches where name='registration') then
    raise exception 'Registration closed';
  end if;
  insert into agenda_private.accounts(id) values(new.id);
  return new;
end $$;
create trigger agenda_enroll after insert on public.users for each row execute function agenda_private.enroll();
insert into agenda_private.accounts(id) select id from public.users on conflict do nothing;

create function agenda_private.actor() returns uuid language sql stable as $$
  select nullif(current_setting('agenda.user_id', true),'')::uuid
$$;
alter table public.users add column last_sign_in_at timestamptz;
create function agenda_private.track_login() returns trigger language plpgsql set search_path='' as $$
begin
  update public.users set last_sign_in_at=new.created_at where id=new.user_id;
  return new;
end $$;
create trigger track_login after insert on public.sessions for each row execute function agenda_private.track_login();

alter table agenda_private.accounts add column revoked_before timestamptz;

create or replace function public.agenda_active() returns boolean
language sql stable security invoker set search_path='' as $$
  select exists(select 1 from agenda_private.accounts a where a.id=agenda_private.actor() and not a.suspended
    and (a.revoked_before is null or exists(
      select 1 from public.sessions s where s.id=nullif(current_setting('agenda.session_id',true),'')::uuid
        and s.user_id=a.id and s.created_at>a.revoked_before)))
$$;

create or replace function public.agenda_access() returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('role',case when public.agenda_active() then role else 'USER' end,
    'suspended',suspended,'revoked',not suspended and not public.agenda_active(),
    'manage_roles',public.agenda_active() and manage_roles,'manage_settings',public.agenda_active() and manage_settings,
    'flags',(select jsonb_object_agg(name,enabled) from agenda_private.switches))
  from agenda_private.accounts where id=agenda_private.actor()
$$;

create or replace function agenda_private.require_admin(capability text default '') returns void
language plpgsql security invoker set search_path='' as $$
begin
  if not public.agenda_active() or not exists(select 1 from agenda_private.accounts where id=agenda_private.actor() and role='ADMIN'
    and case capability when 'roles' then manage_roles when 'settings' then manage_settings else capability='' end) then
    raise insufficient_privilege using message='Acesso negado';
  end if;
end $$;

create function public.agenda_revoke(target_id uuid, justification text) returns void
language plpgsql security invoker set search_path='' as $$
begin
  perform agenda_private.require_admin('roles');
  if target_id=agenda_private.actor() then raise insufficient_privilege; end if;
  update agenda_private.accounts set revoked_before=clock_timestamp() where id=target_id;
  if not found then raise exception 'Conta não encontrada'; end if;
  insert into agenda_private.audit(actor,action,target,reason)
    values(agenda_private.actor(),'revoke',target_id,trim(justification));
end $$;
revoke execute on function public.agenda_revoke(uuid,text) from public;

-- Only the database operator may run this once with an explicitly chosen UUID.
create function agenda_private.bootstrap(account_id uuid) returns void
language plpgsql set search_path='' as $$
begin
  lock table agenda_private.accounts in share row exclusive mode;
  if exists(select 1 from agenda_private.accounts where manage_roles and not suspended) then
    raise exception 'Administrador já configurado';
  end if;
  update agenda_private.accounts set role='ADMIN',manage_roles=true,manage_settings=true
    where id=account_id and not suspended and exists(select 1 from public.users where id=account_id and email_verified);
  if not found then raise exception 'Conta indisponível'; end if;
  insert into agenda_private.audit(action,target,reason) values('bootstrap',account_id,'Provisionamento inicial pelo operador');
end $$;

create function public.agenda_manage(target_id uuid, operation text, justification text) returns void
language plpgsql security invoker set search_path='' as $$
declare subject agenda_private.accounts;
begin
  perform agenda_private.require_admin();
  lock table agenda_private.accounts in share row exclusive mode;
  select * into strict subject from agenda_private.accounts where id=target_id;
  if target_id=agenda_private.actor() then raise insufficient_privilege using message='Alteração da própria conta bloqueada'; end if;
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
  insert into agenda_private.audit(actor,action,target,reason) values(agenda_private.actor(),operation,target_id,trim(justification));
end $$;
revoke execute on function public.agenda_manage(uuid,text,text) from public;

revoke all on all functions in schema agenda_private from public;
create function public.agenda_switch(feature text, turn_on boolean, justification text)
returns void language plpgsql security invoker set search_path='' as $$
begin
  perform agenda_private.require_admin('settings');
  update agenda_private.switches set enabled=turn_on, changed_at=now() where name=feature;
  if not found then raise exception 'Funcionalidade desconhecida'; end if;
  insert into agenda_private.audit(actor,action,target,reason)
    values(agenda_private.actor(),case when turn_on then 'enable' else 'disable' end,feature,trim(justification));
end $$;
revoke execute on function public.agenda_switch(text,boolean,text) from public;

create function public.agenda_enabled(feature text) returns boolean language sql stable security invoker set search_path='' as $$
  select public.agenda_active() and (feature in ('tasks','categories') or exists(
    select from agenda_private.switches where name=feature and enabled))
$$;
revoke execute on function public.agenda_enabled(text) from public;

create table public.planner_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default agenda_private.actor() references public.users on delete cascade,
  kind text not null check(kind in ('tasks','categories','habits','goals','notes','focus')),
  title text not null check(length(trim(title)) between 1 and 160),
  body text not null default '' check(length(body)<=20000),
  category_id uuid, linked_id uuid,
  color text not null default '#80593f' check(color ~ '^#[a-fA-F0-9]{6}$'),
  status text not null default 'pending' check(status in ('pending','doing','done','archived')),
  priority smallint not null default 1 check(priority between 0 and 3),
  starts date not null default current_date, due date, at_time time,
  weekdays smallint[] not null default '{0,1,2,3,4,5,6}' check(cardinality(weekdays) between 1 and 7 and weekdays <@ array[0,1,2,3,4,5,6]::smallint[]),
  weekly smallint check(weekly between 1 and 7),
  target numeric not null default 1 check(target between 0.01 and 1000000000),
  progress numeric not null default 0 check(progress between 0 and 1000000000),
  unit text not null default '' check(length(unit)<=40), pinned boolean not null default false,
  checklist jsonb not null default '[]' check(jsonb_typeof(checklist)='array' and jsonb_array_length(checklist)<=100 and length(checklist::text)<=20000),
  created_at timestamptz not null default now(), completed_at timestamptz,
  unique(user_id,id),
  foreign key (user_id,category_id) references public.planner_items(user_id,id) on delete set null (category_id),
  foreign key (user_id,linked_id) references public.planner_items(user_id,id) on delete set null (linked_id)
);
create index planner_due on public.planner_items(user_id,kind,due);
create table public.habit_entries (
  user_id uuid not null default agenda_private.actor(), habit_id uuid not null, day date not null,
  primary key(user_id,habit_id,day),
  foreign key(user_id,habit_id) references public.planner_items(user_id,id) on delete cascade
);
create function agenda_private.check_item() returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='UPDATE' and (old.kind<>new.kind or old.id<>new.id or old.user_id<>new.user_id) then
    raise exception 'Identidade imutável';
  end if;
  if new.category_id is not null and not exists(select from public.planner_items where id=new.category_id and kind='categories' and user_id=new.user_id) then
    raise exception 'Categoria inválida';
  end if;
  if exists(select from jsonb_array_elements(new.checklist) e where jsonb_typeof(e->'text') is distinct from 'string'
      or jsonb_typeof(e->'done') is distinct from 'boolean' or length(e->>'text')>240) then raise exception 'Lista inválida'; end if;
  if new.status='done' then
    new.completed_at:=case when tg_op='UPDATE' and old.status='done' then old.completed_at else now() end;
  else new.completed_at:=null; end if;
  return new;
end $$;
create trigger validate_item before insert or update on public.planner_items for each row execute function agenda_private.check_item();
alter table public.planner_items enable row level security;
alter table public.habit_entries enable row level security;

create policy own_items on public.planner_items
 using(user_id=(select agenda_private.actor()) and public.agenda_enabled(kind))
 with check(user_id=(select agenda_private.actor()) and public.agenda_enabled(kind));
create policy own_entries on public.habit_entries
 using(user_id=(select agenda_private.actor()) and (select public.agenda_enabled('habits')))
 with check(user_id=(select agenda_private.actor()) and (select public.agenda_enabled('habits'))
   and exists(select from public.planner_items i where i.id=habit_id and i.user_id=agenda_private.actor() and i.kind='habits'
   and i.starts<=day and (i.weekly is not null or extract(dow from day)=any(i.weekdays))));

alter table public.planner_items add column running_since timestamptz;
create unique index single_timer on public.planner_items(user_id) where kind='focus' and status='doing';
create function public.agenda_search(term text) returns table(label text, path text)
language sql stable security invoker set search_path='' as $$
 select * from (
   select i.title,'/'||kind||'?edit='||id from public.planner_items i
    where i.user_id=agenda_private.actor() and public.agenda_enabled(kind) and kind not in ('focus','categories') and strpos(lower(title||' '||body),lower(term))>0
   union all
   select title,'/calendar?date='||to_char(start_at at time zone coalesce(
     (select timezone from public.profiles where id=agenda_private.actor() and timezone in (select name from pg_timezone_names)),
     'America/Sao_Paulo'),'YYYY-MM-DD') from public.events where user_id=agenda_private.actor() and strpos(lower(title),lower(term))>0
   union all
   select title,'/routine#routine-rules' from public.routine_rules where user_id=agenda_private.actor() and strpos(lower(title),lower(term))>0
 ) matches where public.agenda_enabled('search') and length(term) between 1 and 100 limit 50
$$;

create function public.agenda_report(from_day date, until_day date, tz text) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare lo timestamptz:=from_day::timestamp at time zone tz;
  hi timestamptz:=until_day::timestamp at time zone tz;
begin
 if not public.agenda_enabled('reports') then raise insufficient_privilege; end if;
 if until_day-from_day not between 1 and 366 then raise exception 'Período inválido'; end if;
 return jsonb_build_object(
 'done',(select count(*) from public.planner_items where user_id=agenda_private.actor() and public.agenda_enabled(kind) and kind='tasks' and completed_at>=lo and completed_at<hi),
 'pending',(select count(*) from public.planner_items where user_id=agenda_private.actor() and public.agenda_enabled(kind) and kind='tasks' and status in ('doing','pending') and due>=from_day and due<until_day),
 'habits',(select count(*) from public.habit_entries where user_id=agenda_private.actor() and public.agenda_enabled('habits') and day>=from_day and day<until_day),
 'focus',(select coalesce(sum(progress),0) from public.planner_items where user_id=agenda_private.actor() and public.agenda_enabled(kind) and kind='focus' and status='done' and unit='focus' and completed_at>=lo and completed_at<hi),
 'goals',(select count(*) from public.planner_items where user_id=agenda_private.actor() and public.agenda_enabled(kind) and kind='goals' and completed_at>=lo and completed_at<hi),
 'events',(select jsonb_object_agg(category,total) from (select coalesce(category,'Outros') category,count(*) total from public.events
   where user_id=agenda_private.actor() and start_at>=lo and start_at<hi and status<>'cancelled' group by 1) grouped));
end $$;

create table public.account_options(
 user_id uuid primary key default agenda_private.actor() references public.users on delete cascade,
 reminders boolean not null default true,
 seen text[] not null default '{}',
 check(cardinality(seen)<=5000)
);
alter table public.account_options enable row level security;

create policy options_owner on public.account_options using(user_id=agenda_private.actor() and public.agenda_active()) with check(user_id=agenda_private.actor() and public.agenda_active());
revoke execute on function public.agenda_report(date,date,text), public.agenda_search(text) from public;

create table public.bulletins(
 id uuid primary key default gen_random_uuid(),
 title text not null check(length(trim(title)) between 1 and 120),
 body text not null check(length(trim(body)) between 1 and 3000),
 category text not null check(category in ('Novidade','Manutenção','Segurança','Aviso')),
 published_at timestamptz not null default now(), expires_at timestamptz,
 archived boolean not null default false,
 check(expires_at is null or expires_at>published_at)
);
create table public.requests(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.users on delete cascade,
 category text not null check(category in ('Sugestão','Problema','Exclusão da conta')),
 body text not null check(length(trim(body)) between 3 and 2000),
 created_at timestamptz not null default now(),
 status text not null default 'Recebido' check(status in ('Recebido','Em análise','Encerrado'))
);
create index requests_owner on public.requests(user_id,created_at desc);
create index bulletins_dates on public.bulletins(published_at desc);

create function public.agenda_feedback(topic text, message text) returns void
language plpgsql security invoker set search_path='' as $$
begin
 if not public.agenda_active() then raise insufficient_privilege; end if;
 perform 1 from agenda_private.accounts where id=agenda_private.actor() for update;
 if (select count(*) from public.requests where user_id=agenda_private.actor() and created_at>now()-interval '1 hour')>=5 then
   raise exception 'Limite por hora atingido';
 end if;
 insert into public.requests(user_id,category,body) values(agenda_private.actor(),topic,message);
end $$;

create function public.agenda_messages(section text, page_no integer default 0) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare result jsonb;
begin
 perform agenda_private.require_admin();
 if page_no is null or page_no not between 0 and 100000 then raise exception 'Página inválida'; end if;
 if section='feedback' then
   select jsonb_agg(r) into result from (select * from public.requests order by created_at desc,id limit 20 offset page_no*20) r;
 elsif section='announcements' then
   select jsonb_agg(r) into result from (select * from public.bulletins order by published_at desc,id limit 20 offset page_no*20) r;
 else raise exception 'Seção inválida'; end if;
 return coalesce(result,'[]');
end $$;

create function public.agenda_moderate(operation text, resource uuid default null, heading text default null,
 message text default null, topic text default null, expiration timestamptz default null) returns void
language plpgsql security invoker set search_path='' as $$
begin
 perform agenda_private.require_admin();
 case operation
 when 'publish' then
   insert into public.bulletins(title,body,category,expires_at) values(heading,message,topic,expiration) returning id into resource;
 when 'archive' then
   update public.bulletins set archived=true where id=resource and not archived;
 when 'Em análise','Encerrado' then
   update public.requests set status=operation where id=resource;
 else raise exception 'Operação inválida';
 end case;
 if not found then raise exception 'Recurso indisponível'; end if;
 insert into agenda_private.audit(actor,action,target,reason) values(agenda_private.actor(),operation,resource,'Gestão de mensagens');
end $$;
revoke execute on function public.agenda_feedback(text,text),public.agenda_messages(text,integer),public.agenda_moderate(text,uuid,text,text,text,timestamptz) from public;

create or replace function public.agenda_console(section text, query_text text default '', page_no integer default 0, filter_by text default '')
returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
  perform agenda_private.require_admin();
  if page_no is null or page_no not between 0 and 100000 or length(query_text)>120 then raise exception 'Filtro inválido'; end if;
  case section
  when 'users','users_name','users_oldest' then
    select jsonb_agg(r) into result from (
      select a.id,a.role,a.suspended,a.manage_roles,a.manage_settings,u.email,u.created_at,u.last_sign_in_at,p.display_name
      from agenda_private.accounts a join public.users u using(id) left join public.profiles p using(id)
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
      'checked',now()) into result from agenda_private.accounts a join public.users using(id);
  when 'flags' then select jsonb_agg(s order by name) into result from agenda_private.switches s;
  else raise exception 'Seção inválida';
  end case;
  return coalesce(result,'[]'::jsonb);
end $$;

-- Propriedade também nas referências feitas pelo calendário.
create function agenda_private.check_calendar() returns trigger language plpgsql set search_path='' as $$
begin
  if new.calendar_id is not null and not exists(select from public.calendars where id=new.calendar_id and user_id=new.user_id)
    then raise insufficient_privilege; end if;
  return new;
end $$;
create trigger event_calendar before insert or update on public.events for each row execute function agenda_private.check_calendar();
create trigger rule_calendar before insert or update on public.routine_rules for each row execute function agenda_private.check_calendar();

create function agenda_private.check_exception() returns trigger language plpgsql set search_path='' as $$
begin
  if not exists(select from public.routine_rules where id=new.routine_rule_id and user_id=new.user_id)
    then raise insufficient_privilege; end if;
  return new;
end $$;
create trigger rule_owner before insert or update on public.routine_exceptions for each row execute function agenda_private.check_exception();

alter table public.planner_items force row level security;
alter table public.habit_entries force row level security;
alter table public.account_options force row level security;
revoke all on all functions in schema agenda_private from public;
revoke execute on function public.agenda_console(text,text,integer,text), public.agenda_active(), public.agenda_access() from public;
commit;
