-- Initial schema (docs/ARCHITECTURE.md §4.1).
CREATE TABLE users (
  id serial PRIMARY KEY,
  email text NOT NULL UNIQUE,
  name text NOT NULL,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token text PRIMARY KEY,
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE streamers (
  id serial PRIMARY KEY,
  name text NOT NULL,
  email text UNIQUE,
  discord_id text UNIQUE,
  discord_handle text,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE campaigns (
  id serial PRIMARY KEY,
  name text NOT NULL,
  goal text NOT NULL DEFAULT '',
  goal_link text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'paused')),
  sequence jsonb NOT NULL DEFAULT '{"steps":[]}',
  webhook_token text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE enrollments (
  id serial PRIMARY KEY,
  campaign_id int NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  streamer_id int NOT NULL REFERENCES streamers(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'completed', 'stopped', 'needs_human', 'ended', 'failed')),
  step_id text,
  next_run_at timestamptz,
  locked_until timestamptz,
  last_intent text,
  attempts int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, streamer_id)
);
CREATE INDEX enrollments_due ON enrollments (next_run_at) WHERE status = 'active';

CREATE TABLE messages (
  id serial PRIMARY KEY,
  enrollment_id int REFERENCES enrollments(id) ON DELETE CASCADE,
  streamer_id int NOT NULL REFERENCES streamers(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('discord', 'email')),
  direction text NOT NULL CHECK (direction IN ('out', 'in')),
  status text NOT NULL DEFAULT 'sent' CHECK (status IN ('pending', 'sent', 'failed')),
  step_id text,
  subject text,
  body text NOT NULL,
  external_id text,
  intent text,
  summary text,
  handled boolean NOT NULL DEFAULT false,
  sent_by int REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
-- One automated send per step per enrollment: retries can never double-send.
CREATE UNIQUE INDEX messages_one_send_per_step
  ON messages (enrollment_id, step_id) WHERE direction = 'out' AND step_id IS NOT NULL;
CREATE INDEX messages_external ON messages (external_id);

CREATE TABLE events (
  id serial PRIMARY KEY,
  enrollment_id int NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX events_enrollment ON events (enrollment_id);
