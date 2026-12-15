alter table public.planner_items add column running_since timestamptz;
create unique index single_timer on public.planner_items(user_id) where kind='focus' and status='doing';
create function public.agenda_search(term text) returns table(label text, path text)
language sql stable security invoker set search_path='' as $$
 select * from (
   select i.title,'/'||kind||'?edit='||id from public.planner_items i
    where kind not in ('focus','categories') and strpos(lower(title||' '||body),lower(term))>0
   union all
   select title,'/calendar?date='||to_char(start_at at time zone coalesce(
     (select timezone from public.profiles where id=auth.uid() and timezone in (select name from pg_timezone_names)),
     'America/Sao_Paulo'),'YYYY-MM-DD') from public.events where strpos(lower(title),lower(term))>0
   union all
   select title,'/routine#routine-rules' from public.routine_rules where strpos(lower(title),lower(term))>0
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
 'done',(select count(*) from public.planner_items where kind='tasks' and completed_at>=lo and completed_at<hi),
 'pending',(select count(*) from public.planner_items where kind='tasks' and status in ('doing','pending') and due>=from_day and due<until_day),
 'habits',(select count(*) from public.habit_entries where day>=from_day and day<until_day),
 'focus',(select coalesce(sum(progress),0) from public.planner_items where kind='focus' and status='done' and unit='focus' and completed_at>=lo and completed_at<hi),
 'goals',(select count(*) from public.planner_items where kind='goals' and completed_at>=lo and completed_at<hi),
 'events',(select jsonb_object_agg(category,total) from (select coalesce(category,'Outros') category,count(*) total from public.events
   where start_at>=lo and start_at<hi and status<>'cancelled' group by 1) grouped));
end $$;

create table public.account_options(
 user_id uuid primary key default auth.uid() references auth.users on delete cascade,
 reminders boolean not null default true,
 seen text[] not null default '{}',
 check(cardinality(seen)<=5000)
);
alter table public.account_options enable row level security;
revoke all on public.account_options from public,anon,authenticated;
grant select,insert,update on public.account_options to authenticated;
create policy options_owner on public.account_options to authenticated using(user_id=auth.uid() and public.agenda_active()) with check(user_id=auth.uid() and public.agenda_active());
revoke execute on function public.agenda_report(date,date,text), public.agenda_search(text) from public,anon;
grant execute on function public.agenda_report(date,date,text), public.agenda_search(text) to authenticated;
notify pgrst,'reload schema';
