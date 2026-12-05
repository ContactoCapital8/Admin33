use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::domain::audit::registrar_auditoria;
use crate::domain::expediente::{registrar_acontecimiento_tx, NuevoAcontecimientoAuto};
use crate::domain::parse_fecha_iso;
use crate::domain::personal_tablero::{registrar_movimiento_tx, NuevoMovimientoTx};
use crate::domain::recurrentes::{listar_recurrentes_empleado, ConceptoRecurrente};
use crate::domain::salarios::{
    calcular_sueldo_diario_centavos, listar_historial_salarios, SalarioHistorial,
};
use crate::error::{AppError, AppResult};

fn default_patron() -> String {
    "CESAR".to_string()
}

fn default_modalidad_sueldo() -> String {
    "FIJO_PERIODO".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EmpleadoResumen {
    pub id: i64,
    pub numero_empleado: String,
    pub nombre_completo: String,
    pub curp: Option<String>,
    pub rfc: Option<String>,
    pub nss: Option<String>,
    pub sucursal_id: i64,
    pub sucursal_nombre: String,
    pub patron: String,
    pub puesto: String,
    pub fecha_ingreso: String,
    pub fecha_baja: Option<String>,
    pub motivo_baja: Option<String>,
    pub estado: String,
    pub esquema_pago: String,
    pub monto_tarjeta_fijo_centavos: i64,
    pub modalidad_sueldo: String,
    pub tarifa_hora_centavos: i64,
    pub banco: String,
    pub clabe_o_cuenta: String,
    pub notas: String,
    pub sueldo_base_vigente_centavos: Option<i64>,
    pub sueldo_diario_vigente_centavos: Option<i64>,
    pub salario_vigente_desde: Option<String>,
    pub prestamos_activos_saldo_centavos: i64,
    pub recurrentes_activos_count: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct EmpleadoDetalle {
    pub empleado: EmpleadoResumen,
    pub historial_salarios: Vec<SalarioHistorial>,
    pub conceptos_recurrentes: Vec<ConceptoRecurrente>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CrearEmpleadoInput {
    pub numero_empleado: String,
    pub nombre_completo: String,
    pub curp: Option<String>,
    pub rfc: Option<String>,
    pub nss: Option<String>,
    pub sucursal_id: i64,
    #[serde(default = "default_patron")]
    pub patron: String,
    pub puesto: String,
    pub fecha_ingreso: String,
    pub esquema_pago: String,
    pub monto_tarjeta_fijo_centavos: i64,
    #[serde(default = "default_modalidad_sueldo")]
    pub modalidad_sueldo: String,
    #[serde(default)]
    pub tarifa_hora_centavos: i64,
    pub banco: String,
    pub clabe_o_cuenta: String,
    pub notas: String,
    pub sueldo_base_centavos: i64,
    pub sueldo_diario_centavos: Option<i64>,
    pub dias_periodo_referencia: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ActualizarEmpleadoInput {
    pub id: i64,
    pub numero_empleado: String,
    pub nombre_completo: String,
    pub curp: Option<String>,
    pub rfc: Option<String>,
    pub nss: Option<String>,
    pub sucursal_id: i64,
    #[serde(default = "default_patron")]
    pub patron: String,
    pub puesto: String,
    pub esquema_pago: String,
    pub monto_tarjeta_fijo_centavos: i64,
    #[serde(default = "default_modalidad_sueldo")]
    pub modalidad_sueldo: String,
    #[serde(default)]
    pub tarifa_hora_centavos: i64,
    pub banco: String,
    pub clabe_o_cuenta: String,
    pub notas: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct DarBajaEmpleadoInput {
    pub empleado_id: i64,
    pub fecha_baja: String,
    pub motivo_baja: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ReingresarEmpleadoInput {
    pub empleado_id: i64,
    pub fecha_reingreso: String,
    pub sucursal_id: i64,
    pub patron: String,
    pub puesto: String,
    pub esquema_pago: String,
    pub monto_tarjeta_fijo_centavos: i64,
    #[serde(default = "default_modalidad_sueldo")]
    pub modalidad_sueldo: String,
    #[serde(default)]
    pub tarifa_hora_centavos: i64,
    pub sueldo_base_centavos: i64,
    pub dias_periodo_referencia: Option<i64>,
    pub motivo: String,
    #[serde(default)]
    pub observaciones: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct BajaResultado {
    pub empleado_id: i64,
    pub fecha_baja: String,
    pub salarios_cerrados: usize,
    pub recurrentes_cerrados: usize,
    pub prestamos_congelados: usize,
    pub saldo_prestamos_congelado_centavos: i64,
}

fn normalizar_opcional(raw: Option<&str>) -> Option<String> {
    raw.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_uppercase())
}

pub fn validar_patron(patron: &str) -> AppResult<String> {
    let p = patron.trim().to_uppercase();
    match p.as_str() {
        "CESAR" | "CÉSAR" => Ok("CESAR".to_string()),
        "ROCIO" | "ROCÍO" => Ok("ROCIO".to_string()),
        _ => Err(AppError::Validacion(format!(
            "Patrón inválido '{p}'. Todos los empleados pertenecen obligatoriamente a CESAR o ROCIO"
        ))),
    }
}

fn validar_modalidad_sueldo(
    modalidad: &str,
    tarifa_hora_centavos: i64,
) -> AppResult<(String, i64)> {
    let m = modalidad.trim().to_uppercase();
    if tarifa_hora_centavos < 0 {
        return Err(AppError::Validacion(
            "La tarifa por hora no puede ser negativa".into(),
        ));
    }
    match m.as_str() {
        "FIJO_PERIODO" => Ok((m, tarifa_hora_centavos)),
        "POR_HORA" => {
            if tarifa_hora_centavos <= 0 {
                return Err(AppError::Validacion(
                    "En modalidad POR_HORA la tarifa por hora debe ser mayor a cero".into(),
                ));
            }
            Ok((m, tarifa_hora_centavos))
        }
        _ => Err(AppError::Validacion(format!(
            "Modalidad de sueldo inválida '{m}'. Use FIJO_PERIODO o POR_HORA"
        ))),
    }
}

fn validar_esquema_pago(esquema: &str, monto_tarjeta_fijo_centavos: i64) -> AppResult<(String, i64)> {
    let esq = esquema.trim().to_uppercase();
    match esq.as_str() {
        "EFECTIVO" | "TARJETA" | "MIXTO_VARIABLE" => {
            if monto_tarjeta_fijo_centavos != 0 {
                return Err(AppError::Validacion(format!(
                    "En esquema {esq} el monto fijo de tarjeta debe ser 0"
                )));
            }
            Ok((esq, 0))
        }
        "MIXTO" => {
            if monto_tarjeta_fijo_centavos <= 0 {
                return Err(AppError::Validacion(
                    "En esquema MIXTO el monto fijo por tarjeta debe ser mayor a cero".into(),
                ));
            }
            Ok((esq, monto_tarjeta_fijo_centavos))
        }
        _ => Err(AppError::Validacion(format!(
            "Esquema de pago inválido '{esq}'. Use EFECTIVO, TARJETA, MIXTO o MIXTO_VARIABLE"
        ))),
    }
}

fn validar_campos_basicos(
    numero_empleado: &str,
    nombre_completo: &str,
    puesto: &str,
) -> AppResult<(String, String, String)> {
    let num = numero_empleado.trim().to_uppercase();
    let nom = nombre_completo.trim().to_string();
    let pue = puesto.trim().to_string();
    if num.is_empty() {
        return Err(AppError::Validacion(
            "El número de empleado es obligatorio".into(),
        ));
    }
    if nom.is_empty() {
        return Err(AppError::Validacion(
            "El nombre completo del empleado es obligatorio".into(),
        ));
    }
    if pue.is_empty() {
        return Err(AppError::Validacion("El puesto es obligatorio".into()));
    }
    Ok((num, nom, pue))
}

const SELECT_EMPLEADO_RESUMEN: &str = "
    SELECT
        e.id, e.numero_empleado, e.nombre_completo, e.curp, e.rfc, e.nss,
        e.sucursal_id, s.nombre, e.patron, e.puesto, e.fecha_ingreso, e.fecha_baja,
        e.motivo_baja, e.estado, e.esquema_pago, e.monto_tarjeta_fijo_centavos,
        e.modalidad_sueldo, e.tarifa_hora_centavos,
        e.banco, e.clabe_o_cuenta, e.notas,
        sh.sueldo_base_centavos, sh.sueldo_diario_centavos, sh.fecha_inicio,
        COALESCE((
            SELECT SUM(p.saldo_pendiente_centavos)
            FROM prestamos p
            WHERE p.empleado_id = e.id AND p.estado IN ('ACTIVO', 'PAUSADO', 'CONGELADO_BAJA')
        ), 0),
        (
            SELECT COUNT(*)
            FROM conceptos_recurrentes cr
            WHERE cr.empleado_id = e.id AND cr.activo = 1
        )
    FROM empleados e
    JOIN sucursales s ON s.id = e.sucursal_id
    LEFT JOIN salarios_historial sh
        ON sh.id = (
            SELECT sh2.id
            FROM salarios_historial sh2
            WHERE sh2.empleado_id = e.id
            ORDER BY (sh2.fecha_fin IS NULL) DESC, sh2.fecha_inicio DESC, sh2.id DESC
            LIMIT 1
        )
";

fn map_empleado_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<EmpleadoResumen> {
    Ok(EmpleadoResumen {
        id: row.get(0)?,
        numero_empleado: row.get(1)?,
        nombre_completo: row.get(2)?,
        curp: row.get(3)?,
        rfc: row.get(4)?,
        nss: row.get(5)?,
        sucursal_id: row.get(6)?,
        sucursal_nombre: row.get(7)?,
        patron: row.get(8)?,
        puesto: row.get(9)?,
        fecha_ingreso: row.get(10)?,
        fecha_baja: row.get(11)?,
        motivo_baja: row.get(12)?,
        estado: row.get(13)?,
        esquema_pago: row.get(14)?,
        monto_tarjeta_fijo_centavos: row.get(15)?,
        modalidad_sueldo: row.get(16)?,
        tarifa_hora_centavos: row.get(17)?,
        banco: row.get(18)?,
        clabe_o_cuenta: row.get(19)?,
        notas: row.get(20)?,
        sueldo_base_vigente_centavos: row.get(21)?,
        sueldo_diario_vigente_centavos: row.get(22)?,
        salario_vigente_desde: row.get(23)?,
        prestamos_activos_saldo_centavos: row.get(24)?,
        recurrentes_activos_count: row.get(25)?,
    })
}

/// Lista empleados con filtro opcional por sucursal y estado.
pub fn listar_empleados(
    conn: &Connection,
    sucursal_id: Option<i64>,
    solo_activos: Option<bool>,
) -> AppResult<Vec<EmpleadoResumen>> {
    listar_empleados_con_filtro(conn, sucursal_id, solo_activos, None)
}

/// Lista empleados con filtro opcional por sucursal, estado y patrón (`CESAR` | `ROCIO`).
pub fn listar_empleados_con_filtro(
    conn: &Connection,
    sucursal_id: Option<i64>,
    solo_activos: Option<bool>,
    patron: Option<&str>,
) -> AppResult<Vec<EmpleadoResumen>> {
    let mut sql = String::from(SELECT_EMPLEADO_RESUMEN);
    sql.push_str(" WHERE 1=1");

    let mut params_vec: Vec<rusqlite::types::Value> = Vec::new();
    if let Some(sid) = sucursal_id {
        sql.push_str(" AND e.sucursal_id = ?");
        params_vec.push(rusqlite::types::Value::Integer(sid));
    }
    if let Some(activos) = solo_activos {
        sql.push_str(" AND e.estado = ?");
        params_vec.push(rusqlite::types::Value::Text(if activos {
            "ACTIVO".to_string()
        } else {
            "BAJA".to_string()
        }));
    }
    if let Some(pat_raw) = patron {
        let pat_trim = pat_raw.trim();
        if !pat_trim.is_empty() && pat_trim.to_uppercase() != "TODOS" {
            let pat = validar_patron(pat_trim)?;
            sql.push_str(" AND e.patron = ?");
            params_vec.push(rusqlite::types::Value::Text(pat));
        }
    }
    sql.push_str(" ORDER BY (e.estado = 'ACTIVO') DESC, e.nombre_completo ASC");

    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(params_vec), map_empleado_row)?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn obtener_empleado_resumen(conn: &Connection, empleado_id: i64) -> AppResult<EmpleadoResumen> {
    let mut sql = String::from(SELECT_EMPLEADO_RESUMEN);
    sql.push_str(" WHERE e.id = ?1");
    conn.query_row(&sql, params![empleado_id], map_empleado_row)
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => {
                AppError::NoEncontrado(format!("Empleado con id {empleado_id} no encontrado"))
            }
            other => AppError::Sqlite(other),
        })
}

pub fn obtener_empleado_detalle(conn: &Connection, empleado_id: i64) -> AppResult<EmpleadoDetalle> {
    let empleado = obtener_empleado_resumen(conn, empleado_id)?;
    let historial_salarios = listar_historial_salarios(conn, empleado_id)?;
    let conceptos_recurrentes = listar_recurrentes_empleado(conn, empleado_id)?;
    Ok(EmpleadoDetalle {
        empleado,
        historial_salarios,
        conceptos_recurrentes,
    })
}

/// Crea un empleado nuevo junto con su salario vigente inicial de forma atómica.
pub fn crear_empleado(
    conn: &mut Connection,
    input: CrearEmpleadoInput,
) -> AppResult<EmpleadoDetalle> {
    crear_empleado_con_usuario(conn, input, "SISTEMA_LOCAL")
}

/// Crea un empleado nuevo junto con su salario vigente inicial y acontecimiento de ingreso de forma atómica.
pub fn crear_empleado_con_usuario(
    conn: &mut Connection,
    input: CrearEmpleadoInput,
    usuario: &str,
) -> AppResult<EmpleadoDetalle> {
    let (numero_empleado, nombre_completo, puesto) =
        validar_campos_basicos(&input.numero_empleado, &input.nombre_completo, &input.puesto)?;
    let patron = validar_patron(&input.patron)?;
    let (esquema_pago, monto_tarjeta_fijo_centavos) =
        validar_esquema_pago(&input.esquema_pago, input.monto_tarjeta_fijo_centavos)?;
    let (modalidad_sueldo, tarifa_hora_centavos) =
        validar_modalidad_sueldo(&input.modalidad_sueldo, input.tarifa_hora_centavos)?;
    let fecha_ingreso = parse_fecha_iso(&input.fecha_ingreso, "fecha_ingreso")?;
    let fecha_ingreso_str = fecha_ingreso.format("%Y-%m-%d").to_string();

    // Para empleados POR_HORA cuyo sueldo base de referencia venga en 0, calculamos semana de 48h.
    let sueldo_base_efectivo = if modalidad_sueldo == "POR_HORA" && input.sueldo_base_centavos <= 0 {
        tarifa_hora_centavos.checked_mul(48).unwrap_or(tarifa_hora_centavos)
    } else {
        input.sueldo_base_centavos
    };

    if sueldo_base_efectivo <= 0 {
        return Err(AppError::Validacion(
            "El sueldo base inicial debe ser mayor a cero".into(),
        ));
    }
    let sueldo_diario = match input.sueldo_diario_centavos {
        Some(d) => {
            if d <= 0 {
                return Err(AppError::Validacion(
                    "El sueldo diario inicial debe ser mayor a cero".into(),
                ));
            }
            d
        }
        None => {
            let dias = input.dias_periodo_referencia.unwrap_or(15);
            calcular_sueldo_diario_centavos(sueldo_base_efectivo, dias)?
        }
    };

    let curp = normalizar_opcional(input.curp.as_deref());
    let rfc = normalizar_opcional(input.rfc.as_deref());
    let nss = normalizar_opcional(input.nss.as_deref());
    let banco = input.banco.trim().to_string();
    let clabe = input.clabe_o_cuenta.trim().to_string();
    let notas = input.notas.trim().to_string();

    let tx = conn.transaction()?;

    let suc_row: Option<(i64, String)> = tx
        .query_row(
            "SELECT activa, nombre FROM sucursales WHERE id = ?1",
            params![input.sucursal_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;

    let suc_nombre = match suc_row {
        None => {
            return Err(AppError::NoEncontrado(format!(
                "Sucursal con id {} no encontrada",
                input.sucursal_id
            )));
        }
        Some((0, _)) => {
            return Err(AppError::ReglaNegocio(
                "No se puede dar de alta un empleado en una sucursal inactiva".into(),
            ));
        }
        Some((_, nom)) => nom,
    };

    tx.execute(
        "INSERT INTO empleados (
            numero_empleado, nombre_completo, curp, rfc, nss, sucursal_id, patron,
            puesto, fecha_ingreso, estado, esquema_pago, monto_tarjeta_fijo_centavos,
            modalidad_sueldo, tarifa_hora_centavos, banco, clabe_o_cuenta, notas
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'ACTIVO', ?10, ?11, ?12, ?13, ?14, ?15, ?16)",
        params![
            numero_empleado,
            nombre_completo,
            curp,
            rfc,
            nss,
            input.sucursal_id,
            patron,
            puesto,
            fecha_ingreso_str,
            esquema_pago,
            monto_tarjeta_fijo_centavos,
            modalidad_sueldo,
            tarifa_hora_centavos,
            banco,
            clabe,
            notas
        ],
    )?;
    let empleado_id = tx.last_insert_rowid();

    tx.execute(
        "INSERT INTO salarios_historial (
            empleado_id, sueldo_base_centavos, sueldo_diario_centavos,
            fecha_inicio, fecha_fin, motivo_cambio
         ) VALUES (?1, ?2, ?3, ?4, NULL, 'Alta inicial')",
        params![
            empleado_id,
            sueldo_base_efectivo,
            sueldo_diario,
            fecha_ingreso_str
        ],
    )?;

    let mov_id = registrar_movimiento_tx(
        &tx,
        NuevoMovimientoTx {
            empleado_id,
            tipo_movimiento: "ALTA",
            sucursal_origen_id: None,
            sucursal_destino_id: Some(input.sucursal_id),
            puesto_anterior: None,
            puesto_nuevo: Some(&puesto),
            patron_anterior: None,
            patron_nuevo: Some(&patron),
            fecha_movimiento: &fecha_ingreso_str,
            motivo: "Alta inicial en catálogo",
            observaciones: "",
            usuario_responsable: usuario,
        },
    )?;

    registrar_acontecimiento_tx(
        &tx,
        NuevoAcontecimientoAuto {
            empleado_id,
            fecha_acontecimiento: &fecha_ingreso_str,
            categoria: "MOVIMIENTO_LABORAL",
            subtipo: "ALTA",
            titulo: "Ingreso a la empresa",
            descripcion: &format!(
                "Alta en sucursal {suc_nombre} como {puesto} (Patrón {patron}, esquema {esquema_pago})"
            ),
            motivo: "Alta inicial",
            observaciones: "",
            es_sensible: false,
            usuario_responsable: usuario,
            fuente_tabla: "movimientos_personal",
            fuente_id: Some(mov_id),
            clave_unica: format!("AUTO:empleados:alta:{empleado_id}"),
        },
    )?;

    let nuevo_json = serde_json::json!({
        "numero_empleado": numero_empleado,
        "nombre_completo": nombre_completo,
        "sucursal_id": input.sucursal_id,
        "patron": patron,
        "esquema_pago": esquema_pago,
        "monto_tarjeta_fijo_centavos": monto_tarjeta_fijo_centavos,
        "modalidad_sueldo": modalidad_sueldo,
        "tarifa_hora_centavos": tarifa_hora_centavos,
        "sueldo_base_centavos": sueldo_base_efectivo,
        "sueldo_diario_centavos": sueldo_diario,
        "fecha_ingreso": fecha_ingreso_str
    })
    .to_string();

    registrar_auditoria(
        &tx,
        "empleados",
        Some(empleado_id),
        "INSERT",
        "Alta de empleado y salario inicial",
        None,
        Some(&nuevo_json),
        usuario,
    )?;
    tx.commit()?;

    obtener_empleado_detalle(conn, empleado_id)
}

/// Actualiza datos generales, sucursal o esquema de pago de un empleado ACTIVO.
/// El sueldo nunca se modifica aquí (debe hacerse por `cambiar_salario` para preservar historial).
pub fn actualizar_empleado(
    conn: &mut Connection,
    input: ActualizarEmpleadoInput,
) -> AppResult<EmpleadoDetalle> {
    actualizar_empleado_con_usuario(conn, input, "SISTEMA_LOCAL")
}

pub fn actualizar_empleado_con_usuario(
    conn: &mut Connection,
    input: ActualizarEmpleadoInput,
    usuario: &str,
) -> AppResult<EmpleadoDetalle> {
    let anterior = obtener_empleado_resumen(conn, input.id)?;
    if anterior.estado != "ACTIVO" {
        return Err(AppError::ReglaNegocio(
            "No se puede editar la ficha operativa de un empleado dado de BAJA".into(),
        ));
    }

    let (numero_empleado, nombre_completo, puesto) =
        validar_campos_basicos(&input.numero_empleado, &input.nombre_completo, &input.puesto)?;
    let patron = validar_patron(&input.patron)?;
    let (esquema_pago, monto_tarjeta_fijo_centavos) =
        validar_esquema_pago(&input.esquema_pago, input.monto_tarjeta_fijo_centavos)?;
    let (modalidad_sueldo, tarifa_hora_centavos) =
        validar_modalidad_sueldo(&input.modalidad_sueldo, input.tarifa_hora_centavos)?;

    let curp = normalizar_opcional(input.curp.as_deref());
    let rfc = normalizar_opcional(input.rfc.as_deref());
    let nss = normalizar_opcional(input.nss.as_deref());
    let banco = input.banco.trim().to_string();
    let clabe = input.clabe_o_cuenta.trim().to_string();
    let notas = input.notas.trim().to_string();

    let tx = conn.transaction()?;

    let suc_row: Option<(i64, String)> = tx
        .query_row(
            "SELECT activa, nombre FROM sucursales WHERE id = ?1",
            params![input.sucursal_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    let dest_suc_nom = match suc_row {
        None => {
            return Err(AppError::NoEncontrado(format!(
                "Sucursal con id {} no encontrada",
                input.sucursal_id
            )));
        }
        Some((0, _)) => {
            return Err(AppError::ReglaNegocio(
                "No se puede reasignar un empleado a una sucursal inactiva".into(),
            ));
        }
        Some((_, nom)) => nom,
    };

    tx.execute(
        "UPDATE empleados
         SET numero_empleado = ?1, nombre_completo = ?2, curp = ?3, rfc = ?4, nss = ?5,
             sucursal_id = ?6, patron = ?7, puesto = ?8, esquema_pago = ?9,
             monto_tarjeta_fijo_centavos = ?10, modalidad_sueldo = ?11, tarifa_hora_centavos = ?12,
             banco = ?13, clabe_o_cuenta = ?14, notas = ?15,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?16",
        params![
            numero_empleado,
            nombre_completo,
            curp,
            rfc,
            nss,
            input.sucursal_id,
            patron,
            puesto,
            esquema_pago,
            monto_tarjeta_fijo_centavos,
            modalidad_sueldo,
            tarifa_hora_centavos,
            banco,
            clabe,
            notas,
            input.id
        ],
    )?;

    let hoy = chrono::Local::now().format("%Y-%m-%d").to_string();
    if anterior.sucursal_id != input.sucursal_id {
        let mid = registrar_movimiento_tx(
            &tx,
            NuevoMovimientoTx {
                empleado_id: input.id,
                tipo_movimiento: "CAMBIO_SUCURSAL",
                sucursal_origen_id: Some(anterior.sucursal_id),
                sucursal_destino_id: Some(input.sucursal_id),
                puesto_anterior: None,
                puesto_nuevo: None,
                patron_anterior: None,
                patron_nuevo: None,
                fecha_movimiento: &hoy,
                motivo: "Actualización de ficha de empleado",
                observaciones: "",
                usuario_responsable: usuario,
            },
        )?;
        registrar_acontecimiento_tx(
            &tx,
            NuevoAcontecimientoAuto {
                empleado_id: input.id,
                fecha_acontecimiento: &hoy,
                categoria: "MOVIMIENTO_LABORAL",
                subtipo: "CAMBIO_SUCURSAL",
                titulo: &format!("Cambio de adscripción a {dest_suc_nom}"),
                descripcion: &format!(
                    "Adscripción permanente actualizada de {} a {}",
                    anterior.sucursal_nombre, dest_suc_nom
                ),
                motivo: "Actualización de ficha de empleado",
                observaciones: "",
                es_sensible: false,
                usuario_responsable: usuario,
                fuente_tabla: "movimientos_personal",
                fuente_id: Some(mid),
                clave_unica: format!("AUTO:movimientos_personal:{mid}"),
            },
        )?;
    }

    if anterior.puesto != puesto {
        let mid = registrar_movimiento_tx(
            &tx,
            NuevoMovimientoTx {
                empleado_id: input.id,
                tipo_movimiento: "CAMBIO_PUESTO",
                sucursal_origen_id: None,
                sucursal_destino_id: None,
                puesto_anterior: Some(&anterior.puesto),
                puesto_nuevo: Some(&puesto),
                patron_anterior: None,
                patron_nuevo: None,
                fecha_movimiento: &hoy,
                motivo: "Actualización de ficha de empleado",
                observaciones: "",
                usuario_responsable: usuario,
            },
        )?;
        registrar_acontecimiento_tx(
            &tx,
            NuevoAcontecimientoAuto {
                empleado_id: input.id,
                fecha_acontecimiento: &hoy,
                categoria: "MOVIMIENTO_LABORAL",
                subtipo: "CAMBIO_PUESTO",
                titulo: &format!("Cambio de puesto: {puesto}"),
                descripcion: &format!("Puesto anterior: {} -> Nuevo: {puesto}", anterior.puesto),
                motivo: "Actualización de ficha de empleado",
                observaciones: "",
                es_sensible: false,
                usuario_responsable: usuario,
                fuente_tabla: "movimientos_personal",
                fuente_id: Some(mid),
                clave_unica: format!("AUTO:movimientos_personal:{mid}"),
            },
        )?;
    }

    if anterior.patron != patron {
        let mid = registrar_movimiento_tx(
            &tx,
            NuevoMovimientoTx {
                empleado_id: input.id,
                tipo_movimiento: "CAMBIO_PATRON",
                sucursal_origen_id: None,
                sucursal_destino_id: None,
                puesto_anterior: None,
                puesto_nuevo: None,
                patron_anterior: Some(&anterior.patron),
                patron_nuevo: Some(&patron),
                fecha_movimiento: &hoy,
                motivo: "Actualización de ficha de empleado",
                observaciones: "",
                usuario_responsable: usuario,
            },
        )?;
        registrar_acontecimiento_tx(
            &tx,
            NuevoAcontecimientoAuto {
                empleado_id: input.id,
                fecha_acontecimiento: &hoy,
                categoria: "MOVIMIENTO_LABORAL",
                subtipo: "CAMBIO_PATRON",
                titulo: &format!("Cambio de patrón a {patron}"),
                descripcion: &format!("Patrón anterior: {} -> Nuevo: {patron}", anterior.patron),
                motivo: "Actualización de ficha de empleado",
                observaciones: "",
                es_sensible: false,
                usuario_responsable: usuario,
                fuente_tabla: "movimientos_personal",
                fuente_id: Some(mid),
                clave_unica: format!("AUTO:movimientos_personal:{mid}"),
            },
        )?;
    }

    if anterior.esquema_pago != esquema_pago
        || anterior.monto_tarjeta_fijo_centavos != monto_tarjeta_fijo_centavos
        || anterior.modalidad_sueldo != modalidad_sueldo
        || anterior.tarifa_hora_centavos != tarifa_hora_centavos
    {
        let ts_ms = chrono::Local::now().timestamp_millis();
        registrar_acontecimiento_tx(
            &tx,
            NuevoAcontecimientoAuto {
                empleado_id: input.id,
                fecha_acontecimiento: &hoy,
                categoria: "INFORMACION_ECONOMICA",
                subtipo: "CAMBIO_ESQUEMA_PAGO",
                titulo: "Actualización de esquema / condiciones de pago",
                descripcion: &format!(
                    "Esquema: {} -> {esquema_pago} | Modalidad: {} -> {modalidad_sueldo}",
                    anterior.esquema_pago, anterior.modalidad_sueldo
                ),
                motivo: "Actualización de ficha de empleado",
                observaciones: "",
                es_sensible: false,
                usuario_responsable: usuario,
                fuente_tabla: "empleados",
                fuente_id: Some(input.id),
                clave_unica: format!("AUTO:empleados:esquema:{}:{ts_ms}", input.id),
            },
        )?;
    }

    let anterior_json = serde_json::to_string(&anterior).ok();
    let nuevo_json = serde_json::json!({
        "numero_empleado": numero_empleado,
        "nombre_completo": nombre_completo,
        "sucursal_id": input.sucursal_id,
        "patron": patron,
        "puesto": puesto,
        "esquema_pago": esquema_pago,
        "monto_tarjeta_fijo_centavos": monto_tarjeta_fijo_centavos,
        "modalidad_sueldo": modalidad_sueldo,
        "tarifa_hora_centavos": tarifa_hora_centavos
    })
    .to_string();

    registrar_auditoria(
        &tx,
        "empleados",
        Some(input.id),
        "UPDATE",
        "Actualización de datos / esquema de pago de empleado",
        anterior_json.as_deref(),
        Some(&nuevo_json),
        usuario,
    )?;
    tx.commit()?;

    obtener_empleado_detalle(conn, input.id)
}

/// Flujo de baja con propagación atómica:
/// 1. Marca al empleado como BAJA con fecha y motivo obligatorios.
/// 2. Cierra la vigencia abierta en `salarios_historial`.
/// 3. Cierra toda programación futura (`conceptos_recurrentes` activos).
/// 4. Congela préstamos activos/pausados con saldo pendiente (`CONGELADO_BAJA`).
/// 5. Registra la operación y su impacto completo en `audit_log`.
pub fn dar_baja_empleado(
    conn: &mut Connection,
    input: DarBajaEmpleadoInput,
) -> AppResult<BajaResultado> {
    dar_baja_empleado_con_usuario(conn, input, "SISTEMA_LOCAL")
}

pub fn dar_baja_empleado_con_usuario(
    conn: &mut Connection,
    input: DarBajaEmpleadoInput,
    usuario: &str,
) -> AppResult<BajaResultado> {
    let motivo = input.motivo_baja.trim().to_string();
    if motivo.is_empty() {
        return Err(AppError::Validacion(
            "El motivo de baja es obligatorio".into(),
        ));
    }
    let fecha_baja = parse_fecha_iso(&input.fecha_baja, "fecha_baja")?;
    let fecha_baja_str = fecha_baja.format("%Y-%m-%d").to_string();

    let empleado = obtener_empleado_resumen(conn, input.empleado_id)?;
    if empleado.estado == "BAJA" {
        return Err(AppError::ReglaNegocio(
            "El empleado ya se encuentra dado de BAJA".into(),
        ));
    }

    let fecha_ingreso = parse_fecha_iso(&empleado.fecha_ingreso, "fecha_ingreso")?;
    if fecha_baja < fecha_ingreso {
        return Err(AppError::Validacion(format!(
            "La fecha de baja ({fecha_baja_str}) no puede ser anterior a la fecha de ingreso ({})",
            empleado.fecha_ingreso
        )));
    }

    let tx = conn.transaction()?;

    tx.execute(
        "UPDATE empleados
         SET estado = 'BAJA', fecha_baja = ?1, motivo_baja = ?2,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?3",
        params![fecha_baja_str, motivo, input.empleado_id],
    )?;

    // Cerrar salario vigente abierto respetando CHECK(fecha_fin >= fecha_inicio).
    let salarios_cerrados = tx.execute(
        "UPDATE salarios_historial
         SET fecha_fin = CASE WHEN fecha_inicio > ?1 THEN fecha_inicio ELSE ?1 END
         WHERE empleado_id = ?2 AND fecha_fin IS NULL",
        params![fecha_baja_str, input.empleado_id],
    )?;

    // Cerrar programación futura / recurrentes activos.
    let recurrentes_cerrados = tx.execute(
        "UPDATE conceptos_recurrentes
         SET activo = 0,
             fecha_fin = CASE WHEN fecha_inicio > ?1 THEN fecha_inicio ELSE ?1 END
         WHERE empleado_id = ?2
           AND (activo = 1 OR fecha_fin IS NULL OR fecha_fin > ?1)",
        params![fecha_baja_str, input.empleado_id],
    )?;

    // Calcular saldo de préstamos a congelar antes de cambiar estado.
    let saldo_prestamos_congelado_centavos: i64 = tx.query_row(
        "SELECT COALESCE(SUM(saldo_pendiente_centavos), 0)
         FROM prestamos
         WHERE empleado_id = ?1
           AND estado IN ('ACTIVO', 'PAUSADO')
           AND saldo_pendiente_centavos > 0",
        params![input.empleado_id],
        |row| row.get(0),
    )?;

    let motivo_congelamiento = format!("Congelado por baja ({fecha_baja_str}): {motivo}");
    let prestamos_congelados = tx.execute(
        "UPDATE prestamos
         SET estado = 'CONGELADO_BAJA',
             motivo_estado = ?1,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE empleado_id = ?2
           AND estado IN ('ACTIVO', 'PAUSADO')
           AND saldo_pendiente_centavos > 0",
        params![motivo_congelamiento, input.empleado_id],
    )?;

    let resultado = BajaResultado {
        empleado_id: input.empleado_id,
        fecha_baja: fecha_baja_str.clone(),
        salarios_cerrados,
        recurrentes_cerrados,
        prestamos_congelados,
        saldo_prestamos_congelado_centavos,
    };

    // Cancelar coberturas activas/programadas si el empleado causa baja.
    tx.execute(
        "UPDATE coberturas_sucursal
         SET estado = 'CANCELADA', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE empleado_id = ?1 AND estado IN ('ACTIVA', 'PROGRAMADA')",
        params![input.empleado_id],
    )?;

    let mov_id = registrar_movimiento_tx(
        &tx,
        NuevoMovimientoTx {
            empleado_id: input.empleado_id,
            tipo_movimiento: "BAJA",
            sucursal_origen_id: Some(empleado.sucursal_id),
            sucursal_destino_id: None,
            puesto_anterior: Some(&empleado.puesto),
            puesto_nuevo: None,
            patron_anterior: Some(&empleado.patron),
            patron_nuevo: None,
            fecha_movimiento: &fecha_baja_str,
            motivo: &motivo,
            observaciones: "",
            usuario_responsable: usuario,
        },
    )?;

    registrar_acontecimiento_tx(
        &tx,
        NuevoAcontecimientoAuto {
            empleado_id: input.empleado_id,
            fecha_acontecimiento: &fecha_baja_str,
            categoria: "MOVIMIENTO_LABORAL",
            subtipo: "BAJA",
            titulo: "Baja laboral",
            descripcion: &format!(
                "Baja registrada en {} ({}). Préstamos congelados: {prestamos_congelados}",
                empleado.sucursal_nombre, empleado.puesto
            ),
            motivo: &motivo,
            observaciones: "",
            es_sensible: false,
            usuario_responsable: usuario,
            fuente_tabla: "movimientos_personal",
            fuente_id: Some(mov_id),
            clave_unica: format!("AUTO:empleados:baja:{}:{fecha_baja_str}", input.empleado_id),
        },
    )?;

    let anterior_json = serde_json::to_string(&empleado).ok();
    let nuevo_json = serde_json::to_string(&resultado).ok();

    registrar_auditoria(
        &tx,
        "empleados",
        Some(input.empleado_id),
        "BAJA_EMPLEADO",
        &motivo,
        anterior_json.as_deref(),
        nuevo_json.as_deref(),
        usuario,
    )?;

    tx.commit()?;
    Ok(resultado)
}

/// Reingresa a un empleado previamente dado de BAJA preservando su historial salarial y trayectoria previa.
pub fn reingresar_empleado(
    conn: &mut Connection,
    input: ReingresarEmpleadoInput,
    usuario: &str,
) -> AppResult<EmpleadoDetalle> {
    let motivo = input.motivo.trim().to_string();
    if motivo.is_empty() {
        return Err(AppError::Validacion(
            "El motivo de reingreso es obligatorio".into(),
        ));
    }
    let fecha_reingreso = parse_fecha_iso(&input.fecha_reingreso, "fecha_reingreso")?;
    let fecha_reingreso_str = fecha_reingreso.format("%Y-%m-%d").to_string();
    let patron = validar_patron(&input.patron)?;
    let puesto = input.puesto.trim().to_string();
    if puesto.is_empty() {
        return Err(AppError::Validacion("El puesto es obligatorio".into()));
    }
    let (esquema_pago, monto_tarjeta_fijo_centavos) =
        validar_esquema_pago(&input.esquema_pago, input.monto_tarjeta_fijo_centavos)?;
    let (modalidad_sueldo, tarifa_hora_centavos) =
        validar_modalidad_sueldo(&input.modalidad_sueldo, input.tarifa_hora_centavos)?;

    let sueldo_base_efectivo = if modalidad_sueldo == "POR_HORA" && input.sueldo_base_centavos <= 0 {
        tarifa_hora_centavos.checked_mul(48).unwrap_or(tarifa_hora_centavos)
    } else {
        input.sueldo_base_centavos
    };
    if sueldo_base_efectivo <= 0 {
        return Err(AppError::Validacion(
            "El sueldo base de reingreso debe ser mayor a cero".into(),
        ));
    }
    let dias = input.dias_periodo_referencia.unwrap_or(15);
    let sueldo_diario = calcular_sueldo_diario_centavos(sueldo_base_efectivo, dias)?;

    let anterior = obtener_empleado_resumen(conn, input.empleado_id)?;
    if anterior.estado != "BAJA" {
        return Err(AppError::ReglaNegocio(
            "Solo se puede registrar reingreso a empleados en estado BAJA".into(),
        ));
    }
    if let Some(ref f_baja_str) = anterior.fecha_baja {
        let f_baja = parse_fecha_iso(f_baja_str, "fecha_baja")?;
        if fecha_reingreso < f_baja {
            return Err(AppError::Validacion(format!(
                "La fecha de reingreso ({fecha_reingreso_str}) no puede ser anterior a la baja ({f_baja_str})"
            )));
        }
    }

    let obs = input.observaciones.trim().to_string();
    let tx = conn.transaction()?;

    let suc_row: Option<(i64, String)> = tx
        .query_row(
            "SELECT activa, nombre FROM sucursales WHERE id = ?1",
            params![input.sucursal_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let suc_nom = match suc_row {
        None => {
            return Err(AppError::NoEncontrado(format!(
                "Sucursal {} no encontrada",
                input.sucursal_id
            )));
        }
        Some((0, _)) => {
            return Err(AppError::ReglaNegocio(
                "No se puede reingresar un empleado a una sucursal inactiva".into(),
            ));
        }
        Some((_, nom)) => nom,
    };

    tx.execute(
        "UPDATE empleados
         SET estado = 'ACTIVO', fecha_baja = NULL, motivo_baja = NULL,
             sucursal_id = ?1, patron = ?2, puesto = ?3, esquema_pago = ?4,
             monto_tarjeta_fijo_centavos = ?5, modalidad_sueldo = ?6, tarifa_hora_centavos = ?7,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?8",
        params![
            input.sucursal_id,
            patron,
            puesto,
            esquema_pago,
            monto_tarjeta_fijo_centavos,
            modalidad_sueldo,
            tarifa_hora_centavos,
            input.empleado_id
        ],
    )?;

    // Garantizar Candado 2 cerrando cualquier vigencia abierta residual y creando la nueva vigencia de reingreso
    tx.execute(
        "UPDATE salarios_historial
         SET fecha_fin = CASE WHEN fecha_inicio > ?1 THEN fecha_inicio ELSE ?1 END
         WHERE empleado_id = ?2 AND fecha_fin IS NULL",
        params![fecha_reingreso_str, input.empleado_id],
    )?;
    tx.execute(
        "INSERT INTO salarios_historial (
            empleado_id, sueldo_base_centavos, sueldo_diario_centavos,
            fecha_inicio, fecha_fin, motivo_cambio
         ) VALUES (?1, ?2, ?3, ?4, NULL, ?5)",
        params![
            input.empleado_id,
            sueldo_base_efectivo,
            sueldo_diario,
            fecha_reingreso_str,
            format!("Reingreso: {motivo}")
        ],
    )?;

    let mov_id = registrar_movimiento_tx(
        &tx,
        NuevoMovimientoTx {
            empleado_id: input.empleado_id,
            tipo_movimiento: "REINGRESO",
            sucursal_origen_id: Some(anterior.sucursal_id),
            sucursal_destino_id: Some(input.sucursal_id),
            puesto_anterior: Some(&anterior.puesto),
            puesto_nuevo: Some(&puesto),
            patron_anterior: Some(&anterior.patron),
            patron_nuevo: Some(&patron),
            fecha_movimiento: &fecha_reingreso_str,
            motivo: &motivo,
            observaciones: &obs,
            usuario_responsable: usuario,
        },
    )?;

    registrar_acontecimiento_tx(
        &tx,
        NuevoAcontecimientoAuto {
            empleado_id: input.empleado_id,
            fecha_acontecimiento: &fecha_reingreso_str,
            categoria: "MOVIMIENTO_LABORAL",
            subtipo: "REINGRESO",
            titulo: &format!("Reingreso a {suc_nom}"),
            descripcion: &format!(
                "Reingreso en sucursal {suc_nom} como {puesto} (Patrón {patron}, esquema {esquema_pago})"
            ),
            motivo: &motivo,
            observaciones: &obs,
            es_sensible: false,
            usuario_responsable: usuario,
            fuente_tabla: "movimientos_personal",
            fuente_id: Some(mov_id),
            clave_unica: format!(
                "AUTO:empleados:reingreso:{}:{mov_id}",
                input.empleado_id
            ),
        },
    )?;

    registrar_auditoria(
        &tx,
        "empleados",
        Some(input.empleado_id),
        "REINGRESO_EMPLEADO",
        &motivo,
        Some(&serde_json::to_string(&anterior).unwrap_or_default()),
        Some(
            &serde_json::json!({
                "sucursal_id": input.sucursal_id,
                "puesto": puesto,
                "patron": patron,
                "fecha_reingreso": fecha_reingreso_str
            })
            .to_string(),
        ),
        usuario,
    )?;

    tx.commit()?;
    obtener_empleado_detalle(conn, input.empleado_id)
}
