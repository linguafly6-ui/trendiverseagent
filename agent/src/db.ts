import { generateApiKey, randomId, sha256Hex } from "./auth";

export interface Tenant {
  id: string;
  name: string;
  email: string;
  plan: string;
  monthly_neuron_quota: number;
  model: string;
  system_prompt: string;
  guardrails_enabled: number;
  subscription_status: string;
  created_at: number;
}

export const DEFAULT_MODEL = "@cf/zai-org/glm-4.7-flash";
const DEFAULT_QUOTA = 20000; // neuronas/mes del plan free (el pago sube a 100000)
const NEURONS_PER_1K_INPUT = 4;
const NEURONS_PER_1K_OUTPUT = 12;

export function estimateNeurons(i: number, o: number): number {
  return (i / 1000) * NEURONS_PER_1K_INPUT + (o / 1000) * NEURONS_PER_1K_OUTPUT;
}

function periodStart(now = Date.now()): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
}

export function currentPeriod(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 7);
}

export async function getTenant(env: any, id: string): Promise<Tenant | null> {
  return await env.DB.prepare("SELECT * FROM tenants WHERE id = ?").bind(id).first<Tenant>();
}

export async function createTenant(env: any, input: { name: string; email: string; quota?: number }) {
  const id = randomId(16);
  await env.DB.prepare(
    `INSERT INTO tenants (id, name, email, plan, monthly_neuron_quota, model, subscription_status, created_at)
     VALUES (?, ?, ?, 'free', ?, ?, 'active', ?)`,
  )
    .bind(id, input.name, input.email, input.quota ?? DEFAULT_QUOTA, DEFAULT_MODEL, Date.now())
    .run();
  const apiKey = await issueApiKey(env, id, "default");
  return { tenant: (await getTenant(env, id))!, apiKey };
}

export async function updateTenantSettings(env: any, tenantId: string, patch: Record<string, unknown>) {
  const fields: string[] = [];
  const values: unknown[] = [];
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    fields.push(`${k} = ?`);
    values.push(v);
  }
  if (!fields.length) return;
  values.push(tenantId);
  await env.DB.prepare(`UPDATE tenants SET ${fields.join(", ")} WHERE id = ?`).bind(...values).run();
}

export async function issueApiKey(env: any, tenantId: string, label = "default"): Promise<string> {
  const apiKey = generateApiKey();
  await env.DB.prepare(
    `INSERT INTO api_keys (id, tenant_id, key_hash, label, created_at) VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(randomId(12), tenantId, await sha256Hex(apiKey), label, Date.now())
    .run();
  return apiKey;
}

export async function tenantIdForApiKey(env: any, apiKey: string): Promise<string | null> {
  const row = await env.DB.prepare(
    `SELECT tenant_id FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL`,
  )
    .bind(await sha256Hex(apiKey))
    .first<{ tenant_id: string }>();
  return row?.tenant_id ?? null;
}

export const SESSION_MAX_AGE = 60 * 60 * 24 * 7;

export async function createSession(env: any, tenantId: string): Promise<string> {
  const id = randomId(24);
  const now = Date.now();
  await env.DB.prepare(`INSERT INTO sessions (id, tenant_id, created_at, expires_at) VALUES (?, ?, ?, ?)`)
    .bind(id, tenantId, now, now + SESSION_MAX_AGE * 1000)
    .run();
  return id;
}

export async function getSession(env: any, id: string) {
  return await env.DB.prepare(`SELECT * FROM sessions WHERE id = ? AND expires_at > ?`)
    .bind(id, Date.now())
    .first<{ id: string; tenant_id: string; expires_at: number }>();
}

export async function deleteSession(env: any, id: string) {
  await env.DB.prepare(`DELETE FROM sessions WHERE id = ?`).bind(id).run();
}

export async function recordUsage(env: any, input: {
  tenantId: string; conversationId?: string; model: string; inputTokens: number; outputTokens: number;
}) {
  await env.DB.prepare(
    `INSERT INTO usage_events (tenant_id, conversation_id, model, input_tokens, output_tokens, neurons, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      input.tenantId, input.conversationId ?? null, input.model,
      input.inputTokens, input.outputTokens,
      estimateNeurons(input.inputTokens, input.outputTokens), Date.now(),
    )
    .run();
}

export async function getUsageSummary(env: any, tenant: Tenant) {
  const row = await env.DB.prepare(
    `SELECT COALESCE(SUM(input_tokens),0) AS input_tokens,
            COALESCE(SUM(output_tokens),0) AS output_tokens,
            COALESCE(SUM(neurons),0) AS neurons,
            COUNT(*) AS requests
     FROM usage_events WHERE tenant_id = ? AND created_at >= ?`,
  )
    .bind(tenant.id, periodStart())
    .first<any>();
  const used = row?.neurons ?? 0;
  return {
    period: currentPeriod(),
    input_tokens: row?.input_tokens ?? 0,
    output_tokens: row?.output_tokens ?? 0,
    neurons: Math.round(used * 100) / 100,
    quota: tenant.monthly_neuron_quota,
    remaining: Math.max(0, Math.round((tenant.monthly_neuron_quota - used) * 100) / 100),
    requests: row?.requests ?? 0,
  };
}

export async function checkQuota(env: any, tenant: Tenant) {
  const row = await env.DB.prepare(
    `SELECT COALESCE(SUM(neurons),0) AS neurons FROM usage_events WHERE tenant_id = ? AND created_at >= ?`,
  )
    .bind(tenant.id, periodStart())
    .first<{ neurons: number }>();
  const used = row?.neurons ?? 0;
  return { allowed: used < tenant.monthly_neuron_quota, used, limit: tenant.monthly_neuron_quota };
}
