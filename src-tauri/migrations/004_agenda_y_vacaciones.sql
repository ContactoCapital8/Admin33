-- ============================================================================
-- Migración 004: Agenda Dinámica Operativa y Planificación de Vacaciones.
-- ============================================================================

-- 1. Agenda Dinámica Operativa (movimientos planificados, tareas RH, recordatorios)
CREATE TABLE agenda_eventos (
    id                         INTEGER PRIMARY KEY AUTOINCREMENT,
    titulo                     TEXT NOT NULL,
    descripcion                TEXT NOT NULL DEFAULT '',
    categoria                  TEXT NOT NULL CHECK (categoria IN (
                                   'MOVIMIENTO', 'VACACIONES', 'RECORDATORIO',
                                   'TAREA_RH', 'REUNION', 'CONTRATO', 'OTRO'
                               )),
    prioridad                  TEXT NOT NULL DEFAULT 'MEDIA' CHECK (prioridad IN (
                                   'BAJA', 'MEDIA', 'ALTA', 'URGENTE'
                               )),
    fecha_inicio               TEXT NOT NULL,
    fecha_fin                  TEXT NOT NULL,
    hora_inicio                TEXT,
    hora_fin                   TEXT,
    todo_el_dia                INTEGER NOT NULL DEFAULT 1 CHECK (todo_el_dia IN (0, 1)),
    estado                     TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN (
                                   'PENDIENTE', 'EN_PROGRESO', 'COMPLETADA', 'CANCELADA'
                               )),
    empleado_id                INTEGER REFERENCES empleados(id) ON UPDATE RESTRICT ON DELETE SET NULL,
    sucursal_id                INTEGER REFERENCES sucursales(id) ON UPDATE RESTRICT ON DELETE SET NULL,
    sucursal_destino_id        INTEGER REFERENCES sucursales(id) ON UPDATE RESTRICT ON DELETE SET NULL,
    tipo_movimiento_plan       TEXT CHECK (
                                   tipo_movimiento_plan IS NULL
                                   OR tipo_movimiento_plan IN ('COBERTURA_TEMPORAL', 'TRANSFERENCIA_PERMANENTE')
                               ),
    movimiento_ejecutado_tabla TEXT,
    movimiento_ejecutado_id    INTEGER,
    color                      TEXT NOT NULL DEFAULT 'emerald',
    notas                      TEXT NOT NULL DEFAULT '',
    usuario_responsable        TEXT NOT NULL DEFAULT 'SISTEMA_LOCAL',
    created_at                 TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at                 TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK (fecha_fin >= fecha_inicio)
);

CREATE INDEX idx_agenda_fechas ON agenda_eventos(fecha_inicio, fecha_fin, estado);
CREATE INDEX idx_agenda_empleado ON agenda_eventos(empleado_id, fecha_inicio);

-- 2. Planificación Formal de Vacaciones por Empleado y Año
CREATE TABLE vacaciones_plan (
    id                         INTEGER PRIMARY KEY AUTOINCREMENT,
    empleado_id                INTEGER NOT NULL REFERENCES empleados(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    sucursal_id                INTEGER NOT NULL REFERENCES sucursales(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    anio_correspondiente       INTEGER NOT NULL,
    fecha_inicio               TEXT NOT NULL,
    fecha_fin                  TEXT NOT NULL,
    dias_solicitados           INTEGER NOT NULL CHECK (dias_solicitados > 0),
    prima_vacacional_incluida  INTEGER NOT NULL DEFAULT 0 CHECK (prima_vacacional_incluida IN (0, 1)),
    estado                     TEXT NOT NULL DEFAULT 'PROGRAMADA' CHECK (estado IN (
                                   'PROGRAMADA', 'APROBADA', 'EN_CURSO', 'COMPLETADA', 'CANCELADA'
                               )),
    cubierto_por_empleado_id   INTEGER REFERENCES empleados(id) ON UPDATE RESTRICT ON DELETE SET NULL,
    motivo                     TEXT NOT NULL DEFAULT 'Periodo vacacional',
    observaciones              TEXT NOT NULL DEFAULT '',
    incidencia_sincronizada_id INTEGER REFERENCES incidencias(id) ON UPDATE RESTRICT ON DELETE SET NULL,
    usuario_responsable        TEXT NOT NULL DEFAULT 'SISTEMA_LOCAL',
    aprobado_por               TEXT,
    created_at                 TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at                 TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK (fecha_fin >= fecha_inicio)
);

CREATE INDEX idx_vacaciones_empleado_anio
    ON vacaciones_plan(empleado_id, anio_correspondiente, estado);
CREATE INDEX idx_vacaciones_fechas
    ON vacaciones_plan(fecha_inicio, fecha_fin, estado);
CREATE INDEX idx_vacaciones_sucursal_fechas
    ON vacaciones_plan(sucursal_id, fecha_inicio, fecha_fin, estado);
