-- =============================================================================
-- 0010: community spaces and the Owner Studio. Each community gets a branded space at
-- /community/<slug> (logo, cover picture, accent colour, tagline, welcome message), a job feed
-- the owner shapes (focus, pinned and hidden jobs), and announcements for members.
-- =============================================================================

-- Pictures owners upload (logo and cover). Kept in private storage and served by the engine.
CREATE TABLE community_media (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  community_id  uuid NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('logo', 'cover')),
  storage_key   text NOT NULL UNIQUE,
  content_type  text NOT NULL CHECK (content_type IN ('image/png', 'image/jpeg', 'image/webp')),
  size_bytes    integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
  uploaded_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX community_media_community_idx ON community_media (community_id, created_at DESC);

ALTER TABLE communities
  ADD COLUMN tagline          text CHECK (tagline IS NULL OR length(tagline) <= 120),
  ADD COLUMN accent_color     text CHECK (accent_color IS NULL OR accent_color ~ '^#[0-9a-f]{6}$'),
  ADD COLUMN welcome_message  text CHECK (welcome_message IS NULL OR length(welcome_message) <= 2000),
  ADD COLUMN logo_media_id    uuid REFERENCES community_media(id) ON DELETE SET NULL,
  ADD COLUMN cover_media_id   uuid REFERENCES community_media(id) ON DELETE SET NULL;

-- What the community's job feed focuses on. Empty lists mean "any".
CREATE TABLE community_feeds (
  community_id      uuid PRIMARY KEY REFERENCES communities(id) ON DELETE CASCADE,
  categories        text[] NOT NULL DEFAULT '{}' CHECK (cardinality(categories) <= 17),
  keywords          text[] NOT NULL DEFAULT '{}' CHECK (cardinality(keywords) <= 15),
  exclude_keywords  text[] NOT NULL DEFAULT '{}' CHECK (cardinality(exclude_keywords) <= 15),
  countries         text[] NOT NULL DEFAULT '{}' CHECK (cardinality(countries) <= 10),
  employment_types  text[] NOT NULL DEFAULT '{}' CHECK (employment_types <@ ARRAY[
    'full_time', 'part_time', 'contract', 'freelance', 'internship', 'graduate', 'temporary'
  ]::text[]),
  updated_by        uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at        timestamptz NOT NULL DEFAULT now()
);

-- Jobs the owner pinned to the top of the feed (with an optional note) or hid from it.
CREATE TABLE community_job_picks (
  community_id  uuid NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  job_id        uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('pinned', 'hidden')),
  note          text CHECK (note IS NULL OR length(note) <= 280),
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (community_id, job_id)
);
CREATE INDEX community_job_picks_kind_idx ON community_job_picks (community_id, kind, created_at DESC);

-- Announcements from the owner to members.
CREATE TABLE community_announcements (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  community_id  uuid NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  title         text NOT NULL CHECK (length(title) BETWEEN 3 AND 120),
  body          text NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
  pinned        boolean NOT NULL DEFAULT false,
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);
CREATE INDEX community_announcements_recent_idx ON community_announcements (community_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE TRIGGER community_announcements_set_updated_at BEFORE UPDATE ON community_announcements
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
