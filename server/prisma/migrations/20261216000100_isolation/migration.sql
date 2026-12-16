BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE OR REPLACE FUNCTION public.agenda_active() RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT EXISTS (
   SELECT FROM agenda_private.accounts a JOIN public.sessions s ON s.user_id=a.id
   WHERE a.id=agenda_private.actor() AND NOT a.suspended
     AND s.id=nullif(current_setting('agenda.session_id',true),'')::uuid
     AND s.expires_at>now() AND (a.revoked_before IS NULL OR s.created_at>a.revoked_before)
 )
$$;

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['events','calendars','routine_rules','routine_exceptions','holiday_dates'] LOOP
   EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
   EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
   EXECUTE format('CREATE POLICY owner_only ON public.%I
     USING (user_id=agenda_private.actor() AND public.agenda_active())
     WITH CHECK (user_id=agenda_private.actor() AND public.agenda_active())',t);
 END LOOP;
END $$;
CREATE POLICY global_holidays ON public.holiday_dates FOR SELECT USING (user_id IS NULL AND public.agenda_active());

CREATE FUNCTION agenda_private.expire_changed_access() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF (NEW.role,NEW.suspended,NEW.manage_settings,NEW.manage_roles,NEW.revoked_before)
    IS DISTINCT FROM (OLD.role,OLD.suspended,OLD.manage_settings,OLD.manage_roles,OLD.revoked_before) THEN
    DELETE FROM public.sessions WHERE user_id=NEW.id;
    NEW.revoked_before=clock_timestamp();
 END IF;
 RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION agenda_private.expire_changed_access() FROM PUBLIC;
CREATE TRIGGER expire_access BEFORE UPDATE ON agenda_private.accounts
FOR EACH ROW EXECUTE FUNCTION agenda_private.expire_changed_access();

CREATE FUNCTION agenda_private.check_session() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NOT EXISTS (SELECT FROM agenda_private.accounts WHERE id=NEW.user_id AND NOT suspended
     AND (revoked_before IS NULL OR NEW.created_at>revoked_before) FOR SHARE)
 THEN RAISE insufficient_privilege; END IF;
 RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION agenda_private.check_session() FROM PUBLIC;
CREATE TRIGGER session_allowed BEFORE INSERT ON public.sessions
FOR EACH ROW EXECUTE FUNCTION agenda_private.check_session();
CREATE INDEX IF NOT EXISTS sessions_owner_expiration ON public.sessions(user_id,expires_at);
COMMIT;
