use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::domain::audit::registrar_auditoria;
use crate::domain::parse_fecha_iso;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrestamoResumen {
    pub id: i64,
    pub empleado_id: i64,
    pub numero_empleado: String,
    pub nombre_completo: String,
    pub sucursal_nombre: String,
    pub folio: String,
    pub tipo: String,
    pub monto_total_centavos: i64,
    pub abono_periodico_centavos: i64,
    pub saldo_pendiente_centavos: i64,
    pub total_abonado_centavos: i64,
    pub fecha_otorgamiento: String,
    pub estado: String,
    pub motivo_estado: String,
    pub notas: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrestamoAbono {
    pub id: i64,
    pub prestamo_id: i64,
    pub periodo_id: Option<i64>,
    pub recibo_id: Option<i64>,
    pub monto_centavos: i64,
    pub saldo_anterior_centavos: i64,
    pub saldo_nuevo_centavos: i64,
    pub origen: String,
    pub fecha_abono: String,
    pub congelado: bool,
    pub notas: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct EstadoCuentaPrestamo {
    pub prestamo: PrestamoResumen,
    pub abonos: Vec<PrestamoAbono>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CrearPrestamoInput {
    pub empleado_id: i64,
    pub folio: Option<String>,
    pub tipo: String,
    pub monto_total_centavos: i64,
    pub abono_periodico_centavos: i64,
    pub fecha_otorgamiento: String,
    pub notas: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct RegistrarAbonoInput {
    pub prestamo_id: i64,
    pub monto_centavos: i64,
    pub origen: String,
    pub fecha_abono: String,
    pub notas: String,
}

/// Cálculo determinista del abono periódico automático que corresponde descontar en nómina.
/// Si el préstamo no está `ACTIVO`, devuelve `0`. Nunca excede el `saldo_pendiente_centavos`.
pub fn calcular_abono_automatico_centavos(
    estado: &str,
    abono_periodico_centavos: i64,
    saldo_pendiente_centavos: i64,
) -> i64 {
    if estado != "ACTIVO" || abono_periodico_centavos <= 0 || saldo_pendiente_centavos <= 0 {
        return 0;
    }
    abono_periodico_centavos.min(saldo_pendiente_centavos)
}

/// Lista préstamos y vales filtrando opcionalmente por empleado o estado.
pub fn listar_prestamos(
    conn: &Connection,
    empleado_id: Option<i64>,
    estado: Option<&str>,
) -> AppResult<Vec<PrestamoResumen>> {
    let mut sql = String::from(
        "SELECT p.id, p.empleado_id, e.numero_empleado, e.nombre_completo, s.nombre,
                p.folio, p.tipo, p.monto_total_centavos, p.abono_periodico_centavos,
                p.saldo_pendiente_centavos,
                (p.monto_total_centavos - p.saldo_pendiente_centavos) AS total_abonado,
                p.fecha_otorgamiento, p.estado, p.motivo_estado, p.notas,
                p.created_at, p.updated_at
         FROM prestamos p
         JOIN empleados e ON e.id = p.empleado_id
         JOIN sucursales s ON s.id = e.sucursal_id
         WHERE 1=1",
    );
    let mut params_vec: Vec<rusqlite::types::Value> = Vec::new();
    if let Some(eid) = empleado_id {
        sql.push_str(" AND p.empleado_id = ?");
        params_vec.push(rusqlite::types::Value::Integer(eid));
    }
    if let Some(est) = estado.map(str::trim).filter(|s| !s.is_empty()) {
        sql.push_str(" AND p.estado = ?");
        params_vec.push(rusqlite::types::Value::Text(est.to_uppercase()));
    }
    sql.push_str(
        " ORDER BY CASE p.estado
            WHEN 'ACTIVO' THEN 1
            WHEN 'PAUSADO' THEN 2
            WHEN 'CONGELADO_BAJA' THEN 3
            ELSE 4
          END, p.fecha_otorgamiento DESC, p.id DESC",
    );

    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(params_vec), map_prestamo_row)?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

/// Crea un préstamo, vale o anticipo para un empleado ACTIVO con folio único.
pub fn crear_prestamo(
    conn: &mut Connection,
    input: CrearPrestamoInput,
) -> AppResult<PrestamoResumen> {
    let tipo = input.tipo.trim().to_uppercase();
    if !matches!(tipo.as_str(), "PRESTAMO" | "VALE" | "ANTICIPO") {
        return Err(AppError::Validacion(format!(
            "Tipo inválido '{tipo}'. Use PRESTAMO, VALE o ANTICIPO"
        )));
    }
    if input.monto_total_centavos <= 0 {
        return Err(AppError::Validacion(
            "El monto total debe ser mayor a cero".into(),
        ));
    }
    if input.abono_periodico_centavos <= 0 {
        return Err(AppError::Validacion(
            "El abono periódico debe ser mayor a cero".into(),
        ));
    }
    if input.abono_periodico_centavos > input.monto_total_centavos {
        return Err(AppError::Validacion(
            "El abono periódico no puede ser mayor al monto total del préstamo".into(),
        ));
    }

    let fecha_otorgamiento = parse_fecha_iso(&input.fecha_otorgamiento, "fecha_otorgamiento")?
        .format("%Y-%m-%d")
        .to_string();

    let tx = conn.transaction()?;

    let estado_emp: String = tx
        .query_row(
            "SELECT estado FROM empleados WHERE id = ?1",
            params![input.empleado_id],
            |row| row.get(0),
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => AppError::NoEncontrado(format!(
                "Empleado con id {} no encontrado",
                input.empleado_id
            )),
            other => AppError::Sqlite(other),
        })?;

    if estado_emp != "ACTIVO" {
        return Err(AppError::ReglaNegocio(
            "No se puede otorgar un préstamo a un empleado dado de BAJA".into(),
        ));
    }

    let folio = match input
        .folio
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(f) => f.to_uppercase(),
        None => {
            let siguiente: i64 =
                tx.query_row("SELECT COALESCE(MAX(id), 0) + 1 FROM prestamos", [], |r| {
                    r.get(0)
                })?;
            let prefijo = match tipo.as_str() {
                "VALE" => "VL",
                "ANTICIPO" => "AN",
                _ => "PR",
            };
            format!("{prefijo}-{}-{siguiente:04}", fecha_otorgamiento.replace('-', ""))
        }
    };

    tx.execute(
        "INSERT INTO prestamos (
            empleado_id, folio, tipo, monto_total_centavos, abono_periodico_centavos,
            saldo_pendiente_centavos, fecha_otorgamiento, estado, motivo_estado, notas
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?4, ?6, 'ACTIVO', '', ?7)",
        params![
            input.empleado_id,
            folio,
            tipo,
            input.monto_total_centavos,
            input.abono_periodico_centavos,
            fecha_otorgamiento,
            input.notas.trim()
        ],
    )?;
    let id = tx.last_insert_rowid();

    let nuevo_json = serde_json::json!({
        "folio": folio,
        "empleado_id": input.empleado_id,
        "tipo": tipo,
        "monto_total_centavos": input.monto_total_centavos,
        "abono_periodico_centavos": input.abono_periodico_centavos,
        "fecha_otorgamiento": fecha_otorgamiento
    })
    .to_string();

    registrar_auditoria(
        &tx,
        "prestamos",
        Some(id),
        "INSERT",
        "Alta de préstamo/vale",
        None,
        Some(&nuevo_json),
        "SISTEMA_LOCAL",
    )?;
    tx.commit()?;

    obtener_prestamo_resumen(conn, id)
}

/// Pausa los descuentos automáticos en nómina para un préstamo ACTIVO con motivo obligatorio.
pub fn pausar_prestamo(
    conn: &mut Connection,
    prestamo_id: i64,
    motivo: &str,
) -> AppResult<PrestamoResumen> {
    cambiar_estado_pausa_prestamo(conn, prestamo_id, "ACTIVO", "PAUSADO", motivo, "PAUSA_PRESTAMO")
}

/// Reanuda un préstamo PAUSADO si el empleado sigue ACTIVO.
pub fn reanudar_prestamo(
    conn: &mut Connection,
    prestamo_id: i64,
    motivo: &str,
) -> AppResult<PrestamoResumen> {
    let prestamo = obtener_prestamo_resumen(conn, prestamo_id)?;
    let estado_emp: String = conn.query_row(
        "SELECT estado FROM empleados WHERE id = ?1",
        params![prestamo.empleado_id],
        |r| r.get(0),
    )?;
    if estado_emp != "ACTIVO" {
        return Err(AppError::ReglaNegocio(
            "No se puede reanudar un préstamo de un empleado dado de BAJA".into(),
        ));
    }
    cambiar_estado_pausa_prestamo(
        conn,
        prestamo_id,
        "PAUSADO",
        "ACTIVO",
        motivo,
        "REANUDACION_PRESTAMO",
    )
}

fn cambiar_estado_pausa_prestamo(
    conn: &mut Connection,
    prestamo_id: i64,
    estado_esperado: &str,
    estado_nuevo: &str,
    motivo: &str,
    accion_audit: &str,
) -> AppResult<PrestamoResumen> {
    let mot = motivo.trim();
    if mot.is_empty() {
        return Err(AppError::Validacion(
            "El motivo de cambio de estado del préstamo es obligatorio".into(),
        ));
    }

    let actual = obtener_prestamo_resumen(conn, prestamo_id)?;
    if actual.estado != estado_esperado {
        return Err(AppError::ReglaNegocio(format!(
            "El préstamo {} está en estado '{}' y no puede pasar a '{}'",
            actual.folio, actual.estado, estado_nuevo
        )));
    }

    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE prestamos
         SET estado = ?1, motivo_estado = ?2,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?3",
        params![estado_nuevo, mot, prestamo_id],
    )?;

    registrar_auditoria(
        &tx,
        "prestamos",
        Some(prestamo_id),
        accion_audit,
        mot,
        Some(&serde_json::json!({"estado": actual.estado}).to_string()),
        Some(&serde_json::json!({"estado": estado_nuevo, "motivo": mot}).to_string()),
        "SISTEMA_LOCAL",
    )?;
    tx.commit()?;

    obtener_prestamo_resumen(conn, prestamo_id)
}

/// Registra un abono directo o liquidación de baja, actualizando exactamente el saldo pendiente
/// y pasando automáticamente a `LIQUIDADO` si llega a 0 centavos.
pub fn registrar_abono_directo(
    conn: &mut Connection,
    input: RegistrarAbonoInput,
) -> AppResult<EstadoCuentaPrestamo> {
    let origen = input.origen.trim().to_uppercase();
    if !matches!(
        origen.as_str(),
        "PAGO_DIRECTO" | "LIQUIDACION_BAJA" | "AJUSTE"
    ) {
        return Err(AppError::Validacion(format!(
            "Origen de abono inválido '{origen}'. Use PAGO_DIRECTO, LIQUIDACION_BAJA o AJUSTE"
        )));
    }
    if input.monto_centavos <= 0 {
        return Err(AppError::Validacion(
            "El monto del abono debe ser mayor a cero".into(),
        ));
    }
    let fecha_abono = parse_fecha_iso(&input.fecha_abono, "fecha_abono")?
        .format("%Y-%m-%d")
        .to_string();

    let actual = obtener_prestamo_resumen(conn, input.prestamo_id)?;
    if matches!(actual.estado.as_str(), "LIQUIDADO" | "CANCELADO") {
        return Err(AppError::ReglaNegocio(format!(
            "El préstamo {} ya está en estado '{}'",
            actual.folio, actual.estado
        )));
    }
    if actual.estado == "CONGELADO_BAJA" && origen != "LIQUIDACION_BAJA" {
        return Err(AppError::ReglaNegocio(
            "El préstamo está CONGELADO_BAJA: sólo admite abonos con origen LIQUIDACION_BAJA".into(),
        ));
    }
    if input.monto_centavos > actual.saldo_pendiente_centavos {
        return Err(AppError::Validacion(format!(
            "El abono ({}) excede el saldo pendiente ({})",
            input.monto_centavos, actual.saldo_pendiente_centavos
        )));
    }

    let saldo_anterior = actual.saldo_pendiente_centavos;
    let saldo_nuevo = saldo_anterior - input.monto_centavos;
    let nuevo_estado = if saldo_nuevo == 0 {
        "LIQUIDADO"
    } else {
        actual.estado.as_str()
    };
    let motivo_estado = if saldo_nuevo == 0 {
        "Liquidado en su totalidad".to_string()
    } else {
        actual.motivo_estado.clone()
    };

    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO prestamo_abonos (
            prestamo_id, periodo_id, recibo_id, monto_centavos,
            saldo_anterior_centavos, saldo_nuevo_centavos, origen,
            fecha_abono, congelado, notas
         ) VALUES (?1, NULL, NULL, ?2, ?3, ?4, ?5, ?6, 1, ?7)",
        params![
            input.prestamo_id,
            input.monto_centavos,
            saldo_anterior,
            saldo_nuevo,
            origen,
            fecha_abono,
            input.notas.trim()
        ],
    )?;
    let abono_id = tx.last_insert_rowid();

    tx.execute(
        "UPDATE prestamos
         SET saldo_pendiente_centavos = ?1, estado = ?2, motivo_estado = ?3,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?4",
        params![saldo_nuevo, nuevo_estado, motivo_estado, input.prestamo_id],
    )?;

    let log_json = serde_json::json!({
        "abono_id": abono_id,
        "monto_centavos": input.monto_centavos,
        "saldo_anterior_centavos": saldo_anterior,
        "saldo_nuevo_centavos": saldo_nuevo,
        "origen": origen,
        "nuevo_estado": nuevo_estado
    })
    .to_string();

    registrar_auditoria(
        &tx,
        "prestamos",
        Some(input.prestamo_id),
        "ABONO_PRESTAMO",
        if input.notas.trim().is_empty() {
            "Abono directo registrado"
        } else {
            input.notas.trim()
        },
        Some(&serde_json::json!({"saldo": saldo_anterior, "estado": actual.estado}).to_string()),
        Some(&log_json),
        "SISTEMA_LOCAL",
    )?;
    tx.commit()?;

    obtener_estado_cuenta_prestamo(conn, input.prestamo_id)
}

/// Devuelve el estado de cuenta completo del préstamo con su historial cronológico de abonos.
pub fn obtener_estado_cuenta_prestamo(
    conn: &Connection,
    prestamo_id: i64,
) -> AppResult<EstadoCuentaPrestamo> {
    let prestamo = obtener_prestamo_resumen(conn, prestamo_id)?;
    let mut stmt = conn.prepare(
        "SELECT id, prestamo_id, periodo_id, recibo_id, monto_centavos,
                saldo_anterior_centavos, saldo_nuevo_centavos, origen,
                fecha_abono, congelado, notas, created_at
         FROM prestamo_abonos
         WHERE prestamo_id = ?1
         ORDER BY fecha_abono DESC, id DESC",
    )?;

    let rows = stmt.query_map(params![prestamo_id], |row| {
        Ok(PrestamoAbono {
            id: row.get(0)?,
            prestamo_id: row.get(1)?,
            periodo_id: row.get(2)?,
            recibo_id: row.get(3)?,
            monto_centavos: row.get(4)?,
            saldo_anterior_centavos: row.get(5)?,
            saldo_nuevo_centavos: row.get(6)?,
            origen: row.get(7)?,
            fecha_abono: row.get(8)?,
            congelado: row.get::<_, i64>(9)? == 1,
            notas: row.get(10)?,
            created_at: row.get(11)?,
        })
    })?;

    let mut abonos = Vec::new();
    for r in rows {
        abonos.push(r?);
    }

    Ok(EstadoCuentaPrestamo { prestamo, abonos })
}

fn obtener_prestamo_resumen(conn: &Connection, id: i64) -> AppResult<PrestamoResumen> {
    conn.query_row(
        "SELECT p.id, p.empleado_id, e.numero_empleado, e.nombre_completo, s.nombre,
                p.folio, p.tipo, p.monto_total_centavos, p.abono_periodico_centavos,
                p.saldo_pendiente_centavos,
                (p.monto_total_centavos - p.saldo_pendiente_centavos) AS total_abonado,
                p.fecha_otorgamiento, p.estado, p.motivo_estado, p.notas,
                p.created_at, p.updated_at
         FROM prestamos p
         JOIN empleados e ON e.id = p.empleado_id
         JOIN sucursales s ON s.id = e.sucursal_id
         WHERE p.id = ?1",
        params![id],
        map_prestamo_row,
    )
    .map_err(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => {
            AppError::NoEncontrado(format!("Préstamo con id {id} no encontrado"))
        }
        other => AppError::Sqlite(other),
    })
}

fn map_prestamo_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<PrestamoResumen> {
    Ok(PrestamoResumen {
        id: row.get(0)?,
        empleado_id: row.get(1)?,
        numero_empleado: row.get(2)?,
        nombre_completo: row.get(3)?,
        sucursal_nombre: row.get(4)?,
        folio: row.get(5)?,
        tipo: row.get(6)?,
        monto_total_centavos: row.get(7)?,
        abono_periodico_centavos: row.get(8)?,
        saldo_pendiente_centavos: row.get(9)?,
        total_abonado_centavos: row.get(10)?,
        fecha_otorgamiento: row.get(11)?,
        estado: row.get(12)?,
        motivo_estado: row.get(13)?,
        notas: row.get(14)?,
        created_at: row.get(15)?,
        updated_at: row.get(16)?,
    })
}
