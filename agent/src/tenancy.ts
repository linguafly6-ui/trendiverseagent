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
import { registrarMovimientoDb } from "./contabilidad";
import { crearFacturaDb, emitirFacturaDb, generarPdfFactura, getFacturaDb, listarFacturasDb, marcarPagadaDb } from "./facturas";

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
  if (request.method === "DELETE" && url.pathname.startsWith("/api/contabilidad/")) {
    const session = await authenticate(request, env);
    if (!session) return json({ error: "No autenticado" }, 401);
    const id = Number(url.pathname.split("/").pop());
    if (!Number.isInteger(id) || id <= 0) return json({ error: "id invalido" }, 400);
    await env.DB.prepare("DELETE FROM contabilidad_movimientos WHERE id = ? AND tenant_id = ?")
      .bind(id, session.tenant_id)
      .run();
    return json({ ok: true });
  }
  if (request.method === "DELETE" && url.pathname.startsWith("/api/facturas/")) {
    const session = await authenticate(request, env);
    if (!session) return json({ error: "No autenticado" }, 401);
    const id = Number(url.pathname.split("/").pop());
    if (!Number.isInteger(id) || id <= 0) return json({ error: "id invalido" }, 400);
    const f: any = await getFacturaDb(env, session.tenant_id, id);
    if (!f) return json({ error: "Factura no encontrada" }, 404);
    if (f.estado !== "borrador") return json({ error: "Solo se pueden borrar facturas en borrador" }, 400);
    await env.DB.prepare("DELETE FROM factura_lineas WHERE factura_id = ? AND tenant_id = ?")
      .bind(id, session.tenant_id)
      .run();
    await env.DB.prepare("DELETE FROM facturas WHERE id = ? AND tenant_id = ?")
      .bind(id, session.tenant_id)
      .run();
    return json({ ok: true });
  }
  if (request.method === "GET" && /^\/api\/facturas\/\d+\/pdf$/.test(url.pathname)) {
    const session = await authenticate(request, env);
    if (!session) return new Response("No autenticado", { status: 401 });
    const id = Number(url.pathname.split("/")[3]);
    const pdf = await generarPdfFactura(env, session.tenant_id, id);
    if (!pdf) return json({ error: "Factura no encontrada" }, 404);
    const f: any = await getFacturaDb(env, session.tenant_id, id);
    return new Response(pdf, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="factura-${f.numero ?? id}.pdf"`,
      },
    });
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

      case "GET /api/contabilidad/export": {
        const session = await authenticate(request, env);
        if (!session) return new Response("No autenticado", { status: 401 });
        const tenant = await getTenant(env, session.tenant_id);
        if (!tenant) return new Response("Tenant no encontrado", { status: 404 });
        const ahora = new Date();
        const mesInicio = Math.floor(ahora.getUTCMonth() / 3) * 3;
        const desdeRaw = url.searchParams.get("desde") ?? "";
        const hastaRaw = url.searchParams.get("hasta") ?? "";
        const desde = /^\d{4}-\d{2}-\d{2}$/.test(desdeRaw)
          ? desdeRaw
          : new Date(Date.UTC(ahora.getUTCFullYear(), mesInicio, 1)).toISOString().slice(0, 10);
        const hasta = /^\d{4}-\d{2}-\d{2}$/.test(hastaRaw)
          ? hastaRaw
          : new Date(Date.UTC(ahora.getUTCFullYear(), mesInicio + 3, 0)).toISOString().slice(0, 10);
        const rows: any = await env.DB.prepare(
          "SELECT fecha, tipo, concepto, categoria, contraparte, metodo_pago, factura_ref, base_cents, iva_porcentaje, iva_cents, total_cents, notas " +
            "FROM contabilidad_movimientos WHERE tenant_id = ? AND fecha >= ? AND fecha <= ? ORDER BY fecha ASC, id ASC",
        )
          .bind(tenant.id, desde, hasta)
          .all();
        const eur = (c: number) => (Number(c) / 100).toFixed(2).replace(".", ",");
        const esc = (v: any) => `"${String(v ?? "").replace(/"/g, '""')}"`;
        const lines = [
          "Fecha;Tipo;Concepto;Categoría;Contraparte;Método de pago;Referencia;Base (EUR);% IVA;IVA (EUR);Total (EUR);Notas",
        ];
        for (const r of rows.results ?? []) {
          lines.push(
            [r.fecha, r.tipo, esc(r.concepto), esc(r.categoria), esc(r.contraparte), esc(r.metodo_pago), esc(r.factura_ref), eur(r.base_cents), String(r.iva_porcentaje).replace(".", ","), eur(r.iva_cents), eur(r.total_cents), esc(r.notas)].join(";"),
          );
        }
        return new Response("﻿" + lines.join("\r\n"), {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="contabilidad-${desde}-${hasta}.csv"`,
          },
        });
      }

      case "GET /api/facturas/emisor": {
        const session = await authenticate(request, env);
        if (!session) return json({ error: "No autenticado" }, 401);
        const tenant = await getTenant(env, session.tenant_id);
        if (!tenant) return json({ error: "Tenant no encontrado" }, 404);
        const emisor: any = await env.DB.prepare(
          "SELECT nombre, nif, direccion, email, telefono, iban, texto_pie FROM factura_emisor WHERE tenant_id = ?",
        )
          .bind(tenant.id)
          .first<any>()
          .catch(() => null);
        return json({
          emisor: {
            nombre: emisor?.nombre ?? tenant.name ?? null,
            nif: emisor?.nif ?? null,
            direccion: emisor?.direccion ?? null,
            email: emisor?.email ?? tenant.email ?? null,
            telefono: emisor?.telefono ?? null,
            iban: emisor?.iban ?? null,
            texto_pie: emisor?.texto_pie ?? null,
          },
        });
      }

      case "PUT /api/facturas/emisor": {
        const session = await authenticate(request, env);
        if (!session) return json({ error: "No autenticado" }, 401);
        const tenant = await getTenant(env, session.tenant_id);
        if (!tenant) return json({ error: "Tenant no encontrado" }, 404);
        const body = (await request.json().catch(() => ({}))) as any;
        const campo = (v: any) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 300) : null);
        await env.DB.prepare(
          "INSERT INTO factura_emisor (tenant_id, nombre, nif, direccion, email, telefono, iban, texto_pie, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) " +
            "ON CONFLICT(tenant_id) DO UPDATE SET nombre = excluded.nombre, nif = excluded.nif, direccion = excluded.direccion, email = excluded.email, telefono = excluded.telefono, iban = excluded.iban, texto_pie = excluded.texto_pie, updated_at = excluded.updated_at",
        )
          .bind(
            tenant.id,
            campo(body.nombre),
            campo(body.nif),
            campo(body.direccion),
            campo(body.email),
            campo(body.telefono),
            campo(body.iban),
            campo(body.texto_pie),
            Date.now(),
          )
          .run();
        return json({ ok: true });
      }

      case "GET /api/facturas": {
        const session = await authenticate(request, env);
        if (!session) return json({ error: "No autenticado" }, 401);
        const tenant = await getTenant(env, session.tenant_id);
        if (!tenant) return json({ error: "Tenant no encontrado" }, 404);
        const eur = (c: number) => Math.round((Number(c) / 100) * 100) / 100;
        const rows: any[] = await listarFacturasDb(env, tenant.id, {
          estado: url.searchParams.get("estado") ?? undefined,
          desde: url.searchParams.get("desde") ?? undefined,
          hasta: url.searchParams.get("hasta") ?? undefined,
        });
        return json({
          facturas: rows.map((r: any) => ({
            id: r.id,
            numero: r.numero,
            estado: r.estado,
            fecha: r.fecha,
            fecha_emision: r.fecha_emision,
            vencimiento: r.vencimiento,
            cliente_nombre: r.cliente_nombre,
            subtotal_euros: eur(r.subtotal_cents),
            iva_euros: eur(r.iva_cents),
            total_euros: eur(r.total_cents),
          })),
        });
      }

      case "POST /api/facturas": {
        const session = await authenticate(request, env);
        if (!session) return json({ error: "No autenticado" }, 401);
        const tenant = await getTenant(env, session.tenant_id);
        if (!tenant) return json({ error: "Tenant no encontrado" }, 404);
        if (!accesoPermitido(tenant)) {
          return json({ error: "Necesitas una suscripcion activa para usar el asistente." }, 402);
        }
        const body = (await request.json().catch(() => ({}))) as any;
        try {
          const f: any = await crearFacturaDb(env, tenant.id, body);
          return json({ ok: true, id: f.id, numero: f.numero, estado: f.estado, total_euros: Math.round((f.total_cents / 100) * 100) / 100 }, 201);
        } catch (e: any) {
          return json({ error: String(e?.message ?? e) }, 400);
        }
      }

      case "POST /api/facturas/emitir": {
        const session = await authenticate(request, env);
        if (!session) return json({ error: "No autenticado" }, 401);
        const tenant = await getTenant(env, session.tenant_id);
        if (!tenant) return json({ error: "Tenant no encontrado" }, 404);
        if (!accesoPermitido(tenant)) {
          return json({ error: "Necesitas una suscripcion activa para usar el asistente." }, 402);
        }
        const body = (await request.json().catch(() => ({}))) as any;
        try {
          const f: any = await emitirFacturaDb(env, tenant.id, Number(body.id));
          return json({ ok: true, id: f.id, numero: f.numero, estado: f.estado, total_euros: Math.round((f.total_cents / 100) * 100) / 100 });
        } catch (e: any) {
          return json({ error: String(e?.message ?? e) }, 400);
        }
      }

      case "POST /api/facturas/pagada": {
        const session = await authenticate(request, env);
        if (!session) return json({ error: "No autenticado" }, 401);
        const tenant = await getTenant(env, session.tenant_id);
        if (!tenant) return json({ error: "Tenant no encontrado" }, 404);
        if (!accesoPermitido(tenant)) {
          return json({ error: "Necesitas una suscripcion activa para usar el asistente." }, 402);
        }
        const body = (await request.json().catch(() => ({}))) as any;
        try {
          const f: any = await marcarPagadaDb(env, tenant.id, Number(body.id));
          return json({ ok: true, id: f.id, numero: f.numero, estado: f.estado, total_euros: Math.round((f.total_cents / 100) * 100) / 100 });
        } catch (e: any) {
          return json({ error: String(e?.message ?? e) }, 400);
        }
      }

      case "GET /api/contabilidad": {
        const session = await authenticate(request, env);
        if (!session) return json({ error: "No autenticado" }, 401);
        const tenant = await getTenant(env, session.tenant_id);
        if (!tenant) return json({ error: "Tenant no encontrado" }, 404);
        const ahora = new Date();
        const mesInicio = Math.floor(ahora.getUTCMonth() / 3) * 3;
        const desdeRaw = url.searchParams.get("desde") ?? "";
        const hastaRaw = url.searchParams.get("hasta") ?? "";
        const desde = /^\d{4}-\d{2}-\d{2}$/.test(desdeRaw)
          ? desdeRaw
          : new Date(Date.UTC(ahora.getUTCFullYear(), mesInicio, 1)).toISOString().slice(0, 10);
        const hasta = /^\d{4}-\d{2}-\d{2}$/.test(hastaRaw)
          ? hastaRaw
          : new Date(Date.UTC(ahora.getUTCFullYear(), mesInicio + 3, 0)).toISOString().slice(0, 10);
        const rows: any = await env.DB.prepare(
          "SELECT id, fecha, tipo, concepto, categoria, base_cents, iva_porcentaje, iva_cents, total_cents, metodo_pago, contraparte, factura_ref, notas " +
            "FROM contabilidad_movimientos WHERE tenant_id = ? AND fecha >= ? AND fecha <= ? ORDER BY fecha DESC, id DESC LIMIT 500",
        )
          .bind(tenant.id, desde, hasta)
          .all();
        const eur = (c: number) => Math.round((Number(c) / 100) * 100) / 100;
        const movimientos = (rows.results ?? []).map((r: any) => ({
          id: r.id,
          fecha: r.fecha,
          tipo: r.tipo,
          concepto: r.concepto,
          categoria: r.categoria,
          base_euros: eur(r.base_cents),
          iva_porcentaje: r.iva_porcentaje,
          iva_euros: eur(r.iva_cents),
          total_euros: eur(r.total_cents),
          metodo_pago: r.metodo_pago,
          contraparte: r.contraparte,
          factura_ref: r.factura_ref,
          notas: r.notas,
        }));
        const suma = (tipo: string, campo: string) =>
          Math.round(movimientos.filter((m: any) => m.tipo === tipo).reduce((acc: number, m: any) => acc + Number(m[campo] ?? 0), 0) * 100) / 100;
        return json({
          periodo: { desde, hasta },
          resumen: {
            ingresos_total_euros: suma("ingreso", "total_euros"),
            gastos_total_euros: suma("gasto", "total_euros"),
            iva_repercutido_euros: suma("ingreso", "iva_euros"),
            iva_deducible_euros: suma("gasto", "iva_euros"),
            beneficio_euros: Math.round((suma("ingreso", "total_euros") - suma("gasto", "total_euros")) * 100) / 100,
          },
          movimientos,
        });
      }

      case "POST /api/contabilidad": {
        const session = await authenticate(request, env);
        if (!session) return json({ error: "No autenticado" }, 401);
        const tenant = await getTenant(env, session.tenant_id);
        if (!tenant) return json({ error: "Tenant no encontrado" }, 404);
        if (!accesoPermitido(tenant)) {
          return json({ error: "Necesitas una suscripcion activa para usar el asistente." }, 402);
        }
        const body = (await request.json().catch(() => ({}))) as any;
        if (!["ingreso", "gasto"].includes(body.tipo) || !String(body.concepto ?? "").trim() || !(Number(body.total_euros) > 0)) {
          return json({ error: "tipo, concepto y total_euros son obligatorios" }, 400);
        }
        const r = await registrarMovimientoDb(env, tenant.id, { ...body, origen: "formulario" });
        return json({ ok: true, id: r.id }, 201);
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

