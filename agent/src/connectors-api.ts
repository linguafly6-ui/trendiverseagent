import { json } from "./auth";
import { MCP_CATALOG, findCatalogEntry } from "./connectors";

export async function listConnectors(env: any, session: any): Promise<Response> {
  const mcpRows = await env.DB.prepare(
    "SELECT url FROM mcp_servers WHERE tenant_id = ? AND enabled = 1",
  )
    .bind(session.tenant_id)
    .all();

  const tokenRows = await env.DB.prepare(
    "SELECT provider FROM connector_tokens WHERE tenant_id = ?",
  )
    .bind(session.tenant_id)
    .all();

  const mcpConnected = new Set((mcpRows.results ?? []).map((r: any) => r.url));
  const tokenConnected = new Set((tokenRows.results ?? []).map((r: any) => r.provider));

  return json({
    catalog: MCP_CATALOG.map((e) => ({
      ...e,
      connected:
        e.auth === "token" ? tokenConnected.has(e.id) : mcpConnected.has(e.url),
    })),
  });
}

export async function addConnector(request: Request, env: any, session: any): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as { url?: string };
  const entry = findCatalogEntry(String(body.url ?? ""));

  if (!entry) return json({ error: "Conector no permitido" }, 400);
  if (entry.auth === "token") {
    return json({ error: "Este conector usa token, no MCP" }, 400);
  }

  const id = session.tenant_id + "|" + entry.url;

  await env.DB.prepare(
    "INSERT OR REPLACE INTO mcp_servers (id, tenant_id, name, url, enabled, created_at) VALUES (?, ?, ?, ?, 1, ?)",
  )
    .bind(id, session.tenant_id, entry.name, entry.url, Date.now())
    .run();

  return json({ ok: true, reload: true });
}

export async function removeConnector(env: any, session: any, url: string): Promise<Response> {
  await env.DB.prepare("DELETE FROM mcp_servers WHERE tenant_id = ? AND url = ?")
    .bind(session.tenant_id, url)
    .run();

  return json({ ok: true, reload: true });
}
