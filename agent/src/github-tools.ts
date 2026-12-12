import { tool } from "ai";
import { z } from "zod";
import { decryptToken } from "./crypto";

async function getToken(env: any, tenantId: string, provider: string): Promise<string | null> {
  const row = await env.DB.prepare(
    "SELECT token FROM connector_tokens WHERE tenant_id = ? AND provider = ?",
  )
    .bind(tenantId, provider)
    .first<any>();
  if (!row?.token) return null;
  return await decryptToken(env.TOKEN_ENCRYPTION_KEY, row.token);
}

async function gh(token: string, path: string, init: RequestInit = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "Trendiverse",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init.headers ?? {}),
    },
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GitHub ${res.status}: ${text.slice(0, 200)}`);
  }

  return res.json();
}

function decodeBase64Text(b64: string): string {
  const bin = atob(b64.replace(/\n/g, ""));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export async function githubTools(env: any, tenantId: string) {
  const token = await getToken(env, tenantId, "github");
  if (!token) return {};

  return {
    github_list_repos: tool({
      description:
        "Lista los repositorios del usuario en GitHub. Usalo cuando pregunte por sus proyectos o repos.",
      inputSchema: z.object({
        limit: z.number().optional().describe("Maximo de repos, por defecto 10"),
      }),
      execute: async ({ limit }: { limit?: number }) => {
        const repos: any = await gh(token, "/user/repos?sort=updated&per_page=" + Math.min(limit ?? 10, 30));
        return repos.map((r: any) => ({
          name: r.full_name,
          private: r.private,
          language: r.language,
          updated: r.updated_at,
          description: r.description,
        }));
      },
    }),

    github_list_tree: tool({
      description:
        "Lista recursivamente los ficheros de un repositorio (arbol git de una rama). Parametro repo en formato 'owner/repo'.",
      inputSchema: z.object({
        repo: z.string().describe("Repositorio 'owner/repo'"),
        ref: z.string().optional().describe("Rama o commit, por defecto main"),
      }),
      execute: async ({ repo, ref }: { repo: string; ref?: string }) => {
        const tree: any = await gh(token, `/repos/${repo}/git/trees/${encodeURIComponent(ref ?? "main")}?recursive=1`);
        const files = (tree.tree ?? []).filter((t: any) => t.type === "blob").map((t: any) => t.path);
        return { repo, ref: ref ?? "main", truncated: !!tree.truncated, files: files.slice(0, 500) };
      },
    }),

    github_read_file: tool({
      description:
        "Lee el contenido de texto de un fichero de un repositorio. Parametros: repo 'owner/repo', path del fichero y ref opcional.",
      inputSchema: z.object({
        repo: z.string().describe("Repositorio 'owner/repo'"),
        path: z.string().describe("Ruta del fichero dentro del repo"),
        ref: z.string().optional().describe("Rama o commit, por defecto la rama por defecto"),
      }),
      execute: async ({ repo, path, ref }: { repo: string; path: string; ref?: string }) => {
        const q = ref ? `?ref=${encodeURIComponent(ref)}` : "";
        const encodedPath = path.split("/").map(encodeURIComponent).join("/");
        const res: any = await gh(token, `/repos/${repo}/contents/${encodedPath}${q}`);
        if (Array.isArray(res)) return { error: "La ruta es un directorio; usa github_list_tree para ver su contenido" };
        const text = res.content ? decodeBase64Text(res.content) : "";
        return { path: res.path, sha: res.sha, size: res.size, text: text.slice(0, 12000) };
      },
    }),

    github_list_issues: tool({
      description: "Lista las issues abiertas de un repositorio.",
      inputSchema: z.object({
        repo: z.string().describe("Formato usuario/repositorio, por ejemplo octocat/hello-world"),
        limit: z.number().optional(),
      }),
      execute: async ({ repo, limit }: { repo: string; limit?: number }) => {
        const issues: any = await gh(
          token,
          `/repos/${repo}/issues?state=open&per_page=${Math.min(limit ?? 10, 30)}`,
        );
        return issues.map((i: any) => ({
          number: i.number,
          title: i.title,
          author: i.user?.login,
          labels: (i.labels ?? []).map((l: any) => l.name),
        }));
      },
    }),

    github_create_issue: tool({
      description: "Crea una issue nueva en un repositorio. Confirma con el usuario antes de usarla.",
      inputSchema: z.object({
        repo: z.string().describe("Formato usuario/repositorio"),
        title: z.string(),
        body: z.string().optional(),
      }),
      execute: async ({ repo, title, body }: { repo: string; title: string; body?: string }) => {
        const issue: any = await gh(token, `/repos/${repo}/issues`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title, body: body ?? "" }),
        });
        return { number: issue.number, url: issue.html_url };
      },
    }),

    github_write_file: tool({
      description:
        "Crea o modifica un archivo en un repositorio. Genera un commit automaticamente. Requiere aprobacion del usuario.",
      inputSchema: z.object({
        repo: z.string().describe("Formato usuario/repositorio"),
        path: z.string().describe("Ruta del archivo, por ejemplo src/index.ts"),
        content: z.string().describe("Contenido completo del archivo"),
        message: z.string().describe("Mensaje del commit"),
        branch: z.string().optional().describe("Rama, por defecto la principal"),
      }),
      needsApproval: true,
      execute: async ({ repo, path, content, message, branch }: any) => {
        let sha: string | undefined;

        try {
          const actual: any = await gh(token, `/repos/${repo}/contents/${path}` + (branch ? `?ref=${branch}` : ""));
          sha = actual?.sha;
        } catch {
          sha = undefined;
        }

        const body: any = {
          message,
          content: btoa(unescape(encodeURIComponent(content))),
          ...(sha ? { sha } : {}),
          ...(branch ? { branch } : {}),
        };

        const res: any = await gh(token, `/repos/${repo}/contents/${path}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });

        return {
          ok: true,
          commit: res.commit?.sha,
          url: res.commit?.html_url,
          accion: sha ? "modificado" : "creado",
        };
      },
    }),

    github_create_branch: tool({
      description: "Crea una rama nueva a partir de otra. Util para trabajar sin tocar main.",
      inputSchema: z.object({
        repo: z.string(),
        branch: z.string().describe("Nombre de la rama nueva"),
        from: z.string().optional().describe("Rama base, por defecto main"),
      }),
      needsApproval: true,
      execute: async ({ repo, branch, from }: any) => {
        const base = from ?? "main";
        const ref: any = await gh(token, `/repos/${repo}/git/ref/heads/${base}`);
        const res: any = await gh(token, `/repos/${repo}/git/refs`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: ref.object.sha }),
        });
        return { ok: true, branch, sha: res.object?.sha };
      },
    }),

    github_create_pr: tool({
      description: "Abre un pull request de una rama a otra.",
      inputSchema: z.object({
        repo: z.string(),
        title: z.string(),
        head: z.string().describe("Rama con los cambios"),
        base: z.string().optional().describe("Rama destino, por defecto main"),
        body: z.string().optional(),
      }),
      needsApproval: true,
      execute: async ({ repo, title, head, base, body }: any) => {
        const res: any = await gh(token, `/repos/${repo}/pulls`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title, head, base: base ?? "main", body: body ?? "" }),
        });
        return { ok: true, number: res.number, url: res.html_url };
      },
    }),

    github_trigger_workflow: tool({
      description:
        "Dispara un workflow de GitHub Actions, por ejemplo el de despliegue. Requiere aprobacion.",
      inputSchema: z.object({
        repo: z.string(),
        workflow: z.string().describe("Nombre del archivo del workflow, por ejemplo deploy.yml"),
        ref: z.string().optional().describe("Rama, por defecto main"),
      }),
      needsApproval: true,
      execute: async ({ repo, workflow, ref }: any) => {
        await gh(token, `/repos/${repo}/actions/workflows/${workflow}/dispatches`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ref: ref ?? "main" }),
        });
        return { ok: true, mensaje: `Workflow ${workflow} disparado en ${ref ?? "main"}` };
      },
    }),
    github_search_code: tool({
      description: "Busca codigo en los repositorios del usuario.",
      inputSchema: z.object({
        query: z.string().describe("Termino de busqueda"),
      }),
      execute: async ({ query }: { query: string }) => {
        const res: any = await gh(token, `/search/code?q=${encodeURIComponent(query)}&per_page=10`);
        return (res.items ?? []).map((i: any) => ({
          repo: i.repository?.full_name,
          path: i.path,
        }));
      },
    }),
  };
}
