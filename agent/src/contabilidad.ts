import { tool } from "ai";
import { z } from "zod";

// Herramientas contables del agente (autonomo/empresa, por tenant).
// Los importes llegan en euros (total con IVA incluido) y se guardan en centimos.

function euros(cents: number): number {
  return Math.round((cents / 100) * 100) / 100;
}

function fechaHoy(): string {
  return new Date().toISOString().slice(0, 10);
}

function trimestreActual(): { desde: string; hasta: string } {
  const now = new Date();
  const mesInicio = Math.floor(now.getUTCMonth() / 3) * 3;
  const desdeDate = new Date(Date.UTC(now.getUTCFullYear(), mesInicio, 1));
  const hastaDate = new Date(Date.UTC(now.getUTCFullYear(), mesInicio + 3, 0));
  return {
    desde: desdeDate.toISOString().slice(0, 10),
    hasta: hastaDate.toISOString().slice(0, 10),
  };
}

const CATEGORIAS_SUGERIDAS =
  "categorias habituales: ventas, servicios, material, suministros, alquiler, seguridad social, gestoria, transporte, marketing, software, otros";

export function buildContabilidadTools(env: any, tenantId: string) {
  return {
    contabilidad_registrar: tool({
      description:
        "OBLIGATORIO: cuando el usuario dicte cualquier gasto, ingreso, pago o cobro DEBES llamar a esta herramienta antes de responder. Nunca afirmes que algo esta registrado si no has obtenido el resultado de esta herramienta. total_euros es el importe TOTAL con IVA incluido; si solo conoce la base sin IVA, calcula antes el total. iva_porcentaje es el tipo aplicado (21, 10, 4, 0...).",
      inputSchema: z.object({
        tipo: z.enum(["ingreso", "gasto"]).describe("ingreso o gasto"),
        concepto: z.string().describe("Concepto breve del movimiento"),
        total_euros: z.number().positive().describe("Importe total en euros, con IVA incluido"),
        fecha: z.string().optional().describe("Fecha YYYY-MM-DD; por defecto hoy"),
        categoria: z.string().optional().describe(`Categoria libre en minusculas (${CATEGORIAS_SUGERIDAS})`),
        iva_porcentaje: z.number().min(0).max(30).optional().describe("Tipo de IVA aplicado, por defecto 21 si hay IVA y 0 si no se indica"),
        metodo_pago: z.string().optional().describe("tarjeta, transferencia, efectivo, bizum..."),
        contraparte: z.string().optional().describe("Nombre de quien cobra/paga"),
        factura_ref: z.string().optional().describe("Numero de factura o referencia del ticket"),
        notas: z.string().optional(),
      }),
      execute: async ({ tipo, concepto, total_euros, fecha, categoria, iva_porcentaje, metodo_pago, contraparte, factura_ref, notas }: any) => {
        const fechaOk = /^\d{4}-\d{2}-\d{2}$/.test(fecha ?? "") ? fecha : fechaHoy();
        const pct = typeof iva_porcentaje === "number" ? iva_porcentaje : 21;
        const totalCents = Math.round(Number(total_euros) * 100);
        const ivaCents = pct > 0 ? Math.round((totalCents * pct) / (100 + pct)) : 0;
        const baseCents = totalCents - ivaCents;
        const cat = String(categoria ?? "otros").trim().toLowerCase().slice(0, 60) || "otros";

        const res: any = await env.DB.prepare(
          "INSERT INTO contabilidad_movimientos (tenant_id, fecha, tipo, concepto, categoria, base_cents, iva_porcentaje, iva_cents, total_cents, metodo_pago, contraparte, factura_ref, notas, origen, created_at) " +
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?)",
        )
          .bind(
            tenantId,
            fechaOk,
            tipo,
            String(concepto).slice(0, 200),
            cat,
            baseCents,
            pct,
            ivaCents,
            totalCents,
            metodo_pago ?? null,
            contraparte ?? null,
            factura_ref ?? null,
            notas ?? null,
            Date.now(),
          )
          .run();

        return {
          registrado: true,
          id: res?.meta?.last_row_id ?? null,
          tipo,
          fecha: fechaOk,
          concepto: String(concepto),
          categoria: cat,
          base_euros: euros(baseCents),
          iva_porcentaje: pct,
          iva_euros: euros(ivaCents),
          total_euros: euros(totalCents),
        };
      },
    }),

    contabilidad_listar: tool({
      description:
        "OBLIGATORIO cuando pregunte por sus gastos o ingresos registrados: llama a esta herramienta antes de dar cualquier cifra de su contabilidad, nunca respondas cantidades sin consultarla. Lista movimientos con filtros opcionales por tipo, categoria, rango de fechas o texto del concepto.",
      inputSchema: z.object({
        tipo: z.enum(["ingreso", "gasto"]).optional(),
        categoria: z.string().optional(),
        desde: z.string().optional().describe("Fecha YYYY-MM-DD inclusive"),
        hasta: z.string().optional().describe("Fecha YYYY-MM-DD inclusive"),
        texto: z.string().optional().describe("Texto a buscar en el concepto"),
        limite: z.number().optional().describe("Maximo de filas, por defecto 20 (max 100)"),
      }),
      execute: async ({ tipo, categoria, desde, hasta, texto, limite }: any) => {
        const where: string[] = ["tenant_id = ?"];
        const params: any[] = [tenantId];
        if (tipo) { where.push("tipo = ?"); params.push(tipo); }
        if (categoria) { where.push("lower(categoria) = ?"); params.push(String(categoria).toLowerCase()); }
        if (/^\d{4}-\d{2}-\d{2}$/.test(desde ?? "")) { where.push("fecha >= ?"); params.push(desde); }
        if (/^\d{4}-\d{2}-\d{2}$/.test(hasta ?? "")) { where.push("fecha <= ?"); params.push(hasta); }
        if (texto) { where.push("concepto LIKE ?"); params.push(`%${texto}%`); }
        const lim = Math.min(Math.max(Number(limite ?? 20) || 20, 1), 100);

        const rows: any = await env.DB.prepare(
          `SELECT fecha, tipo, concepto, categoria, base_cents, iva_porcentaje, iva_cents, total_cents, metodo_pago, contraparte, factura_ref
           FROM contabilidad_movimientos WHERE ${where.join(" AND ")} ORDER BY fecha DESC, id DESC LIMIT ?`,
        )
          .bind(...params, lim)
          .all();

        return {
          total: (rows.results ?? []).length,
          movimientos: (rows.results ?? []).map((r: any) => ({
            fecha: r.fecha,
            tipo: r.tipo,
            concepto: r.concepto,
            categoria: r.categoria,
            base_euros: euros(r.base_cents),
            iva_porcentaje: r.iva_porcentaje,
            iva_euros: euros(r.iva_cents),
            total_euros: euros(r.total_cents),
            metodo_pago: r.metodo_pago,
            contraparte: r.contraparte,
            factura_ref: r.factura_ref,
          })),
        };
      },
    }),

    contabilidad_resumen: tool({
      description:
        "OBLIGATORIO para resumenes, cierres y calculos de IVA/IRPF de su contabilidad: llama a esta herramienta antes de dar cifras, nunca calcules totales de memoria. Resumen de un periodo (por defecto el trimestre actual) con totales, desglose por categoria e IVA repercutido/deducible y neto.",
      inputSchema: z.object({
        desde: z.string().optional().describe("Fecha YYYY-MM-DD inclusive; por defecto inicio del trimestre actual"),
        hasta: z.string().optional().describe("Fecha YYYY-MM-DD inclusive; por defecto fin del trimestre actual"),
      }),
      execute: async ({ desde, hasta }: any) => {
        const periodo = trimestreActual();
        const d = /^\d{4}-\d{2}-\d{2}$/.test(desde ?? "") ? desde : periodo.desde;
        const h = /^\d{4}-\d{2}-\d{2}$/.test(hasta ?? "") ? hasta : periodo.hasta;

        const porTipo: any = await env.DB.prepare(
          "SELECT tipo, COUNT(*) AS n, COALESCE(SUM(base_cents),0) AS base, COALESCE(SUM(iva_cents),0) AS iva, COALESCE(SUM(total_cents),0) AS total " +
            "FROM contabilidad_movimientos WHERE tenant_id = ? AND fecha >= ? AND fecha <= ? GROUP BY tipo",
        )
          .bind(tenantId, d, h)
          .all();

        const porCat: any = await env.DB.prepare(
          "SELECT tipo, categoria, COUNT(*) AS n, COALESCE(SUM(total_cents),0) AS total " +
            "FROM contabilidad_movimientos WHERE tenant_id = ? AND fecha >= ? AND fecha <= ? GROUP BY tipo, categoria ORDER BY tipo, total DESC",
        )
          .bind(tenantId, d, h)
          .all();

        const map = Object.fromEntries((porTipo.results ?? []).map((r: any) => [r.tipo, r]));
        const ingresos = map["ingreso"] ?? { n: 0, base: 0, iva: 0, total: 0 };
        const gastos = map["gasto"] ?? { n: 0, base: 0, iva: 0, total: 0 };

        return {
          periodo: { desde: d, hasta: h },
          ingresos: { movimientos: ingresos.n, base_euros: euros(ingresos.base), iva_repercutido_euros: euros(ingresos.iva), total_euros: euros(ingresos.total) },
          gastos: { movimientos: gastos.n, base_euros: euros(gastos.base), iva_deducible_euros: euros(gastos.iva), total_euros: euros(gastos.total) },
          iva_neto_a_ingresar_euros: euros((ingresos.iva ?? 0) - (gastos.iva ?? 0)),
          beneficio_euros: euros((ingresos.total ?? 0) - (gastos.total ?? 0)),
          por_categoria: (porCat.results ?? []).map((r: any) => ({
            tipo: r.tipo,
            categoria: r.categoria,
            movimientos: r.n,
            total_euros: euros(r.total),
          })),
          nota: "Cifras orientativas calculadas desde los movimientos registrados; la presentacion oficial corresponde a la gestoria.",
        };
      },
    }),
  };
}
