CREATE TABLE IF NOT EXISTS blog_posts (
  slug         TEXT PRIMARY KEY,
  title        TEXT NOT NULL,
  description  TEXT NOT NULL,
  content      TEXT NOT NULL,
  tag          TEXT NOT NULL DEFAULT 'IA',
  reading_time INTEGER NOT NULL DEFAULT 5,
  published_at INTEGER NOT NULL,
  draft        INTEGER NOT NULL DEFAULT 0,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_blog_published ON blog_posts(draft, published_at);
