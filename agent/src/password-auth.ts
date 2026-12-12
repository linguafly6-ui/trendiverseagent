import { json, randomId, sessionCookie, sha256Hex } from "./auth";
import { SESSION_MAX_AGE, createSession } from "./db";

const ADMIN_EMAIL = "info@trendiverse.org";
const REMEMBER_MAX_AGE = 60 * 60 * 24 * 30; // 30 dias

function generarPassword(): string {
  const palabras = [
    "azul", "verde", "rojo", "luna", "sol", "mar", "rio", "monte",
    "nube", "viento", "piedra", "fuego", "cielo", "tierra", "campo",
  ];
  const a = palabras[Math.floor(Math.random() * palabras.length)];
  const b = palabras[Math.floor(Math.random() * palabras.length)];
  const n = Math.floor(1000 + Math.random() * 9000);
  return a + "-" + b + "-" + n;
}

async function hashPassword(salt: string, password: string): Promise<string> {
  return await sha256Hex(salt + ":" + password);
}

async function enviarEmail(env: any, to: string, password: string) {
  const subject = "Tu acceso a Trendiverse";
  const text =
    "Tu contrasena de acceso a Trendiverse es: " + password +
    "\n\nEntra en https://app.trendiverse.org con tu email y esta contrasena." +
    "\n\nSi no has pedido este acceso, ignora este mensaje.";

  const html =
    '<div style="font-family:system-ui,sans-serif;max-width:520px;margin:0 auto;padding:32px;background:#0a0b0f;color:#e8eaf0;border-radius:14px">' +
    '<h1 style="font-size:20px;margin:0 0 12px">Tu acceso a Trendiverse</h1>' +
    '<p style="color:#8b93a5;font-size:14px;margin:0 0 20px">Usa esta contrasena junto a tu email para entrar.</p>' +
    '<div style="padding:16px;border-radius:10px;background:#171a21;border:1px solid #262b36;font-family:monospace;font-size:18px;letter-spacing:.05em;text-align:center">' +
    password +
    "</div>" +
    '<p style="color:#5c6478;font-size:12px;margin:24px 0 0">Si no has pedido este acceso, ignora este mensaje.</p>' +
    "</div>";

  if (env.RESEND_API_KEY) {
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + env.RESEND_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "Trendiverse <info@trendiverse.org>",
        to: [to],
        subject,
        html,
        text,
      }),
    });
    console.log("VERIFY: resend status", resp.status, (await resp.text()).slice(0, 200));
    return;
  }

  console.log("PASSWORD (sin proveedor de email):", to, password);
}

/** Genera una contrasena nueva y la envia por email. */
export async function requestPassword(request: Request, env: any): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as { email?: string };
  const email = String(body.email ?? "").trim().toLowerCase();

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return json({ error: "Email no valido" }, 400);
  }

  const tenant = await env.DB.prepare(
    "SELECT id FROM tenants WHERE lower(email) = ?",
  )
    .bind(email)
    .first<any>();

  // Respuesta identica exista o no: no revelamos informacion
  if (!tenant) return json({ ok: true });

  const password = generarPassword();
  const salt = randomId(8);
  const hash = await hashPassword(salt, password);

  await env.DB.prepare(
    "UPDATE tenants SET password_hash = ?, password_salt = ? WHERE id = ?",
  )
    .bind(hash, salt, tenant.id)
    .run();

  // Recibir la contrasena en el correo demuestra control del buzon:
  // la cuenta queda verificada (si no, el login rebota a "verifica tu email").
  await env.DB.prepare("UPDATE tenants SET email_verified = 1 WHERE id = ?")
    .bind(tenant.id)
    .run();

  await enviarEmail(env, email, password);

  return json({ ok: true });
}

/** Login con email y contrasena. */
export async function loginWithPassword(request: Request, env: any): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as {
    email?: string;
    password?: string;
    remember?: boolean;
  };

  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "").trim();
  const remember = body.remember === true;

  if (!email || !password) {
    return json({ error: "Email y contrasena obligatorios" }, 400);
  }

  const tenant = await env.DB.prepare(
    "SELECT * FROM tenants WHERE lower(email) = ?",
  )
    .bind(email)
    .first<any>();

  if (!tenant || !tenant.password_hash || !tenant.password_salt) {
    return json({ error: "Credenciales incorrectas" }, 401);
  }

  const hash = await hashPassword(tenant.password_salt, password);

  if (hash !== tenant.password_hash) {
    return json({ error: "Credenciales incorrectas" }, 401);
  }

  if (!tenant.email_verified && email !== ADMIN_EMAIL) {
    return json({ error: "email_not_verified" }, 403);
  }

  const esAdmin = email === ADMIN_EMAIL;
  const acceso =
    tenant.subscription_status === "active" || tenant.plan === "free";

  if (!esAdmin && !acceso) {
    return json({ error: "subscription_required" }, 402);
  }

  const sessionId = await createSession(env, tenant.id);
  const maxAge = remember ? REMEMBER_MAX_AGE : SESSION_MAX_AGE;

  return json(
    { ok: true, admin: esAdmin },
    200,
    { "Set-Cookie": sessionCookie(sessionId, maxAge) },
  );
}

/** Crea una cuenta nueva con email y contrasena. */
export async function signupWithPassword(request: Request, env: any): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as {
    email?: string;
    password?: string;
  };

  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "").trim();

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return json({ error: "Email no valido" }, 400);
  }

  if (password.length < 8) {
    return json({ error: "La contrasena debe tener al menos 8 caracteres" }, 400);
  }

  const existe = await env.DB.prepare(
    "SELECT id FROM tenants WHERE lower(email) = ?",
  )
    .bind(email)
    .first<any>();

  if (existe) {
    return json({ error: "Ya existe una cuenta con ese email" }, 409);
  }

  const id = randomId(16);
  const salt = randomId(8);
  const hash = await hashPassword(salt, password);
  const now = Date.now();

  await env.DB.prepare(
    "INSERT INTO tenants (id, name, email, plan, monthly_neuron_quota, model, system_prompt, subscription_status, email_verified, password_hash, password_salt, created_at) " +
      "VALUES (?, ?, ?, 'free', 20000, '@cf/openai/gpt-oss-120b', 'Eres un asistente util y conciso. Responde en el idioma del usuario.', 'active', 0, ?, ?, ?)",
  )
    .bind(id, email.split("@")[0], email, hash, salt, now)
    .run();

  await enviarVerificacion(env, email, id);

  const sessionId = await createSession(env, id);

  return json(
    { ok: true, subscription_required: false, plan: "free" },
    201,
    { "Set-Cookie": sessionCookie(sessionId, SESSION_MAX_AGE) },
  );
}
/** Envia el correo de verificacion. */
export async function enviarVerificacion(env: any, email: string, tenantId: string) {
  console.log("VERIFY: inicio para", email, "resend?", !!env.RESEND_API_KEY);
  const token = randomId(32);
  const hash = await sha256Hex(token);
  const now = Date.now();

  await env.DB.prepare(
    "INSERT INTO auth_tokens (token_hash, email, expires_at, created_at) VALUES (?, ?, ?, ?)",
  )
    .bind(hash, email, now + 24 * 60 * 60 * 1000, now)
    .run();

  const link = "https://app.trendiverse.org/api/auth/verify?token=" + token;

  const subject = "Verifica tu email en Trendiverse";
  const text =
    "Confirma tu email para activar tu cuenta:\n\n" + link +
    "\n\nEl enlace caduca en 24 horas.";
  const html =
    '<div style="font-family:system-ui,sans-serif;max-width:520px;margin:0 auto;padding:32px;background:#0a0b0f;color:#e8eaf0;border-radius:14px">' +
    '<h1 style="font-size:20px;margin:0 0 12px">Verifica tu email</h1>' +
    '<p style="color:#8b93a5;font-size:14px;margin:0 0 24px">Pulsa el boton para confirmar tu cuenta y elegir un plan.</p>' +
    '<a href="' + link + '" style="display:inline-block;padding:12px 22px;border-radius:10px;background:#6d5efc;color:#fff;font-weight:700;text-decoration:none">Verificar email</a>' +
    '<p style="color:#5c6478;font-size:12px;margin:24px 0 0">El enlace caduca en 24 horas.</p>' +
    "</div>";

  if (env.RESEND_API_KEY) {
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + env.RESEND_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "Trendiverse <info@trendiverse.org>",
        to: [email],
        subject,
        html,
        text,
      }),
    });
    console.log("VERIFY: resend status", resp.status, (await resp.text()).slice(0, 200));
    return;
  }

  console.log("VERIFY LINK (sin proveedor de email):", link);
}

/** Confirma el email y redirige a la pagina de planes. */
export async function verifyEmail(request: Request, env: any): Promise<Response> {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  if (!token) return new Response("Enlace no valido", { status: 400 });

  const hash = await sha256Hex(token);

  const row = await env.DB.prepare(
    "SELECT email FROM auth_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?",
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

  await env.DB.prepare("UPDATE tenants SET email_verified = 1 WHERE lower(email) = ?")
    .bind(String(row.email).toLowerCase())
    .run();

  return new Response(null, {
    status: 302,
    headers: { Location: "https://trendiverse.org/precios/" },
  });
}

/** Reenvia el correo de verificacion (token nuevo de 24 h). Respuesta identica exista o no la cuenta. */
export async function resendVerification(request: Request, env: any): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as { email?: string };
  const email = String(body.email ?? "").trim().toLowerCase();

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return json({ error: "Email no valido" }, 400);
  }

  const tenant = await env.DB.prepare(
    "SELECT id, email_verified FROM tenants WHERE lower(email) = ?",
  )
    .bind(email)
    .first<any>();

  if (tenant && !tenant.email_verified) {
    await enviarVerificacion(env, email, tenant.id);
  }

  return json({ ok: true });
}