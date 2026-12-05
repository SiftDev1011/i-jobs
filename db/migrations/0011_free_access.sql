-- Free access: a community owner asks for free days for their members (for example while payments
-- are not open yet, or for a launch), and i-jobs staff approve, reject or revoke it.
--
-- A request covers the members waiting to pay when it is approved, people who join until a set
-- date, or both, up to a set number of people. Each person it covers gets a grant: their membership
-- turns active for the free days. No money moves, so nothing goes in the ledger and the owner earns
-- nothing from free days. Revoking takes the free days back.

CREATE TYPE free_access_status AS ENUM ('pending', 'approved', 'rejected', 'cancelled', 'revoked');

CREATE TABLE free_access_requests (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  community_id        uuid NOT NULL REFERENCES communities(id),
  requested_by        uuid NOT NULL REFERENCES users(id),
  days                smallint NOT NULL CHECK (days BETWEEN 1 AND 90),
  max_people          integer NOT NULL CHECK (max_people BETWEEN 1 AND 5000),
  include_waiting     boolean NOT NULL DEFAULT true,
  new_joiners_until   timestamptz,
  reason              text NOT NULL CHECK (length(reason) BETWEEN 3 AND 1000),
  status              free_access_status NOT NULL DEFAULT 'pending',
  decided_by          uuid REFERENCES users(id),
  decided_at          timestamptz,
  decision_note       text CHECK (decision_note IS NULL OR length(decision_note) <= 1000),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CHECK (include_waiting OR new_joiners_until IS NOT NULL),
  CHECK (status IN ('pending', 'cancelled') OR decided_at IS NOT NULL)
);
-- One open request per community at a time.
CREATE UNIQUE INDEX free_access_one_pending ON free_access_requests (community_id) WHERE status = 'pending';
CREATE INDEX free_access_requests_status_idx ON free_access_requests (status, created_at DESC);
-- Approved requests still taking new joiners.
CREATE INDEX free_access_open_window_idx ON free_access_requests (community_id, new_joiners_until) WHERE status = 'approved';

CREATE TABLE free_access_grants (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id            uuid NOT NULL REFERENCES free_access_requests(id),
  membership_id         uuid NOT NULL REFERENCES memberships(id) ON DELETE CASCADE,
  user_id               uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  community_id          uuid NOT NULL REFERENCES communities(id),
  days                  smallint NOT NULL,
  free_until            timestamptz NOT NULL,
  -- What the membership looked like before, so revoking can put it back.
  previous_status       membership_status NOT NULL,
  previous_period_start timestamptz,
  previous_period_end   timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  revoked_at            timestamptz,
  revoked_by            uuid REFERENCES users(id),
  revoke_note           text,
  UNIQUE (request_id, membership_id)
);
CREATE INDEX free_access_grants_request_idx ON free_access_grants (request_id) WHERE revoked_at IS NULL;
CREATE INDEX free_access_grants_membership_idx ON free_access_grants (membership_id) WHERE revoked_at IS NULL;

-- On the membership: until when it is on free days (cleared on revoke). Lets the owner's numbers and
-- the fraud checks tell free members from paying ones.
ALTER TABLE memberships ADD COLUMN free_access_until timestamptz;

-- The owner funnel: "paid" no longer counts people on free days; they get their own column.
CREATE OR REPLACE VIEW community_funnel AS
SELECT c.id AS community_id,
       (SELECT count(*) FROM community_invites i WHERE i.community_id = c.id)              AS invited,
       count(m.id)                                                                           AS joined,
       count(m.id) FILTER (WHERE m.status = 'pending_approval')                              AS awaiting_approval,
       count(m.id) FILTER (WHERE m.status = 'pending_payment')                               AS not_paid_yet,
       count(m.id) FILTER (WHERE m.status = 'trialing')                                      AS on_trial,
       count(m.id) FILTER (WHERE m.status = 'active' AND (m.free_access_until IS NULL OR m.free_access_until < now())) AS paid,
       count(m.id) FILTER (WHERE m.status IN ('active', 'trialing') AND m.onboarding_step IN ('joined', 'paid')) AS stuck_no_cv,
       count(m.id) FILTER (WHERE m.status IN ('active', 'trialing') AND m.onboarding_step = 'cv_uploaded')       AS stuck_no_rules,
       count(m.id) FILTER (WHERE m.onboarding_step = 'complete')                             AS fully_set_up,
       count(m.id) FILTER (WHERE m.status = 'active' AND m.free_access_until >= now())       AS free_access
  FROM communities c
  LEFT JOIN memberships m ON m.community_id = c.id
 GROUP BY c.id;

CREATE TRIGGER free_access_requests_set_updated_at BEFORE UPDATE ON free_access_requests
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
