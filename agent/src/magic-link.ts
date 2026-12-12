import { json, randomId, sessionCookie, sha256Hex } from "./auth";
import { SESSION_MAX_AGE, createSession, createTenant } from "./db";

const TTL_MINUTES = 15;

async function sendEmail(env: any, to: string, link: string) {
  const subject = "Tu enlace de acceso a Trendiverse";
  const text = `Entra en Trendiverse con este enlace (caduca en ${TTL_MINUTES} minutos):\n\n${link}`;
  const html = `
    <div style="font-family:system-ui,sans-serif;max-width:520px;margin:0 auto;padding:32px;background:#0a0d13;color:#e9eef7;border-radius:14px">
      <h1 style="font-size:20px;margin:0 0 12px">Entra en Trendiverse</h1>
      <p style="color:#8b96ad;font-size:14px;margin:0 0 24px">
        Pulsa el botón para acceder. El enlace caduca en ${TTL_MINUTES} minutos y solo sirve una vez.
      </p>
      <a href="${link}" style="display:inline-block;padding:12px 22px;border-radius:10px;background:linear-gradient(135deg,#5b8cff,#22d3ee);color:#05070d;font-weight:700;text-decoration:none">
        Entrar
      </a>
      <p style="color:#5c6675;font-size:12px;margin:24px 0 0">
        Si no has pedido este acceso, ignora el mensaje.
      </p>
    </div>`;

  if (env.RESEND_API_KEY) {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "Trendiverse <hola@trendiverse.org>",
        to: [to],
        subject,
        html,
        text,
      }),
    });
    return;
  }

  if (env.SEND_EMAIL) {
    await env.SEND_EMAIL.send({
      from: "hola@trendiverse.org",
      to,
      subject,
      html,
      text,
    });
    return;
  }

  console.log("MAGIC LINK (sin proveedor de email):", link);
}

export async function requestMagicLink(request: Request, env: any): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as { email?: string };
  const email = String(body.email ?? "").trim().toLowerCase();

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return json({ error: "Email no valido" }, 400);
  }

  const token = randomId(32);
  const hash = await sha256Hex(token);
  const now = Date.now();

  await env.DB.prepare(
    "INSERT INTO auth_tokens (token_hash, email, expires_at, created_at) VALUES (?, ?, ?, ?)",
  )
    .bind(hash, email, now + TTL_MINUTES * 60_000, now)
    .run();

  const origin = new URL(request.url).origin;
  const link = `${origin}/api/auth/verify?token=${token}`;

  await sendEmail(env, email, link);

  // Respuesta identica exista o no la cuenta: no revelamos informacion.
  return json({ ok: true });
}

export async function verifyMagicLink(request: Request, env: any): Promise<Response> {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  if (!token) return new Response("Enlace no valido", { status: 400 });

  const hash = await sha256Hex(token);
  const row = await env.DB.prepare(
    "SELECT * FROM auth_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?",
  )
    .bind(hash, Date.now())
    .first<any>();

  if (!row) {
    return new Response("El enlace ha caducado o ya se ha usado.", {
      status: 400,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  await env.DB.prepare("UPDATE auth_tokens SET used_at = ? WHERE token_hash = ?")
    .bind(Date.now(), hash)
    .run();

  let tenant = await env.DB.prepare("SELECT * FROM tenants WHERE email = ?")
    .bind(row.email)
    .first<any>();

  if (!tenant) {
    const created = await createTenant(env, {
      name: row.email.split("@")[0],
      email: row.email,
    });
    tenant = created.tenant;
  }

  // Abrir el enlace demuestra control del buzon: la cuenta queda verificada
  // (vale para el correo de verificacion del registro y para el magic link).
  await env.DB.prepare("UPDATE tenants SET email_verified = 1 WHERE id = ?")
    .bind(tenant.id)
    .run();

  const sessionId = await createSession(env, tenant.id);

  return new Response(null, {
    status: 302,
    headers: {
      Location: "/",
      "Set-Cookie": sessionCookie(sessionId, SESSION_MAX_AGE),
    },
  });
}
