-- grade: 0 = Kindergarten, 1-12 = grade level, NULL = not set
CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  grade INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
