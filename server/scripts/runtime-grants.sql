-- psql -X -v ON_ERROR_STOP=1 -v runtime=agenda_runtime -f server/scripts/runtime-grants.sql
-- Run as migration owner in a dedicated DB with a new, unprivileged runtime login.
BEGIN;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public,agenda_private TO :"runtime";
GRANT SELECT,INSERT,UPDATE,DELETE ON public.sessions,public.verifications,public.two_factor,
 public.calendars,public.events,public.holiday_dates,public.routine_rules,public.routine_exceptions,
 public.planner_items,public.habit_entries,public.account_options TO :"runtime";
GRANT SELECT,INSERT,UPDATE ON public.users,public.accounts,public.profiles TO :"runtime";
GRANT SELECT ON agenda_private.accounts,agenda_private.switches,public.requests TO :"runtime";
GRANT UPDATE(status) ON public.requests TO :"runtime";
GRANT SELECT,INSERT,UPDATE ON public.bulletins TO :"runtime";
GRANT SELECT,INSERT,UPDATE(state) ON agenda_private.omnia_actions TO :"runtime";
GRANT SELECT,INSERT ON agenda_private.audit TO :"runtime";
GRANT USAGE ON SEQUENCE agenda_private.audit_id_seq TO :"runtime";
GRANT EXECUTE ON FUNCTION agenda_private.actor(),agenda_private.require_admin(text),
 public.agenda_active(),public.agenda_enabled(text),public.agenda_access(),public.agenda_manage(uuid,text,text),
 public.agenda_console(text,text,integer,text),public.agenda_switch(text,boolean,text),
 public.agenda_revoke(uuid,text),public.agenda_search(text),public.agenda_report(date,date,text),
 public.agenda_feedback(text,text),public.agenda_messages(text,integer),
 public.agenda_moderate(text,uuid,text,text,text,timestamptz) TO :"runtime";
GRANT EXECUTE ON FUNCTION agenda_private.consume_limit(text,integer),agenda_private.can_support() TO :"runtime";
GRANT SELECT,INSERT ON agenda_private.replies TO :"runtime";
COMMIT;
