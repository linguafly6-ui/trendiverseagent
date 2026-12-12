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

export function FacturasPanel({ onClose }: any) {
  const hoy = new Date().toISOString().slice(0, 10);
  const [emisor, setEmisor] = useState<any>({ nombre: "", nif: "", direccion: "", email: "", telefono: "", iban: "", texto_pie: "" });
  const [facturas, setFacturas] = useState<any[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [cliente, setCliente] = useState({ nombre: "", nif: "", direccion: "", email: "", fecha: hoy, vencimiento: "", notas: "" });
  const [lineas, setLineas] = useState<any[]>([{ descripcion: "", cantidad: "1", precio: "", iva: "21" }]);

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
  const btnMini = {
    padding: "6px 10px",
    borderRadius: 8,
    border: "1px solid var(--brand-line)",
    background: "var(--brand-surface-2)",
    color: "var(--brand-text)",
    fontSize: 12,
    fontWeight: 600,
    cursor: "pointer",
    textDecoration: "none",
    whiteSpace: "nowrap",
  } as const;

  async function cargarFacturas() {
    const r = await fetch("/api/facturas");
    const d: any = await r.json().catch(() => null);
    if (r.ok && d) setFacturas(d.facturas ?? []);
  }

  useEffect(() => {
    (async () => {
      const r = await fetch("/api/facturas/emisor");
      const d: any = await r.json().catch(() => null);
      if (r.ok && d?.emisor) {
        setEmisor({
          nombre: d.emisor.nombre ?? "",
          nif: d.emisor.nif ?? "",
          direccion: d.emisor.direccion ?? "",
          email: d.emisor.email ?? "",
          telefono: d.emisor.telefono ?? "",
          iban: d.emisor.iban ?? "",
          texto_pie: d.emisor.texto_pie ?? "",
        });
      }
      await cargarFacturas();
    })();
  }, []);

  async function guardarEmisor(e: any) {
    e.preventDefault();
    setMsg(null);
    const r = await fetch("/api/facturas/emisor", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(emisor),
    });
    setMsg(r.ok ? "Datos del emisor guardados." : "No se pudieron guardar los datos del emisor.");
  }

  async function crearFactura(e: any) {
    e.preventDefault();
    setMsg(null);
    const r = await fetch("/api/facturas", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cliente_nombre: cliente.nombre,
        cliente_nif: cliente.nif || undefined,
        cliente_direccion: cliente.direccion || undefined,
        cliente_email: cliente.email || undefined,
        fecha: cliente.fecha || undefined,
        vencimiento: cliente.vencimiento || undefined,
        notas: cliente.notas || undefined,
        lineas: lineas.map((l) => ({
          descripcion: l.descripcion,
          cantidad: Number(l.cantidad),
          precio_euros_sin_iva: Number(l.precio),
          iva_porcentaje: Number(l.iva),
        })),
      }),
    });
    const d: any = await r.json().catch(() => ({}));
    if (!r.ok) {
      setMsg(d.error ?? "No se pudo crear la factura.");
      return;
    }
    setMsg("Borrador creado. Puedes emitirlo cuando esté listo.");
    setCliente({ nombre: "", nif: "", direccion: "", email: "", fecha: hoy, vencimiento: "", notas: "" });
    setLineas([{ descripcion: "", cantidad: "1", precio: "", iva: "21" }]);
    await cargarFacturas();
  }

  async function accion(id: number, path: string, okMsg: string) {
    setMsg(null);
    const r = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    const d: any = await r.json().catch(() => ({}));
    if (!r.ok) {
      setMsg(d.error ?? "No se pudo completar la acción.");
      return;
    }
    setMsg(okMsg);
    await cargarFacturas();
  }

  async function borrar(id: number) {
    if (!confirm("¿Borrar este borrador? Esta acción no se puede deshacer.")) return;
    await fetch(`/api/facturas/${id}`, { method: "DELETE" });
    await cargarFacturas();
  }

  function setLinea(idx: number, campo: string, valor: string) {
    setLineas((prev) => prev.map((l, i) => (i === idx ? { ...l, [campo]: valor } : l)));
  }

  return (
    <Overlay title="Facturas" onClose={onClose}>
      <form onSubmit={guardarEmisor} style={{ marginBottom: 28 }}>
        <h3 style={{ margin: "0 0 12px", fontSize: 15, fontWeight: 600 }}>Tus datos (emisor)</h3>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 10 }}>
          <label style={lbl}>Nombre / razón social<input value={emisor.nombre} onChange={(e) => setEmisor({ ...emisor, nombre: e.target.value })} style={inputStyle} /></label>
          <label style={lbl}>NIF<input value={emisor.nif} onChange={(e) => setEmisor({ ...emisor, nif: e.target.value })} style={inputStyle} /></label>
          <label style={lbl}>Dirección<input value={emisor.direccion} onChange={(e) => setEmisor({ ...emisor, direccion: e.target.value })} style={inputStyle} /></label>
          <label style={lbl}>Email<input type="email" value={emisor.email} onChange={(e) => setEmisor({ ...emisor, email: e.target.value })} style={inputStyle} /></label>
          <label style={lbl}>Teléfono<input value={emisor.telefono} onChange={(e) => setEmisor({ ...emisor, telefono: e.target.value })} style={inputStyle} /></label>
          <label style={lbl}>IBAN<input value={emisor.iban} onChange={(e) => setEmisor({ ...emisor, iban: e.target.value })} placeholder="ES00 …" style={inputStyle} /></label>
          <label style={lbl}>Texto al pie de factura<input value={emisor.texto_pie} onChange={(e) => setEmisor({ ...emisor, texto_pie: e.target.value })} placeholder="Condiciones de pago…" style={inputStyle} /></label>
        </div>
        <button type="submit" style={{ marginTop: 12, padding: "10px 16px", borderRadius: 8, border: "1px solid var(--brand-line)", background: "var(--brand-surface-2)", color: "var(--brand-text)", fontWeight: 600, cursor: "pointer" }}>
          Guardar emisor
        </button>
      </form>

      <form onSubmit={crearFactura} style={{ marginBottom: 28 }}>
        <h3 style={{ margin: "0 0 12px", fontSize: 15, fontWeight: 600 }}>Nueva factura (borrador)</h3>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10 }}>
          <label style={lbl}>Cliente *<input value={cliente.nombre} onChange={(e) => setCliente({ ...cliente, nombre: e.target.value })} required placeholder="Nombre o empresa" style={inputStyle} /></label>
          <label style={lbl}>NIF cliente<input value={cliente.nif} onChange={(e) => setCliente({ ...cliente, nif: e.target.value })} style={inputStyle} /></label>
          <label style={lbl}>Dirección cliente<input value={cliente.direccion} onChange={(e) => setCliente({ ...cliente, direccion: e.target.value })} style={inputStyle} /></label>
          <label style={lbl}>Email cliente<input type="email" value={cliente.email} onChange={(e) => setCliente({ ...cliente, email: e.target.value })} style={inputStyle} /></label>
          <label style={lbl}>Fecha<input type="date" value={cliente.fecha} onChange={(e) => setCliente({ ...cliente, fecha: e.target.value })} style={inputStyle} /></label>
          <label style={lbl}>Vencimiento<input type="date" value={cliente.vencimiento} onChange={(e) => setCliente({ ...cliente, vencimiento: e.target.value })} style={inputStyle} /></label>
        </div>

        <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 8 }}>
          {lineas.map((l: any, i: number) => (
            <div key={i} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <input value={l.descripcion} onChange={(e) => setLinea(i, "descripcion", e.target.value)} required placeholder="Descripción del servicio/producto" style={{ ...inputStyle, flex: "1 1 180px" }} />
              <input type="number" step="0.01" min="0" value={l.cantidad} onChange={(e) => setLinea(i, "cantidad", e.target.value)} required aria-label="Cantidad" style={{ ...inputStyle, width: 80 }} />
              <input type="number" step="0.01" min="0" value={l.precio} onChange={(e) => setLinea(i, "precio", e.target.value)} required aria-label="Precio sin IVA (EUR)" placeholder="Precio s/IVA €" style={{ ...inputStyle, width: 120 }} />
              <select value={l.iva} onChange={(e) => setLinea(i, "iva", e.target.value)} aria-label="Tipo de IVA" style={{ ...inputStyle, width: 90 }}>
                <option value="21">21 %</option>
                <option value="10">10 %</option>
                <option value="4">4 %</option>
                <option value="0">0 %</option>
              </select>
              {lineas.length > 1 && (
                <button type="button" aria-label="Quitar línea" onClick={() => setLineas((prev) => prev.filter((_, j) => j !== i))} style={{ background: "transparent", border: 0, color: "var(--brand-muted)", fontSize: 18, cursor: "pointer" }}>
                  ×
                </button>
              )}
            </div>
          ))}
        </div>
        <button type="button" onClick={() => setLineas((prev) => [...prev, { descripcion: "", cantidad: "1", precio: "", iva: "21" }])} style={{ ...btnMini, marginTop: 10 }}>
          + Añadir línea
        </button>

        <label style={{ ...lbl, marginTop: 14 }}>
          Notas
          <textarea value={cliente.notas} onChange={(e) => setCliente({ ...cliente, notas: e.target.value })} rows={2} style={inputStyle} />
        </label>

        <button type="submit" style={{ marginTop: 6, width: "100%", padding: "11px 16px", borderRadius: 8, border: 0, background: "var(--brand-accent)", color: "#fff", fontWeight: 600, fontSize: 14, cursor: "pointer" }}>
          Crear borrador
        </button>
      </form>

      {msg && (
        <p style={{ color: /borrador|emitida|pagada|guardados/i.test(msg) ? "var(--brand-accent-2)" : "#e5484d", fontSize: 13, marginTop: 0 }}>{msg}</p>
      )}

      <h3 style={{ margin: "0 0 10px", fontSize: 15, fontWeight: 600 }}>Tus facturas</h3>
      {facturas.length === 0 ? (
        <p style={{ color: "var(--brand-muted)", fontSize: 13 }}>Todavía no hay facturas. Crea la primera arriba o pídele al agente: «créame una factura para…».</p>
      ) : (
        facturas.map((f: any) => (
          <div key={f.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "10px 0", borderBottom: "1px solid var(--brand-line)", flexWrap: "wrap" }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 500 }}>
                {f.numero ?? "Borrador"} · {f.cliente_nombre}
              </div>
              <div style={{ fontSize: 12, color: "var(--brand-muted)" }}>
                {f.fecha} · {f.estado} · {fmt(f.total_euros)}
              </div>
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {f.estado === "borrador" && (
                <button type="button" style={btnMini} onClick={() => accion(f.id, "/api/facturas/emitir", "Factura emitida.")}>
                  Emitir
                </button>
              )}
              {f.estado === "emitida" && (
                <button type="button" style={btnMini} onClick={() => accion(f.id, "/api/facturas/pagada", "Marcada como pagada y registrada en contabilidad.")}>
                  Marcar pagada
                </button>
              )}
              <a href={`/api/facturas/${f.id}/pdf`} download style={btnMini}>
                PDF
              </a>
              {f.estado === "borrador" && (
                <button type="button" style={btnMini} onClick={() => borrar(f.id)}>
                  Borrar
                </button>
              )}
            </div>
          </div>
        ))
      )}
    </Overlay>
  );
}
