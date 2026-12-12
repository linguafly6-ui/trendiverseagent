-- Contabilidad del autonomo/empresa: libro de movimientos por tenant.
-- Importes en centimos para no perder precision. IVA calculado sobre el total
-- (las facturas y tickets espanoles suelen dar el total con IVA incluido).
CREATE TABLE IF NOT EXISTS contabilidad_movimientos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL,
  fecha TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('ingreso', 'gasto')),
  concepto TEXT NOT NULL,
  categoria TEXT NOT NULL DEFAULT 'otros',
  base_cents INTEGER NOT NULL DEFAULT 0,
  iva_porcentaje REAL NOT NULL DEFAULT 0,
  iva_cents INTEGER NOT NULL DEFAULT 0,
  total_cents INTEGER NOT NULL DEFAULT 0,
  metodo_pago TEXT,
  contraparte TEXT,
  factura_ref TEXT,
  notas TEXT,
  origen TEXT NOT NULL DEFAULT 'manual',
  externo_id TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_contabilidad_tenant_fecha
  ON contabilidad_movimientos (tenant_id, fecha DESC);
CREATE INDEX IF NOT EXISTS idx_contabilidad_tenant_categoria
  ON contabilidad_movimientos (tenant_id, categoria);
CREATE UNIQUE INDEX IF NOT EXISTS idx_contabilidad_externo
  ON contabilidad_movimientos (tenant_id, origen, externo_id)
  WHERE externo_id IS NOT NULL;
