-- EIN Partner Schools: database tables.
-- Row Level Security is on for every table. On Supabase the app connects as its own login (ein_app), and the only
-- policies are for that login, so Supabase's public API keys (anon, authenticated) can't read or change anything.
CREATE TABLE IF NOT EXISTS admins (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  must_change INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS registrations (
  id SERIAL PRIMARY KEY,
  contact_name TEXT NOT NULL,
  school_name TEXT NOT NULL,
  address TEXT, city TEXT, state TEXT,
  phone TEXT NOT NULL,
  email TEXT NOT NULL,
  year_established TEXT, eps_number TEXT,
  package TEXT,
  date_owner TEXT, date_admin TEXT, date_teachers TEXT, date_parents TEXT,
  teachers INTEGER,
  status TEXT NOT NULL DEFAULT 'new',      -- new, approved, declined
  school_id INTEGER,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS schools (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  contact_name TEXT,
  address TEXT, city TEXT, state TEXT,
  phone TEXT,
  email TEXT NOT NULL UNIQUE,              -- the school's login
  year_established TEXT, eps_number TEXT,
  package TEXT,
  teachers INTEGER,
  password_hash TEXT NOT NULL,
  must_change INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

-- What each school owes and has paid for a session/term. Filled in by the admin.
CREATE TABLE IF NOT EXISTS accounts (
  id SERIAL PRIMARY KEY,
  school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  session_label TEXT NOT NULL,             -- e.g. "2026/2027 Second Term"
  amount BIGINT NOT NULL DEFAULT 0,        -- naira
  paid BIGINT NOT NULL DEFAULT 0,
  outstanding BIGINT NOT NULL DEFAULT 0,
  balance BIGINT NOT NULL DEFAULT 0,
  note TEXT,
  updated_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS'),
  UNIQUE (school_id, session_label)
);

-- Classes and their links. school_id NULL = for every partner school.
CREATE TABLE IF NOT EXISTS classes (
  id SERIAL PRIMARY KEY,
  school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  starts_at TEXT NOT NULL,                 -- Lagos time, YYYY-MM-DDTHH:MM
  link TEXT,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS enquiries (
  id SERIAL PRIMARY KEY,
  school TEXT, person TEXT, package TEXT,
  handled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  subject_id INTEGER NOT NULL,
  expires_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS accounts_school ON accounts (school_id);
CREATE INDEX IF NOT EXISTS classes_school ON classes (school_id, starts_at);

ALTER TABLE admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE schools ENABLE ROW LEVEL SECURITY;
ALTER TABLE accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE enquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
