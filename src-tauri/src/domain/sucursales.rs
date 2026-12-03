use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::domain::audit::registrar_auditoria;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Sucursal {
    pub id: i64,
    pub codigo: String,
    pub nombre: String,
    pub direccion: String,
    pub activa: bool,
    pub empleados_activos: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CrearSucursalInput {
    pub codigo: String,
    pub nombre: String,
    pub direccion: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ActualizarSucursalInput {
    pub id: i64,
    pub codigo: String,
    pub nombre: String,
    pub direccion: String,
    pub activa: bool,
}

fn validar_sucursal_campos(codigo: &str, nombre: &str) -> AppResult<(String, String)> {
    let cod = codigo.trim().to_uppercase();
    let nom = nombre.trim().to_string();
    if cod.is_empty() {
        return Err(AppError::Validacion(
            "El código de sucursal es obligatorio".into(),
        ));
    }
    if nom.is_empty() {
        return Err(AppError::Validacion(
            "El nombre de sucursal es obligatorio".into(),
        ));
    }
    Ok((cod, nom))
}

/// Lista todas las sucursales ordenadas por estado activo y nombre, incluyendo conteo de personal activo.
pub fn listar_sucursales(conn: &Connection) -> AppResult<Vec<Sucursal>> {
    let mut stmt = conn.prepare(
        "SELECT s.id, s.codigo, s.nombre, s.direccion, s.activa,
                (SELECT COUNT(*) FROM empleados e WHERE e.sucursal_id = s.id AND e.estado = 'ACTIVO') AS activos,
                s.created_at, s.updated_at
         FROM sucursales s
         ORDER BY s.activa DESC, s.nombre ASC",
    )?;

    let rows = stmt.query_map([], |row| {
        Ok(Sucursal {
            id: row.get(0)?,
            codigo: row.get(1)?,
            nombre: row.get(2)?,
            direccion: row.get(3)?,
            activa: row.get::<_, i64>(4)? == 1,
            empleados_activos: row.get(5)?,
            created_at: row.get(6)?,
            updated_at: row.get(7)?,
        })
    })?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

/// Crea una nueva sucursal y registra la operación en `audit_log`.
pub fn crear_sucursal(conn: &mut Connection, input: CrearSucursalInput) -> AppResult<Sucursal> {
    let (codigo, nombre) = validar_sucursal_campos(&input.codigo, &input.nombre)?;
    let direccion = input.direccion.trim().to_string();

    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO sucursales (codigo, nombre, direccion, activa) VALUES (?1, ?2, ?3, 1)",
        params![codigo, nombre, direccion],
    )?;
    let id = tx.last_insert_rowid();

    let nuevo_json = serde_json::json!({
        "codigo": codigo,
        "nombre": nombre,
        "direccion": direccion,
        "activa": true
    })
    .to_string();

    registrar_auditoria(
        &tx,
        "sucursales",
        Some(id),
        "INSERT",
        "Alta de sucursal",
        None,
        Some(&nuevo_json),
        "SISTEMA_LOCAL",
    )?;
    tx.commit()?;

    obtener_sucursal(conn, id)
}

/// Actualiza los datos de una sucursal. Impide desactivarla si tiene empleados activos asignados.
pub fn actualizar_sucursal(
    conn: &mut Connection,
    input: ActualizarSucursalInput,
) -> AppResult<Sucursal> {
    let (codigo, nombre) = validar_sucursal_campos(&input.codigo, &input.nombre)?;
    let direccion = input.direccion.trim().to_string();
    let anterior = obtener_sucursal(conn, input.id)?;

    if !input.activa && anterior.empleados_activos > 0 {
        return Err(AppError::ReglaNegocio(format!(
            "No se puede desactivar la sucursal '{}' porque tiene {} empleado(s) activo(s)",
            anterior.nombre, anterior.empleados_activos
        )));
    }

    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE sucursales
         SET codigo = ?1, nombre = ?2, direccion = ?3, activa = ?4,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?5",
        params![
            codigo,
            nombre,
            direccion,
            if input.activa { 1 } else { 0 },
            input.id
        ],
    )?;

    let anterior_json = serde_json::to_string(&anterior).ok();
    let nuevo_json = serde_json::json!({
        "id": input.id,
        "codigo": codigo,
        "nombre": nombre,
        "direccion": direccion,
        "activa": input.activa
    })
    .to_string();

    registrar_auditoria(
        &tx,
        "sucursales",
        Some(input.id),
        "UPDATE",
        "Actualización de sucursal",
        anterior_json.as_deref(),
        Some(&nuevo_json),
        "SISTEMA_LOCAL",
    )?;
    tx.commit()?;

    obtener_sucursal(conn, input.id)
}

pub fn obtener_sucursal(conn: &Connection, id: i64) -> AppResult<Sucursal> {
    conn.query_row(
        "SELECT s.id, s.codigo, s.nombre, s.direccion, s.activa,
                (SELECT COUNT(*) FROM empleados e WHERE e.sucursal_id = s.id AND e.estado = 'ACTIVO') AS activos,
                s.created_at, s.updated_at
         FROM sucursales s
         WHERE s.id = ?1",
        params![id],
        |row| {
            Ok(Sucursal {
                id: row.get(0)?,
                codigo: row.get(1)?,
                nombre: row.get(2)?,
                direccion: row.get(3)?,
                activa: row.get::<_, i64>(4)? == 1,
                empleados_activos: row.get(5)?,
                created_at: row.get(6)?,
                updated_at: row.get(7)?,
            })
        },
    )
    .map_err(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => {
            AppError::NoEncontrado(format!("Sucursal con id {id} no encontrada"))
        }
        other => AppError::Sqlite(other),
    })
}
