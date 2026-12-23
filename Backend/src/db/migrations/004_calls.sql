-- Intro calls booked in Calendly (docs/superpowers/specs/2026-12-23-onboarding-design.md, phase 2).
-- Goes to Calendly with the booking and comes back, so we know who booked. Not the private link's token.
ALTER TABLE onboardings ADD COLUMN call_ref uuid NOT NULL UNIQUE DEFAULT gen_random_uuid();

CREATE TABLE calls (
  id serial PRIMARY KEY,
  enrollment_id int NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
  -- Calendly's address for this booking. Moving a call makes a new one.
  invitee text NOT NULL UNIQUE,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  -- A join link, phone number or address.
  place text,
  -- What they booked with; used when we have no other address for them.
  email text NOT NULL,
  timezone text NOT NULL,
  reschedule_url text NOT NULL,
  cancel_url text NOT NULL,
  booked_at timestamptz NOT NULL,
  -- Set when cancelled, moved or replaced.
  cancelled_at timestamptz
);
-- One call at a time.
CREATE UNIQUE INDEX calls_current ON calls (enrollment_id) WHERE cancelled_at IS NULL;

-- Confirmations and reminders waiting to go out.
CREATE TABLE call_notices (
  id serial PRIMARY KEY,
  call_id int NOT NULL REFERENCES calls(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('booked', 'moved', 'cancelled', 'reminder_day', 'reminder_hour')),
  audience text NOT NULL CHECK (audience IN ('streamer', 'team')),
  due_at timestamptz NOT NULL,
  done_at timestamptz,
  -- Each is sent once, however often Calendly tells us.
  UNIQUE (call_id, kind, audience)
);
CREATE INDEX call_notices_due ON call_notices (due_at) WHERE done_at IS NULL;

ALTER TABLE users ALTER COLUMN notifications
  SET DEFAULT '{"needs_reply":true,"failures":true,"connections":true,"calls":true,"daily_summary":false}';
UPDATE users SET notifications = notifications || '{"calls":true}';
