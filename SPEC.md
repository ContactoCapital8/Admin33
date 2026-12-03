# SPEC.md — Sistema de Recursos Humanos y Pre-Nómina Offline

## 1. Visión y Principios Arquitectónicos

Software de escritorio para **Windows 11**, **100% offline y puramente determinista/matemático** (sin conexión a internet, sin servicios en la nube y sin componentes de inteligencia artificial). Diseñado para eliminar errores de cálculo, prevenir pagos dobles, controlar dispersión en efectivo/tarjeta/mixto, auditar el Excel de contabilidad e imprimir recibos en lote.

### Stack Técnico Obligatorio
- **Shell de escritorio:** Tauri v2 (estricto, sin APIs ni configuración de Tauri v1).
- **Backend / Motor matemático:** Rust estable.
- **Persistencia local:** SQLite embebido mediante `rusqlite` con feature `bundled` (sin dependencias de DLL externas en Windows).
  - `PRAGMA journal_mode = WAL;`
  - `PRAGMA foreign_keys = ON;`
  - `PRAGMA busy_timeout = 5000;`
- **Representación monetaria y numérica:**
  - Prohibido usar `f32` o `f64` para montos, salarios, abonos o descuentos.
  - Todo monto se almacena en **centavos enteros (`INTEGER` / `i64`)** en SQLite.
  - Cálculos exactos en Rust usando aritmética entera (`i64` / `i128`) y `rust_decimal::Decimal` para divisiones, porcentajes y prorrateos antes de redondear determinísticamente a centavos enteros.
  - Cantidades fraccionarias de incidencias (ej. `1.5` horas extra) se almacenan en **centésimas enteras (`cantidad_centesimas INTEGER`)**.
- **Frontend:** React + TypeScript + Vite + Tailwind CSS, tema oscuro de alto contraste orientado a captura rápida y navegación por teclado.
- **Excel e impresión:** `calamine` (lectura de `.xlsx`/`.xls`), `rust_xlsxwriter` (exportación con fórmulas), generación/impresión en lote media carta (2 recibos por hoja carta) e impresión térmica directa 80 mm vía ESC/POS (compatible con Epson TM-T200).

---

## 2. Reglas de Negocio Innegociables (Candados del Sistema)

1. **Cero pagos dobles:**
   La tabla `recibos` posee la restricción estricta `UNIQUE(empleado_id, periodo_id)`, haciendo imposible a nivel motor de base de datos emitir dos recibos para el mismo empleado en el mismo periodo.
2. **Historial salarial por vigencia:**
   Los salarios viven en `salarios_historial` con `fecha_inicio` y `fecha_fin` (`NULL` para el salario vigente actual, con índice único parcial). Un cambio de sueldo crea una nueva vigencia sin mutar ni recalcular periodos `CERRADO` pasados.
3. **Esquemas de pago (`EFECTIVO`, `TARJETA`, `MIXTO`):**
   El motor calcula primero el `neto_centavos` real (`total_percepciones_centavos - total_deducciones_centavos`) y luego lo separa de forma determinista en `pago_tarjeta_centavos` y `pago_efectivo_centavos` garantizando `pago_tarjeta_centavos + pago_efectivo_centavos = neto_centavos`. En `MIXTO`, se asigna hasta el `monto_tarjeta_fijo_centavos` disponible y el complemento exacto va a efectivo.
4. **Cero ediciones manuales al total neto:**
   El campo `neto_centavos` nunca se edita manualmente. Cualquier ajuste excepcional entra como una partida explícita en `recibo_partidas` (`es_ajuste_manual = 1`, `motivo_ajuste` obligatorio no vacío) y genera un registro automático en `audit_log`.
5. **Periodos inmutables (`BORRADOR` / `CERRADO`):**
   En `BORRADOR` los recibos se recalculan libremente. Al pasar a `CERRADO`, el periodo, los recibos (`congelado = 1`), los sueldos usados y los abonos de préstamos quedan congelados. Triggers de SQLite impiden modificar o eliminar recibos/partidas de un periodo `CERRADO`.
6. **Respaldos locales automáticos y verificación de integridad:**
   Al iniciar la aplicación se ejecuta `PRAGMA integrity_check;` (y `PRAGMA foreign_key_check;`), se aplican migraciones pendientes y se genera un respaldo consistente mediante la API de backup de SQLite en `backups/` con rotación automática.
7. **Inmutabilidad del registro de auditoría (`audit_log`):**
   Triggers en SQLite bloquean cualquier `UPDATE` o `DELETE` sobre `audit_log`.

---

## 3. Arquitectura de Módulos (Etapas)

```text
src-tauri/
├── migrations/
│   └── 001_initial.sql          # Esquema SQLite inicial completo
├── src/
│   ├── main.rs                  # Entrypoint Windows/Tauri
│   ├── lib.rs                   # Setup Tauri v2, estado compartido y comandos
│   ├── error.rs                 # Errores tipados serializables para IPC
│   └── db/
│       ├── mod.rs               # Conexión WAL, integrity_check, DbManager
│       ├── migrations.rs        # Runner transaccional de migraciones
│       └── backup.rs            # Respaldo nativo SQLite + rotación en backups/
src/                             # Frontend React + TypeScript + Tailwind
```

*(En etapas 1 a 5 se agregarán módulos de dominio en `src-tauri/src/domain/` o `modules/`: `sucursales`, `empleados`, `salarios`, `incidencias`, `prestamos`, `nomina`, `conciliacion`, `impresion`, `reportes`, `seguridad`.)*

---

## 4. Esquema SQLite Completo (`001_initial.sql`)

```sql
-- ============================================================================
-- Migración 001: Esquema base completo — Sistema RRHH y Pre-nómina Offline
-- Todos los montos están expresados en CENTAVOS ENTEROS (INTEGER).
-- Cantidades fraccionarias de incidencias están en CENTÉSIMAS (INTEGER).
-- ============================================================================

CREATE TABLE IF NOT EXISTS schema_migrations (
    version     INTEGER PRIMARY KEY,
    nombre      TEXT NOT NULL,
    applied_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ----------------------------------------------------------------------------
-- 1. Sucursales
-- ----------------------------------------------------------------------------
CREATE TABLE sucursales (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    codigo      TEXT NOT NULL UNIQUE,
    nombre      TEXT NOT NULL UNIQUE,
    direccion   TEXT NOT NULL DEFAULT '',
    activa      INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1)),
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ----------------------------------------------------------------------------
-- 2. Empleados
-- ----------------------------------------------------------------------------
CREATE TABLE empleados (
    id                          INTEGER PRIMARY KEY AUTOINCREMENT,
    numero_empleado             TEXT NOT NULL UNIQUE,
    nombre_completo             TEXT NOT NULL,
    curp                        TEXT UNIQUE,
    rfc                         TEXT,
    nss                         TEXT,
    sucursal_id                 INTEGER NOT NULL REFERENCES sucursales(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    puesto                      TEXT NOT NULL,
    fecha_ingreso               TEXT NOT NULL,
    fecha_baja                  TEXT,
    motivo_baja                 TEXT,
    estado                      TEXT NOT NULL DEFAULT 'ACTIVO' CHECK (estado IN ('ACTIVO', 'BAJA')),
    esquema_pago                TEXT NOT NULL CHECK (esquema_pago IN ('EFECTIVO', 'TARJETA', 'MIXTO')),
    monto_tarjeta_fijo_centavos INTEGER NOT NULL DEFAULT 0 CHECK (monto_tarjeta_fijo_centavos >= 0),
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
        (esquema_pago IN ('EFECTIVO', 'TARJETA') AND monto_tarjeta_fijo_centavos = 0)
    )
);

CREATE INDEX idx_empleados_sucursal ON empleados(sucursal_id);
CREATE INDEX idx_empleados_estado ON empleados(estado);

-- ----------------------------------------------------------------------------
-- 3. Historial Salarial por Vigencia (Candado 2)
-- ----------------------------------------------------------------------------
CREATE TABLE salarios_historial (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    empleado_id             INTEGER NOT NULL REFERENCES empleados(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    sueldo_base_centavos    INTEGER NOT NULL CHECK (sueldo_base_centavos > 0),
    sueldo_diario_centavos  INTEGER NOT NULL CHECK (sueldo_diario_centavos > 0),
    fecha_inicio            TEXT NOT NULL,
    fecha_fin               TEXT,
    motivo_cambio           TEXT NOT NULL,
    created_at              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK (fecha_fin IS NULL OR fecha_fin >= fecha_inicio)
);

CREATE UNIQUE INDEX idx_salarios_vigente_unico
    ON salarios_historial(empleado_id)
    WHERE fecha_fin IS NULL;

CREATE INDEX idx_salarios_empleado_fechas
    ON salarios_historial(empleado_id, fecha_inicio, fecha_fin);

-- ----------------------------------------------------------------------------
-- 4. Programación / Conceptos Recurrentes (cerrados automáticamente en baja)
-- ----------------------------------------------------------------------------
CREATE TABLE conceptos_recurrentes (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    empleado_id     INTEGER NOT NULL REFERENCES empleados(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    naturaleza      TEXT NOT NULL CHECK (naturaleza IN ('PERCEPCION', 'DEDUCCION')),
    concepto        TEXT NOT NULL,
    monto_centavos  INTEGER NOT NULL CHECK (monto_centavos > 0),
    fecha_inicio    TEXT NOT NULL,
    fecha_fin       TEXT,
    activo          INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
    created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK (fecha_fin IS NULL OR fecha_fin >= fecha_inicio)
);

CREATE INDEX idx_recurrentes_empleado ON conceptos_recurrentes(empleado_id, activo);

-- ----------------------------------------------------------------------------
-- 5. Periodos de Nómina (Candado 5: BORRADOR / CERRADO)
-- ----------------------------------------------------------------------------
CREATE TABLE periodos (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    codigo          TEXT NOT NULL UNIQUE,
    nombre          TEXT NOT NULL,
    tipo_periodo    TEXT NOT NULL CHECK (tipo_periodo IN ('SEMANAL', 'QUINCENAL', 'MENSUAL', 'ESPECIAL')),
    fecha_inicio    TEXT NOT NULL,
    fecha_fin       TEXT NOT NULL,
    fecha_pago      TEXT NOT NULL,
    dias_periodo    INTEGER NOT NULL CHECK (dias_periodo > 0),
    estado          TEXT NOT NULL DEFAULT 'BORRADOR' CHECK (estado IN ('BORRADOR', 'CERRADO')),
    cerrado_at      TEXT,
    cerrado_por     TEXT,
    created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK (fecha_fin >= fecha_inicio),
    CHECK (
        (estado = 'BORRADOR' AND cerrado_at IS NULL) OR
        (estado = 'CERRADO' AND cerrado_at IS NOT NULL)
    )
);

-- ----------------------------------------------------------------------------
-- 6. Préstamos y Vales
-- ----------------------------------------------------------------------------
CREATE TABLE prestamos (
    id                          INTEGER PRIMARY KEY AUTOINCREMENT,
    empleado_id                 INTEGER NOT NULL REFERENCES empleados(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    folio                       TEXT NOT NULL UNIQUE,
    tipo                        TEXT NOT NULL CHECK (tipo IN ('PRESTAMO', 'VALE', 'ANTICIPO')),
    monto_total_centavos        INTEGER NOT NULL CHECK (monto_total_centavos > 0),
    abono_periodico_centavos    INTEGER NOT NULL CHECK (abono_periodico_centavos > 0),
    saldo_pendiente_centavos    INTEGER NOT NULL CHECK (saldo_pendiente_centavos >= 0),
    fecha_otorgamiento          TEXT NOT NULL,
    estado                      TEXT NOT NULL DEFAULT 'ACTIVO'
                                CHECK (estado IN ('ACTIVO', 'PAUSADO', 'LIQUIDADO', 'CONGELADO_BAJA', 'CANCELADO')),
    motivo_estado               TEXT NOT NULL DEFAULT '',
    notas                       TEXT NOT NULL DEFAULT '',
    created_at                  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at                  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK (saldo_pendiente_centavos <= monto_total_centavos)
);

CREATE INDEX idx_prestamos_empleado_estado ON prestamos(empleado_id, estado);

-- ----------------------------------------------------------------------------
-- 7. Incidencias
-- ----------------------------------------------------------------------------
CREATE TABLE incidencias (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    empleado_id         INTEGER NOT NULL REFERENCES empleados(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    periodo_id          INTEGER NOT NULL REFERENCES periodos(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    tipo                TEXT NOT NULL CHECK (tipo IN (
                            'FALTA', 'RETARDO', 'PERMISO_CON_GOCE', 'PERMISO_SIN_GOCE',
                            'HORA_EXTRA', 'BONO', 'DESCUENTO', 'INCAPACIDAD', 'VACACIONES'
                        )),
    fecha               TEXT NOT NULL,
    cantidad_centesimas INTEGER NOT NULL DEFAULT 100 CHECK (cantidad_centesimas >= 0),
    monto_centavos      INTEGER NOT NULL DEFAULT 0 CHECK (monto_centavos >= 0),
    descripcion         TEXT NOT NULL DEFAULT '',
    origen              TEXT NOT NULL DEFAULT 'MANUAL' CHECK (origen IN ('MANUAL', 'EXCEL_PEGADO')),
    created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_incidencias_periodo_empleado ON incidencias(periodo_id, empleado_id);

-- ----------------------------------------------------------------------------
-- 8. Recibos de Nómina (Candados 1, 3, 4 y 5)
-- ----------------------------------------------------------------------------
CREATE TABLE recibos (
    id                          INTEGER PRIMARY KEY AUTOINCREMENT,
    periodo_id                  INTEGER NOT NULL REFERENCES periodos(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    empleado_id                 INTEGER NOT NULL REFERENCES empleados(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    sucursal_id                 INTEGER NOT NULL REFERENCES sucursales(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    salario_historial_id        INTEGER NOT NULL REFERENCES salarios_historial(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    sueldo_base_usado_centavos  INTEGER NOT NULL CHECK (sueldo_base_usado_centavos >= 0),
    sueldo_diario_usado_centavos INTEGER NOT NULL CHECK (sueldo_diario_usado_centavos >= 0),
    esquema_pago_usado          TEXT NOT NULL CHECK (esquema_pago_usado IN ('EFECTIVO', 'TARJETA', 'MIXTO')),
    total_percepciones_centavos INTEGER NOT NULL CHECK (total_percepciones_centavos >= 0),
    total_deducciones_centavos  INTEGER NOT NULL CHECK (total_deducciones_centavos >= 0),
    neto_centavos               INTEGER NOT NULL,
    pago_tarjeta_centavos       INTEGER NOT NULL CHECK (pago_tarjeta_centavos >= 0),
    pago_efectivo_centavos      INTEGER NOT NULL CHECK (pago_efectivo_centavos >= 0),
    congelado                   INTEGER NOT NULL DEFAULT 0 CHECK (congelado IN (0, 1)),
    estado_calculo              TEXT NOT NULL DEFAULT 'CALCULADO' CHECK (estado_calculo IN ('CALCULADO', 'CON_ALERTAS', 'REVISADO')),
    revisado_at                 TEXT,
    calculado_at                TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (empleado_id, periodo_id),
    CHECK (neto_centavos = total_percepciones_centavos - total_deducciones_centavos),
    CHECK (
        (neto_centavos >= 0 AND pago_tarjeta_centavos + pago_efectivo_centavos = neto_centavos) OR
        (neto_centavos < 0 AND pago_tarjeta_centavos = 0 AND pago_efectivo_centavos = 0)
    )
);

CREATE INDEX idx_recibos_periodo_sucursal ON recibos(periodo_id, sucursal_id);

-- ----------------------------------------------------------------------------
-- 9. Abonos de Préstamos
-- ----------------------------------------------------------------------------
CREATE TABLE prestamo_abonos (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    prestamo_id             INTEGER NOT NULL REFERENCES prestamos(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    periodo_id              INTEGER REFERENCES periodos(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    recibo_id               INTEGER REFERENCES recibos(id) ON UPDATE RESTRICT ON DELETE SET NULL,
    monto_centavos          INTEGER NOT NULL CHECK (monto_centavos > 0),
    saldo_anterior_centavos INTEGER NOT NULL CHECK (saldo_anterior_centavos >= 0),
    saldo_nuevo_centavos    INTEGER NOT NULL CHECK (saldo_nuevo_centavos >= 0),
    origen                  TEXT NOT NULL CHECK (origen IN ('NOMINA_AUTOMATICO', 'PAGO_DIRECTO', 'LIQUIDACION_BAJA', 'AJUSTE')),
    fecha_abono             TEXT NOT NULL,
    congelado               INTEGER NOT NULL DEFAULT 0 CHECK (congelado IN (0, 1)),
    notas                   TEXT NOT NULL DEFAULT '',
    created_at              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK (saldo_nuevo_centavos = saldo_anterior_centavos - monto_centavos)
);

CREATE INDEX idx_abonos_prestamo ON prestamo_abonos(prestamo_id);
CREATE INDEX idx_abonos_periodo ON prestamo_abonos(periodo_id);

-- ----------------------------------------------------------------------------
-- 10. Partidas de Recibo (Candado 4: ningún ajuste sin motivo)
-- ----------------------------------------------------------------------------
CREATE TABLE recibo_partidas (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    recibo_id           INTEGER NOT NULL REFERENCES recibos(id) ON UPDATE RESTRICT ON DELETE CASCADE,
    naturaleza          TEXT NOT NULL CHECK (naturaleza IN ('PERCEPCION', 'DEDUCCION')),
    categoria           TEXT NOT NULL CHECK (categoria IN (
                            'SUELDO_BASE', 'HORA_EXTRA', 'BONO', 'RECURRENTE_PERCEPCION',
                            'FALTA', 'RETARDO', 'PERMISO_SIN_GOCE', 'PRESTAMO_ABONO',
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

CREATE INDEX idx_partidas_recibo ON recibo_partidas(recibo_id);

-- ----------------------------------------------------------------------------
-- 11. Alertas Matemáticas de Nómina
-- ----------------------------------------------------------------------------
CREATE TABLE alertas_nomina (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    periodo_id      INTEGER NOT NULL REFERENCES periodos(id) ON UPDATE RESTRICT ON DELETE CASCADE,
    empleado_id     INTEGER NOT NULL REFERENCES empleados(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    recibo_id       INTEGER REFERENCES recibos(id) ON UPDATE RESTRICT ON DELETE CASCADE,
    severidad       TEXT NOT NULL CHECK (severidad IN ('CRITICA', 'ADVERTENCIA', 'INFO')),
    codigo          TEXT NOT NULL CHECK (codigo IN (
                        'CERO_ASISTENCIAS', 'VARIACION_MAYOR_20', 'DESCUENTO_EXCEDE_SALARIO',
                        'NETO_NEGATIVO', 'SALARIO_FALTANTE', 'OTRA'
                    )),
    mensaje         TEXT NOT NULL,
    resuelta        INTEGER NOT NULL DEFAULT 0 CHECK (resuelta IN (0, 1)),
    nota_resolucion TEXT NOT NULL DEFAULT '',
    created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_alertas_periodo ON alertas_nomina(periodo_id, resuelta);

-- ----------------------------------------------------------------------------
-- 12. Conciliación / Auditor de Excel de Contabilidad
-- ----------------------------------------------------------------------------
CREATE TABLE conciliaciones_excel (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    periodo_id              INTEGER NOT NULL REFERENCES periodos(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    nombre_archivo          TEXT NOT NULL,
    origen                  TEXT NOT NULL CHECK (origen IN ('ARCHIVO_XLSX', 'PEGADO_TABLA')),
    total_filas             INTEGER NOT NULL CHECK (total_filas >= 0),
    total_discrepancias     INTEGER NOT NULL CHECK (total_discrepancias >= 0),
    created_at              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE conciliacion_hallazgos (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    conciliacion_id     INTEGER NOT NULL REFERENCES conciliaciones_excel(id) ON UPDATE RESTRICT ON DELETE CASCADE,
    empleado_id         INTEGER REFERENCES empleados(id) ON UPDATE RESTRICT ON DELETE SET NULL,
    numero_empleado_raw TEXT NOT NULL DEFAULT '',
    nombre_raw          TEXT NOT NULL DEFAULT '',
    tipo_hallazgo       TEXT NOT NULL CHECK (tipo_hallazgo IN (
                            'PAGO_DOBLE', 'CAMBIO_SUELDO_NO_AUTORIZADO', 'OMISION_PRESTAMO',
                            'DIFERENCIA_NETO', 'EMPLEADO_NO_ENCONTRADO', 'FALTANTE_EN_EXCEL'
                        )),
    monto_sistema_centavos  INTEGER NOT NULL DEFAULT 0,
    monto_excel_centavos    INTEGER NOT NULL DEFAULT 0,
    detalle                 TEXT NOT NULL,
    resuelto                INTEGER NOT NULL DEFAULT 0 CHECK (resuelto IN (0, 1)),
    created_at              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_hallazgos_conciliacion ON conciliacion_hallazgos(conciliacion_id);

-- ----------------------------------------------------------------------------
-- 13. Control de Lotes de Impresión y Recuperación ante Atasco
-- ----------------------------------------------------------------------------
CREATE TABLE impresion_lotes (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    periodo_id              INTEGER NOT NULL REFERENCES periodos(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    formato                 TEXT NOT NULL CHECK (formato IN ('MEDIA_CARTA_PDF', 'TERMICA_80MM_ESCPOS')),
    estado                  TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE', 'EN_PROCESO', 'INTERRUMPIDO', 'COMPLETADO')),
    total_recibos           INTEGER NOT NULL CHECK (total_recibos >= 0),
    ultimo_indice_impreso   INTEGER NOT NULL DEFAULT 0 CHECK (ultimo_indice_impreso >= 0),
    created_at              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE impresion_items (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    lote_id     INTEGER NOT NULL REFERENCES impresion_lotes(id) ON UPDATE RESTRICT ON DELETE CASCADE,
    recibo_id   INTEGER NOT NULL REFERENCES recibos(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
    orden       INTEGER NOT NULL CHECK (orden >= 1),
    estado      TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE', 'IMPRESO', 'ERROR')),
    error_msg   TEXT NOT NULL DEFAULT '',
    impreso_at  TEXT,
    UNIQUE (lote_id, recibo_id)
);

-- ----------------------------------------------------------------------------
-- 14. Usuarios Locales (Etapa 5)
-- ----------------------------------------------------------------------------
CREATE TABLE usuarios_locales (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    username        TEXT NOT NULL UNIQUE,
    nombre_completo TEXT NOT NULL,
    rol             TEXT NOT NULL CHECK (rol IN ('ADMIN', 'NOMINA', 'CONSULTA')),
    password_hash   TEXT NOT NULL,
    activo          INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
    created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ----------------------------------------------------------------------------
-- 15. Bitácora Inmutable de Auditoría (Candado 4)
-- ----------------------------------------------------------------------------
CREATE TABLE audit_log (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    tabla               TEXT NOT NULL,
    registro_id         INTEGER,
    accion              TEXT NOT NULL,
    motivo              TEXT NOT NULL,
    datos_anteriores    TEXT,
    datos_nuevos        TEXT,
    usuario             TEXT NOT NULL DEFAULT 'SISTEMA_LOCAL',
    created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_audit_tabla_registro ON audit_log(tabla, registro_id);

-- Triggers de inmutabilidad para audit_log
CREATE TRIGGER trg_audit_log_no_update
BEFORE UPDATE ON audit_log
BEGIN
    SELECT RAISE(ABORT, 'audit_log es inmutable: no se permiten modificaciones');
END;

CREATE TRIGGER trg_audit_log_no_delete
BEFORE DELETE ON audit_log
BEGIN
    SELECT RAISE(ABORT, 'audit_log es inmutable: no se permiten eliminaciones');
END;

-- Triggers de protección de periodos CERRADOS (Candado 5)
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
```
