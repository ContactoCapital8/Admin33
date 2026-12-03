use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::domain::audit::registrar_auditoria;
use crate::domain::parse_fecha_iso;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConceptoRecurrente {
    pub id: i64,
    pub empleado_id: i64,
    pub naturaleza: String,
    pub concepto: String,
    pub monto_centavos: i64,
    pub fecha_inicio: String,
    pub fecha_fin: Option<String>,
    pub activo: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CrearRecurrenteInput {
    pub empleado_id: i64,
    pub naturaleza: String,
    pub concepto: String,
    pub monto_centavos: i64,
    pub fecha_inicio: String,
    pub fecha_fin: Option<String>,
}

/// Lista los conceptos recurrentes (programación futura/fija) de un empleado.
pub fn listar_recurrentes_empleado(
    conn: &Connection,
    empleado_id: i64,
) -> AppResult<Vec<ConceptoRecurrente>> {
    let mut stmt = conn.prepare(
        "SELECT id, empleado_id, naturaleza, concepto, monto_centavos,
                fecha_inicio, fecha_fin, activo, created_at
         FROM conceptos_recurrentes
         WHERE empleado_id = ?1
         ORDER BY activo DESC, fecha_inicio DESC, id DESC",
    )?;

    let rows = stmt.query_map(params![empleado_id], |row| {
        Ok(ConceptoRecurrente {
            id: row.get(0)?,
            empleado_id: row.get(1)?,
            naturaleza: row.get(2)?,
            concepto: row.get(3)?,
            monto_centavos: row.get(4)?,
            fecha_inicio: row.get(5)?,
            fecha_fin: row.get(6)?,
            activo: row.get::<_, i64>(7)? == 1,
            created_at: row.get(8)?,
        })
    })?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

/// Registra un concepto recurrente programado para un empleado activo.
pub fn crear_recurrente(
    conn: &mut Connection,
    input: CrearRecurrenteInput,
) -> AppResult<ConceptoRecurrente> {
    let naturaleza = input.naturaleza.trim().to_uppercase();
    if naturaleza != "PERCEPCION" && naturaleza != "DEDUCCION" {
        return Err(AppError::Validacion(
            "La naturaleza debe ser PERCEPCION o DEDUCCION".into(),
        ));
    }
    let concepto = input.concepto.trim().to_string();
    if concepto.is_empty() {
        return Err(AppError::Validacion(
            "El concepto recurrente es obligatorio".into(),
        ));
    }
    if input.monto_centavos <= 0 {
        return Err(AppError::Validacion(
            "El monto del concepto recurrente debe ser mayor a cero".into(),
        ));
    }

    let inicio = parse_fecha_iso(&input.fecha_inicio, "fecha_inicio")?;
    let fin_str = match input.fecha_fin.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(f) => {
            let fin = parse_fecha_iso(f, "fecha_fin")?;
            if fin < inicio {
                return Err(AppError::Validacion(
                    "La fecha fin no puede ser menor a la fecha inicio".into(),
                ));
            }
            Some(fin.format("%Y-%m-%d").to_string())
        }
        None => None,
    };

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
            "No se puede programar un concepto recurrente a un empleado dado de BAJA".into(),
        ));
    }

    let inicio_str = inicio.format("%Y-%m-%d").to_string();
    tx.execute(
        "INSERT INTO conceptos_recurrentes (
            empleado_id, naturaleza, concepto, monto_centavos, fecha_inicio, fecha_fin, activo
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1)",
        params![
            input.empleado_id,
            naturaleza,
            concepto,
            input.monto_centavos,
            inicio_str,
            fin_str
        ],
    )?;
    let id = tx.last_insert_rowid();

    let nuevo_json = serde_json::json!({
        "empleado_id": input.empleado_id,
        "naturaleza": naturaleza,
        "concepto": concepto,
        "monto_centavos": input.monto_centavos,
        "fecha_inicio": inicio_str,
        "fecha_fin": fin_str
    })
    .to_string();

    registrar_auditoria(
        &tx,
        "conceptos_recurrentes",
        Some(id),
        "INSERT",
        "Alta de concepto recurrente",
        None,
        Some(&nuevo_json),
        "SISTEMA_LOCAL",
    )?;
    tx.commit()?;

    obtener_recurrente(conn, id)
}

/// Desactiva manualmente un concepto recurrente con registro en `audit_log`.
pub fn desactivar_recurrente(
    conn: &mut Connection,
    id: i64,
    fecha_fin: &str,
    motivo: &str,
) -> AppResult<ConceptoRecurrente> {
    let mot = motivo.trim();
    if mot.is_empty() {
        return Err(AppError::Validacion(
            "El motivo para cerrar el concepto recurrente es obligatorio".into(),
        ));
    }
    let fin = parse_fecha_iso(fecha_fin, "fecha_fin")?;
    let fin_str = fin.format("%Y-%m-%d").to_string();

    let actual = obtener_recurrente(conn, id)?;
    let inicio = parse_fecha_iso(&actual.fecha_inicio, "fecha_inicio")?;
    let cierre_final = if fin < inicio {
        actual.fecha_inicio.clone()
    } else {
        fin_str
    };

    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE conceptos_recurrentes SET activo = 0, fecha_fin = ?1 WHERE id = ?2",
        params![cierre_final, id],
    )?;
    registrar_auditoria(
        &tx,
        "conceptos_recurrentes",
        Some(id),
        "UPDATE",
        mot,
        Some(&serde_json::to_string(&actual).unwrap_or_default()),
        Some(&serde_json::json!({"activo": false, "fecha_fin": cierre_final}).to_string()),
        "SISTEMA_LOCAL",
    )?;
    tx.commit()?;

    obtener_recurrente(conn, id)
}

fn obtener_recurrente(conn: &Connection, id: i64) -> AppResult<ConceptoRecurrente> {
    conn.query_row(
        "SELECT id, empleado_id, naturaleza, concepto, monto_centavos,
                fecha_inicio, fecha_fin, activo, created_at
         FROM conceptos_recurrentes
         WHERE id = ?1",
        params![id],
        |row| {
            Ok(ConceptoRecurrente {
                id: row.get(0)?,
                empleado_id: row.get(1)?,
                naturaleza: row.get(2)?,
                concepto: row.get(3)?,
                monto_centavos: row.get(4)?,
                fecha_inicio: row.get(5)?,
                fecha_fin: row.get(6)?,
                activo: row.get::<_, i64>(7)? == 1,
                created_at: row.get(8)?,
            })
        },
    )
    .map_err(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => {
            AppError::NoEncontrado(format!("Concepto recurrente con id {id} no encontrado"))
        }
        other => AppError::Sqlite(other),
    })
}
