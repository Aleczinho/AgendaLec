create or replace function public.agenda_console(section text, query_text text default '', page_no integer default 0, filter_by text default '')
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  perform agenda_private.require_admin();
  if page_no is null or page_no not between 0 and 100000 or length(query_text)>120 then raise exception 'Filtro inválido'; end if;
  case section
  when 'users' then
    select jsonb_agg(r) into result from (
      select a.id,a.role,a.suspended,a.manage_roles,a.manage_settings,u.email,u.created_at,u.last_sign_in_at,p.display_name
      from agenda_private.accounts a join auth.users u using(id) left join public.profiles p using(id)
      where (filter_by='' or filter_by=a.role or filter_by=case when a.suspended then 'suspended' else 'active' end)
        and strpos(lower(concat_ws(' ',u.email,p.display_name,a.id)),lower(query_text))>0
      order by u.created_at desc,a.id limit 20 offset page_no*20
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
      'checked',now()) into result from agenda_private.accounts a join auth.users using(id);
  when 'flags' then select jsonb_agg(s order by name) into result from agenda_private.switches s;
  else raise exception 'Seção inválida';
  end case;
  return coalesce(result,'[]'::jsonb);
end $$;
