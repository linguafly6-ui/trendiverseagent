import { tool } from "ai";
import { z } from "zod";
import { decryptToken } from "./crypto";

export async function getToken(env: any, tenantId: string): Promise<string | null> {
  const row = await env.DB.prepare(
    "SELECT token FROM connector_tokens WHERE tenant_id = ? AND provider = 'stripe'",
  )
    .bind(tenantId)
    .first<any>();
  if (!row?.token) { console.log("STRIPE: sin token en D1"); return null; }
  console.log("STRIPE: token encontrado, longitud", row.token.length);
  return await decryptToken(env.TOKEN_ENCRYPTION_KEY, row.token);
}

async function stripe(token: string, path: string, params?: Record<string, string>) {
  const url = new URL("https://api.stripe.com" + path);
  if (params) {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  }

  const res = await fetch(url.toString(), {
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Stripe ${res.status}: ${text.slice(0, 200)}`);
  }

  return res.json();
}

function euros(cents: number): string {
  return (cents / 100).toFixed(2) + " EUR";
}

export async function stripeTools(env: any, tenantId: string) {
  const token = await getToken(env, tenantId);
  if (!token) return {};

  return {
    stripe_balance: tool({
      description:
        "Devuelve el saldo disponible y pendiente de la cuenta de Stripe. Usalo cuando pregunten cuanto dinero hay.",
      inputSchema: z.object({}),
      execute: async () => {
        const b: any = await stripe(token, "/v1/balance");
        const disponible = (b.available ?? []).map((x: any) => euros(x.amount));
        const pendiente = (b.pending ?? []).map((x: any) => euros(x.amount));
        return { disponible, pendiente };
      },
    }),

    stripe_list_customers: tool({
      description: "Lista los ultimos clientes de Stripe con su email y fecha de alta.",
      inputSchema: z.object({
        limit: z.number().optional().describe("Maximo de clientes, por defecto 10"),
      }),
      execute: async ({ limit }: { limit?: number }) => {
        const r: any = await stripe(token, "/v1/customers", {
          limit: String(Math.min(limit ?? 10, 100)),
        });
        return (r.data ?? []).map((c: any) => ({
          id: c.id,
          email: c.email,
          name: c.name,
          created: new Date(c.created * 1000).toISOString().slice(0, 10),
        }));
      },
    }),

    stripe_list_payments: tool({
      description: "Lista los ultimos pagos recibidos con importe, estado y fecha.",
      inputSchema: z.object({
        limit: z.number().optional(),
      }),
      execute: async ({ limit }: { limit?: number }) => {
        const r: any = await stripe(token, "/v1/charges", {
          limit: String(Math.min(limit ?? 10, 100)),
        });
        return (r.data ?? []).map((c: any) => ({
          id: c.id,
          amount: euros(c.amount),
          currency: c.currency,
          status: c.status,
          paid: c.paid,
          date: new Date(c.created * 1000).toISOString().slice(0, 10),
          customer: c.customer,
        }));
      },
    }),

    stripe_revenue_summary: tool({
      description:
        "Calcula los ingresos de los ultimos N dias sumando los cargos cobrados. Usalo para preguntas del tipo cuanto he facturado este mes.",
      inputSchema: z.object({
        days: z.number().optional().describe("Dias hacia atras, por defecto 30"),
      }),
      execute: async ({ days }: { days?: number }) => {
        const n = Math.min(Math.max(days ?? 30, 1), 365);
        const desde = Math.floor(Date.now() / 1000) - n * 86400;

        const r: any = await stripe(token, "/v1/charges", {
          limit: "100",
          "created[gte]": String(desde),
        });

        const cargos = r.data ?? [];
        const cobrados = cargos.filter((c: any) => c.paid && c.status === "succeeded");
        const total = cobrados.reduce((acc: number, c: any) => acc + c.amount, 0);

        return {
          periodo: `ultimos ${n} dias`,
          cargos: cargos.length,
          cobrados: cobrados.length,
          total: euros(total),
        };
      },
    }),

    stripe_list_subscriptions: tool({
      description: "Lista las suscripciones activas con su estado y periodo actual.",
      inputSchema: z.object({
        limit: z.number().optional(),
      }),
      execute: async ({ limit }: { limit?: number }) => {
        const r: any = await stripe(token, "/v1/subscriptions", {
          limit: String(Math.min(limit ?? 10, 100)),
          status: "active",
        });
        return (r.data ?? []).map((s: any) => ({
          id: s.id,
          customer: s.customer,
          status: s.status,
          amount: s.items?.data?.[0]?.price?.unit_amount
            ? euros(s.items.data[0].price.unit_amount)
            : null,
          renews: new Date(s.current_period_end * 1000).toISOString().slice(0, 10),
        }));
      },
    }),
  };
}
