-- Roles, organization, workflow drafts, comments, notifications and unsubscribing.
ALTER TABLE users
  ADD COLUMN role text NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  ADD COLUMN notifications jsonb NOT NULL
    DEFAULT '{"needs_reply":true,"failures":true,"connections":true,"daily_summary":false}',
  -- Removed teammates are kept, so their messages and comments still show who wrote them.
  ADD COLUMN removed_at timestamptz;
UPDATE users SET role = 'admin' WHERE id = (SELECT min(id) FROM users);
ALTER TABLE users DROP CONSTRAINT users_email_key;
CREATE UNIQUE INDEX users_email ON users (email) WHERE removed_at IS NULL;

CREATE TABLE organization (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  name text NOT NULL DEFAULT 'Your agency',
  timezone text NOT NULL DEFAULT 'UTC',
  -- Everything up to here has been covered by a notification email.
  notified_at timestamptz NOT NULL DEFAULT now(),
  summary_date date
);
INSERT INTO organization DEFAULT VALUES;

ALTER TABLE campaigns
  ADD COLUMN owner_id int REFERENCES users(id) ON DELETE SET NULL,
  -- `sequence` is the published workflow; `draft` is the one being edited.
  ADD COLUMN draft jsonb NOT NULL DEFAULT '{"steps":[]}',
  ADD COLUMN published_at timestamptz,
  ADD COLUMN edited_at timestamptz;
UPDATE campaigns SET draft = sequence;

ALTER TABLE streamers
  ADD COLUMN unsubscribe_token uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  ADD COLUMN unsubscribed_at timestamptz;
CREATE INDEX streamers_handle ON streamers (lower(discord_handle));

ALTER TABLE enrollments
  ADD COLUMN goal_at timestamptz,
  -- What went wrong, in plain words and in the provider's own.
  ADD COLUMN error text,
  ADD COLUMN error_detail text;
CREATE INDEX enrollments_streamer ON enrollments (streamer_id);

CREATE INDEX messages_enrollment ON messages (enrollment_id, created_at);
CREATE INDEX messages_streamer ON messages (streamer_id, created_at);
CREATE INDEX messages_recent ON messages (created_at DESC);
CREATE INDEX events_recent ON events (created_at DESC);
-- The same reply can be delivered twice; it is stored once.
CREATE UNIQUE INDEX messages_inbound_once ON messages (channel, external_id) WHERE direction = 'in';

CREATE TABLE comments (
  id serial PRIMARY KEY,
  streamer_id int NOT NULL REFERENCES streamers(id) ON DELETE CASCADE,
  author_id int NOT NULL REFERENCES users(id),
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX comments_streamer ON comments (streamer_id, created_at);
