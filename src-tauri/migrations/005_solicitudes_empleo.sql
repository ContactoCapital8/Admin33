-- ============================================================================
-- Migración 005: Módulo de Solicitudes de Empleo y Preselección
-- (Candidatos manuales, importador offline Google Forms CSV/XLSX y adjuntos).
-- ============================================================================

CREATE TABLE solicitudes_empleo (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    fecha_recepcion         TEXT NOT NULL,
    marca_temporal_raw      TEXT,
    nombre_completo         TEXT NOT NULL,
    telefono                TEXT NOT NULL DEFAULT '',
    telefono_normalizado    TEXT NOT NULL DEFAULT '',
    correo                  TEXT NOT NULL DEFAULT '',
    puesto_aplica           TEXT NOT NULL,
    sucursal_interes_id     INTEGER REFERENCES sucursales(id) ON UPDATE RESTRICT ON DELETE SET NULL,
    fuente                  TEXT NOT NULL CHECK (fuente IN ('SOLICITUD_FISICA', 'WHATSAPP', 'GOOGLE_FORMS', 'OTRO')),
    estatus                 TEXT NOT NULL DEFAULT 'NUEVO' CHECK (estatus IN (
                                'NUEVO', 'EN_PRESELECCION', 'ENTREVISTA', 'APROBADO', 'DESCARTADO'
                            )),
    notas_reclutador        TEXT NOT NULL DEFAULT '',
    archivo_solicitud_ruta  TEXT,
    encuesta_json           TEXT,
    encuesta_vinculada_at   TEXT,
    empleado_contratado_id  INTEGER REFERENCES empleados(id) ON UPDATE RESTRICT ON DELETE SET NULL,
    usuario_responsable     TEXT NOT NULL DEFAULT 'SISTEMA_LOCAL',
    created_at              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_solicitudes_estatus_fecha
    ON solicitudes_empleo(estatus, fecha_recepcion DESC, id DESC);
CREATE INDEX idx_solicitudes_telefono_norm
    ON solicitudes_empleo(telefono_normalizado);
CREATE INDEX idx_solicitudes_nombre_fecha
    ON solicitudes_empleo(lower(nombre_completo), fecha_recepcion);

CREATE TABLE solicitud_archivos (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    solicitud_id      INTEGER NOT NULL REFERENCES solicitudes_empleo(id) ON UPDATE RESTRICT ON DELETE CASCADE,
    nombre_archivo    TEXT NOT NULL,
    ruta_relativa     TEXT NOT NULL,
    mime_type         TEXT NOT NULL DEFAULT 'application/octet-stream',
    tamano_bytes      INTEGER NOT NULL DEFAULT 0 CHECK (tamano_bytes >= 0),
    tipo_documento    TEXT NOT NULL DEFAULT 'SOLICITUD' CHECK (tipo_documento IN ('SOLICITUD', 'CV', 'IDENTIFICACION', 'OTRO')),
    subido_por        TEXT NOT NULL DEFAULT 'SISTEMA_LOCAL',
    created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_solicitud_archivos_sol ON solicitud_archivos(solicitud_id);
