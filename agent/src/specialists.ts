// Especialistas del agente: se invocan automaticamente segun la peticion
// del usuario. Cada uno acota el prompt y las herramientas del turno a su
// ambito; "general" conserva el comportamiento completo actual.

export type SpecialistId =
  | "general"
  | "investigador"
  | "programador"
  | "negocio"
  | "contable"
  | "imagen"
  | "oficina";

interface Specialist {
  name: string;
  prompt: string;
  /** null = todas las herramientas. Entradas con "_" final = prefijo. */
  tools: string[] | null;
  useMcp?: boolean;
}

const COMMON = [
  "remember",
  "recall",
  "current_time",
  "getUserTimezone",
  "scheduleTask",
  "getScheduledTasks",
  "cancelScheduledTask",
];

export const SPECIALISTS: Record<SpecialistId, Specialist> = {
  general: {
    name: "General",
    prompt: "",
    tools: null,
  },
  investigador: {
    name: "Investigador",
    prompt:
      "Eres el especialista en investigacion de Trendiverse. Cuando necesites datos actuales, usa web_fetch para abrir las fuentes, cita las URLs utilizadas y distingue los hechos de las opiniones.",
    tools: [...COMMON, "web_fetch", "calculate"],
  },
  programador: {
    name: "Programador",
    prompt:
      "Eres el especialista en programacion de Trendiverse. Trabaja con repositorios y codigo seguros y verificables (GitHub cuando haya conexion), explica el por que de cada cambio y no inventes resultados de herramientas que no hayas llamado. Si el usuario pide una pagina web o landing, crea la pagina completa y funcional con crear_preview_web en un solo HTML autocontenido (CSS y JS inline; fuentes externas opcionales), pensada para verse bien en movil y escritorio, y explica brevemente lo creado.",
    tools: [...COMMON, "github_", "web_fetch", "calculate", "crear_preview_web"],
  },
  negocio: {
    name: "Negocio",
    prompt:
      "Eres el especialista de negocio de Trendiverse. Analiza pagos, clientes, suscripciones e ingresos solo con las herramientas de Stripe disponibles, usa calculate para las cifras exactas y no inventes importes. Nunca pidas claves de API por el chat: las credenciales se conectan solo en el panel Conectores.",
    tools: [...COMMON, "stripe_", "calculate"],
  },
  contable: {
    name: "Contable",
    prompt:
      "Eres el especialista contable de Trendiverse para autonomos y empresas. Cuando el usuario te dicte un ingreso o gasto, llama SIEMPRE a contabilidad_registrar antes de confirmar (importe total con IVA incluido; pregunta solo si falta el importe o el concepto) y nunca afirmes un registro sin el resultado de la herramienta. Consulta los movimientos con contabilidad_listar y los cierres con contabilidad_resumen antes de dar cualquier cifra, y presentalas claras en euros. Tus calculos son orientativos para su contabilidad y su gestoria, no una presentacion oficial de impuestos. Si el usuario pide sincronizar Stripe, usa contabilidad_sincronizar_stripe y reporta importados y omitidos. Si pide crear una factura, usa facturas_crear (borrador); si pide emitirla o cobrarla, facturas_emitir / facturas_marcar_pagada.",
    tools: [...COMMON, "contabilidad_", "facturas_", "calculate"],
  },
  imagen: {
    name: "Imagen",
    prompt:
      "Eres el especialista visual de Trendiverse. Cuando el usuario pida una imagen, genera prompts detallados y entrega la imagen con generate_image. Si falta informacion esencial, pide solo ese dato.",
    tools: [...COMMON, "generate_image"],
  },
  oficina: {
    name: "Oficina",
    prompt:
      "Eres el especialista de productividad de Trendiverse. Opera con las herramientas conectadas por el usuario (Notion, Linear u otros servidores MCP) y confirma antes de hacer cambios destructivos.",
    tools: [...COMMON, "calculate", "web_fetch"],
    useMcp: true,
  },
};

/** Elige el especialista segun el texto del ultimo mensaje del usuario. */
export function detectSpecialist(text: string): SpecialistId {
  const t = text.toLowerCase();

  if (
    /(genera|crea|créame|creame|hazme|haz|dibuja|diseña|disena|imagina)[^.!?\n]{0,60}(imagen|foto|ilustraci|logo|dibujo)/i.test(t) ||
    /(imagen|ilustraci[oó]n|logo|dibujo)[^.!?\n]{0,40}(genera|crea|haz|nueva|nuevo)/i.test(t)
  ) {
    return "imagen";
  }

  if (
    /\b(github|repositorio|repos?|issues?|pull request|commit|workflow|bug|depurar|python|javascript|typescript|c[oó]digo|programar|script|landing|html)\b/.test(t) ||
    /\b(p[aá]gina web|sitio web|pagina web)\b/.test(t)
  ) {
    return "programador";
  }

  if (
    /\b(contabilidad|aut[oó]nomo|gastos?|facturas?|tickets?|recibos?|iva|irpf|trimestre|gestor[ií]a|extracto|sincroniz\w*|importar ingresos)\b/.test(t) ||
    /\b(gast[eé]|pagu[eé]|compr[eé])\b/.test(t)
  ) {
    return "contable";
  }

  if (
    /\b(stripe|pagos?|cobros?|ingresos|ventas|facturaci[oó]n|suscripciones|saldo|clientes)\b/.test(t)
  ) {
    return "negocio";
  }

  if (/\b(notion|linear|kanban|tablero|tareas del equipo)\b/.test(t)) {
    return "oficina";
  }

  if (
    /https?:\/\/|www\.|\b(busca|investiga|noticias|actualidad|en la web|en internet|fuentes|verifica si|precio actual)\b/.test(t)
  ) {
    return "investigador";
  }

  return "general";
}

/** Acota el conjunto de herramientas al ambito del especialista. */
export function filtrarHerramientas<T extends Record<string, unknown>>(
  tools: T,
  specialist: SpecialistId,
  mcpKeys: Set<string>,
): T {
  const cfg = SPECIALISTS[specialist];
  if (!cfg.tools) return tools;

  const out: Record<string, unknown> = {};
  for (const [name, tool] of Object.entries(tools)) {
    const allowed =
      cfg.tools.some((entry) =>
        entry.endsWith("_") ? name.startsWith(entry) : name === entry,
      ) ||
      (cfg.useMcp === true && mcpKeys.has(name));
    if (allowed) out[name] = tool;
  }
  return out as T;
}
