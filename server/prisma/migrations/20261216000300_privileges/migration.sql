BEGIN;
SET LOCAL lock_timeout='5s';
-- All these routines have a fixed empty search_path and fully qualified objects.
-- The owner is the migration role. No grants to PUBLIC.
ALTER FUNCTION agenda_private.enroll() SECURITY DEFINER;
ALTER FUNCTION agenda_private.check_session() SECURITY DEFINER;
ALTER FUNCTION public.agenda_feedback(text,text) SECURITY DEFINER;
ALTER FUNCTION public.agenda_manage(uuid,text,text) SECURITY DEFINER;
ALTER FUNCTION public.agenda_switch(text,boolean,text) SECURITY DEFINER;
REVOKE EXECUTE ON FUNCTION public.copy_routine_weekday(uuid,smallint,smallint),
 public.confirm_routine_occurrence(uuid,uuid,date) FROM PUBLIC;

CREATE FUNCTION agenda_private.session_audit() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NEW.mfa_at IS NOT NULL AND OLD.mfa_at IS NULL THEN
   INSERT INTO agenda_private.audit(actor,action,target,reason)
     VALUES(NEW.user_id,'mfa_login',NEW.user_id,'Segundo fator verificado');
 END IF;
 RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION agenda_private.session_audit() FROM PUBLIC;
CREATE TRIGGER session_audit AFTER UPDATE OF mfa_at ON public.sessions
FOR EACH ROW EXECUTE FUNCTION agenda_private.session_audit();
COMMIT;
