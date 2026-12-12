import { json } from "./auth";
import { createTenant } from "./db";

async function verifySignature(payload: string, header: string | null, secret: string) {
  if (!header) return false;
  const parts: Record<string, string> = {};
  for (const chunk of header.split(",")) {
    const [k, v] = chunk.split("=");
    if (k && v) parts[k.trim()] = v.trim();
  }
  const t = parts.t;
  const v1 = parts.v1;
  if (!t || !v1) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${t}.${payload}`),
  );
  const expected = [...new Uint8Array(mac)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  if (expected.length !== v1.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ v1.charCodeAt(i);
  }
  return diff === 0;
}

export async function handleStripeWebhook(request: Request, env: any): Promise<Response> {
  const raw = await request.text();

  if (!env.STRIPE_WEBHOOK_SECRET) {
    return json({ error: "Webhook no configurado" }, 503);
  }
  const valid = await verifySignature(
    raw,
    request.headers.get("Stripe-Signature"),
    env.STRIPE_WEBHOOK_SECRET,
  );
  if (!valid) return json({ error: "Firma invalida" }, 400);

  let event: any;
  try {
    event = JSON.parse(raw);
  } catch {
    return json({ error: "JSON invalido" }, 400);
  }

  const obj = event?.data?.object ?? {};
  const email = String(
    obj.customer_details?.email ?? obj.customer_email ?? "",
  ).toLowerCase().trim();

  if (!email) return json({ ok: true, ignored: "sin email" });

  const activate = async (days = 31) => {
    const until = Date.now() + days * 86_400_000;
    const existing = await env.DB.prepare("SELECT id FROM tenants WHERE email = ?")
      .bind(email)
      .first<any>();

    if (existing) {
      await env.DB.prepare(
        "UPDATE tenants SET subscription_status = 'active', plan = 'pro', monthly_neuron_quota = 100000, current_period_end = ? WHERE id = ?",
      )
        .bind(until, existing.id)
        .run();
      return existing.id;
    }

    const created = await createTenant(env, { name: email.split("@")[0], email });
    await env.DB.prepare(
      "UPDATE tenants SET subscription_status = 'active', plan = 'pro', monthly_neuron_quota = 100000, current_period_end = ? WHERE id = ?",
    )
      .bind(until, created.tenant.id)
      .run();
    return created.tenant.id;
  };

  switch (event.type) {
    case "checkout.session.completed":
    case "invoice.paid": {
      const tenantId = await activate();
      return json({ ok: true, tenantId });
    }

    case "customer.subscription.deleted": {
      const existing = await env.DB.prepare("SELECT id FROM tenants WHERE email = ?")
        .bind(email)
        .first<any>();
      if (existing) {
        await env.DB.prepare(
          "UPDATE tenants SET subscription_status = 'active', plan = 'free', monthly_neuron_quota = 20000 WHERE id = ?",
        )
          .bind(existing.id)
          .run();
      }
      return json({ ok: true, canceled: true });
    }

    default:
      return json({ ok: true, ignored: event.type });
  }
}
