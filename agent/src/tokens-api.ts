import { json } from "./auth";
import { encryptToken } from "./crypto";

export async function saveToken(request: Request, env: any, session: any): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as {
    provider?: string;
    token?: string;
  };

  const provider = String(body.provider ?? "").trim();
  const token = String(body.token ?? "").trim();

  if (!provider || !token) {
    return json({ error: "provider y token obligatorios" }, 400);
  }

  if (provider === "stripe" && !token.startsWith("sk_")) {
    return json({ error: "Stripe necesita la clave secreta (sk_...), no la publica (pk_...)" }, 400);
  }

  if (!["github", "stripe"].includes(provider)) {
    return json({ error: "Proveedor no soportado" }, 400);
  }

  if (!env.TOKEN_ENCRYPTION_KEY) {
    return json({ error: "Falta TOKEN_ENCRYPTION_KEY en el Worker" }, 500);
  }

  const cifrado = await encryptToken(env.TOKEN_ENCRYPTION_KEY, token);
  const id = session.tenant_id + "|" + provider;

  await env.DB.prepare(
    "INSERT OR REPLACE INTO connector_tokens (id, tenant_id, provider, token, created_at) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(id, session.tenant_id, provider, cifrado, Date.now())
    .run();

  return json({ ok: true });
}

export async function listTokens(env: any, session: any): Promise<Response> {
  const rows = await env.DB.prepare(
    "SELECT provider, created_at FROM connector_tokens WHERE tenant_id = ?",
  )
    .bind(session.tenant_id)
    .all();

  return json({ connected: rows.results ?? [] });
}

export async function deleteToken(env: any, session: any, provider: string): Promise<Response> {
  await env.DB.prepare("DELETE FROM connector_tokens WHERE tenant_id = ? AND provider = ?")
    .bind(session.tenant_id, provider)
    .run();
  return json({ ok: true });
}
