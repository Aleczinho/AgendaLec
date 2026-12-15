begin;
-- All fixtures and administrative actions are reverted at the end.
insert into auth.users(id,raw_user_meta_data) values
('10000000-0000-0000-0000-000000000001','{"role":"ADMIN"}'),
('10000000-0000-0000-0000-000000000002','{}'),
('10000000-0000-0000-0000-000000000003','{}');
update agenda_private.accounts set role='ADMIN',manage_roles=true,manage_settings=true where id='10000000-0000-0000-0000-000000000002';
update agenda_private.accounts set role='ADMIN' where id='10000000-0000-0000-0000-000000000003';
set local role authenticated;
set local request.jwt.claim.sub = '10000000-0000-0000-0000-000000000001';
do $$
begin
 if public.agenda_access()->>'role' is distinct from 'USER' then raise exception 'signup'; end if;
 begin perform public.agenda_console('users'); raise exception 'user admin'; exception when insufficient_privilege then null; end;
 begin perform public.agenda_manage(auth.uid(),'promote','teste'); raise exception 'self'; exception when insufficient_privilege then null; end;
 begin update agenda_private.accounts set role='ADMIN' where id=auth.uid(); raise exception 'write'; exception when insufficient_privilege then null; end;
end $$;
insert into public.profiles(id) values(auth.uid());
set local request.jwt.claim.sub = '10000000-0000-0000-0000-000000000003';
do $$
begin
 begin perform public.agenda_manage('10000000-0000-0000-0000-000000000001','promote','teste'); raise exception 'roles'; exception when insufficient_privilege then null; end;
 begin perform public.agenda_switch('notes',false,'teste'); raise exception 'settings'; exception when insufficient_privilege then null; end;
 if exists(select from public.profiles) then raise exception 'profile isolation'; end if;
end $$;
set local request.jwt.claim.sub = '10000000-0000-0000-0000-000000000002';
do $$
begin
 perform public.agenda_console('users');
 perform public.agenda_console('metrics');
 perform public.agenda_console('audit');
 begin perform public.agenda_manage(auth.uid(),'demote','teste'); raise exception 'demote'; exception when insufficient_privilege then null; end;
 perform public.agenda_manage('10000000-0000-0000-0000-000000000001','suspend','teste');
end $$;
set local request.jwt.claim.sub = '10000000-0000-0000-0000-000000000001';
do $$ begin
 if public.agenda_active() or exists(select from public.profiles) then raise exception 'suspended'; end if;
end $$;
rollback;