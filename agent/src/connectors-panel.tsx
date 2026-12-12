import { useEffect, useState } from "react";

export function ConnectorsPanel({ onClose, agent }: any) {
  const [items, setItems] = useState<any[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [tokenFor, setTokenFor] = useState<string | null>(null);
  const [token, setToken] = useState("");

  async function load() {
    const r = await fetch("/api/connectors");
    if (r.ok) setItems((await r.json()).catalog ?? []);
  }

  useEffect(() => { load(); }, []);

  function abrirVentana() {
    const w = 600, h = 720;
    const left = Math.max(0, (window.screen.width - w) / 2);
    const top = Math.max(0, (window.screen.height - h) / 2);
    return window.open("", "mcp-oauth", `width=${w},height=${h},left=${left},top=${top}`);
  }

  async function conectar(c: any) {
    if (c.auth === "token") {
      setTokenFor(c.id);
      setToken("");
      setMsg(null);
      return;
    }

    setBusy(c.id);
    setMsg(null);
    const win = c.auth === "oauth" ? abrirVentana() : null;

    try {
      const res: any = await agent.call("addServer", [c.name, c.url]);
      const authUrl = res?.authUrl ?? res?.server?.authUrl ?? res?.state?.authUrl ?? null;

      if (authUrl) {
        if (win) win.location.href = authUrl; else window.open(authUrl, "_blank");
        setMsg("Autoriza en la ventana abierta.");
      } else {
        if (win) win.close();
        setMsg(c.name + " conectado.");
        await load();
      }
    } catch (e: any) {
      if (win) win.close();
      setMsg("Error: " + String(e?.message ?? e).slice(0, 120));
    } finally {
      setBusy(null);
    }
  }

  async function guardarToken(c: any) {
    setBusy(c.id);
    try {
      const r = await fetch("/api/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: c.id, token }),
      });
      if (r.ok) {
        setMsg(c.name + " conectado.");
        setTokenFor(null);
        setToken("");
        await load();
      } else {
        setMsg("Token rechazado.");
      }
    } finally {
      setBusy(null);
    }
  }

  async function desconectar(c: any) {
    setBusy(c.id);
    if (c.auth === "token") {
      await fetch("/api/tokens?provider=" + c.id, { method: "DELETE" });
    } else {
      await fetch("/api/connectors?url=" + encodeURIComponent(c.url), { method: "DELETE" });
    }
    await load();
    setMsg(c.name + " desconectado. Recarga para aplicar.");
    setBusy(null);
  }

  const cats = [...new Set(items.map((i) => i.category))];

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", zIndex: 100, display: "flex", justifyContent: "flex-end" }} onClick={onClose}>
      <div style={{ width: "min(460px,100%)", height: "100%", background: "var(--brand-surface)", borderLeft: "1px solid var(--brand-line)", padding: 24, overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>Conectores</h2>
          <button onClick={onClose} style={{ background: "transparent", border: 0, color: "var(--brand-muted)", fontSize: 22, cursor: "pointer" }}>×</button>
        </div>

        <p style={{ color: "var(--brand-muted)", fontSize: 13, marginTop: 8 }}>
          Conecta apps para que el asistente pueda usarlas.
        </p>

        {msg && (
          <div style={{ marginTop: 14, padding: 12, borderRadius: 10, background: "color-mix(in srgb, var(--brand-accent) 15%, transparent)", border: "1px solid color-mix(in srgb, var(--brand-accent) 40%, transparent)", fontSize: 13 }}>
            {msg}
          </div>
        )}

        {cats.map((cat) => (
          <div key={cat} style={{ marginTop: 24 }}>
            <h3 style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: ".08em", color: "var(--brand-muted)", margin: "0 0 10px" }}>{cat}</h3>
            {items.filter((i) => i.category === cat).map((c) => (
              <div key={c.id} style={{ padding: 14, borderRadius: 10, border: "1px solid var(--brand-line)", background: "var(--brand-surface-2)", marginBottom: 8 }}>
                <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>{c.name}</div>
                    <div style={{ color: "var(--brand-muted)", fontSize: 12.5, marginTop: 2 }}>{c.description}</div>
                  </div>
                  <button
                    onClick={() => (c.connected ? desconectar(c) : conectar(c))}
                    disabled={busy === c.id}
                    style={{
                      padding: "6px 14px", borderRadius: 8,
                      border: c.connected ? "1px solid var(--brand-line)" : 0,
                      background: c.connected ? "transparent" : "linear-gradient(135deg, var(--brand-accent), var(--brand-accent-2))",
                      color: c.connected ? "var(--brand-muted)" : "#080a10",
                      fontWeight: 600, fontSize: 12.5, cursor: "pointer", whiteSpace: "nowrap",
                    }}
                  >
                    {busy === c.id ? "..." : c.connected ? "Desconectar" : "Conectar"}
                  </button>
                </div>

                {tokenFor === c.id && (
                  <div style={{ marginTop: 12 }}>
                    <div style={{ fontSize: 12, color: "var(--brand-muted)", marginBottom: 6 }}>{c.tokenHint}</div>
                    <input
                      type="password"
                      value={token}
                      onChange={(e) => setToken(e.target.value)}
                      placeholder="Pega el token aqui"
                      style={{ width: "100%", padding: "9px 12px", borderRadius: 8, border: "1px solid var(--brand-line)", background: "var(--brand-surface)", color: "var(--brand-text)", fontSize: 13, marginBottom: 8 }}
                    />
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        onClick={() => guardarToken(c)}
                        disabled={!token || busy === c.id}
                        style={{ flex: 1, padding: "8px 14px", borderRadius: 8, border: 0, background: "linear-gradient(135deg, var(--brand-accent), var(--brand-accent-2))", color: "#080a10", fontWeight: 700, fontSize: 13, cursor: "pointer" }}
                      >
                        Guardar
                      </button>
                      <button
                        onClick={() => { setTokenFor(null); setToken(""); }}
                        style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid var(--brand-line)", background: "transparent", color: "var(--brand-muted)", fontSize: 13, cursor: "pointer" }}
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
