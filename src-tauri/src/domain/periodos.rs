use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::domain::audit::registrar_auditoria;
use crate::domain::parse_fecha_iso;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Periodo {
    pub id: i64,
    pub codigo: String,
    pub nombre: String,
    pub tipo_periodo: String,
    pub fecha_inicio: String,
    pub fecha_fin: String,
    pub fecha_pago: String,
    pub dias_periodo: i64,
    pub estado: String,
    pub cerrado_at: Option<String>,
    pub cerrado_por: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CrearPeriodoInput {
    pub codigo: String,
    pub nombre: String,
    pub tipo_periodo: String,
    pub fecha_inicio: String,
    pub fecha_fin: String,
    pub fecha_pago: String,
    pub dias_periodo: i64,
}

/// Lista los periodos de nómina ordenados del más reciente al más antiguo.
pub fn listar_periodos(conn: &Connection) -> AppResult<Vec<Periodo>> {
    let mut stmt = conn.prepare(
        "SELECT id, codigo, nombre, tipo_periodo, fecha_inicio, fecha_fin, fecha_pago,
                dias_periodo, estado, cerrado_at, cerrado_por, created_at
         FROM periodos
         ORDER BY fecha_inicio DESC, id DESC",
    )?;
    let rows = stmt.query_map([], map_periodo_row)?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

/// Obtiene un periodo por ID.
pub fn obtener_periodo(conn: &Connection, periodo_id: i64) -> AppResult<Periodo> {
    conn.query_row(
        "SELECT id, codigo, nombre, tipo_periodo, fecha_inicio, fecha_fin, fecha_pago,
                dias_periodo, estado, cerrado_at, cerrado_por, created_at
         FROM periodos
         WHERE id = ?1",
        params![periodo_id],
        map_periodo_row,
    )
    .map_err(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => {
            AppError::NoEncontrado(format!("Periodo con id {periodo_id} no encontrado"))
        }
        other => AppError::Sqlite(other),
    })
}

/// Crea un nuevo periodo de nómina en estado `BORRADOR`.
pub fn crear_periodo(conn: &mut Connection, input: CrearPeriodoInput) -> AppResult<Periodo> {
    let codigo = input.codigo.trim().to_uppercase();
    let nombre = input.nombre.trim().to_string();
    let tipo = input.tipo_periodo.trim().to_uppercase();

    if codigo.is_empty() {
        return Err(AppError::Validacion(
            "El código del periodo es obligatorio".into(),
        ));
    }
    if nombre.is_empty() {
        return Err(AppError::Validacion(
            "El nombre del periodo es obligatorio".into(),
        ));
    }
    if !matches!(
        tipo.as_str(),
        "SEMANAL" | "QUINCENAL" | "MENSUAL" | "ESPECIAL"
    ) {
        return Err(AppError::Validacion(format!(
            "Tipo de periodo inválido '{tipo}'. Use SEMANAL, QUINCENAL, MENSUAL o ESPECIAL"
        )));
    }
    if input.dias_periodo <= 0 {
        return Err(AppError::Validacion(
            "Los días del periodo deben ser mayores a cero".into(),
        ));
    }

    let inicio = parse_fecha_iso(&input.fecha_inicio, "fecha_inicio")?;
    let fin = parse_fecha_iso(&input.fecha_fin, "fecha_fin")?;
    let pago = parse_fecha_iso(&input.fecha_pago, "fecha_pago")?;

    if fin < inicio {
        return Err(AppError::Validacion(
            "La fecha fin del periodo no puede ser menor a la fecha inicio".into(),
        ));
    }

    let inicio_s = inicio.format("%Y-%m-%d").to_string();
    let fin_s = fin.format("%Y-%m-%d").to_string();
    let pago_s = pago.format("%Y-%m-%d").to_string();

    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO periodos (
            codigo, nombre, tipo_periodo, fecha_inicio, fecha_fin, fecha_pago, dias_periodo, estado
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'BORRADOR')",
        params![codigo, nombre, tipo, inicio_s, fin_s, pago_s, input.dias_periodo],
    )?;
    let id = tx.last_insert_rowid();

    let nuevo_json = serde_json::json!({
        "codigo": codigo,
        "nombre": nombre,
        "tipo_periodo": tipo,
        "fecha_inicio": inicio_s,
        "fecha_fin": fin_s,
        "dias_periodo": input.dias_periodo
    })
    .to_string();

    registrar_auditoria(
        &tx,
        "periodos",
        Some(id),
        "INSERT",
        "Creación de periodo en BORRADOR",
        None,
        Some(&nuevo_json),
        "SISTEMA_LOCAL",
    )?;
    tx.commit()?;

    obtener_periodo(conn, id)
}

fn map_periodo_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Periodo> {
    Ok(Periodo {
        id: row.get(0)?,
        codigo: row.get(1)?,
        nombre: row.get(2)?,
        tipo_periodo: row.get(3)?,
        fecha_inicio: row.get(4)?,
        fecha_fin: row.get(5)?,
        fecha_pago: row.get(6)?,
        dias_periodo: row.get(7)?,
        estado: row.get(8)?,
        cerrado_at: row.get(9)?,
        cerrado_por: row.get(10)?,
        created_at: row.get(11)?,
    })
}
