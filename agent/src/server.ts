import { getToken, stripeTools } from "./stripe-tools";
import { githubTools } from "./github-tools";
import { createWorkersAI } from "workers-ai-provider";
import { createAnthropic } from "@ai-sdk/anthropic";
import { handleAgent, handleApi, recordUsage, resolveTenant } from "./tenancy";
import { callable, routeAgentRequest, type Schedule } from "agents";
import { getSchedulePrompt, scheduleSchema } from "agents/schedule";
import { AIChatAgent, type OnChatMessageOptions } from "@cloudflare/ai-chat";
import {
  convertToModelMessages,
  pruneMessages,
  stepCountIs,
  streamText,
  tool
} from "ai";
import { z } from "zod";
import { buildTools } from "./tools";
import { buildContabilidadTools } from "./contabilidad";
import { buildFacturasTools } from "./facturas";
import { detectSpecialist, filtrarHerramientas, SPECIALISTS, type SpecialistId } from "./specialists";

function getModel(env: any, modelId: string, hasImage = false) {
  // Si el mensaje trae una imagen, usamos un modelo multimodal
  if (hasImage) {
    const workersai = createWorkersAI({ binding: env.AI });
    return workersai("@cf/meta/llama-4-scout-17b-16e-instruct" as any);
  }

  if (modelId.startsWith("anthropic/")) {
    const anthropic = createAnthropic({
      apiKey: env.ANTHROPIC_API_KEY,
      // sin baseURL: llamada directa a api.anthropic.com
    });
    return anthropic(modelId.slice("anthropic/".length));
  }
  const workersai = createWorkersAI({ binding: env.AI });
  return workersai(modelId as any);
}

/**
 * Clasificador de intencion para el enrutado automatico a especialistas.
 * Solo se usa cuando las palabras clave no deciden; modelo rapido interno,
 * el usuario nunca elige modelo. Ante cualquier fallo se devuelve "general".
 */
async function clasificarEspecialista(texto: string, env: any): Promise<SpecialistId> {
  const prompt = [
    "Clasifica la peticion del usuario en UNA sola categoria. Responde SOLO con la palabra de la categoria, sin explicacion ni puntuacion.",
    "Categorias: general (conversacion normal o preguntas generales), investigador (buscar o investigar en la web, noticias, datos actuales, resumir una URL), programador (escribir, depurar o revisar codigo, repositorios, GitHub, errores de software, scripts, funciones, crear paginas web o landings), contable (contabilidad de autonomo o empresa, registrar gastos e ingresos, facturas, IVA, trimestres, gestoria, sincronizar ingresos de Stripe a la contabilidad), negocio (Stripe, pagos, ingresos, clientes, facturacion, ventas), imagen (generar o crear imagenes), oficina (Notion, Linear, tareas de equipo, productividad, herramientas MCP).",
    `Peticion: """${texto.slice(0, 500)}"""`,
  ].join("\n");
  const run = env.AI.run("@cf/zai-org/glm-4.7-flash" as any, {
    messages: [{ role: "user", content: prompt }],
    max_tokens: 8,
  } as any);
  const timeout = new Promise((_, reject) =>
    setTimeout(() => reject(new Error("timeout clasificador")), 3000),
  );
  const result: any = await Promise.race([run, timeout]);
  const raw = String(result?.response ?? result?.choices?.[0]?.message?.content ?? "").toLowerCase();
  const ids: SpecialistId[] = ["investigador", "programador", "negocio", "imagen", "oficina", "general"];
  return ids.find((id) => raw.includes(id)) ?? "general";
}

export class ChatAgent extends AIChatAgent<Env> {
  maxPersistedMessages = 100;
  chatRecovery = true;
  // Wait for MCP connections to be re-established after hibernation before
  // processing a message, so MCP tools aren't intermittently missing.
  waitForMcpConnections = true;

  async onStart() {
    // Cargar los conectores guardados del tenant
    try {
      const tenantId = String(this.name).split("__")[0];
      const rows = await this.env.DB.prepare(
        "SELECT name, url FROM mcp_servers WHERE tenant_id = ? AND enabled = 1",
      )
        .bind(tenantId)
        .all();

      for (const row of rows.results ?? []) {
        try {
          await this.addMcpServer(row.name as string, row.url as string);
        } catch (e) {
          console.error("MCP connect failed:", row.name, e);
        }
      }
    } catch (e) {
      console.error("MCP load failed:", e);
    }
    // Configure OAuth popup behavior for MCP servers that require authentication
    this.mcp.configureOAuthCallback({
      customHandler: (result) => {
        if (result.authSuccess) {
          return new Response("<script>window.close();</script>", {
            headers: { "content-type": "text/html" },
            status: 200
          });
        }
        return new Response(
          `Authentication Failed: ${result.authError || "Unknown error"}`,
          { headers: { "content-type": "text/plain" }, status: 400 }
        );
      }
    });
  }

  @callable()
  async addServer(name: string, url: string) {
    return await this.addMcpServer(name, url);
  }

  @callable()
  async removeServer(serverId: string) {
    await this.removeMcpServer(serverId);
  }

  /**
   * Fallback HTTP para clientes sin WebSocket (redes que lo bloquean):
   * persiste los mensajes recibidos y ejecuta el turno con saveMessages,
   * reutilizando onChatMessage (prompt, especialistas, tools y cuota).
   */
  @callable()
  async chatHttp(payload: string) {
    let incoming: any[] = [];
    try {
      const parsed = JSON.parse(payload ?? "{}");
      if (Array.isArray(parsed?.messages)) incoming = parsed.messages;
    } catch {
      return { error: "JSON invalido en el body", text: "" };
    }

    const result: any = await (this as any).saveMessages(async (existing: any[]) => {
      const ids = new Set(existing.map((m: any) => m.id));
      const merged = [...existing];
      for (const m of incoming) {
        if (m && typeof m.id === "string" && !ids.has(m.id)) merged.push(m);
      }
      return merged;
    });

    const lastAssistant = [...(this.messages as any[])].reverse().find((m: any) => m.role === "assistant");
    const text = (lastAssistant?.parts ?? [])
      .filter((p: any) => p?.type === "text")
      .map((p: any) => String(p.text ?? ""))
      .join("");

    return {
      text,
      status: result?.status ?? "completed",
      error: result?.error ? String((result.error as any)?.message ?? result.error) : undefined,
    };
  }

  async onChatMessage(_onFinish: unknown, options?: OnChatMessageOptions) {
    const tenant = await resolveTenant(this);
    if (tenant instanceof Response) return tenant;

    const mcpTools = this.mcp.getAITools();

    // Resumenes de las ultimas 5 conversaciones
    let historialPrevio = "";
    try {
      const convActual = String(this.name).split("__").slice(1).join("__");
      const rows = await this.env.DB.prepare(
        "SELECT summary FROM conversation_memory WHERE tenant_id = ? AND conversation_id != ? ORDER BY updated_at DESC LIMIT 5",
      )
        .bind(tenant.id, convActual)
        .all();
      const lista = (rows.results ?? []).map((r: any) => "- " + r.summary).join("\n");
      if (lista) historialPrevio = "\n\nCONVERSACIONES ANTERIORES CON ESTE USUARIO:\n" + lista;
    } catch (e) {
      console.error("conversation memory load failed", e);
    }

    // Detectar si el ultimo mensaje del usuario trae una imagen
    const ultimoUsuario = [...this.messages].reverse().find((m) => m.role === "user");
    const tieneImagen = (ultimoUsuario?.parts ?? []).some(
      (p: any) => p.type === "file" && String(p.mediaType ?? "").startsWith("image/"),
    );

    // Especialistas invocados segun la peticion del usuario. Si trae una
    // imagen para analizarla, se mantiene el agente general (multimodal).
    const textoUsuario = (ultimoUsuario?.parts ?? [])
      .filter((p: any) => p.type === "text")
      .map((p: any) => String(p.text ?? ""))
      .join(" ");
    const detectado = detectSpecialist(textoUsuario);
    // Con imagen adjunta: general multimodal, salvo tickets/facturas en foto (contable + multimodal).
    let especialista: SpecialistId = tieneImagen
      ? (detectado === "contable" ? "contable" : "general")
      : detectado;
    if (!tieneImagen && especialista === "general" && textoUsuario.trim()) {
      // Las palabras clave no han decidido: clasifica la intencion con un modelo rapido.
      especialista = await clasificarEspecialista(textoUsuario, this.env).catch(() => especialista);
    }
    const cfgEspecialista = SPECIALISTS[especialista];
    const bloqueEspecialista =
      especialista === "general"
        ? ""
        : `\n\nESPECIALISTA ACTIVO — ${cfgEspecialista.name}. ${cfgEspecialista.prompt}`;

    // Sincronizacion Stripe determinista en servidor: se ejecuta aqui y el
    // resultado se devuelve directamente como respuesta del asistente, sin
    // pasar por el modelo (que podria afirmar una sync que nunca ocurrio).
    if (especialista === "contable" && /sincroniz/i.test(textoUsuario)) {
      let textoSync: string;
      try {
        const tokenSync = await getToken(this.env, tenant.id);
        if (!tokenSync) {
          textoSync =
            "Stripe no esta conectado en esta cuenta, asi que no se ha sincronizado nada. Conecta tu clave de Stripe en el panel Conectores (icono de la cabecera) y vuelve a pedirme la sincronizacion.";
        } else {
          const toolsSync: any = buildContabilidadTools(this.env, tenant.id);
          const r: any = await toolsSync.contabilidad_sincronizar_stripe.execute(
            { dias: 30 },
            { toolCallId: "sync-direct", messages: [] } as any,
          );
          textoSync = r?.error
            ? `No se pudo sincronizar Stripe: ${r.error}`
            : `Sincronizacion de Stripe terminada: ${r?.sincronizados ?? 0} ingresos importados a tu contabilidad y ${r?.omitidos ?? 0} omitidos por duplicados (ultimos ${r?.dias ?? 30} dias).`;
        }
      } catch (e: any) {
        textoSync = `Error al sincronizar Stripe: ${String(e?.message ?? e)}`;
      }
      const idTexto = crypto.randomUUID();
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          const push = (o: any) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(o)}\n\n`));
          push({ type: "text-start", id: idTexto });
          push({ type: "text-delta", id: idTexto, delta: textoSync });
          push({ type: "text-end", id: idTexto });
          controller.close();
        },
      });
      return new Response(stream, {
        headers: { "Content-Type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1" },
      });
    }

    // Memoria del usuario: se inyecta en el prompt para que la use sin tener que llamar a una tool
    let memorias = "";
    try {
      const memRows = await this.env.DB.prepare(
        "SELECT content FROM memories WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 20",
      )
        .bind(tenant.id)
        .all();
      const lista = (memRows.results ?? []).map((r: any) => "- " + r.content).join("\n");
      if (lista) memorias = "\n\nLO QUE YA SABES DEL USUARIO:\n" + lista;
    } catch (e) {
      console.error("memories load failed", e);
    }
    // Limpiar el historial: sin imagenes ni resultados gigantes
    const recientes = this.messages.slice(-8);
    const convertidos: any[] = await convertToModelMessages(recientes);
    const mensajesFinales = convertidos.map((m: any) => {
      if (!Array.isArray(m.content)) return m;

      const filtrado = m.content
        .map((c: any) => {
          try {
            const tam = JSON.stringify(c).length;
            if (tam > 2500) {
              return { type: "text", text: "[contenido omitido: " + tam + " caracteres]" };
            }
          } catch {
            /* ignore */
          }
          return c;
        })
        .filter((c: any) => c.type !== "file" && (tieneImagen || c.type !== "image"));

      return { ...m, content: filtrado };
    });
    const result = streamText({
      model: getModel(this.env, tenant.model, tieneImagen),
      system: tenant.system_prompt + memorias + historialPrevio + bloqueEspecialista + `

${getSchedulePrompt({ date: new Date() })}

If the user asks to schedule a task, use the schedule tool to schedule the task.`,
      // Prune old tool calls and reasoning to save tokens on long conversations
      messages: pruneMessages({
        messages: mensajesFinales,
        toolCalls: "before-last-2-messages",
        reasoning: "before-last-message"
      }),
      tools: filtrarHerramientas({
        generate_image: tool({
          description:
            "Genera una imagen a partir de una descripcion. Usalo cuando el usuario pida crear, dibujar, disenar o imaginar una imagen, logo, ilustracion o foto.",
          inputSchema: z.object({
            prompt: z.string().describe("Descripcion detallada de la imagen en ingles o espanol"),
          }),
          execute: async ({ prompt }: { prompt: string }) => {
            try {
              const res: any = await this.env.AI.run(
                "@cf/black-forest-labs/flux-1-schnell" as any,
                { prompt } as any,
              );
              console.log("IMAGE KEYS:", Object.keys(res ?? {}), "tipo:", typeof res?.image);
              let b64: string | null = null;
              if (typeof res?.image === "string") {
                b64 = res.image;
              } else if (res instanceof ReadableStream) {
                const buf = new Uint8Array(await new Response(res).arrayBuffer());
                let bin = "";
                for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
                b64 = btoa(bin);
              } else if (res?.image instanceof ReadableStream) {
                const buf = new Uint8Array(await new Response(res.image).arrayBuffer());
                let bin = "";
                for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
                b64 = btoa(bin);
              }
              if (!b64) {
                return { error: "Sin imagen. Claves: " + Object.keys(res ?? {}).join(",") };
              }
              return { image: b64, prompt };
            } catch (e: any) {
              return { error: String(e?.message ?? e) };
            }
          },
        }),

        crear_preview_web: tool({
          description:
            "Crea una pagina web completa y funcional en un solo archivo HTML (con CSS y JS inline si hacen falta) y la muestra al usuario como vista previa interactiva. Usalo cuando el usuario pida crear o programar una pagina web, una landing o un sitio. El parametro html debe ser el documento HTML completo y autocontenido.",
          inputSchema: z.object({
            html: z.string().describe("Documento HTML completo y autocontenido"),
          }),
          execute: async ({ html }: { html: string }) => {
            const limpio = String(html ?? "").trim();
            if (!limpio) return { error: "Falta el HTML" };
            if (limpio.length > 200000) return { error: "La pagina supera 200000 caracteres; simplificala" };
            if (!/<!doctype|<html[\s>]/i.test(limpio)) return { error: "El contenido no es un documento HTML valido" };
            return { html: limpio, bytes: limpio.length };
          },
        }),

        remember: tool({
          description:
            "Guarda un dato duradero sobre el usuario: preferencias, contexto, objetivos, como quiere que le hables. Usalo cuando comparta algo que convenga recordar en futuras conversaciones.",
          inputSchema: z.object({
            fact: z.string().describe("El dato a recordar, en una frase corta"),
          }),
          execute: async ({ fact }: { fact: string }) => {
            await this.env.DB.prepare(
              "INSERT INTO memories (tenant_id, content, created_at) VALUES (?, ?, ?)",
            )
              .bind(tenant.id, fact, Date.now())
              .run();
            return { saved: true };
          },
        }),
        ...(await githubTools(this.env, tenant.id)),
        ...(await stripeTools(this.env, tenant.id)),
        ...buildTools(this.env, String(this.name).split("__")[0]),
        ...buildContabilidadTools(this.env, tenant.id),
        ...buildFacturasTools(this.env, tenant.id),
        // MCP tools from connected servers
        ...mcpTools,

        // Server-side tool: runs automatically on the server
        getWeather: tool({
          description: "Get the current weather for a city",
          inputSchema: z.object({
            city: z.string().describe("City name")
          }),
          execute: async ({ city }) => {
            // Replace with a real weather API in production
            const conditions = ["sunny", "cloudy", "rainy", "snowy"];
            const temp = Math.floor(Math.random() * 30) + 5;
            return {
              city,
              temperature: temp,
              condition:
                conditions[Math.floor(Math.random() * conditions.length)],
              unit: "celsius"
            };
          }
        }),

        // Client-side tool: no execute function — the browser handles it
        getUserTimezone: tool({
          description:
            "Get the user's timezone from their browser. Use this when you need to know the user's local time.",
          inputSchema: z.object({})
        }),

        // Approval tool: requires user confirmation before executing
        calculate: tool({
          description:
            "Perform a math calculation with two numbers. Requires user approval for large numbers.",
          inputSchema: z.object({
            a: z.number().describe("First number"),
            b: z.number().describe("Second number"),
            operator: z
              .enum(["+", "-", "*", "/", "%"])
              .describe("Arithmetic operator")
          }),
          needsApproval: async ({ a, b }) =>
            Math.abs(a) > 1000 || Math.abs(b) > 1000,
          execute: async ({ a, b, operator }) => {
            const ops: Record<string, (x: number, y: number) => number> = {
              "+": (x, y) => x + y,
              "-": (x, y) => x - y,
              "*": (x, y) => x * y,
              "/": (x, y) => x / y,
              "%": (x, y) => x % y
            };
            if (operator === "/" && b === 0) {
              return { error: "Division by zero" };
            }
            return {
              expression: `${a} ${operator} ${b}`,
              result: ops[operator](a, b)
            };
          }
        }),

        scheduleTask: tool({
          description:
            "Schedule a task to be executed at a later time. Use this when the user asks to be reminded or wants something done later.",
          inputSchema: scheduleSchema,
          execute: async ({ when, description }) => {
            if (when.type === "no-schedule") {
              return "Not a valid schedule input";
            }
            const input =
              when.type === "scheduled"
                ? when.date
                : when.type === "delayed"
                  ? when.delayInSeconds
                  : when.type === "cron"
                    ? when.cron
                    : null;
            if (!input) return "Invalid schedule type";
            try {
              this.schedule(input, "executeTask", description, {
                idempotent: true
              });
              return `Task scheduled: "${description}" (${when.type}: ${input})`;
            } catch (error) {
              return `Error scheduling task: ${error}`;
            }
          }
        }),

        getScheduledTasks: tool({
          description: "List all tasks that have been scheduled",
          inputSchema: z.object({}),
          execute: async () => {
            const tasks = this.getSchedules();
            return tasks.length > 0 ? tasks : "No scheduled tasks found.";
          }
        }),

        cancelScheduledTask: tool({
          description: "Cancel a scheduled task by its ID",
          inputSchema: z.object({
            taskId: z.string().describe("The ID of the task to cancel")
          }),
          execute: async ({ taskId }) => {
            try {
              this.cancelSchedule(taskId);
              return `Task ${taskId} cancelled.`;
            } catch (error) {
              return `Error cancelling task: ${error}`;
            }
          }
        })
      }, especialista, new Set(Object.keys(mcpTools))) as any,
      // En acciones contables de registro/sync se exige llamada a herramienta
      // (evita que el modelo afirme un registro/sync que nunca ejecuto).
      ...(especialista === "contable" && /\b(registra|sincroniz|apunta|anota|guarda)\w*/i.test(textoUsuario)
        ? { toolChoice: "required" as const }
        : {}),
      stopWhen: stepCountIs(20),
      maxOutputTokens: 8192,
      onFinish: ({ usage }) => {
        // 1. Registrar consumo, sin bloquear el cierre del stream
        this.ctx.waitUntil(
          recordUsage(this.env, {
            tenantId: tenant.id,
            conversationId: this.name.split("__").slice(1).join("__"),
            model: tenant.model,
            inputTokens: usage?.inputTokens ?? 0,
            outputTokens: usage?.outputTokens ?? 0,
          }).catch((e) => console.error("usage failed", e)),
        );

        // 2. Resumen de la conversacion, tambien en segundo plano
        this.ctx.waitUntil(
          (async () => {
            try {
              const convId = this.name.split("__").slice(1).join("__");
              const recientes = this.messages.slice(-8);
              const texto = recientes
                .map((m: any) => {
                  const t = (m.parts ?? [])
                    .filter((p: any) => p.type === "text")
                    .map((p: any) => p.text)
                    .join(" ");
                  return m.role + ": " + t;
                })
                .filter((l: string) => l.length > 6)
                .join("\n")
                .slice(0, 4000);

              if (texto.length > 40) {
                const r: any = await this.env.AI.run("@cf/zai-org/glm-4.7-flash" as any, {
                  messages: [
                    {
                      role: "system",
                      content:
                        "Resume en 3 a 5 lineas que se ha tratado y que datos importantes dio el usuario. Sin introduccion, directo al contenido.",
                    },
                    { role: "user", content: texto },
                  ],
                } as any);

                const resumen = String(
                  r?.response ?? r?.choices?.[0]?.message?.content ?? "",
                )
                  .trim()
                  .slice(0, 900);

                if (resumen) {
                  await this.env.DB.prepare(
                    "INSERT OR REPLACE INTO conversation_memory (conversation_id, tenant_id, summary, updated_at) VALUES (?, ?, ?, ?)",
                  )
                    .bind(convId, tenant.id, resumen, Date.now())
                    .run();
                }
              }
            } catch (e) {
              console.error("summary failed", e);
            }
          })(),
        );
      },      abortSignal: options?.abortSignal
    });

    return result.toUIMessageStreamResponse();
  }

  async executeTask(description: string, _task: Schedule<string>) {
    // Do the actual work here (send email, call API, etc.)
    console.log(`Executing scheduled task: ${description}`);

    // Notify connected clients via a broadcast event.
    // We use broadcast() instead of saveMessages() to avoid injecting
    // into chat history — that would cause the AI to see the notification
    // as new context and potentially loop.
    this.broadcast(
      JSON.stringify({
        type: "scheduled-task",
        description,
        timestamp: new Date().toISOString()
      })
    );
  }
}

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) return handleApi(request, env, url);
    if (url.pathname.startsWith("/agents/")) return handleAgent(request, env, url);
    return (
      (await routeAgentRequest(request, env)) ||
      new Response("Not found", { status: 404 })
    );
  }
} satisfies ExportedHandler<Env>;
