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

  const [prompt, setPrompt] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/me").then((r) => (r.ok ? r.json() : null)).then((d) => {
      setMe(d);
    });
  }, []);

  async function guardar() {
    setBusy(true);
    setMsg(null);
    const r = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...(prompt ? { system_prompt: prompt } : {}) }),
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

export function ContabilidadPanel({ onClose }: any) {
  const hoy = new Date().toISOString().slice(0, 10);
  const inicioTrimestre = (() => {
    const n = new Date();
    return new Date(Date.UTC(n.getUTCFullYear(), Math.floor(n.getUTCMonth() / 3) * 3, 1)).toISOString().slice(0, 10);
  })();
  const finTrimestre = (() => {
    const n = new Date();
    return new Date(Date.UTC(n.getUTCFullYear(), Math.floor(n.getUTCMonth() / 3) * 3 + 3, 0)).toISOString().slice(0, 10);
  })();

  const [desde, setDesde] = useState(inicioTrimestre);
  const [hasta, setHasta] = useState(finTrimestre);
  const [movimientos, setMovimientos] = useState<any[]>([]);
  const [resumen, setResumen] = useState<any>(null);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [form, setForm] = useState({
    tipo: "gasto",
    fecha: hoy,
    concepto: "",
    categoria: "",
    total: "",
    iva: "21",
    metodo_pago: "",
    contraparte: "",
    factura_ref: "",
  });

  async function cargar(d = desde, h = hasta) {
    setCargando(true);
    const r = await fetch(`/api/contabilidad?desde=${d}&hasta=${h}`);
    const data: any = await r.json().catch(() => null);
    if (r.ok && data) {
      setMovimientos(data.movimientos ?? []);
      setResumen(data.resumen ?? null);
    }
    setCargando(false);
  }

  useEffect(() => {
    cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function guardar(e: any) {
    e.preventDefault();
    setGuardando(true);
    setMsg(null);
    const r = await fetch("/api/contabilidad", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tipo: form.tipo,
        fecha: form.fecha,
        concepto: form.concepto,
        categoria: form.categoria || undefined,
        total_euros: Number(form.total),
        iva_porcentaje: Number(form.iva),
        metodo_pago: form.metodo_pago || undefined,
        contraparte: form.contraparte || undefined,
        factura_ref: form.factura_ref || undefined,
      }),
    });
    setGuardando(false);
    if (!r.ok) {
      const d: any = await r.json().catch(() => ({}));
      setMsg(d.error ?? "No se pudo guardar.");
      return;
    }
    setMsg("Movimiento guardado.");
    setForm({ ...form, concepto: "", total: "", factura_ref: "" });
    await cargar();
  }

  async function borrar(id: number) {
    if (!confirm("¿Eliminar este movimiento?")) return;
    await fetch(`/api/contabilidad/${id}`, { method: "DELETE" });
    await cargar();
  }

  const fmt = (n: any) => Number(n ?? 0).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
  const inputStyle = {
    width: "100%",
    padding: "10px 12px",
    borderRadius: 8,
    border: "1px solid var(--brand-line)",
    background: "var(--brand-surface-2)",
    color: "var(--brand-text)",
    fontSize: 14,
  } as const;
  const lbl = { display: "block", fontSize: 12, color: "var(--brand-muted)", marginBottom: 5 } as const;

  return (
    <Overlay title="Contabilidad" onClose={onClose}>
      <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap", marginBottom: 16 }}>
        <label style={{ fontSize: 12, color: "var(--brand-muted)" }}>
          Desde<br />
          <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} style={{ ...inputStyle, marginTop: 4 }} />
        </label>
        <label style={{ fontSize: 12, color: "var(--brand-muted)" }}>
          Hasta<br />
          <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} style={{ ...inputStyle, marginTop: 4 }} />
        </label>
        <button type="button" onClick={() => cargar()} style={{ padding: "10px 16px", borderRadius: 8, border: "1px solid var(--brand-line)", background: "var(--brand-surface-2)", color: "var(--brand-text)", fontWeight: 600, cursor: "pointer" }}>
          Consultar
        </button>
        <a
          href={`/api/contabilidad/export?desde=${desde}&hasta=${hasta}`}
          style={{ padding: "10px 16px", borderRadius: 8, background: "var(--brand-accent)", color: "#fff", fontWeight: 600, fontSize: 14, textDecoration: "none" }}
        >
          Exportar CSV
        </a>
      </div>

      {resumen && (
        <div style={{ marginBottom: 20 }}>
          <Row label="Ingresos del periodo" value={fmt(resumen.ingresos_total_euros)} />
          <Row label="Gastos del periodo" value={fmt(resumen.gastos_total_euros)} />
          <Row label="IVA repercutido" value={fmt(resumen.iva_repercutido_euros)} />
          <Row label="IVA deducible" value={fmt(resumen.iva_deducible_euros)} />
          <Row label="IVA neto a ingresar" value={fmt(Number(resumen.iva_repercutido_euros) - Number(resumen.iva_deducible_euros))} />
          <Row label="Beneficio (ingresos − gastos)" value={fmt(resumen.beneficio_euros)} />
        </div>
      )}

      <form onSubmit={guardar}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10 }}>
          <label style={lbl}>
            Tipo
            <select value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value })} style={inputStyle}>
              <option value="gasto">Gasto</option>
              <option value="ingreso">Ingreso</option>
            </select>
          </label>
          <label style={lbl}>
            Fecha
            <input type="date" value={form.fecha} onChange={(e) => setForm({ ...form, fecha: e.target.value })} style={inputStyle} />
          </label>
          <label style={lbl}>
            Concepto
            <input value={form.concepto} onChange={(e) => setForm({ ...form, concepto: e.target.value })} required placeholder="Ej. Material de oficina" style={inputStyle} />
          </label>
          <label style={lbl}>
            Categoría
            <input value={form.categoria} onChange={(e) => setForm({ ...form, categoria: e.target.value })} list="categorias-conta" placeholder="material, ventas…" style={inputStyle} />
            <datalist id="categorias-conta">
              {["ventas", "servicios", "material", "suministros", "alquiler", "seguridad social", "gestoría", "transporte", "marketing", "software", "otros"].map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>
          <label style={lbl}>
            Total (€, con IVA)
            <input type="number" step="0.01" min="0" value={form.total} onChange={(e) => setForm({ ...form, total: e.target.value })} required placeholder="0,00" style={inputStyle} />
          </label>
          <label style={lbl}>
            IVA %
            <select value={form.iva} onChange={(e) => setForm({ ...form, iva: e.target.value })} style={inputStyle}>
              <option value="21">21 %</option>
              <option value="10">10 %</option>
              <option value="4">4 %</option>
              <option value="0">0 % (sin IVA)</option>
            </select>
          </label>
          <label style={lbl}>
            Método de pago
            <input value={form.metodo_pago} onChange={(e) => setForm({ ...form, metodo_pago: e.target.value })} placeholder="tarjeta, transferencia…" style={inputStyle} />
          </label>
          <label style={lbl}>
            Contraparte
            <input value={form.contraparte} onChange={(e) => setForm({ ...form, contraparte: e.target.value })} placeholder="Proveedor / cliente" style={inputStyle} />
          </label>
          <label style={lbl}>
            Referencia
            <input value={form.factura_ref} onChange={(e) => setForm({ ...form, factura_ref: e.target.value })} placeholder="Nº factura o ticket" style={inputStyle} />
          </label>
        </div>

        {msg && (
          <p style={{ color: msg.startsWith("Movimiento") ? "var(--brand-accent-2)" : "#e5484d", fontSize: 13, marginTop: 12 }}>{msg}</p>
        )}

        <button
          type="submit"
          disabled={guardando}
          style={{ marginTop: 14, width: "100%", padding: "11px 16px", borderRadius: 8, border: 0, background: "var(--brand-accent)", color: "#fff", fontWeight: 600, fontSize: 14, cursor: "pointer" }}
        >
          {guardando ? "Guardando..." : "Añadir movimiento"}
        </button>
      </form>

      <div style={{ marginTop: 24 }}>
        <h3 style={{ margin: "0 0 10px", fontSize: 15, fontWeight: 600 }}>Movimientos del periodo</h3>
        {cargando ? (
          <p style={{ color: "var(--brand-muted)", fontSize: 13 }}>Cargando...</p>
        ) : movimientos.length === 0 ? (
          <p style={{ color: "var(--brand-muted)", fontSize: 13 }}>Sin movimientos en este periodo. Añade el primero con el formulario o díctaselo al agente en el chat.</p>
        ) : (
          movimientos.map((m: any) => (
            <div key={m.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "10px 0", borderBottom: "1px solid var(--brand-line)" }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {m.tipo === "gasto" ? "−" : "+"} {fmt(m.total_euros)} · {m.concepto}
                </div>
                <div style={{ fontSize: 12, color: "var(--brand-muted)" }}>
                  {m.fecha} · {m.categoria}{m.metodo_pago ? ` · ${m.metodo_pago}` : ""}
                </div>
              </div>
              <button
                type="button"
                aria-label="Borrar movimiento"
                title="Borrar movimiento"
                onClick={() => borrar(m.id)}
                style={{ background: "transparent", border: 0, color: "var(--brand-muted)", fontSize: 16, cursor: "pointer", shrink: 0 } as any}
              >
                🗑
              </button>
            </div>
          ))
        )}
      </div>
    </Overlay>
  );
}
