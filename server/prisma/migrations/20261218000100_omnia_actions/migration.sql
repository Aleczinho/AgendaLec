CREATE TABLE agenda_private.omnia_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES public.sessions(id) ON DELETE CASCADE,
  conversation text NOT NULL,
  call_id text NOT NULL,
  tool text NOT NULL,
  args jsonb NOT NULL,
  summary text NOT NULL,
  version text,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','completed','cancelled')),
  expires_at timestamptz NOT NULL DEFAULT now()+interval '5 minutes',
  UNIQUE(user_id,session_id,conversation,call_id)
);
ALTER TABLE agenda_private.omnia_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE agenda_private.omnia_actions FORCE ROW LEVEL SECURITY;
CREATE POLICY omnia_owner ON agenda_private.omnia_actions
  USING (user_id=agenda_private.actor() AND session_id=nullif(current_setting('agenda.session_id',true),'')::uuid AND public.agenda_active())
  WITH CHECK (user_id=agenda_private.actor() AND session_id=nullif(current_setting('agenda.session_id',true),'')::uuid AND public.agenda_active());
CREATE INDEX omnia_pending ON agenda_private.omnia_actions(user_id,session_id,expires_at) WHERE state='pending';
