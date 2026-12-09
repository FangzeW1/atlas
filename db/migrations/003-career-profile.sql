CREATE TABLE career_profile (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  draft_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
