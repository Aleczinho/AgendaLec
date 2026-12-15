begin;
insert into auth.users(id) values ('10000000-0000-0000-0000-000000000001'),('10000000-0000-0000-0000-000000000002');
update agenda_private.accounts set role='ADMIN',manage_roles=true,manage_settings=true where id='10000000-0000-0000-0000-000000000002';
set local role authenticated;
set local request.jwt.claim.sub = '10000000-0000-0000-0000-000000000001';
insert into public.planner_items(kind,title) values ('tasks','Teste'),('notes','Privada');
do $$ begin
 begin insert into public.planner_items(kind,title,user_id) values ('notes','Teste','10000000-0000-0000-0000-000000000002');
 raise exception 'owner mismatch'; exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claim.sub = '10000000-0000-0000-0000-000000000002';
do $$ begin
 if exists(select from public.planner_items) then raise exception 'admin read'; end if;
 update public.planner_items set title='Teste';
 if found then raise exception 'admin update'; end if;
 perform public.agenda_switch('notes',false,'Teste');
end $$;
set local request.jwt.claim.sub = '10000000-0000-0000-0000-000000000001';
do $$ begin
 if exists(select from public.planner_items where kind='notes') then raise exception 'flag bypass'; end if;
 if not exists(select from public.planner_items where kind='tasks') then raise exception 'task'; end if;
end $$;
rollback;
