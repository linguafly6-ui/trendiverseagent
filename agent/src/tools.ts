import { tool } from "ai";
import { z } from "zod";

export function buildTools(env: any, tenantId: string) {
  const now = () => Date.now();

  return {
    web_fetch: tool({
      description:
        "Descarga una pagina web y devuelve su texto plano. Usalo cuando el usuario de una URL o necesites informacion actual de un sitio concreto.",
      inputSchema: z.object({ url: z.string().describe("URL http o https") }),
      execute: async ({ url }: { url: string }) => {
        try {
          const u = new URL(url);
          if (u.protocol !== "http:" && u.protocol !== "https:") {
            return { error: "Solo se permiten http y https" };
          }
          const res = await fetch(u.toString(), {
            headers: { "User-Agent": "Mozilla/5.0 (compatible; Aster/1.0)" },
            redirect: "follow",
          });
          const html = await res.text();
          const text = html
            .replace(/<script[\s\S]*?<\/script>/gi, " ")
            .replace(/<style[\s\S]*?<\/style>/gi, " ")
            .replace(/<[^>]+>/g, " ")
            .replace(/\s+/g, " ")
            .trim();
          return { url: u.toString(), status: res.status, text: text.slice(0, 8000) };
        } catch (e) {
          return { error: String(e) };
        }
      },
    }),

    remember: tool({
      description:
        "Guarda un dato duradero sobre el usuario: preferencias, contexto, objetivos, como quiere que le hables. Usalo cuando comparta algo que convenga recordar en futuras conversaciones.",
      inputSchema: z.object({
        fact: z.string().describe("El dato a recordar, en una frase corta"),
      }),
      execute: async ({ fact }: { fact: string }) => {
        await env.DB.prepare(
          "INSERT INTO memories (tenant_id, content, created_at) VALUES (?, ?, ?)",
        )
          .bind(tenantId, fact, now())
          .run();
        return { saved: true };
      },
    }),

    recall: tool({
      description:
        "Recupera lo que ya sabes del usuario de conversaciones anteriores. Usalo al empezar si hace referencia a algo previo o si personalizar aporta valor.",
      inputSchema: z.object({}),
      execute: async () => {
        const rows = await env.DB.prepare(
          "SELECT content, created_at FROM memories WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 20",
        )
          .bind(tenantId)
          .all();
        return (rows.results ?? []).map((r: any) => r.content);
      },
    }),

    calculate: tool({
      description:
        "Evalua una expresion aritmetica. Usalo para calculos que deban ser exactos.",
      inputSchema: z.object({
        expression: z.string().describe("Solo numeros y los operadores + - * / ( ) % ."),
      }),
      execute: async ({ expression }: { expression: string }) => {
        if (!/^[0-9+\-*/().%\s]+$/.test(expression)) {
          return { error: "Expresion no permitida" };
        }
        try {
          const value = Function('"use strict"; return (' + expression + ")")();
          if (typeof value !== "number" || !Number.isFinite(value)) {
            return { error: "Resultado no valido" };
          }
          return { expression, result: value };
        } catch {
          return { error: "Expresion invalida" };
        }
      },
    }),

    current_time: tool({
      description: "Devuelve la fecha y hora actual en UTC.",
      inputSchema: z.object({}),
      execute: async () => ({ now: new Date().toISOString() }),
    }),
  };
}
