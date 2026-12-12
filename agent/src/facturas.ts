import { tool } from "ai";
import { z } from "zod";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { registrarMovimientoDb } from "./contabilidad";

// Creador de facturas: borrador -> emitida (numero correlativo) -> pagada
// (registra el ingreso en contabilidad). PDF generado con pdf-lib.

export interface LineaInput {
  descripcion: string;
  cantidad: number;
  precio_euros_sin_iva: number;
  iva_porcentaje?: number;
}

export interface FacturaInput {
  cliente_nombre: string;
  cliente_nif?: string | null;
  cliente_direccion?: string | null;
  cliente_email?: string | null;
  fecha?: string | null;
  vencimiento?: string | null;
  notas?: string | null;
  lineas: LineaInput[];
}

function hoyISO(): string {
  return new Date().toISOString().slice(0, 10);
}

function euros(cents: number): number {
  return Math.round((cents / 100) * 100) / 100;
}

export function calcularLineas(lineas: LineaInput[]) {
  if (!Array.isArray(lineas) || lineas.length === 0) {
    throw new Error("La factura necesita al menos una linea");
  }
  const norm = lineas.map((l, i) => {
    const descripcion = String(l?.descripcion ?? "").trim().slice(0, 200);
    if (!descripcion) throw new Error("Cada linea necesita una descripcion");
    const cantidad = Number(l.cantidad ?? 1);
    if (!(cantidad > 0) || !Number.isFinite(cantidad)) throw new Error("La cantidad de cada linea debe ser mayor que 0");
    const precioCents = Math.round(Number(l.precio_euros_sin_iva ?? 0) * 100);
    if (!(precioCents >= 0)) throw new Error("El precio de cada linea no puede ser negativo");
    const pct = typeof l.iva_porcentaje === "number" ? Math.min(Math.max(l.iva_porcentaje, 0), 30) : 21;
    const baseCents = Math.round(cantidad * precioCents);
    const ivaCents = Math.round((baseCents * pct) / 100);
    return { descripcion, cantidad, precioCents, ivaPorcentaje: pct, baseCents, ivaCents, orden: i };
  });
  const subtotalCents = norm.reduce((a, l) => a + l.baseCents, 0);
  const ivaCents = norm.reduce((a, l) => a + l.ivaCents, 0);
  return { lineas: norm, subtotalCents, ivaCents, totalCents: subtotalCents + ivaCents };
}

export async function getFacturaDb(env: any, tenantId: string, id: number) {
  const f: any = await env.DB.prepare("SELECT * FROM facturas WHERE id = ? AND tenant_id = ?")
    .bind(id, tenantId)
    .first<any>();
  if (!f) return null;
  const lin: any = await env.DB.prepare(
    "SELECT descripcion, cantidad, precio_cents, iva_porcentaje, base_cents, iva_cents FROM factura_lineas WHERE factura_id = ? AND tenant_id = ? ORDER BY orden ASC, id ASC",
  )
    .bind(id, tenantId)
    .all();
  return { ...f, lineas: lin.results ?? [] };
}

export async function crearFacturaDb(env: any, tenantId: string, input: FacturaInput) {
  const cliente = String(input.cliente_nombre ?? "").trim();
  if (!cliente) throw new Error("El cliente es obligatorio");
  const { lineas, subtotalCents, ivaCents, totalCents } = calcularLineas(input.lineas);
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(input.fecha ?? "") ? (input.fecha as string) : hoyISO();
  const vencimiento = /^\d{4}-\d{2}-\d{2}$/.test(input.vencimiento ?? "") ? (input.vencimiento as string) : null;

  const res: any = await env.DB.prepare(
    "INSERT INTO facturas (tenant_id, estado, fecha, vencimiento, cliente_nombre, cliente_nif, cliente_direccion, cliente_email, subtotal_cents, iva_cents, total_cents, notas, created_at) " +
      "VALUES (?, 'borrador', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(
      tenantId,
      fecha,
      vencimiento,
      cliente.slice(0, 200),
      input.cliente_nif ?? null,
      input.cliente_direccion ?? null,
      input.cliente_email ?? null,
      subtotalCents,
      ivaCents,
      totalCents,
      input.notas ?? null,
      Date.now(),
    )
    .run();

  const id = Number(res?.meta?.last_row_id);
  for (const l of lineas) {
    await env.DB.prepare(
      "INSERT INTO factura_lineas (factura_id, tenant_id, descripcion, cantidad, precio_cents, iva_porcentaje, base_cents, iva_cents, orden) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
      .bind(id, tenantId, l.descripcion, l.cantidad, l.precioCents, l.ivaPorcentaje, l.baseCents, l.ivaCents, l.orden)
      .run();
  }
  return getFacturaDb(env, tenantId, id);
}

export async function listarFacturasDb(env: any, tenantId: string, opts: { estado?: string; desde?: string; hasta?: string; limite?: number } = {}) {
  const where: string[] = ["tenant_id = ?"];
  const params: any[] = [tenantId];
  if (opts.estado) { where.push("estado = ?"); params.push(opts.estado); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(opts.desde ?? "")) { where.push("fecha >= ?"); params.push(opts.desde); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(opts.hasta ?? "")) { where.push("fecha <= ?"); params.push(opts.hasta); }
  const lim = Math.min(Math.max(Number(opts.limite ?? 50) || 50, 1), 200);
  const rows: any = await env.DB.prepare(
    `SELECT id, numero, estado, fecha, fecha_emision, fecha_pago, vencimiento, cliente_nombre, subtotal_cents, iva_cents, total_cents FROM facturas WHERE ${where.join(" AND ")} ORDER BY fecha DESC, id DESC LIMIT ?`,
  )
    .bind(...params, lim)
    .all();
  return rows.results ?? [];
}

export async function emitirFacturaDb(env: any, tenantId: string, id: number) {
  const f: any = await getFacturaDb(env, tenantId, id);
  if (!f) throw new Error("Factura no encontrada");
  if (f.estado !== "borrador") throw new Error(`Solo se puede emitir un borrador (estado actual: ${f.estado})`);
  const year = new Date().getUTCFullYear();
  const row: any = await env.DB.prepare(
    "SELECT COUNT(*) AS c FROM facturas WHERE tenant_id = ? AND numero LIKE ?",
  )
    .bind(tenantId, `${year}-%`)
    .first<any>();
  const numero = `${year}-${String(Number(row?.c ?? 0) + 1).padStart(4, "0")}`;
  await env.DB.prepare(
    "UPDATE facturas SET estado = 'emitida', numero = ?, fecha_emision = ? WHERE id = ? AND tenant_id = ?",
  )
    .bind(numero, hoyISO(), id, tenantId)
    .run();
  return getFacturaDb(env, tenantId, id);
}

export async function marcarPagadaDb(env: any, tenantId: string, id: number) {
  const f: any = await getFacturaDb(env, tenantId, id);
  if (!f) throw new Error("Factura no encontrada");
  if (f.estado !== "emitida") throw new Error(`Solo se puede marcar como pagada una factura emitida (estado actual: ${f.estado})`);
  const hoy = hoyISO();
  await env.DB.prepare("UPDATE facturas SET estado = 'pagada', fecha_pago = ? WHERE id = ? AND tenant_id = ?")
    .bind(hoy, id, tenantId)
    .run();
  await registrarMovimientoDb(env, tenantId, {
    tipo: "ingreso",
    concepto: `Cobro factura ${f.numero ?? f.id} - ${f.cliente_nombre}`,
    fecha: hoy,
    categoria: "ventas",
    total_euros: euros(f.total_cents),
    iva_porcentaje: 0,
    iva_cents_exacto: Number(f.iva_cents),
    contraparte: f.cliente_nombre,
    factura_ref: f.numero ?? null,
    origen: "factura",
    externo_id: `factura-${f.id}`,
  });
  return getFacturaDb(env, tenantId, id);
}

function fmtEur(cents: number): string {
  return (Number(cents) / 100).toFixed(2).replace(".", ",") + " €";
}

function limpiarPdf(s: any): string {
  return String(s ?? "").replace(/\s+/g, " ").replace(/[^\x20-\x7E\u20AC\u00A1\u00BF\u00C0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D]/g, "");
}

export async function generarPdfFactura(env: any, tenantId: string, facturaId: number): Promise<Uint8Array | null> {
  const f: any = await getFacturaDb(env, tenantId, facturaId);
  if (!f) return null;
  const emisor: any = await env.DB.prepare("SELECT * FROM factura_emisor WHERE tenant_id = ?")
    .bind(tenantId)
    .first<any>().catch(() => null);
  const tenantRow: any = await env.DB.prepare("SELECT name, email FROM tenants WHERE id = ?")
    .bind(tenantId)
    .first<any>()
    .catch(() => null);

  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const ink = rgb(0.08, 0.09, 0.14);
  const muted = rgb(0.38, 0.41, 0.49);
  const accent = rgb(0.18, 0.32, 0.8);

  const draw = (text: string, x: number, y: number, size = 10, font: any = reg, color: any = ink) => {
    page.drawText(limpiarPdf(text), { x, y, size, font, color });
  };
  const drawRight = (text: string, rightX: number, y: number, size = 10, font: any = reg, color: any = ink) => {
    const t = limpiarPdf(text);
    page.drawText(t, { x: rightX - font.widthOfTextAtSize(t, size), y, size, font, color });
  };

  let y = 800;
  // Emisor (izquierda)
  draw(emisor?.nombre || tenantRow?.name || "Trendiverse", 50, y, 16, bold);
  y -= 14;
  if (emisor?.nif) { draw(`NIF: ${emisor.nif}`, 50, y, 9, reg, muted); y -= 12; }
  if (emisor?.direccion) { draw(String(emisor.direccion).slice(0, 70), 50, y, 9, reg, muted); y -= 12; }
  const emailEmisor = emisor?.email || tenantRow?.email;
  if (emailEmisor) { draw(emailEmisor, 50, y, 9, reg, muted); y -= 12; }

  // Titulo y datos (derecha)
  drawRight("FACTURA", 545, 800, 20, bold, accent);
  let y2 = 782;
  const dato = (label: string, value: any) => {
    if (!value) return;
    drawRight(`${label}:`, 460, y2, 9, bold, muted);
    drawRight(String(value), 545, y2, 9, reg, ink);
    y2 -= 13;
  };
  dato("Nº", f.numero ?? "(borrador)");
  dato("Fecha", f.fecha_emision ?? f.fecha);
  dato("Vencimiento", f.vencimiento);

  // Cliente
  y = Math.min(y, y2) - 34;
  draw("Cliente", 50, y, 11, bold);
  y -= 15;
  draw(f.cliente_nombre, 50, y, 10, bold); y -= 13;
  if (f.cliente_nif) { draw(`NIF: ${f.cliente_nif}`, 50, y, 9, reg, muted); y -= 12; }
  if (f.cliente_direccion) { draw(String(f.cliente_direccion).slice(0, 80), 50, y, 9, reg, muted); y -= 12; }
  if (f.cliente_email) { draw(f.cliente_email, 50, y, 9, reg, muted); y -= 12; }

  // Tabla de lineas
  y -= 22;
  page.drawLine({ start: { x: 50, y: y + 14 }, end: { x: 545, y: y + 14 }, thickness: 1, color: accent });
  draw("Descripción", 50, y, 9, bold, muted);
  drawRight("Cant.", 330, y, 9, bold, muted);
  drawRight("Precio", 410, y, 9, bold, muted);
  drawRight("IVA %", 470, y, 9, bold, muted);
  drawRight("Importe", 545, y, 9, bold, muted);
  y -= 6;
  page.drawLine({ start: { x: 50, y }, end: { x: 545, y }, thickness: 0.5, color: muted });
  y -= 16;
  for (const l of f.lineas ?? []) {
    draw(String(l.descripcion).slice(0, 58), 50, y, 9.5);
    drawRight(String(l.cantidad), 330, y, 9.5);
    drawRight(fmtEur(l.precio_cents), 410, y, 9.5);
    drawRight(String(l.iva_porcentaje).replace(".", ","), 470, y, 9.5);
    drawRight(fmtEur(l.base_cents), 545, y, 9.5);
    y -= 15;
    if (y < 160) break;
  }
  page.drawLine({ start: { x: 50, y: y + 6 }, end: { x: 545, y: y + 6 }, thickness: 0.5, color: muted });

  // Totales
  y -= 22;
  const totalLine = (label: string, value: string, isTotal = false) => {
    drawRight(label, 460, y, isTotal ? 11 : 10, isTotal ? bold : reg, isTotal ? accent : muted);
    drawRight(value, 545, y, isTotal ? 12 : 10, isTotal ? bold : reg, isTotal ? accent : ink);
    y -= isTotal ? 20 : 15;
  };
  totalLine("Subtotal", fmtEur(f.subtotal_cents));
  totalLine("IVA", fmtEur(f.iva_cents));
  totalLine("TOTAL", fmtEur(f.total_cents), true);

  if (f.estado === "pagada") {
    draw("PAGADA", 50, y - 6, 12, bold, accent);
    y -= 26;
  }
  if (f.notas) {
    y -= 10;
    draw("Notas", 50, y, 10, bold);
    y -= 13;
    for (const trozo of String(f.notas).split("\n").slice(0, 8)) {
      draw(trozo.slice(0, 95), 50, y, 9, reg, muted);
      y -= 12;
    }
  }

  // Pie
  let pieY = 62;
  if (emisor?.iban) draw(`IBAN: ${emisor.iban}`, 50, pieY, 9, reg, muted), (pieY -= 13);
  const pie = emisor?.texto_pie || "Gracias por tu confianza.";
  draw(String(pie).slice(0, 110), 50, pieY, 9, reg, muted);

  return doc.save();
}

export function buildFacturasTools(env: any, tenantId: string) {
  return {
    facturas_crear: tool({
      description:
        "OBLIGATORIO cuando el usuario pida crear una factura: llama a esta herramienta con los datos del cliente y las lineas (precios SIN IVA, cantidad y tipo de IVA por linea). Crea un borrador; para que sea oficial hay que emitirla despues con facturas_emitir. Nunca afirmes que la factura esta creada sin el resultado de esta herramienta.",
      inputSchema: z.object({
        cliente_nombre: z.string().min(1).describe("Nombre o razon social del cliente"),
        cliente_nif: z.string().optional(),
        cliente_direccion: z.string().optional(),
        cliente_email: z.string().optional(),
        fecha: z.string().optional().describe("Fecha YYYY-MM-DD; por defecto hoy"),
        vencimiento: z.string().optional().describe("Fecha de vencimiento YYYY-MM-DD"),
        notas: z.string().optional(),
        lineas: z
          .array(
            z.object({
              descripcion: z.string().min(1),
              cantidad: z.number().positive(),
              precio_euros_sin_iva: z.number().min(0).describe("Precio unitario SIN IVA en euros"),
              iva_porcentaje: z.number().min(0).max(30).optional().describe("Por defecto 21"),
            }),
          )
          .min(1),
      }),
      execute: async (input: any) => {
        try {
          const f: any = await crearFacturaDb(env, tenantId, input);
          return {
            creada: true,
            id: f.id,
            estado: f.estado,
            cliente: f.cliente_nombre,
            subtotal_euros: euros(f.subtotal_cents),
            iva_euros: euros(f.iva_cents),
            total_euros: euros(f.total_cents),
            lineas: (f.lineas ?? []).length,
          };
        } catch (e: any) {
          return { error: String(e?.message ?? e) };
        }
      },
    }),

    facturas_listar: tool({
      description:
        "Lista las facturas del usuario (borradores, emitidas y pagadas), con filtros opcionales por estado y rango de fechas. Usalo cuando pregunte por sus facturas o por una factura concreta.",
      inputSchema: z.object({
        estado: z.enum(["borrador", "emitida", "pagada"]).optional(),
        desde: z.string().optional().describe("Fecha YYYY-MM-DD inclusive"),
        hasta: z.string().optional().describe("Fecha YYYY-MM-DD inclusive"),
        limite: z.number().optional(),
      }),
      execute: async ({ estado, desde, hasta, limite }: any) => {
        const rows: any[] = await listarFacturasDb(env, tenantId, { estado, desde, hasta, limite });
        return {
          total: rows.length,
          facturas: rows.map((r: any) => ({
            id: r.id,
            numero: r.numero,
            estado: r.estado,
            fecha: r.fecha,
            cliente: r.cliente_nombre,
            total_euros: euros(r.total_cents),
          })),
        };
      },
    }),

    facturas_emitir: tool({
      description:
        "Emite un borrador de factura: le asigna el siguiente numero correlativo del anio (AAAA-0001) y la deja como factura oficial emitida. Usalo cuando el usuario pida emitir una factura existente en borrador.",
      inputSchema: z.object({ id: z.number().describe("ID de la factura en borrador") }),
      execute: async ({ id }: any) => {
        try {
          const f: any = await emitirFacturaDb(env, tenantId, Number(id));
          return { emitida: true, id: f.id, numero: f.numero, total_euros: euros(f.total_cents) };
        } catch (e: any) {
          return { error: String(e?.message ?? e) };
        }
      },
    }),

    facturas_marcar_pagada: tool({
      description:
        "Marca una factura emitida como pagada y registra automaticamente el ingreso en la contabilidad (categoria ventas, con el IVA de la factura). Usalo cuando el usuario confirme que una factura ya se ha cobrado.",
      inputSchema: z.object({ id: z.number().describe("ID de la factura emitida") }),
      execute: async ({ id }: any) => {
        try {
          const f: any = await marcarPagadaDb(env, tenantId, Number(id));
          return {
            pagada: true,
            id: f.id,
            numero: f.numero,
            total_euros: euros(f.total_cents),
            registrado_en_contabilidad: true,
          };
        } catch (e: any) {
          return { error: String(e?.message ?? e) };
        }
      },
    }),
  };
}
