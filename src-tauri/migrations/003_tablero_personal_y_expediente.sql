-- ============================================================================
-- Migración 003: Tablero Visual de Personal (Coberturas y Movimientos) y
-- Expediente Histórico Visual del Empleado (Línea de Tiempo + Documentos).
-- ============================================================================

-- 1. Movimientos permanentes / administrativos de personal (preserva trayectoria)
CREATE TABLE movimientos_personal (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    empleado_id         INTEGER NOT NULL REFERENCES empleados(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    tipo_movimiento     TEXT NOT NULL CHECK (tipo_movimiento IN (
                            'ALTA', 'BAJA', 'REINGRESO', 'CAMBIO_SUCURSAL', 'CAMBIO_PUESTO', 'CAMBIO_PATRON'
                        )),
    sucursal_origen_id  INTEGER REFERENCES sucursales(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    sucursal_destino_id INTEGER REFERENCES sucursales(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    puesto_anterior     TEXT,
    puesto_nuevo        TEXT,
    patron_anterior     TEXT CHECK (patron_anterior IS NULL OR patron_anterior IN ('CESAR', 'ROCIO')),
    patron_nuevo        TEXT CHECK (patron_nuevo IS NULL OR patron_nuevo IN ('CESAR', 'ROCIO')),
    fecha_movimiento    TEXT NOT NULL,
    motivo              TEXT NOT NULL,
    observaciones       TEXT NOT NULL DEFAULT '',
    usuario_responsable TEXT NOT NULL DEFAULT 'SISTEMA_LOCAL',
    created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_movimientos_empleado_fecha ON movimientos_personal(empleado_id, fecha_movimiento DESC);

-- 2. Coberturas temporales entre sucursales (NO modifica empleados.sucursal_id)
CREATE TABLE coberturas_sucursal (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    empleado_id         INTEGER NOT NULL REFERENCES empleados(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    sucursal_origen_id  INTEGER NOT NULL REFERENCES sucursales(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    sucursal_destino_id INTEGER NOT NULL REFERENCES sucursales(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    fecha_inicio        TEXT NOT NULL,
    fecha_fin           TEXT NOT NULL,
    motivo              TEXT NOT NULL,
    observaciones       TEXT NOT NULL DEFAULT '',
    estado              TEXT NOT NULL DEFAULT 'ACTIVA'
                        CHECK (estado IN ('PROGRAMADA', 'ACTIVA', 'FINALIZADA', 'CANCELADA')),
    usuario_responsable TEXT NOT NULL DEFAULT 'SISTEMA_LOCAL',
    created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK (sucursal_origen_id != sucursal_destino_id),
    CHECK (fecha_fin >= fecha_inicio)
);

CREATE INDEX idx_coberturas_empleado_estado ON coberturas_sucursal(empleado_id, estado);
CREATE INDEX idx_coberturas_fechas ON coberturas_sucursal(fecha_inicio, fecha_fin, estado);

-- 3. Expediente Histórico del Empleado (Timeline cronológico automático + manual)
CREATE TABLE empleado_acontecimientos (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    empleado_id          INTEGER NOT NULL REFERENCES empleados(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    fecha_acontecimiento TEXT NOT NULL,
    categoria            TEXT NOT NULL CHECK (categoria IN (
                             'MOVIMIENTO_LABORAL', 'INCIDENCIA_LABORAL',
                             'SITUACION_ADMINISTRATIVA', 'INFORMACION_ECONOMICA', 'OTRO'
                         )),
    subtipo              TEXT NOT NULL,
    titulo               TEXT NOT NULL,
    descripcion          TEXT NOT NULL DEFAULT '',
    motivo               TEXT NOT NULL DEFAULT '',
    observaciones        TEXT NOT NULL DEFAULT '',
    origen               TEXT NOT NULL CHECK (origen IN ('AUTOMATICO', 'MANUAL')),
    es_sensible          INTEGER NOT NULL DEFAULT 0 CHECK (es_sensible IN (0, 1)),
    usuario_responsable  TEXT NOT NULL DEFAULT 'SISTEMA_LOCAL',
    fuente_tabla         TEXT,
    fuente_id            INTEGER,
    clave_unica          TEXT UNIQUE,
    created_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_acontecimientos_empleado_fecha
    ON empleado_acontecimientos(empleado_id, fecha_acontecimiento DESC, id DESC);
CREATE INDEX idx_acontecimientos_categoria
    ON empleado_acontecimientos(empleado_id, categoria);
CREATE INDEX idx_acontecimientos_fuente
    ON empleado_acontecimientos(fuente_tabla, fuente_id);

-- 4. Documentos adjuntos del expediente (archivos guardados dentro de app_local_data_dir/expediente_docs)
CREATE TABLE acontecimiento_documentos (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    acontecimiento_id INTEGER NOT NULL REFERENCES empleado_acontecimientos(id) ON UPDATE RESTRICT ON DELETE CASCADE,
    nombre_archivo    TEXT NOT NULL,
    ruta_relativa     TEXT NOT NULL,
    mime_type         TEXT NOT NULL DEFAULT 'application/octet-stream',
    tamano_bytes      INTEGER NOT NULL DEFAULT 0 CHECK (tamano_bytes >= 0),
    subido_por        TEXT NOT NULL DEFAULT 'SISTEMA_LOCAL',
    created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_documentos_acontecimiento ON acontecimiento_documentos(acontecimiento_id);

-- 5. Backfill idempotente para bases de datos existentes (no duplica salarios_historial)
INSERT OR IGNORE INTO empleado_acontecimientos (
    empleado_id, fecha_acontecimiento, categoria, subtipo, titulo,
    descripcion, motivo, observaciones, origen, es_sensible,
    usuario_responsable, fuente_tabla, fuente_id, clave_unica
)
SELECT
    e.id,
    e.fecha_ingreso,
    'MOVIMIENTO_LABORAL',
    'ALTA',
    'Ingreso a la empresa',
    'Alta en sucursal ' || s.nombre || ' como ' || e.puesto || ' (Patrón ' || e.patron || ')',
    'Registro inicial existente',
    '',
    'AUTOMATICO',
    0,
    'SISTEMA_LOCAL',
    'empleados',
    e.id,
    'AUTO:empleados:alta:' || e.id
FROM empleados e
JOIN sucursales s ON s.id = e.sucursal_id;

INSERT OR IGNORE INTO empleado_acontecimientos (
    empleado_id, fecha_acontecimiento, categoria, subtipo, titulo,
    descripcion, motivo, observaciones, origen, es_sensible,
    usuario_responsable, fuente_tabla, fuente_id, clave_unica
)
SELECT
    e.id,
    e.fecha_baja,
    'MOVIMIENTO_LABORAL',
    'BAJA',
    'Baja laboral',
    'Baja registrada en expediente',
    COALESCE(e.motivo_baja, ''),
    '',
    'AUTOMATICO',
    0,
    'SISTEMA_LOCAL',
    'empleados',
    e.id,
    'AUTO:empleados:baja:' || e.id || ':' || e.fecha_baja
FROM empleados e
WHERE e.estado = 'BAJA' AND e.fecha_baja IS NOT NULL;

INSERT OR IGNORE INTO empleado_acontecimientos (
    empleado_id, fecha_acontecimiento, categoria, subtipo, titulo,
    descripcion, motivo, observaciones, origen, es_sensible,
    usuario_responsable, fuente_tabla, fuente_id, clave_unica
)
SELECT
    sh.empleado_id,
    sh.fecha_inicio,
    'INFORMACION_ECONOMICA',
    'CAMBIO_SALARIAL',
    'Registro salarial en historial',
    'Vigencia desde ' || sh.fecha_inicio || ' (ver Historial Salarial #' || sh.id || ')',
    sh.motivo_cambio,
    '',
    'AUTOMATICO',
    0,
    'SISTEMA_LOCAL',
    'salarios_historial',
    sh.id,
    'AUTO:salarios_historial:' || sh.id
FROM salarios_historial sh
WHERE sh.motivo_cambio != 'Alta inicial';

INSERT OR IGNORE INTO empleado_acontecimientos (
    empleado_id, fecha_acontecimiento, categoria, subtipo, titulo,
    descripcion, motivo, observaciones, origen, es_sensible,
    usuario_responsable, fuente_tabla, fuente_id, clave_unica
)
SELECT
    i.empleado_id,
    i.fecha,
    'INCIDENCIA_LABORAL',
    i.tipo,
    'Incidencia: ' || i.tipo,
    CASE WHEN length(trim(i.descripcion)) > 0 THEN i.descripcion ELSE 'Registro de ' || i.tipo END,
    i.origen,
    '',
    'AUTOMATICO',
    CASE WHEN i.tipo = 'INCAPACIDAD' THEN 1 ELSE 0 END,
    'SISTEMA_LOCAL',
    'incidencias',
    i.id,
    'AUTO:incidencias:' || i.id
FROM incidencias i;
