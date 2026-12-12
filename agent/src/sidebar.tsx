import { useEffect, useRef, useState } from "react";
import { Wordmark } from "./logo";

export interface Conversation {
  id: string;
  title: string;
  updatedAt: number;
  pinned?: boolean;
}

const KEY = "conversations";
const ACTIVE = "activeConversation";

export function loadConversations(): Conversation[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function persist(list: Conversation[]) {
  localStorage.setItem(KEY, JSON.stringify(list.slice(0, 100)));
  window.dispatchEvent(new Event("conversations-changed"));
}

export function saveConversation(id: string, title: string) {
  const list = loadConversations();
  const existente = list.find((c) => c.id === id);

  if (existente) {
    // No sobrescribir un título puesto a mano
    if (existente.title && existente.title !== "Nueva conversación") return;
    existente.updatedAt = Date.now();
    if (!existente.title) existente.title = title.trim() || "Nueva conversación";
    persist(list);
    return;
  }

  list.unshift({
    id,
    title: title.trim() || "Nueva conversación",
    updatedAt: Date.now(),
    pinned: false,
  });
  persist(list);
}

function togglePin(id: string) {
  const list = loadConversations();
  const c = list.find((x) => x.id === id);
  if (c) c.pinned = !c.pinned;
  persist(list);
}

function renameConversation(id: string, title: string) {
  const list = loadConversations();
  const c = list.find((x) => x.id === id);
  if (c) c.title = title.trim() || c.title;
  persist(list);
}

function deleteConversation(id: string) {
  persist(loadConversations().filter((c) => c.id !== id));
}

/** Agrupa por antigüedad, con las fijadas siempre arriba. */
function groupByDate(list: Conversation[]) {
  const ahora = new Date();
  const hoy = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate()).getTime();
  const ayer = hoy - 86_400_000;
  const semana = hoy - 7 * 86_400_000;
  const mes = hoy - 30 * 86_400_000;

  const fijadas = list.filter((c) => c.pinned);
  const resto = list.filter((c) => !c.pinned);

  const grupos: { label: string; items: Conversation[] }[] = [
    { label: "Fijadas", items: fijadas },
    { label: "Hoy", items: [] },
    { label: "Ayer", items: [] },
    { label: "Últimos 7 días", items: [] },
    { label: "Últimos 30 días", items: [] },
    { label: "Más antiguas", items: [] },
  ];

  for (const c of resto) {
    if (c.updatedAt >= hoy) grupos[1].items.push(c);
    else if (c.updatedAt >= ayer) grupos[2].items.push(c);
    else if (c.updatedAt >= semana) grupos[3].items.push(c);
    else if (c.updatedAt >= mes) grupos[4].items.push(c);
    else grupos[5].items.push(c);
  }

  return grupos.filter((g) => g.items.length > 0);
}

function UsageBar() {
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive) setData(d);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (!data?.usage) return null;

  const { usage, tenant } = data;
  const pct = usage.quota ? Math.min(100, Math.round((usage.neurons / usage.quota) * 100)) : 0;
  const low = pct >= 80;

  return (
    <div className="brand-usage">
      <div className="brand-usage-row">
        <span className="brand-usage-plan">{tenant.plan}</span>
        <span className="brand-usage-num">
          {Math.round(usage.neurons).toLocaleString("es-ES")} /{" "}
          {usage.quota.toLocaleString("es-ES")}
        </span>
      </div>
      <div className="brand-usage-track">
        <div
          className={`brand-usage-fill${low ? " low" : ""}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="brand-usage-hint">
        {low
          ? "Cuota casi agotada"
          : `${usage.remaining.toLocaleString("es-ES")} neuronas disponibles`}
      </span>
    </div>
  );
}

export function ConversationSidebar({
  activeId,
  onSelect,
  onNavigate,
  className,
}: {
  activeId: string;
  onSelect: (id: string) => void;
  onNavigate?: (panel: string) => void;
  className?: string;
}) {
  const [list, setList] = useState<Conversation[]>([]);
  const [menuAbierto, setMenuAbierto] = useState<string | null>(null);
  const [renombrando, setRenombrando] = useState<string | null>(null);
  const [nuevoTitulo, setNuevoTitulo] = useState("");
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const refresh = () => setList(loadConversations());
    refresh();
    window.addEventListener("conversations-changed", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("conversations-changed", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  useEffect(() => {
    if (!menuAbierto) return;
    function fuera(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuAbierto(null);
      }
    }
    document.addEventListener("mousedown", fuera);
    return () => document.removeEventListener("mousedown", fuera);
  }, [menuAbierto]);

  function startNew() {
    const id = crypto.randomUUID();
    localStorage.setItem(ACTIVE, id);
    onSelect(id);
  }

  function select(id: string) {
    localStorage.setItem(ACTIVE, id);
    onSelect(id);
  }

  function confirmarRenombrar(id: string) {
    if (nuevoTitulo.trim()) renameConversation(id, nuevoTitulo);
    setRenombrando(null);
    setNuevoTitulo("");
  }

  function confirmarBorrar(c: Conversation) {
    if (confirm(`¿Eliminar "${c.title}"? Esta acción no se puede deshacer.`)) {
      deleteConversation(c.id);
      setMenuAbierto(null);
      if (c.id === activeId) startNew();
    }
  }

  const grupos = groupByDate(list);

  return (
    <aside className={className ? `brand-sidebar ${className}` : "brand-sidebar"}>
      <div className="brand-logo">
        <Wordmark />
      </div>

      <nav className="brand-nav">
        <button className="brand-nav-item" onClick={() => onNavigate?.("usage")}>
          Uso
        </button>
        <button className="brand-nav-item" onClick={() => onNavigate?.("settings")}>
          Ajustes
        </button>
        <button className="brand-nav-item" onClick={() => onNavigate?.("billing")}>
          Facturación
        </button>
        <button className="brand-nav-item" onClick={() => onNavigate?.("contabilidad")}>
          Contabilidad
        </button>
        <button className="brand-nav-item" onClick={() => onNavigate?.("facturas")}>
          Facturas
        </button>
      </nav>

      <div className="brand-list">
        {grupos.length === 0 && (
          <p className="brand-empty">Aún no hay conversaciones.</p>
        )}

        {grupos.map((g) => (
          <div key={g.label} className="brand-group">
            <div className="brand-group-label">{g.label}</div>

            {g.items.map((c) => (
              <div key={c.id} className="brand-item-wrap">
                {renombrando === c.id ? (
                  <input
                    className="brand-rename"
                    value={nuevoTitulo}
                    autoFocus
                    onChange={(e) => setNuevoTitulo(e.target.value)}
                    onBlur={() => confirmarRenombrar(c.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") confirmarRenombrar(c.id);
                      if (e.key === "Escape") {
                        setRenombrando(null);
                        setNuevoTitulo("");
                      }
                    }}
                  />
                ) : (
                  <button
                    onClick={() => select(c.id)}
                    title={c.title}
                    className={`brand-item${c.id === activeId ? " active" : ""}`}
                  >
                    {c.pinned && <span className="brand-pin">📌</span>}
                    <span className="brand-item-title">{c.title}</span>
                    <span className="brand-item-time">
                      {new Date(c.updatedAt).toLocaleTimeString("es-ES", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </button>
                )}

                <button
                  className="brand-item-menu"
                  aria-label="Opciones"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuAbierto(menuAbierto === c.id ? null : c.id);
                  }}
                >
                  ⋯
                </button>

                {menuAbierto === c.id && (
                  <div className="brand-menu" ref={menuRef}>
                    <button
                      onClick={() => {
                        togglePin(c.id);
                        setMenuAbierto(null);
                      }}
                    >
                      {c.pinned ? "Quitar fijada" : "Fijar"}
                    </button>
                    <button
                      onClick={() => {
                        setRenombrando(c.id);
                        setNuevoTitulo(c.title);
                        setMenuAbierto(null);
                      }}
                    >
                      Renombrar
                    </button>
                    <button className="danger" onClick={() => confirmarBorrar(c)}>
                      Eliminar
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>

      <button
        className="brand-logout"
        onClick={async () => {
          await fetch("/api/logout", { method: "POST" });
          location.reload();
        }}
      >
        Cerrar sesión
      </button>

      <UsageBar />
    </aside>
  );
}
