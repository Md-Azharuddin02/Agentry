-- Documents and signed agreements (docs/superpowers/specs/2026-12-23-onboarding-design.md, phase 3).
CREATE TABLE documents (
  id serial PRIMARY KEY,
  enrollment_id int NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
  -- Which of the campaign's documents this is, and how it was worded then.
  field text NOT NULL,
  label text NOT NULL,
  name text NOT NULL,
  -- Read from the file itself, never from what the browser says.
  type text NOT NULL CHECK (type IN ('application/pdf', 'image/jpeg', 'image/png')),
  size int NOT NULL,
  sha256 text NOT NULL,
  data bytea NOT NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  -- Each is sent once.
  UNIQUE (enrollment_id, field)
);

-- A record of who agreed to what. Written once, never changed.
CREATE TABLE signatures (
  enrollment_id int PRIMARY KEY REFERENCES enrollments(id) ON DELETE CASCADE,
  title text NOT NULL,
  -- The exact text they read, and its SHA-256 together with the title.
  text text NOT NULL,
  version text NOT NULL,
  -- The sentence they ticked, and the name they typed.
  consent text NOT NULL,
  name text NOT NULL,
  signed_at timestamptz NOT NULL DEFAULT now(),
  ip text,
  browser text
);
