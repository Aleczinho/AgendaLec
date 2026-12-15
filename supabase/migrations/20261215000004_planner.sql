create function public.agenda_enabled(feature text) returns boolean language sql stable security definer set search_path='' as $$
  select public.agenda_active() and (feature in ('tasks','categories') or exists(
    select from agenda_private.switches where name=feature and enabled))
$$;
revoke execute on function public.agenda_enabled(text) from public,anon;
grant execute on function public.agenda_enabled(text) to authenticated;

create table public.planner_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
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
  user_id uuid not null default auth.uid(), habit_id uuid not null, day date not null,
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
revoke all on public.planner_items,public.habit_entries from public,anon,authenticated;
grant select,insert,update,delete on public.planner_items to authenticated;
grant select,insert,delete on public.habit_entries to authenticated;
create policy own_items on public.planner_items to authenticated
 using(user_id=(select auth.uid()) and public.agenda_enabled(kind))
 with check(user_id=(select auth.uid()) and public.agenda_enabled(kind));
create policy own_entries on public.habit_entries to authenticated
 using(user_id=(select auth.uid()) and (select public.agenda_enabled('habits')))
 with check(user_id=(select auth.uid()) and (select public.agenda_enabled('habits'))
   and exists(select from public.planner_items i where i.id=habit_id and i.kind='habits'
   and i.starts<=day and (i.weekly is not null or extract(dow from day)=any(i.weekdays))));
notify pgrst,'reload schema';
