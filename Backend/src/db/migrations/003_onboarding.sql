-- Streamer onboarding (docs/superpowers/specs/2026-12-23-onboarding-design.md).
-- Null until the team saves a setup.
ALTER TABLE campaigns ADD COLUMN onboarding jsonb;

CREATE TABLE onboardings (
  -- One per streamer and campaign.
  enrollment_id int PRIMARY KEY REFERENCES enrollments(id) ON DELETE CASCADE,
  -- The key in the streamer's private link. Null when a teammate turned the link off.
  token text UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  form_at timestamptz,
  -- [{ id, label, type, value }], worded as when they answered.
  answers jsonb,
  CHECK ((form_at IS NULL) = (answers IS NULL))
);
