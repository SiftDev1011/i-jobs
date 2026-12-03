-- =============================================================================
-- 0009: the Master Workplace. The main master and staff with ticked permissions,
-- staff invitations, platform settings, and registration access codes.
-- =============================================================================

-- Staff: instead of one fixed role, each staff member has the permissions the master ticked.
-- The master (the account that runs i-jobs) can do everything, including managing staff.
ALTER TABLE staff_members
  ADD COLUMN is_master   boolean NOT NULL DEFAULT false,
  ADD COLUMN permissions text[]  NOT NULL DEFAULT '{}',
  ADD COLUMN invited_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN updated_at  timestamptz NOT NULL DEFAULT now(),
  ADD CONSTRAINT staff_permissions_known CHECK (permissions <@ ARRAY[
    'communities', 'moderation', 'payouts', 'support', 'privacy', 'sources', 'codes', 'analytics'
  ]::text[]);
ALTER TABLE staff_members ALTER COLUMN role DROP NOT NULL;

-- Today's roles become permissions. Existing admins become masters (in practice, the person who set up i-jobs).
UPDATE staff_members SET
  is_master = (role = 'admin'),
  permissions = CASE role
    WHEN 'admin'     THEN ARRAY['communities', 'moderation', 'payouts', 'support', 'privacy', 'sources', 'codes', 'analytics']
    WHEN 'moderator' THEN ARRAY['communities', 'moderation', 'support']
    WHEN 'support'   THEN ARRAY['support']
    WHEN 'dpo'       THEN ARRAY['privacy', 'support']
    WHEN 'finance'   THEN ARRAY['payouts', 'support']
    ELSE '{}'::text[]
  END;

CREATE TRIGGER staff_members_set_updated_at BEFORE UPDATE ON staff_members
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Rows added the old way (with only a role) get that role's permissions, so older scripts keep working.
CREATE FUNCTION staff_members_role_permissions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.role IS NOT NULL AND NOT NEW.is_master AND cardinality(NEW.permissions) = 0 THEN
    NEW.is_master := (NEW.role = 'admin');
    NEW.permissions := CASE NEW.role
      WHEN 'admin'     THEN ARRAY['communities', 'moderation', 'payouts', 'support', 'privacy', 'sources', 'codes', 'analytics']
      WHEN 'moderator' THEN ARRAY['communities', 'moderation', 'support']
      WHEN 'support'   THEN ARRAY['support']
      WHEN 'dpo'       THEN ARRAY['privacy', 'support']
      WHEN 'finance'   THEN ARRAY['payouts', 'support']
      ELSE '{}'::text[]
    END;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER staff_members_role_permissions BEFORE INSERT ON staff_members
  FOR EACH ROW EXECUTE FUNCTION staff_members_role_permissions();

-- Invitations to become staff. The link carries a token; only its hash is kept.
CREATE TABLE staff_invites (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email        citext NOT NULL,
  permissions  text[] NOT NULL DEFAULT '{}' CHECK (permissions <@ ARRAY[
    'communities', 'moderation', 'payouts', 'support', 'privacy', 'sources', 'codes', 'analytics'
  ]::text[]),
  token_hash   text NOT NULL UNIQUE,
  invited_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  expires_at   timestamptz NOT NULL,
  accepted_at  timestamptz,
  accepted_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  revoked_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX staff_invites_open_idx ON staff_invites (email) WHERE accepted_at IS NULL AND revoked_at IS NULL;

-- Platform-wide settings the master can switch (key → JSON value).
CREATE TABLE platform_settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
-- Off until the master turns it on.
INSERT INTO platform_settings (key, value) VALUES ('registration_codes_required', 'false') ON CONFLICT DO NOTHING;

-- Registration access codes, made by the master and staff. When "registration_codes_required" is on,
-- joining a community needs one. A code can be for one community or any, used once or many times,
-- and can expire or be switched off.
CREATE TABLE registration_codes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code          citext NOT NULL UNIQUE CHECK (length(code) BETWEEN 4 AND 40),
  label         text CHECK (label IS NULL OR length(label) <= 120),
  community_id  uuid REFERENCES communities(id) ON DELETE CASCADE,
  max_uses      integer NOT NULL DEFAULT 1 CHECK (max_uses BETWEEN 1 AND 100000),
  used_count    integer NOT NULL DEFAULT 0 CHECK (used_count >= 0 AND used_count <= max_uses),
  expires_at    timestamptz,
  disabled_at   timestamptz,
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX registration_codes_recent_idx ON registration_codes (created_at DESC);

CREATE TABLE registration_code_uses (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code_id        uuid NOT NULL REFERENCES registration_codes(id) ON DELETE CASCADE,
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  community_id   uuid NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  membership_id  uuid REFERENCES memberships(id) ON DELETE SET NULL,
  used_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (code_id, user_id, community_id)
);
CREATE INDEX registration_code_uses_code_idx ON registration_code_uses (code_id, used_at DESC);

-- The activity log, newest first, for the Master Workplace.
CREATE INDEX audit_log_recent_idx ON audit_log (at DESC);
CREATE INDEX audit_log_actor_idx ON audit_log (actor_user_id, at DESC);
