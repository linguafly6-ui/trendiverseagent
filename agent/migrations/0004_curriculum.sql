CREATE TABLE IF NOT EXISTS curriculum (
  level         TEXT PRIMARY KEY,
  can_do        TEXT NOT NULL,
  grammar       TEXT NOT NULL,
  vocabulary    TEXT NOT NULL,
  pronunciation TEXT NOT NULL,
  reading       TEXT NOT NULL,
  listening     TEXT NOT NULL,
  speaking      TEXT NOT NULL,
  writing       TEXT NOT NULL,
  es_pitfalls   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS articles (
  id         TEXT PRIMARY KEY,
  title      TEXT NOT NULL,
  level      TEXT,
  discipline TEXT,
  url        TEXT,
  content    TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_articles_level ON articles(level, discipline);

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
