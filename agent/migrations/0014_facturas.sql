-- Creador de facturas: emisor por tenant, facturas con lineas e IVA
-- desglosado por linea. Numeracion correlativa por tenant y anio al emitir
-- (formato AAAA-0001). Importes en centimos.
CREATE TABLE IF NOT EXISTS factura_emisor (
  tenant_id TEXT PRIMARY KEY,
  nombre TEXT,
  nif TEXT,
  direccion TEXT,
  email TEXT,
  telefono TEXT,
  iban TEXT,
  texto_pie TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS facturas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL,
  numero TEXT,
  estado TEXT NOT NULL DEFAULT 'borrador' CHECK (estado IN ('borrador', 'emitida', 'pagada')),
  fecha TEXT NOT NULL,
  fecha_emision TEXT,
  fecha_pago TEXT,
  vencimiento TEXT,
  cliente_nombre TEXT NOT NULL,
  cliente_nif TEXT,
  cliente_direccion TEXT,
  cliente_email TEXT,
  subtotal_cents INTEGER NOT NULL DEFAULT 0,
  iva_cents INTEGER NOT NULL DEFAULT 0,
  total_cents INTEGER NOT NULL DEFAULT 0,
  notas TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS factura_lineas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  factura_id INTEGER NOT NULL,
  tenant_id TEXT NOT NULL,
  descripcion TEXT NOT NULL,
  cantidad REAL NOT NULL DEFAULT 1,
  precio_cents INTEGER NOT NULL DEFAULT 0,
  iva_porcentaje REAL NOT NULL DEFAULT 21,
  base_cents INTEGER NOT NULL DEFAULT 0,
  iva_cents INTEGER NOT NULL DEFAULT 0,
  orden INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_facturas_tenant_fecha
  ON facturas (tenant_id, fecha DESC);
CREATE INDEX IF NOT EXISTS idx_facturas_tenant_estado
  ON facturas (tenant_id, estado);
CREATE UNIQUE INDEX IF NOT EXISTS idx_facturas_tenant_numero
  ON facturas (tenant_id, numero)
  WHERE numero IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_factura_lineas_factura
  ON factura_lineas (factura_id, orden);
