CREATE TABLE IF NOT EXISTS lesson_sessions (
  id         TEXT PRIMARY KEY,
  tenant_id  TEXT NOT NULL,
  level      TEXT NOT NULL,
  discipline TEXT NOT NULL,
  phase      TEXT NOT NULL DEFAULT 'review',
  payload    TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_tenant ON lesson_sessions(tenant_id, updated_at);
