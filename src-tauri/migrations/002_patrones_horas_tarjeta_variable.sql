-- ============================================================================
-- Migración 002: Patrones (CESAR / ROCIO), Sueldo por Hora, Tarjeta Variable,
-- Recibo separado HORAS_EXTRA y Conceptos reales de Plantilla Contadora.
-- ============================================================================

-- 1. Reconstruir empleados agregando patron, modalidad_sueldo, tarifa_hora y esquema MIXTO_VARIABLE
CREATE TABLE empleados_new (
    id                          INTEGER PRIMARY KEY AUTOINCREMENT,
    numero_empleado             TEXT NOT NULL UNIQUE,
    nombre_completo             TEXT NOT NULL,
    curp                        TEXT UNIQUE,
    rfc                         TEXT,
    nss                         TEXT,
    sucursal_id                 INTEGER NOT NULL REFERENCES sucursales(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    patron                      TEXT NOT NULL DEFAULT 'CESAR' CHECK (patron IN ('CESAR', 'ROCIO')),
    puesto                      TEXT NOT NULL,
    fecha_ingreso               TEXT NOT NULL,
    fecha_baja                  TEXT,
    motivo_baja                 TEXT,
    estado                      TEXT NOT NULL DEFAULT 'ACTIVO' CHECK (estado IN ('ACTIVO', 'BAJA')),
    esquema_pago                TEXT NOT NULL CHECK (esquema_pago IN ('EFECTIVO', 'TARJETA', 'MIXTO', 'MIXTO_VARIABLE')),
    monto_tarjeta_fijo_centavos INTEGER NOT NULL DEFAULT 0 CHECK (monto_tarjeta_fijo_centavos >= 0),
    modalidad_sueldo            TEXT NOT NULL DEFAULT 'FIJO_PERIODO' CHECK (modalidad_sueldo IN ('FIJO_PERIODO', 'POR_HORA')),
    tarifa_hora_centavos        INTEGER NOT NULL DEFAULT 0 CHECK (tarifa_hora_centavos >= 0),
    banco                       TEXT NOT NULL DEFAULT '',
    clabe_o_cuenta              TEXT NOT NULL DEFAULT '',
    notas                       TEXT NOT NULL DEFAULT '',
    created_at                  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at                  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK (
        (estado = 'ACTIVO' AND fecha_baja IS NULL) OR
        (estado = 'BAJA' AND fecha_baja IS NOT NULL)
    ),
    CHECK (
        (esquema_pago = 'MIXTO' AND monto_tarjeta_fijo_centavos > 0) OR
        (esquema_pago IN ('EFECTIVO', 'TARJETA', 'MIXTO_VARIABLE') AND monto_tarjeta_fijo_centavos = 0)
    )
);

INSERT INTO empleados_new (
    id, numero_empleado, nombre_completo, curp, rfc, nss, sucursal_id, patron,
    puesto, fecha_ingreso, fecha_baja, motivo_baja, estado, esquema_pago,
    monto_tarjeta_fijo_centavos, modalidad_sueldo, tarifa_hora_centavos,
    banco, clabe_o_cuenta, notas, created_at, updated_at
)
SELECT
    id, numero_empleado, nombre_completo, curp, rfc, nss, sucursal_id, 'CESAR',
    puesto, fecha_ingreso, fecha_baja, motivo_baja, estado, esquema_pago,
    monto_tarjeta_fijo_centavos, 'FIJO_PERIODO', 0,
    banco, clabe_o_cuenta, notas, created_at, updated_at
FROM empleados;

DROP TABLE empleados;
ALTER TABLE empleados_new RENAME TO empleados;

CREATE INDEX idx_empleados_sucursal ON empleados(sucursal_id);
CREATE INDEX idx_empleados_estado ON empleados(estado);
CREATE INDEX idx_empleados_patron ON empleados(patron);

-- 2. Reconstruir incidencias con nuevos conceptos reales y recibo_destino ('ORDINARIO' | 'HORAS_EXTRA')
CREATE TABLE incidencias_new (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    empleado_id         INTEGER NOT NULL REFERENCES empleados(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    periodo_id          INTEGER NOT NULL REFERENCES periodos(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    tipo                TEXT NOT NULL CHECK (tipo IN (
                            'FALTA', 'RETARDO', 'PERMISO_CON_GOCE', 'PERMISO_SIN_GOCE',
                            'HORA_EXTRA', 'BONO', 'DESCUENTO', 'INCAPACIDAD', 'VACACIONES',
                            'HORAS_TRABAJADAS', 'PRIMA_DOMINICAL', 'APOYO', 'DESAYUNO',
                            'FONACOT', 'INFONAVIT', 'TICKETS', 'FALTANTES', 'HORA_EXTRA_SEPARADA'
                        )),
    recibo_destino      TEXT NOT NULL DEFAULT 'ORDINARIO' CHECK (recibo_destino IN ('ORDINARIO', 'HORAS_EXTRA')),
    fecha               TEXT NOT NULL,
    cantidad_centesimas INTEGER NOT NULL DEFAULT 100 CHECK (cantidad_centesimas >= 0),
    monto_centavos      INTEGER NOT NULL DEFAULT 0 CHECK (monto_centavos >= 0),
    descripcion         TEXT NOT NULL DEFAULT '',
    origen              TEXT NOT NULL DEFAULT 'MANUAL' CHECK (origen IN ('MANUAL', 'EXCEL_PEGADO', 'PLANTILLA_CONTADORA')),
    created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO incidencias_new (
    id, empleado_id, periodo_id, tipo, recibo_destino, fecha,
    cantidad_centesimas, monto_centavos, descripcion, origen, created_at
)
SELECT
    id, empleado_id, periodo_id, tipo, 'ORDINARIO', fecha,
    cantidad_centesimas, monto_centavos, descripcion, origen, created_at
FROM incidencias;

DROP TABLE incidencias;
ALTER TABLE incidencias_new RENAME TO incidencias;

CREATE INDEX idx_incidencias_periodo_empleado ON incidencias(periodo_id, empleado_id);

-- 3. Tabla de dispersión variable por tarjeta en cada periodo (enviada por Contadora)
CREATE TABLE dispersion_tarjeta_periodo (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    periodo_id       INTEGER NOT NULL REFERENCES periodos(id) ON UPDATE RESTRICT ON DELETE CASCADE,
    empleado_id      INTEGER NOT NULL REFERENCES empleados(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    tarjeta_centavos INTEGER NOT NULL DEFAULT 0 CHECK (tarjeta_centavos >= 0),
    fuente           TEXT NOT NULL DEFAULT 'MANUAL' CHECK (fuente IN ('MANUAL', 'PLANTILLA_CONTADORA')),
    notas            TEXT NOT NULL DEFAULT '',
    updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (periodo_id, empleado_id)
);

CREATE INDEX idx_dispersion_tarjeta_periodo ON dispersion_tarjeta_periodo(periodo_id);

-- 4. Reconstruir recibos agregando tipo_recibo ('ORDINARIO' | 'HORAS_EXTRA') y patron_usado
-- Nota: dropear antes los triggers de recibo_partidas que referencian a recibos para que
-- DROP TABLE recibos / ALTER TABLE recibos_new RENAME TO recibos no falle en SQLite.
DROP TRIGGER IF EXISTS trg_partidas_no_insert_cerrado;
DROP TRIGGER IF EXISTS trg_partidas_no_update_cerrado;
DROP TRIGGER IF EXISTS trg_partidas_no_delete_cerrado;
DROP TRIGGER IF EXISTS trg_recibos_no_update_cerrado;
DROP TRIGGER IF EXISTS trg_recibos_no_delete_cerrado;

CREATE TABLE recibos_new (
    id                           INTEGER PRIMARY KEY AUTOINCREMENT,
    periodo_id                   INTEGER NOT NULL REFERENCES periodos(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    empleado_id                  INTEGER NOT NULL REFERENCES empleados(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    tipo_recibo                  TEXT NOT NULL DEFAULT 'ORDINARIO' CHECK (tipo_recibo IN ('ORDINARIO', 'HORAS_EXTRA')),
    patron_usado                 TEXT NOT NULL DEFAULT 'CESAR' CHECK (patron_usado IN ('CESAR', 'ROCIO')),
    sucursal_id                  INTEGER NOT NULL REFERENCES sucursales(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    salario_historial_id         INTEGER NOT NULL REFERENCES salarios_historial(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    sueldo_base_usado_centavos   INTEGER NOT NULL CHECK (sueldo_base_usado_centavos >= 0),
    sueldo_diario_usado_centavos INTEGER NOT NULL CHECK (sueldo_diario_usado_centavos >= 0),
    esquema_pago_usado           TEXT NOT NULL CHECK (esquema_pago_usado IN ('EFECTIVO', 'TARJETA', 'MIXTO', 'MIXTO_VARIABLE')),
    total_percepciones_centavos  INTEGER NOT NULL CHECK (total_percepciones_centavos >= 0),
    total_deducciones_centavos   INTEGER NOT NULL CHECK (total_deducciones_centavos >= 0),
    neto_centavos                INTEGER NOT NULL,
    pago_tarjeta_centavos        INTEGER NOT NULL CHECK (pago_tarjeta_centavos >= 0),
    pago_efectivo_centavos       INTEGER NOT NULL CHECK (pago_efectivo_centavos >= 0),
    congelado                    INTEGER NOT NULL DEFAULT 0 CHECK (congelado IN (0, 1)),
    estado_calculo               TEXT NOT NULL DEFAULT 'CALCULADO' CHECK (estado_calculo IN ('CALCULADO', 'CON_ALERTAS', 'REVISADO')),
    revisado_at                  TEXT,
    calculado_at                 TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (empleado_id, periodo_id, tipo_recibo),
    CHECK (neto_centavos = total_percepciones_centavos - total_deducciones_centavos),
    CHECK (
        (neto_centavos >= 0 AND pago_tarjeta_centavos + pago_efectivo_centavos = neto_centavos) OR
        (neto_centavos < 0 AND pago_tarjeta_centavos = 0 AND pago_efectivo_centavos = 0)
    )
);

INSERT INTO recibos_new (
    id, periodo_id, empleado_id, tipo_recibo, patron_usado, sucursal_id, salario_historial_id,
    sueldo_base_usado_centavos, sueldo_diario_usado_centavos, esquema_pago_usado,
    total_percepciones_centavos, total_deducciones_centavos, neto_centavos,
    pago_tarjeta_centavos, pago_efectivo_centavos, congelado, estado_calculo, revisado_at, calculado_at
)
SELECT
    id, periodo_id, empleado_id, 'ORDINARIO', 'CESAR', sucursal_id, salario_historial_id,
    sueldo_base_usado_centavos, sueldo_diario_usado_centavos, esquema_pago_usado,
    total_percepciones_centavos, total_deducciones_centavos, neto_centavos,
    pago_tarjeta_centavos, pago_efectivo_centavos, congelado, estado_calculo, revisado_at, calculado_at
FROM recibos;

DROP TABLE recibos;
ALTER TABLE recibos_new RENAME TO recibos;

CREATE INDEX idx_recibos_periodo_sucursal ON recibos(periodo_id, sucursal_id);

CREATE TRIGGER trg_recibos_no_update_cerrado
BEFORE UPDATE ON recibos
WHEN OLD.congelado = 1
BEGIN
    SELECT RAISE(ABORT, 'Recibo congelado: no se puede modificar un periodo CERRADO');
END;

CREATE TRIGGER trg_recibos_no_delete_cerrado
BEFORE DELETE ON recibos
WHEN OLD.congelado = 1
BEGIN
    SELECT RAISE(ABORT, 'Recibo congelado: no se puede eliminar de un periodo CERRADO');
END;

-- 5. Reconstruir recibo_partidas ampliando categorías
DROP TRIGGER IF EXISTS trg_partidas_no_insert_cerrado;
DROP TRIGGER IF EXISTS trg_partidas_no_update_cerrado;
DROP TRIGGER IF EXISTS trg_partidas_no_delete_cerrado;

CREATE TABLE recibo_partidas_new (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    recibo_id           INTEGER NOT NULL REFERENCES recibos(id) ON UPDATE RESTRICT ON DELETE CASCADE,
    naturaleza          TEXT NOT NULL CHECK (naturaleza IN ('PERCEPCION', 'DEDUCCION')),
    categoria           TEXT NOT NULL CHECK (categoria IN (
                            'SUELDO_BASE', 'HORAS_TRABAJADAS', 'HORA_EXTRA', 'HORA_EXTRA_SEPARADA',
                            'BONO', 'PRIMA_DOMINICAL', 'APOYO', 'DESAYUNO', 'VACACIONES',
                            'RECURRENTE_PERCEPCION', 'FALTA', 'RETARDO', 'PERMISO_SIN_GOCE',
                            'PRESTAMO_ABONO', 'FONACOT', 'INFONAVIT', 'TICKETS', 'FALTANTES',
                            'DESCUENTO', 'RECURRENTE_DEDUCCION', 'AJUSTE_AUDITADO'
                        )),
    concepto            TEXT NOT NULL,
    monto_centavos      INTEGER NOT NULL CHECK (monto_centavos >= 0),
    incidencia_id       INTEGER REFERENCES incidencias(id) ON UPDATE RESTRICT ON DELETE SET NULL,
    prestamo_abono_id   INTEGER REFERENCES prestamo_abonos(id) ON UPDATE RESTRICT ON DELETE SET NULL,
    es_ajuste_manual    INTEGER NOT NULL DEFAULT 0 CHECK (es_ajuste_manual IN (0, 1)),
    motivo_ajuste       TEXT,
    created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK (
        (es_ajuste_manual = 0) OR
        (es_ajuste_manual = 1 AND motivo_ajuste IS NOT NULL AND length(trim(motivo_ajuste)) > 0)
    )
);

INSERT INTO recibo_partidas_new (
    id, recibo_id, naturaleza, categoria, concepto, monto_centavos,
    incidencia_id, prestamo_abono_id, es_ajuste_manual, motivo_ajuste, created_at
)
SELECT
    id, recibo_id, naturaleza, categoria, concepto, monto_centavos,
    incidencia_id, prestamo_abono_id, es_ajuste_manual, motivo_ajuste, created_at
FROM recibo_partidas;

DROP TABLE recibo_partidas;
ALTER TABLE recibo_partidas_new RENAME TO recibo_partidas;

CREATE INDEX idx_partidas_recibo ON recibo_partidas(recibo_id);

CREATE TRIGGER trg_partidas_no_insert_cerrado
BEFORE INSERT ON recibo_partidas
WHEN EXISTS (SELECT 1 FROM recibos r WHERE r.id = NEW.recibo_id AND r.congelado = 1)
BEGIN
    SELECT RAISE(ABORT, 'Periodo cerrado: no se pueden agregar partidas a un recibo congelado');
END;

CREATE TRIGGER trg_partidas_no_update_cerrado
BEFORE UPDATE ON recibo_partidas
WHEN EXISTS (SELECT 1 FROM recibos r WHERE r.id = OLD.recibo_id AND r.congelado = 1)
BEGIN
    SELECT RAISE(ABORT, 'Periodo cerrado: no se pueden modificar partidas de un recibo congelado');
END;

CREATE TRIGGER trg_partidas_no_delete_cerrado
BEFORE DELETE ON recibo_partidas
WHEN EXISTS (SELECT 1 FROM recibos r WHERE r.id = OLD.recibo_id AND r.congelado = 1)
BEGIN
    SELECT RAISE(ABORT, 'Periodo cerrado: no se pueden eliminar partidas de un recibo congelado');
END;

-- 6. Ampliar códigos de alertas_nomina y conciliacion_hallazgos
CREATE TABLE alertas_nomina_new (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    periodo_id      INTEGER NOT NULL REFERENCES periodos(id) ON UPDATE RESTRICT ON DELETE CASCADE,
    empleado_id     INTEGER NOT NULL REFERENCES empleados(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    recibo_id       INTEGER REFERENCES recibos(id) ON UPDATE RESTRICT ON DELETE CASCADE,
    severidad       TEXT NOT NULL CHECK (severidad IN ('CRITICA', 'ADVERTENCIA', 'INFO')),
    codigo          TEXT NOT NULL CHECK (codigo IN (
                        'CERO_ASISTENCIAS', 'VARIACION_MAYOR_20', 'DESCUENTO_EXCEDE_SALARIO',
                        'NETO_NEGATIVO', 'SALARIO_FALTANTE', 'TARJETA_EXCEDE_SUELDO',
                        'HORAS_NO_CAPTURADAS', 'PAGO_DOBLE_PLANTILLA', 'OTRA'
                    )),
    mensaje         TEXT NOT NULL,
    resuelta        INTEGER NOT NULL DEFAULT 0 CHECK (resuelta IN (0, 1)),
    nota_resolucion TEXT NOT NULL DEFAULT '',
    created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO alertas_nomina_new (
    id, periodo_id, empleado_id, recibo_id, severidad, codigo, mensaje, resuelta, nota_resolucion, created_at
)
SELECT
    id, periodo_id, empleado_id, recibo_id, severidad, codigo, mensaje, resuelta, nota_resolucion, created_at
FROM alertas_nomina;

DROP TABLE alertas_nomina;
ALTER TABLE alertas_nomina_new RENAME TO alertas_nomina;

CREATE INDEX idx_alertas_periodo ON alertas_nomina(periodo_id, resuelta);

CREATE TABLE conciliacion_hallazgos_new (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    conciliacion_id         INTEGER NOT NULL REFERENCES conciliaciones_excel(id) ON UPDATE RESTRICT ON DELETE CASCADE,
    empleado_id             INTEGER REFERENCES empleados(id) ON UPDATE RESTRICT ON DELETE SET NULL,
    numero_empleado_raw     TEXT NOT NULL DEFAULT '',
    nombre_raw              TEXT NOT NULL DEFAULT '',
    tipo_hallazgo           TEXT NOT NULL CHECK (tipo_hallazgo IN (
                                'PAGO_DOBLE', 'CAMBIO_SUELDO_NO_AUTORIZADO', 'OMISION_PRESTAMO',
                                'DIFERENCIA_NETO', 'EMPLEADO_NO_ENCONTRADO', 'FALTANTE_EN_EXCEL',
                                'DISCREPANCIA_CALCULO_HORAS'
                            )),
    monto_sistema_centavos  INTEGER NOT NULL DEFAULT 0,
    monto_excel_centavos    INTEGER NOT NULL DEFAULT 0,
    detalle                 TEXT NOT NULL,
    resuelto                INTEGER NOT NULL DEFAULT 0 CHECK (resuelto IN (0, 1)),
    created_at              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO conciliacion_hallazgos_new (
    id, conciliacion_id, empleado_id, numero_empleado_raw, nombre_raw, tipo_hallazgo,
    monto_sistema_centavos, monto_excel_centavos, detalle, resuelto, created_at
)
SELECT
    id, conciliacion_id, empleado_id, numero_empleado_raw, nombre_raw, tipo_hallazgo,
    monto_sistema_centavos, monto_excel_centavos, detalle, resuelto, created_at
FROM conciliacion_hallazgos;

DROP TABLE conciliacion_hallazgos;
ALTER TABLE conciliacion_hallazgos_new RENAME TO conciliacion_hallazgos;

CREATE INDEX idx_hallazgos_conciliacion ON conciliacion_hallazgos(conciliacion_id);
