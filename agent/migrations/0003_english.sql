CREATE TABLE IF NOT EXISTS student_progress (
  tenant_id        TEXT PRIMARY KEY,
  level            TEXT NOT NULL DEFAULT 'A2',
  streak_days      INTEGER NOT NULL DEFAULT 0,
  last_active      INTEGER,
  topics_practiced TEXT NOT NULL DEFAULT '[]',
  created_at       INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS mistakes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id   TEXT NOT NULL,
  original    TEXT NOT NULL,
  corrected   TEXT NOT NULL,
  explanation TEXT NOT NULL,
  topic       TEXT,
  times_seen  INTEGER NOT NULL DEFAULT 1,
  created_at  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mistakes_tenant ON mistakes(tenant_id, created_at);
