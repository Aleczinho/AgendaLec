begin;
insert into auth.users(id) values ('10000000-0000-0000-0000-000000000001'),('10000000-0000-0000-0000-000000000002');
update agenda_private.accounts set role='ADMIN',manage_roles=true,manage_settings=true where id='10000000-0000-0000-0000-000000000002';
set local role authenticated;
set local request.jwt.claim.sub = '10000000-0000-0000-0000-000000000001';
select public.agenda_feedback('Problema','Teste de mensagem');
insert into public.planner_items(kind,title,status,checklist) values('tasks','Test task','done','[{"text":"part","done":true}]');
do $$
begin
 if public.agenda_report(current_date-1,current_date+2,'UTC')->>'done'<>'1' then raise exception 'report'; end if;
 if not exists(select from public.agenda_search('Test task')) then raise exception 'search'; end if;
 begin perform public.agenda_moderate('publish',null,'Aviso','Mensagem','Aviso'); raise exception 'publish'; exception when insufficient_privilege then null; end;
 begin perform public.agenda_messages('feedback'); raise exception 'messages'; exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claim.sub = '10000000-0000-0000-0000-000000000002';
do $$
declare msg uuid;
begin
 if exists(select from public.agenda_search('Test task')) then raise exception 'private search'; end if;
 msg:=(public.agenda_messages('feedback')->0->>'id')::uuid;
 perform public.agenda_moderate('Em análise',msg);
 perform public.agenda_moderate('publish',null,'QA TEST','Mensagem','Aviso');
 perform public.agenda_manage('10000000-0000-0000-0000-000000000001','promote','teste');
 perform public.agenda_manage('10000000-0000-0000-0000-000000000001','allow_roles','teste');
 perform public.agenda_manage('10000000-0000-0000-0000-000000000001','suspend','teste');
end $$;
set local request.jwt.claim.sub = '10000000-0000-0000-0000-000000000001';
do $$ begin
 begin perform public.agenda_console('metrics'); raise exception 'suspended admin'; exception when insufficient_privilege then null; end;
 if exists(select from public.planner_items) then raise exception 'suspended personal'; end if;
end $$;
set local request.jwt.claim.sub = '10000000-0000-0000-0000-000000000002';
select public.agenda_manage('10000000-0000-0000-0000-000000000001','restore','teste');
set local request.jwt.claim.sub = '10000000-0000-0000-0000-000000000001';
do $$ begin
 perform public.agenda_console('metrics');
 if not exists(select from public.requests where status='Em análise') then raise exception 'feedback'; end if;
 if not exists(select from public.bulletins where title='QA TEST') then raise exception 'announcement'; end if;
 if public.agenda_access()->>'manage_roles' <> 'true' then raise exception 'roles'; end if;
end $$;
set local request.jwt.claim.sub = '10000000-0000-0000-0000-000000000002';
select public.agenda_revoke('10000000-0000-0000-0000-000000000001','Teste');
set local request.jwt.claim.sub = '10000000-0000-0000-0000-000000000001';
do $$ begin
 if public.agenda_access()->>'revoked' is distinct from 'true' then raise exception 'revoke'; end if;
 if exists(select from public.planner_items) then raise exception 'revoked read'; end if;
 begin perform public.agenda_console('users'); raise exception 'revoked admin'; exception when insufficient_privilege then null; end;
end $$;
rollback;
