import { useEffect, useState } from "react";

function Overlay({ title, onClose, children }: any) {
  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}
      onClick={onClose}
    >
      <div
        style={{ width: "min(620px,100%)", maxHeight: "85vh", overflowY: "auto", background: "var(--brand-surface)", border: "1px solid var(--brand-line)", borderRadius: 16, padding: 28 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>{title}</h2>
          <button onClick={onClose} style={{ background: "transparent", border: 0, color: "var(--brand-muted)", fontSize: 22, cursor: "pointer", lineHeight: 1 }}>×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Row({ label, value }: any) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", padding: "10px 0", borderBottom: "1px solid var(--brand-line)", fontSize: 14 }}>
      <span style={{ color: "var(--brand-muted)" }}>{label}</span>
      <span style={{ fontWeight: 500 }}>{value}</span>
    </div>
  );
}

export function UsagePanel({ onClose }: any) {
  const [me, setMe] = useState<any>(null);

  useEffect(() => {
    fetch("/api/me").then((r) => (r.ok ? r.json() : null)).then(setMe);
  }, []);

  const u = me?.usage;
  const pct = u?.quota ? Math.min(100, Math.round((u.neurons / u.quota) * 100)) : 0;

  return (
    <Overlay title="Uso" onClose={onClose}>
      {!u ? (
        <p style={{ color: "var(--brand-muted)" }}>Cargando...</p>
      ) : (
        <>
          <div style={{ marginBottom: 24 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 8 }}>
              <span style={{ color: "var(--brand-muted)" }}>Periodo {u.period}</span>
              <span>{Math.round(u.neurons).toLocaleString("es-ES")} / {u.quota.toLocaleString("es-ES")}</span>
            </div>
            <div style={{ height: 6, borderRadius: 3, background: "var(--brand-surface-2)", overflow: "hidden" }}>
              <div style={{ height: "100%", width: pct + "%", background: "var(--brand-accent)", transition: "width .3s" }} />
            </div>
          </div>

          <Row label="Neuronas consumidas" value={Math.round(u.neurons).toLocaleString("es-ES")} />
          <Row label="Restantes" value={Math.round(u.remaining).toLocaleString("es-ES")} />
          <Row label="Tokens de entrada" value={u.input_tokens.toLocaleString("es-ES")} />
          <Row label="Tokens de salida" value={u.output_tokens.toLocaleString("es-ES")} />
          <Row label="Peticiones" value={u.requests} />
        </>
      )}
    </Overlay>
  );
}

export function SettingsPanel({ onClose }: any) {
  const [me, setMe] = useState<any>(null);
  const [model, setModel] = useState("");
  const [prompt, setPrompt] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/me").then((r) => (r.ok ? r.json() : null)).then((d) => {
      setMe(d);
      setModel(d?.tenant?.model ?? "");
    });
  }, []);

  async function guardar() {
    setBusy(true);
    setMsg(null);
    const r = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, ...(prompt ? { system_prompt: prompt } : {}) }),
    });
    setBusy(false);
    setMsg(r.ok ? "Guardado." : "No se pudo guardar.");
  }

  return (
    <Overlay title="Ajustes" onClose={onClose}>
      {!me ? (
        <p style={{ color: "var(--brand-muted)" }}>Cargando...</p>
      ) : (
        <>
          <Row label="Email" value={me.tenant.email} />
          <Row label="Plan" value={me.tenant.plan} />
          <Row label="Estado" value={me.tenant.subscription_status ?? "activo"} />

          <Row label="Modelo" value="GPT-OSS 120B" />

          <div style={{ marginTop: 20 }}>
            <label style={{ display: "block", fontSize: 13, color: "var(--brand-muted)", marginBottom: 6 }}>Instrucciones del asistente</label>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Dejalo vacio para mantener el actual"
              rows={5}
              style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid var(--brand-line)", background: "var(--brand-surface-2)", color: "var(--brand-text)", fontSize: 14, resize: "vertical" }}
            />
          </div>

          {msg && <p style={{ fontSize: 13, color: msg === "Guardado." ? "var(--brand-accent-2)" : "#e5484d" }}>{msg}</p>}

          <button
            onClick={guardar}
            disabled={busy}
            style={{ marginTop: 16, width: "100%", padding: "11px 16px", borderRadius: 8, border: 0, background: "var(--brand-accent)", color: "#fff", fontWeight: 600, fontSize: 14, cursor: "pointer" }}
          >
            {busy ? "Guardando..." : "Guardar cambios"}
          </button>
        </>
      )}
    </Overlay>
  );
}

export function BillingPanel({ onClose }: any) {
  const [me, setMe] = useState<any>(null);

  useEffect(() => {
    fetch("/api/me").then((r) => (r.ok ? r.json() : null)).then(setMe);
  }, []);

  return (
    <Overlay title="Facturacion" onClose={onClose}>
      {!me ? (
        <p style={{ color: "var(--brand-muted)" }}>Cargando...</p>
      ) : (
        <>
          <Row label="Plan actual" value={me.tenant.plan} />
          <Row label="Estado" value={me.tenant.subscription_status ?? "activo"} />
          <Row label="Renueva" value={me.tenant.current_period_end ? new Date(me.tenant.current_period_end).toLocaleDateString("es-ES") : "—"} />

          <p style={{ color: "var(--brand-muted)", fontSize: 13, marginTop: 24 }}>
            Para cambiar de plan, actualizar el metodo de pago o descargar facturas,
            escribenos a info@trendiverse.org.
          </p>

          <a
            href="https://trendiverse.org/precios/"
            target="_blank"
            rel="noreferrer"
            style={{ display: "block", textAlign: "center", marginTop: 16, padding: "11px 16px", borderRadius: 8, background: "var(--brand-accent)", color: "#fff", fontWeight: 600, fontSize: 14, textDecoration: "none" }}
          >
            Ver planes
          </a>
        </>
      )}
    </Overlay>
  );
}
