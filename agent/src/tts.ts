/**
 * Genera audio en ingles con Deepgram Aura 2 y lo cachea en el edge.
 * GET /api/tts?text=...&voice=asteria
 */
export async function handleTts(request: Request, env: any): Promise<Response> {
  const url = new URL(request.url);
  const text = (url.searchParams.get("text") || "").trim().slice(0, 1200);
  const voice = url.searchParams.get("voice") || "asteria";

  if (!text) return new Response("Falta el parametro text", { status: 400 });

  const cache = caches.default;
  const cacheKey = new Request(url.toString(), { method: "GET" });
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  let body: BodyInit;
  try {
    const res: any = await env.AI.run("@cf/deepgram/aura-2-en", {
      text,
      speaker: voice,
    });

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
      return new Response("Respuesta de audio no reconocida", { status: 502 });
    }
  } catch (e) {
    return new Response("Error generando audio: " + String(e), { status: 502 });
  }

  const out = new Response(body, {
    headers: {
      "content-type": "audio/mpeg",
      "cache-control": "public, max-age=86400",
      "access-control-allow-origin": "*",
    },
  });

  await cache.put(cacheKey, out.clone());
  return out;
}
