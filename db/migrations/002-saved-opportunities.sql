CREATE TABLE saved_opportunity (
  user_id TEXT NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  source_provider TEXT NOT NULL,
  board_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  title TEXT NOT NULL,
  employer TEXT NOT NULL,
  location TEXT,
  source_url TEXT,
  application_url TEXT,
  saved_at TEXT NOT NULL,
  PRIMARY KEY (user_id, source_provider, board_id, source_id)
);

CREATE INDEX saved_opportunity_user_date_idx ON saved_opportunity (user_id, saved_at DESC);
