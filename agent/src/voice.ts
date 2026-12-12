import { json } from "./auth";

/** Audio -> texto con Whisper. */
export async function handleTranscribe(request: Request, env: any): Promise<Response> {
  const form = await request.formData().catch(() => null);
  const file = form?.get("audio");

  if (!(file instanceof File)) {
    return json({ error: "Falta el campo audio" }, 400);
  }

  const buf = await file.arrayBuffer();
  console.log("AUDIO:", file.type, file.size, "bytes");

  if (buf.byteLength > 10 * 1024 * 1024) {
    return json({ error: "Audio demasiado grande (max 10 MB)" }, 413);
  }

  try {
    const res: any = await env.AI.run("@cf/openai/whisper-large-v3-turbo" as any, {
      audio: new Uint8Array(buf),
    } as any);

    return json({ text: String(res?.text ?? "").trim() });
  } catch (e: any) {
    return json({ error: "Error transcribiendo: " + String(e?.message ?? e) }, 502);
  }
}

/** Texto -> audio con Aura. */
export async function handleTts(request: Request, env: any): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as { text?: string; voice?: string };
  const text = String(body.text ?? "").slice(0, 1200);
  const voice = String(body.voice ?? "asteria");

  if (!text) return json({ error: "Falta el texto" }, 400);

  try {
    const res: any = await env.AI.run("@cf/deepgram/aura-2-es" as any, {
      text,
      speaker: voice,
    } as any);

    let body: BodyInit;

    if (res instanceof ReadableStream) {
      body = res;
    } else if (typeof res?.audio === "string") {
      const bin = atob(res.audio);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      body = bytes;
    } else if (res?.audio instanceof ReadableStream) {
      body = res.audio;
    } else {
      return json({ error: "Respuesta de audio no reconocida" }, 502);
    }

    return new Response(body, {
      headers: {
        "content-type": "audio/mpeg",
        "cache-control": "no-store",
      },
    });
  } catch (e: any) {
    return json({ error: "Error generando audio: " + String(e?.message ?? e) }, 502);
  }
}
