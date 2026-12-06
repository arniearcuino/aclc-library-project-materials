-- Student eligibility roster. Authentication credentials remain in Supabase Auth.
CREATE TABLE IF NOT EXISTS public.student_roster (
  student_id VARCHAR(32) PRIMARY KEY,
  full_name VARCHAR(255) NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  course VARCHAR(128) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.student_roster ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.student_roster FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.student_roster TO service_role;
