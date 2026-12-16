BEGIN;
SET LOCAL lock_timeout='5s';
CREATE TABLE agenda_private.request_limits(
 key_hash text PRIMARY KEY, hits integer NOT NULL, expires_at timestamptz NOT NULL
);
CREATE INDEX request_limit_expiry ON agenda_private.request_limits(expires_at);
CREATE FUNCTION agenda_private.consume_limit(key_digest text, quota integer)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE bucket agenda_private.request_limits;
BEGIN
 IF length(key_digest)<>64 OR quota NOT BETWEEN 1 AND 1000 THEN RAISE invalid_parameter_value; END IF;
 INSERT INTO agenda_private.request_limits AS r(key_hash,hits,expires_at)
 VALUES(key_digest,1,now()+interval '1 minute')
 ON CONFLICT(key_hash) DO UPDATE SET
   hits=CASE WHEN r.expires_at<=now() THEN 1 ELSE least(r.hits+1,1001) END,
   expires_at=CASE WHEN r.expires_at<=now() THEN excluded.expires_at ELSE r.expires_at END
 RETURNING * INTO bucket;
 IF random()<0.02 THEN
   DELETE FROM agenda_private.request_limits WHERE key_hash IN
     (SELECT key_hash FROM agenda_private.request_limits WHERE expires_at<now()-interval '1 hour'
       ORDER BY expires_at LIMIT 200 FOR UPDATE SKIP LOCKED);
 END IF;
 RETURN CASE WHEN bucket.hits>quota THEN greatest(1,ceil(extract(epoch from bucket.expires_at-now()))::int) ELSE 0 END;
END $$;
REVOKE EXECUTE ON FUNCTION agenda_private.consume_limit(text,integer) FROM PUBLIC;

CREATE TABLE agenda_private.replies(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 request_id uuid NOT NULL REFERENCES public.requests(id) ON DELETE CASCADE,
 actor uuid NOT NULL REFERENCES public.users(id),
 body text NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 2000),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX request_replies ON agenda_private.replies(request_id,created_at DESC);
ALTER TABLE agenda_private.replies ENABLE ROW LEVEL SECURITY;
ALTER TABLE agenda_private.replies FORCE ROW LEVEL SECURITY;
CREATE FUNCTION agenda_private.can_support() RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT public.agenda_active() AND EXISTS(
   SELECT FROM agenda_private.accounts a JOIN public.sessions s ON s.user_id=a.id
   JOIN public.users u ON u.id=a.id
   WHERE a.id=agenda_private.actor() AND s.id=current_setting('agenda.session_id',true)::uuid
   AND (a.role='SUPPORT' OR (a.role IN ('ADMIN','SUPER_ADMIN') AND u.two_factor_enabled AND s.mfa_at IS NOT NULL)))
$$;
REVOKE EXECUTE ON FUNCTION agenda_private.can_support() FROM PUBLIC;
CREATE POLICY read_reply ON agenda_private.replies FOR SELECT USING (
  agenda_private.can_support() OR (public.agenda_active() AND EXISTS(
    SELECT FROM public.requests r WHERE r.id=request_id AND r.user_id=agenda_private.actor())));
CREATE POLICY write_reply ON agenda_private.replies FOR INSERT
 WITH CHECK(actor=agenda_private.actor() AND agenda_private.can_support());
COMMIT;
