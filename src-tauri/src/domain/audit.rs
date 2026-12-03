use rusqlite::{params, Connection};

use crate::error::AppResult;

/// Inserta un evento inmutable en `audit_log` dentro de la transacción o conexión activa.
pub fn registrar_auditoria(
    conn: &Connection,
    tabla: &str,
    registro_id: Option<i64>,
    accion: &str,
    motivo: &str,
    datos_anteriores: Option<&str>,
    datos_nuevos: Option<&str>,
    usuario: &str,
) -> AppResult<i64> {
    conn.execute(
        "INSERT INTO audit_log (
            tabla, registro_id, accion, motivo, datos_anteriores, datos_nuevos, usuario
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            tabla,
            registro_id,
            accion,
            motivo,
            datos_anteriores,
            datos_nuevos,
            usuario
        ],
    )?;
    Ok(conn.last_insert_rowid())
}
