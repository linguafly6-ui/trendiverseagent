/**
 * Servidor MCP propio de Trendiverse.
 *
 * Expone herramientas simples para demostrar que el pipeline de conectores
 * funciona de extremo a extremo. Anade aqui las tuyas.
 *
 * Endpoint: https://<worker>.workers.dev/mcp
 */

import { McpAgent } from "agents/mcp";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

export class TrendiverseMCP extends McpAgent {
  server = new McpServer({
    name: "Trendiverse Tools",
    version: "1.0.0",
  });

  async init() {
    // 1. Fecha y hora
    this.server.tool(
      "get_time",
      "Devuelve la fecha y hora actual en UTC en formato ISO 8601.",
      {},
      async () => ({
        content: [{ type: "text", text: new Date().toISOString() }],
      }),
    );

    // 2. Contar palabras
    this.server.tool(
      "count_words",
      "Cuenta las palabras de un texto. Util para saber la longitud de un borrador.",
      { text: z.string().describe("Texto a analizar") },
      async ({ text }) => {
        const limpio = String(text).trim();
        const palabras = limpio.length === 0 ? 0 : limpio.split(/\s+/).length;
        const caracteres = limpio.length;
        return {
          content: [
            {
              type: "text",
              text: `Palabras: ${palabras}\nCaracteres: ${caracteres}`,
            },
          ],
        };
      },
    );

    // 3. Generar identificador
    this.server.tool(
      "generate_uuid",
      "Genera un identificador unico (UUID v4).",
      {},
      async () => ({
        content: [{ type: "text", text: crypto.randomUUID() }],
      }),
    );

    // 4. Convertir texto a slug
    this.server.tool(
      "to_slug",
      "Convierte un titulo en un slug para URL: minusculas, sin acentos y con guiones.",
      { text: z.string().describe("Titulo a convertir") },
      async ({ text }) => {
        const slug = String(text)
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "");
        return { content: [{ type: "text", text: slug }] };
      },
    );
  }
}

export default {
  async fetch(request: Request, env: any, ctx: any): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/" || url.pathname === "") {
      return new Response(
        "Trendiverse MCP server. Endpoint: /mcp",
        { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } },
      );
    }

    if (url.pathname.startsWith("/mcp")) {
      return TrendiverseMCP.serve("/mcp").fetch(request, env, ctx);
    }

    return new Response("Not found", { status: 404 });
  },
};
