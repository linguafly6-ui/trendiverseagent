CREATE TABLE IF NOT EXISTS tenants (
  id                   TEXT PRIMARY KEY,
  name                 TEXT NOT NULL,
  email                TEXT NOT NULL,
  plan                 TEXT NOT NULL DEFAULT 'free',
  monthly_neuron_quota INTEGER NOT NULL DEFAULT 100000,
  model                TEXT NOT NULL DEFAULT '@cf/zai-org/glm-4.7-flash',
  system_prompt        TEXT NOT NULL DEFAULT 'Eres un asistente util y conciso. Responde en el idioma del usuario.',
  guardrails_enabled   INTEGER NOT NULL DEFAULT 1,
  subscription_status  TEXT NOT NULL DEFAULT 'inactive',
  trial_ends_at        INTEGER,
  billing_customer_id  TEXT,
  current_period_end   INTEGER,
  created_at           INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS api_keys (
  id         TEXT PRIMARY KEY,
  tenant_id  TEXT NOT NULL,
  key_hash   TEXT NOT NULL UNIQUE,
  label      TEXT,
  created_at INTEGER NOT NULL,
  revoked_at INTEGER
);

CREATE TABLE IF NOT EXISTS sessions (
  id         TEXT PRIMARY KEY,
  tenant_id  TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_tenant ON sessions(tenant_id);

CREATE TABLE IF NOT EXISTS usage_events (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id       TEXT NOT NULL,
  conversation_id TEXT,
  model           TEXT NOT NULL,
  input_tokens    INTEGER NOT NULL DEFAULT 0,
  output_tokens   INTEGER NOT NULL DEFAULT 0,
  neurons         REAL NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usage_tenant_time ON usage_events(tenant_id, created_at);
