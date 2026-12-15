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
 user_id uuid not null references auth.users on delete cascade,
 category text not null check(category in ('Sugestão','Problema','Exclusão da conta')),
 body text not null check(length(trim(body)) between 3 and 2000),
 created_at timestamptz not null default now(),
 status text not null default 'Recebido' check(status in ('Recebido','Em análise','Encerrado'))
);
create index requests_owner on public.requests(user_id,created_at desc);
create index bulletins_dates on public.bulletins(published_at desc);
alter table public.requests enable row level security;
alter table public.bulletins enable row level security;
revoke all on public.requests, public.bulletins from public,anon,authenticated;
grant select on public.requests, public.bulletins to authenticated;
create policy request_owner on public.requests for select to authenticated using(user_id=auth.uid() and public.agenda_active());
create policy live_bulletins on public.bulletins for select to authenticated using(public.agenda_active() and not archived and published_at<=now() and (expires_at is null or expires_at>now()));
create function public.agenda_feedback(topic text, message text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.agenda_active() then raise insufficient_privilege; end if;
 perform 1 from agenda_private.accounts where id=auth.uid() for update;
 if (select count(*) from public.requests where user_id=auth.uid() and created_at>now()-interval '1 hour')>=5 then
   raise exception 'Limite por hora atingido';
 end if;
 insert into public.requests(user_id,category,body) values(auth.uid(),topic,message);
end $$;

create function public.agenda_messages(section text, page_no integer default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $$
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
language plpgsql security definer set search_path='' as $$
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
 insert into agenda_private.audit(actor,action,target,reason) values(auth.uid(),operation,resource,'Gestão de mensagens');
end $$;
revoke execute on function public.agenda_feedback(text,text),public.agenda_messages(text,integer),public.agenda_moderate(text,uuid,text,text,text,timestamptz) from public,anon;
grant execute on function public.agenda_feedback(text,text),public.agenda_messages(text,integer),public.agenda_moderate(text,uuid,text,text,text,timestamptz) to authenticated;
notify pgrst,'reload schema';