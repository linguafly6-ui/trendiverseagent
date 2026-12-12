import { requestPassword, loginWithPassword, signupWithPassword, resendVerification } from "./password-auth";
import { handleTranscribe, handleTts } from "./voice";
import { deleteToken, listTokens, saveToken } from "./tokens-api";
import { addConnector, listConnectors, removeConnector } from "./connectors-api";
import { getPost, listPosts, upsertPost } from "./blog";
import { handleStripeWebhook } from "./stripe";
import { requestMagicLink, verifyMagicLink } from "./magic-link";
import { routeAgentRequest } from "agents";
import { clearSessionCookie, json, parseCookies, sessionCookie } from "./auth";
import {
  SESSION_MAX_AGE, checkQuota, createSession, createTenant, deleteSession,
  getSession, getTenant, getUsageSummary, issueApiKey, recordUsage,
  tenantIdForApiKey, updateTenantSettings, type Tenant,
} from "./db";

const AGENT_NAME = "chat-agent";

/** Acceso permitido: suscripcion activa o plan gratuito (sujeto a cuota). */
export function accesoPermitido(tenant: Tenant): boolean {
  return tenant.subscription_status === "active" || tenant.plan === "free";
}

export async function authenticate(request: Request, env: any) {
  const cookies = parseCookies(request.headers.get("Cookie"));
  if (cookies.sid) {
    const s = await getSession(env, cookies.sid);
    if (s) return s;
  }
  const auth = request.headers.get("Authorization");
  if (auth?.startsWith("Bearer ")) {
    const tenantId = await tenantIdForApiKey(env, auth.slice(7).trim());
    if (tenantId) return { id: "bearer", tenant_id: tenantId, expires_at: Date.now() + 60000 };
  }
  return null;
}

/** Resuelve el tenant del Durable Object y valida la cuota antes de gastar neuronas. */
export async function resolveTenant(agent: any): Promise<Tenant | Response> {
  const tenantId = String(agent.name).split("__")[0];
  const tenant = await getTenant(agent.env, tenantId);
  if (!tenant) return new Response("Tenant no encontrado", { status: 403 });

  // Muro de suscripcion: sin plan activo ni gratuito no se gasta ni una neurona.
  if (!accesoPermitido(tenant)) {
    return new Response(
      "Necesitas una suscripcion activa para usar el asistente.",
      { status: 402, headers: { "content-type": "text/plain; charset=utf-8" } },
    );
  }

  const quota = await checkQuota(agent.env, tenant);
  if (!quota.allowed) {
    return new Response(
      `Cuota mensual agotada (${Math.round(quota.used)}/${quota.limit} neuronas).`,
      { status: 402, headers: { "content-type": "text/plain; charset=utf-8" } },
    );
  }
  return tenant;
}

export { recordUsage };

export async function handleAgent(request: Request, env: any, url: URL): Promise<Response> {
  const session = await authenticate(request, env);
  if (!session) return new Response("Unauthorized", { status: 401 });

  const match = url.pathname.match(/^\/agents\/([^/]+)\/([^/]+)(\/.*)?$/);
  if (!match) return new Response("Not found", { status: 404 });
  const [, agentName, conversationId, rest = ""] = match;
  if (agentName !== AGENT_NAME) {
    return new Response(`Agente desconocido: ${agentName}`, { status: 404 });
  }

  const prefix = session.tenant_id + "__";

  // Si el cliente ya incluye el tenant en el nombre, pasamos la peticion
  // ORIGINAL: asi no se pierde la cabecera Upgrade del WebSocket.
  if (conversationId.startsWith(prefix)) {
    const routed = await routeAgentRequest(request, env);
    return routed ?? new Response("Not found", { status: 404 });
  }

  // Compatibilidad: si viene sin tenant, reescribimos (solo HTTP)
  const rewritten = new URL(url.toString());
  rewritten.pathname = `/agents/${agentName}/${prefix}${conversationId}${rest}`;

  const routed = await routeAgentRequest(new Request(rewritten, request), env);
  return routed ?? new Response("Not found", { status: 404 });
}

export async function handleApi(request: Request, env: any, url: URL): Promise<Response> {
  const route = `${request.method} ${url.pathname}`;

  // Blog publico
  if (request.method === "GET" && url.pathname === "/api/blog") {
    return listPosts(env, url);
  }
  if (request.method === "GET" && url.pathname.startsWith("/api/blog/")) {
    return getPost(env, url.pathname.slice("/api/blog/".length));
  }
  try {
    switch (route) {
      case "POST /api/signup": {
        if (!env.ADMIN_TOKEN || request.headers.get("X-Admin-Token") !== env.ADMIN_TOKEN) {
          return json({ error: "No autorizado" }, 401);
        }
        const body = (await request.json()) as { name?: string; email?: string; quota?: number };
        if (!body.name || !body.email) return json({ error: "name y email obligatorios" }, 400);
        const { tenant, apiKey } = await createTenant(env, body as any);
        return json({ tenant, apiKey }, 201);
      }

      case "POST /api/admin/activate": {
        if (!env.ADMIN_TOKEN || request.headers.get("X-Admin-Token") !== env.ADMIN_TOKEN) {
          return json({ error: "No autorizado" }, 401);
        }
        const body = (await request.json()) as {
          tenantId?: string;
          days?: number;
          status?: string;
        };
        if (!body.tenantId) return json({ error: "tenantId obligatorio" }, 400);

        const status = body.status ?? "active";
        const days = body.days ?? 30;
        const until = Date.now() + days * 86_400_000;

        await env.DB.prepare(
          "UPDATE tenants SET subscription_status = ?, current_period_end = ? WHERE id = ?",
        )
          .bind(status, until, body.tenantId)
          .run();

        return json({
          ok: true,
          tenantId: body.tenantId,
          status,
          until: new Date(until).toISOString(),
        });
      }

      case "POST /api/webhooks/stripe": {
        return handleStripeWebhook(request, env);
      }

      case "GET /api/tokens": {
        const session = await authenticate(request, env);
        if (!session) return json({ error: "No autenticado" }, 401);
        return listTokens(env, session);
      }

      case "POST /api/tokens": {
        const session = await authenticate(request, env);
        if (!session) return json({ error: "No autenticado" }, 401);
        return saveToken(request, env, session);
      }

      case "DELETE /api/tokens": {
        const session = await authenticate(request, env);
        if (!session) return json({ error: "No autenticado" }, 401);
        return deleteToken(env, session, url.searchParams.get("provider") ?? "");
      }
      case "POST /api/transcribe": {
        const session = await authenticate(request, env);
        if (!session) return json({ error: "No autenticado" }, 401);
        return handleTranscribe(request, env);
      }

      case "POST /api/tts": {
        const session = await authenticate(request, env);
        if (!session) return json({ error: "No autenticado" }, 401);
        return handleTts(request, env);
      }
      case "GET /api/connectors": {
        const session = await authenticate(request, env);
        if (!session) return json({ error: "No autenticado" }, 401);
        return listConnectors(env, session);
      }

      case "POST /api/connectors": {
        const session = await authenticate(request, env);
        if (!session) return json({ error: "No autenticado" }, 401);
        return addConnector(request, env, session);
      }

      case "DELETE /api/connectors": {
        const session = await authenticate(request, env);
        if (!session) return json({ error: "No autenticado" }, 401);
        return removeConnector(env, session, url.searchParams.get("url") ?? "");
      }
      case "GET /api/access": {
        const session = await authenticate(request, env);
        if (!session) return json({ allowed: false, reason: "anon" }, 401);
        const tenant = await getTenant(env, session.tenant_id);
        if (!tenant) return json({ allowed: false, reason: "no_tenant" }, 403);
        const esAdmin = String(tenant.email).toLowerCase() === "info@trendiverse.org";
        const allowed = esAdmin || accesoPermitido(tenant);
        return json({ allowed, status: tenant.subscription_status, plan: tenant.plan });
      }
      case "POST /api/admin/blog": {
        if (!env.ADMIN_TOKEN || request.headers.get("X-Admin-Token") !== env.ADMIN_TOKEN) {
          return json({ error: "No autorizado" }, 401);
        }
        return upsertPost(request, env);
      }

      case "POST /api/auth/password/signup": {
        return signupWithPassword(request, env);
      }
      case "POST /api/auth/password/request": {
        return requestPassword(request, env);
      }
      case "POST /api/auth/password/resend-verification": {
        return resendVerification(request, env);
      }

      case "POST /api/auth/password/login": {
        return loginWithPassword(request, env);
      }
      case "POST /api/auth/request": {
        return requestMagicLink(request, env);
      }

      case "GET /api/auth/verify": {
        return verifyMagicLink(request, env);
      }

      case "POST /api/login": {
        const body = (await request.json()) as { apiKey?: string };
        if (!body.apiKey) return json({ error: "apiKey obligatoria" }, 400);
        const tenantId = await tenantIdForApiKey(env, body.apiKey);
        if (!tenantId) return json({ error: "API key invalida" }, 401);
        const sid = await createSession(env, tenantId);
        return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(sid, SESSION_MAX_AGE) });
      }

      case "POST /api/logout": {
        const cookies = parseCookies(request.headers.get("Cookie"));
        if (cookies.sid) await deleteSession(env, cookies.sid);
        return json({ ok: true }, 200, { "Set-Cookie": clearSessionCookie() });
      }

      case "GET /api/me": {
        const session = await authenticate(request, env);
        if (!session) return json({ error: "No autenticado" }, 401);
        const tenant = await getTenant(env, session.tenant_id);
        if (!tenant) return json({ error: "Tenant no encontrado" }, 404);
        return json({
          tenant: { id: tenant.id, name: tenant.name, email: tenant.email, plan: tenant.plan, model: tenant.model },
          usage: await getUsageSummary(env, tenant),
        });
      }

      case "POST /api/chat-http": {
        const session = await authenticate(request, env);
        if (!session) return json({ error: "No autenticado" }, 401);
        const tenant = await getTenant(env, session.tenant_id);
        if (!tenant) return json({ error: "Tenant no encontrado" }, 404);
        if (!accesoPermitido(tenant)) {
          return json({ error: "Necesitas una suscripcion activa para usar el asistente." }, 402);
        }
        const quota = await checkQuota(env, tenant);
        if (!quota.allowed) {
          return json({ error: `Cuota mensual agotada (${Math.round(quota.used)}/${quota.limit} neuronas).` }, 402);
        }
        const body = (await request.json().catch(() => ({}))) as { id?: string; messages?: any[] };
        const chatId = String(body.id ?? "httpchat").replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 80) || "httpchat";
        const stub: any = env.ChatAgent.getByName(`${tenant.id}__${chatId}`);
        const resultado: any = await stub.chatHttp(
          JSON.stringify({ messages: Array.isArray(body.messages) ? body.messages : [] }),
        );
        if (resultado?.error && !resultado?.text) {
          return json({ error: resultado.error }, 502);
        }
        return json({ text: resultado?.text ?? "" });
      }

      case "PATCH /api/settings": {
        const session = await authenticate(request, env);
        if (!session) return json({ error: "No autenticado" }, 401);
        await updateTenantSettings(env, session.tenant_id, (await request.json()) as any);
        return json({ ok: true });
      }

      case "POST /api/keys": {
        const session = await authenticate(request, env);
        if (!session) return json({ error: "No autenticado" }, 401);
        const body = (await request.json().catch(() => ({}))) as { label?: string };
        return json({ apiKey: await issueApiKey(env, session.tenant_id, body.label ?? "default") }, 201);
      }

      default:
        return json({ error: "Not found" }, 404);
    }
  } catch (err) {
    console.error("api error", route, err);
    return json({ error: "Error interno" }, 500);
  }
}

