import { json } from "./auth";

export async function listPosts(env: any, url: URL): Promise<Response> {
  const limit = Math.min(Number(url.searchParams.get("limit") ?? 100), 500);
  const tag = url.searchParams.get("tag");

  const sql = `SELECT slug, title, description, tag, reading_time, published_at
               FROM blog_posts
               WHERE draft = 0${tag ? " AND tag = ?" : ""}
               ORDER BY published_at DESC
               LIMIT ?`;

  const stmt = env.DB.prepare(sql);
  const rows = await (tag ? stmt.bind(tag, limit) : stmt.bind(limit)).all();

  return json({ posts: rows.results ?? [] });
}

export async function getPost(env: any, slug: string): Promise<Response> {
  const row = await env.DB.prepare(
    "SELECT * FROM blog_posts WHERE slug = ? AND draft = 0",
  )
    .bind(slug)
    .first<any>();

  if (!row) return json({ error: "No encontrado" }, 404);
  return json({ post: row });
}

export async function upsertPost(request: Request, env: any): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as any;
  const slug = String(body.slug ?? "").trim().toLowerCase();

  if (!slug || !body.title || !body.content) {
    return json({ error: "slug, title y content son obligatorios" }, 400);
  }
  if (!/^[a-z0-9-]+$/.test(slug)) {
    return json({ error: "slug solo admite minusculas, numeros y guiones" }, 400);
  }

  const now = Date.now();
  const publishedAt = body.published_at ? Number(body.published_at) : now;
  const words = String(body.content).split(/\s+/).length;
  const readingTime = body.reading_time ?? Math.max(1, Math.round(words / 200));

  await env.DB.prepare(
    `INSERT INTO blog_posts
       (slug, title, description, content, tag, reading_time, published_at, draft, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(slug) DO UPDATE SET
       title = excluded.title,
       description = excluded.description,
       content = excluded.content,
       tag = excluded.tag,
       reading_time = excluded.reading_time,
       published_at = excluded.published_at,
       draft = excluded.draft,
       updated_at = excluded.updated_at`,
  )
    .bind(
      slug,
      body.title,
      body.description ?? "",
      body.content,
      body.tag ?? "IA",
      readingTime,
      publishedAt,
      body.draft ? 1 : 0,
      now,
    )
    .run();

  return json({ ok: true, slug });
}
