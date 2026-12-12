export interface McpCatalogEntry {
  id: string;
  name: string;
  url: string;
  description: string;
  category: string;
  auth: "oauth" | "token" | "none";
  tokenHint?: string;
}

export const MCP_CATALOG: McpCatalogEntry[] = [
  {
    id: "github",
    name: "GitHub",
    url: "https://api.github.com",
    description: "Repositorios, issues y busqueda de codigo.",
    category: "Desarrollo",
    auth: "token",
    tokenHint: "Personal access token con permisos repo y read:user",
  },
  {
    id: "stripe",
    name: "Stripe",
    url: "https://api.stripe.com",
    description: "Pagos, clientes y saldo de tu cuenta.",
    category: "Negocio",
    auth: "token",
    tokenHint: "Secret key que empieza por sk_live_ o sk_test_",
  },
    {
    id: "notion",
    name: "Notion",
    url: "https://mcp.notion.com/mcp",
    description: "Leer y escribir paginas de Notion.",
    category: "Productividad",
    auth: "oauth",
  },
  {
    id: "linear",
    name: "Linear",
    url: "https://mcp.linear.app/sse",
    description: "Tareas y proyectos de tu equipo.",
    category: "Gestion",
    auth: "oauth",
  },
];

export function findCatalogEntry(url: string): McpCatalogEntry | undefined {
  return MCP_CATALOG.find((e) => e.url === url);
}

export function isAllowedMcpUrl(url: string): boolean {
  return findCatalogEntry(url) !== undefined;
}

export function entryById(id: string): McpCatalogEntry | undefined {
  return MCP_CATALOG.find((e) => e.id === id);
}
