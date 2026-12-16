BEGIN;
SET LOCAL lock_timeout='5s';
ALTER TABLE public.users ADD COLUMN two_factor_enabled boolean NOT NULL DEFAULT false;
CREATE TABLE public.two_factor (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL UNIQUE REFERENCES public.users ON DELETE CASCADE,
 secret text NOT NULL, backup_codes text NOT NULL, verified boolean DEFAULT false,
 failed_verification_count integer NOT NULL DEFAULT 0, locked_until timestamptz
);
ALTER TABLE public.sessions ADD COLUMN mfa_at timestamptz;
ALTER TABLE agenda_private.audit ADD COLUMN request_id text DEFAULT nullif(current_setting('agenda.request_id',true),'');
CREATE INDEX audit_actor_time ON agenda_private.audit(actor,created_at DESC);
ALTER TABLE agenda_private.accounts
 DROP CONSTRAINT accounts_role_check,
 DROP CONSTRAINT accounts_check,
 ADD CONSTRAINT account_roles CHECK(role IN ('USER','SUPPORT','ADMIN','SUPER_ADMIN')),
 ADD CONSTRAINT account_grants CHECK(role IN ('ADMIN','SUPER_ADMIN') OR NOT (manage_roles OR manage_settings));

CREATE OR REPLACE FUNCTION agenda_private.require_admin(capability text DEFAULT '') RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NOT public.agenda_active() OR NOT EXISTS(
   SELECT FROM agenda_private.accounts a JOIN public.users u USING(id)
   JOIN public.sessions s ON s.user_id=a.id
   WHERE a.id=agenda_private.actor() AND s.id=current_setting('agenda.session_id',true)::uuid
     AND u.two_factor_enabled AND s.mfa_at IS NOT NULL
     AND (a.role='SUPER_ADMIN' OR (a.role='ADMIN' AND (capability='' OR (capability='settings' AND a.manage_settings))))
 ) THEN RAISE insufficient_privilege; END IF;
END $$;

CREATE OR REPLACE FUNCTION agenda_private.bootstrap(account_id uuid) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 LOCK TABLE agenda_private.accounts IN SHARE ROW EXCLUSIVE MODE;
 IF EXISTS(SELECT FROM agenda_private.accounts WHERE role='SUPER_ADMIN') THEN RAISE insufficient_privilege; END IF;
 UPDATE agenda_private.accounts SET role='SUPER_ADMIN',manage_roles=true,manage_settings=true
 WHERE id=account_id AND NOT suspended AND EXISTS(
 SELECT FROM public.users WHERE id=account_id AND email_verified AND two_factor_enabled);
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 INSERT INTO agenda_private.audit(action,target,reason) VALUES('bootstrap',account_id,'Operador autorizado');
END $$;
REVOKE ALL ON FUNCTION agenda_private.bootstrap(uuid) FROM PUBLIC;

CREATE FUNCTION agenda_private.guard_owner() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF OLD.role='SUPER_ADMIN' AND NOT OLD.suspended THEN
   PERFORM pg_advisory_xact_lock(19268011);
   IF NOT EXISTS(SELECT FROM agenda_private.accounts WHERE role='SUPER_ADMIN' AND NOT suspended AND id<>OLD.id FOR UPDATE)
   THEN RAISE insufficient_privilege; END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION agenda_private.guard_owner() FROM PUBLIC;
CREATE TRIGGER protect_owner BEFORE DELETE OR UPDATE OF role,suspended ON agenda_private.accounts
FOR EACH ROW EXECUTE FUNCTION agenda_private.guard_owner();

CREATE OR REPLACE FUNCTION public.agenda_manage(target_id uuid, operation text, justification text) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE subject agenda_private.accounts; actor_role text;
BEGIN
 LOCK TABLE agenda_private.accounts IN SHARE ROW EXCLUSIVE MODE;
 PERFORM agenda_private.require_admin();
 SELECT role INTO actor_role FROM agenda_private.accounts WHERE id=agenda_private.actor();
 SELECT * INTO STRICT subject FROM agenda_private.accounts WHERE id=target_id;
 IF target_id=agenda_private.actor() OR subject.role='SUPER_ADMIN' OR
    (actor_role<>'SUPER_ADMIN' AND (subject.role<>'USER' OR operation NOT IN ('suspend','restore','revoke')))
 THEN RAISE insufficient_privilege; END IF;
 CASE operation
   WHEN 'suspend','restore' THEN UPDATE agenda_private.accounts SET suspended=operation='suspend' WHERE id=target_id;
   WHEN 'revoke' THEN UPDATE agenda_private.accounts SET revoked_before=clock_timestamp() WHERE id=target_id;
   WHEN 'promote','support','demote' THEN
     UPDATE agenda_private.accounts SET role=CASE operation WHEN 'promote' THEN 'ADMIN' WHEN 'support' THEN 'SUPPORT' ELSE 'USER' END,
       manage_roles=false,manage_settings=false WHERE id=target_id;
   WHEN 'allow_settings','deny_settings' THEN
     UPDATE agenda_private.accounts SET manage_settings=operation='allow_settings' WHERE id=target_id AND role='ADMIN';
     IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
   ELSE RAISE insufficient_privilege;
 END CASE;
 INSERT INTO agenda_private.audit(actor,action,target,reason) VALUES(agenda_private.actor(),operation,target_id,trim(justification));
END $$;
CREATE OR REPLACE FUNCTION public.agenda_revoke(target_id uuid, justification text) RETURNS void
LANGUAGE sql SET search_path='' AS $$ SELECT public.agenda_manage(target_id,'revoke',justification) $$;

CREATE FUNCTION agenda_private.track_mfa() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NEW.two_factor_enabled IS DISTINCT FROM OLD.two_factor_enabled THEN
   IF NOT NEW.two_factor_enabled AND EXISTS(SELECT FROM agenda_private.accounts WHERE id=NEW.id AND role IN ('ADMIN','SUPER_ADMIN'))
     THEN RAISE insufficient_privilege; END IF;
   DELETE FROM public.sessions WHERE user_id=NEW.id;
   INSERT INTO agenda_private.audit(actor,action,target,reason) VALUES(NEW.id,
     CASE WHEN NEW.two_factor_enabled THEN 'mfa_enabled' ELSE 'mfa_disabled' END, NEW.id,'Configuração de segurança');
 END IF;
 RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION agenda_private.track_mfa() FROM PUBLIC;
CREATE TRIGGER track_mfa AFTER UPDATE OF two_factor_enabled ON public.users FOR EACH ROW EXECUTE FUNCTION agenda_private.track_mfa();
COMMIT;
