CREATE TABLE IF NOT EXISTS keywords (
  keyword      TEXT PRIMARY KEY,
  impressions  INTEGER NOT NULL DEFAULT 0,
  trend        TEXT,
  cluster      TEXT,
  intent       TEXT,
  status       TEXT NOT NULL DEFAULT 'idea',
  article_slug TEXT,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_keywords_vol ON keywords(impressions DESC);
CREATE INDEX IF NOT EXISTS idx_keywords_status ON keywords(status);
