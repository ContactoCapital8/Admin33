use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use chrono::Local;
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};

use crate::domain::audit::registrar_auditoria;
use crate::domain::parse_fecha_iso;
use crate::domain::personal_tablero::{
    obtener_cobertura_activa_empleado, CoberturaItem, MovimientoPersonalItem,
};
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocumentoAdjunto {
    pub id: i64,
    pub acontecimiento_id: i64,
    pub nombre_archivo: String,
    pub mime_type: String,
    pub tamano_bytes: i64,
    pub subido_por: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AcontecimientoDetalle {
    pub id: i64,
    pub empleado_id: i64,
    pub fecha_acontecimiento: String,
    pub categoria: String,
    pub subtipo: String,
    pub titulo: String,
    pub descripcion: String,
    pub motivo: String,
    pub observaciones: String,
    pub origen: String,
    pub es_sensible: bool,
    pub protegido_sensible: bool,
    pub usuario_responsable: String,
    pub fuente_tabla: Option<String>,
    pub fuente_id: Option<i64>,
    pub created_at: String,
    pub documentos: Vec<DocumentoAdjunto>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ExpedienteEmpleado {
    pub empleado_id: i64,
    pub numero_empleado: String,
    pub nombre_completo: String,
    pub sucursal_nombre: String,
    pub puesto: String,
    pub patron: String,
    pub estado: String,
    pub cobertura_activa: Option<CoberturaItem>,
    pub movimientos: Vec<MovimientoPersonalItem>,
    pub acontecimientos: Vec<AcontecimientoDetalle>,
    pub total_automaticos: usize,
    pub total_manuales: usize,
    pub total_sensibles_ocultos: usize,
}

#[derive(Debug, Clone, Deserialize)]
pub struct DocumentoAdjuntoInput {
    pub nombre_archivo: String,
    pub bytes: Vec<u8>,
    #[serde(default)]
    pub mime_type: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CrearAcontecimientoManualInput {
    pub empleado_id: i64,
    pub fecha_acontecimiento: String,
    pub categoria: String,
    pub subtipo: String,
    pub titulo: String,
    #[serde(default)]
    pub descripcion: String,
    pub motivo: String,
    #[serde(default)]
    pub observaciones: String,
    #[serde(default)]
    pub es_sensible: bool,
    #[serde(default)]
    pub documento: Option<DocumentoAdjuntoInput>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DocumentoDescarga {
    pub nombre_archivo: String,
    pub mime_type: String,
    pub bytes: Vec<u8>,
}

/// Estructura usada por módulos del dominio para insertar un acontecimiento automático idempotente.
pub struct NuevoAcontecimientoAuto<'a> {
    pub empleado_id: i64,
    pub fecha_acontecimiento: &'a str,
    pub categoria: &'a str,
    pub subtipo: &'a str,
    pub titulo: &'a str,
    pub descripcion: &'a str,
    pub motivo: &'a str,
    pub observaciones: &'a str,
    pub es_sensible: bool,
    pub usuario_responsable: &'a str,
    pub fuente_tabla: &'a str,
    pub fuente_id: Option<i64>,
    pub clave_unica: String,
}

pub fn validar_categoria_acontecimiento(raw: &str) -> AppResult<String> {
    let up = raw.trim().to_uppercase().replace([' ', '-'], "_");
    match up.as_str() {
        "MOVIMIENTO_LABORAL"
        | "INCIDENCIA_LABORAL"
        | "SITUACION_ADMINISTRATIVA"
        | "INFORMACION_ECONOMICA"
        | "OTRO" => Ok(up),
        _ => Err(AppError::Validacion(format!(
            "Categoría de acontecimiento inválida '{raw}'"
        ))),
    }
}

pub fn subtipo_es_sensible_por_defecto(subtipo: &str) -> bool {
    matches!(
        subtipo.trim().to_uppercase().as_str(),
        "INCAPACIDAD"
            | "CONFLICTO_CLIENTE"
            | "QUEJA"
            | "AMONESTACION"
            | "REPORTE_INTERNO"
            | "SITUACION_MEDICA"
            | "DESPIDO_CONFLICTO"
    )
}

/// Registra un acontecimiento automático dentro de una transacción abierta usando `clave_unica`
/// para garantizar cero duplicados incluso ante reintentos.
pub fn registrar_acontecimiento_tx(
    tx: &Transaction<'_>,
    ev: NuevoAcontecimientoAuto<'_>,
) -> AppResult<()> {
    tx.execute(
        "INSERT OR IGNORE INTO empleado_acontecimientos (
            empleado_id, fecha_acontecimiento, categoria, subtipo, titulo,
            descripcion, motivo, observaciones, origen, es_sensible,
            usuario_responsable, fuente_tabla, fuente_id, clave_unica
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'AUTOMATICO', ?9, ?10, ?11, ?12, ?13)",
        params![
            ev.empleado_id,
            ev.fecha_acontecimiento,
            ev.categoria,
            ev.subtipo,
            ev.titulo,
            ev.descripcion,
            ev.motivo,
            ev.observaciones,
            if ev.es_sensible { 1 } else { 0 },
            ev.usuario_responsable,
            ev.fuente_tabla,
            ev.fuente_id,
            ev.clave_unica,
        ],
    )?;
    Ok(())
}

/// Elimina eventos automáticos ligados a una fuente borrada en estado `BORRADOR` (ej. incidencia eliminada).
pub fn eliminar_acontecimientos_fuente_tx(
    tx: &Transaction<'_>,
    fuente_tabla: &str,
    fuente_id: i64,
) -> AppResult<()> {
    tx.execute(
        "DELETE FROM empleado_acontecimientos
         WHERE origen = 'AUTOMATICO' AND fuente_tabla = ?1 AND fuente_id = ?2",
        params![fuente_tabla, fuente_id],
    )?;
    Ok(())
}

fn sanitizar_nombre_archivo(nombre: &str) -> String {
    let base = Path::new(nombre)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("documento.bin");
    let clean: String = base
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    if clean.is_empty() {
        "documento.bin".to_string()
    } else {
        clean
    }
}

fn guardar_archivo_expediente(
    docs_dir: &Path,
    empleado_id: i64,
    doc: &DocumentoAdjuntoInput,
) -> AppResult<(String, String, i64, String)> {
    if doc.bytes.is_empty() {
        return Err(AppError::Validacion(
            "El archivo adjunto está vacío".into(),
        ));
    }
    if doc.bytes.len() > 20 * 1024 * 1024 {
        return Err(AppError::Validacion(
            "El archivo adjunto excede el límite de 20 MB".into(),
        ));
    }
    let clean_name = sanitizar_nombre_archivo(&doc.nombre_archivo);
    let ts = Local::now().format("%Y%m%d_%H%M%S_%3f");
    let rel_dir = format!("emp_{empleado_id}");
    let target_dir = docs_dir.join(&rel_dir);
    fs::create_dir_all(&target_dir)?;

    let stored_name = format!("{ts}_{clean_name}");
    let full_path = target_dir.join(&stored_name);
    fs::write(&full_path, &doc.bytes)?;

    let rel_path = format!("{rel_dir}/{stored_name}");
    let mime = doc
        .mime_type
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("application/octet-stream")
        .to_string();

    Ok((clean_name, rel_path, doc.bytes.len() as i64, mime))
}

/// Consulta el expediente cronológico completo de un empleado respetando privacidad de datos sensibles.
pub fn obtener_expediente_empleado(
    conn: &Connection,
    empleado_id: i64,
    orden_asc: bool,
    puede_ver_sensibles: bool,
) -> AppResult<ExpedienteEmpleado> {
    let (numero_empleado, nombre_completo, sucursal_nombre, puesto, patron, estado): (
        String,
        String,
        String,
        String,
        String,
        String,
    ) = conn
        .query_row(
            "SELECT e.numero_empleado, e.nombre_completo, s.nombre, e.puesto, e.patron, e.estado
             FROM empleados e
             JOIN sucursales s ON s.id = e.sucursal_id
             WHERE e.id = ?1",
            params![empleado_id],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                ))
            },
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => AppError::NoEncontrado(format!(
                "Empleado con id {empleado_id} no encontrado"
            )),
            other => AppError::Sqlite(other),
        })?;

    let hoy = Local::now().format("%Y-%m-%d").to_string();
    let cobertura_activa = obtener_cobertura_activa_empleado(conn, empleado_id, &hoy)?;

    // Cargar movimientos formales
    let order_mov = if orden_asc {
        "ORDER BY m.fecha_movimiento ASC, m.id ASC"
    } else {
        "ORDER BY m.fecha_movimiento DESC, m.id DESC"
    };
    let mut mov_stmt = conn.prepare(&format!(
        "SELECT m.id, m.empleado_id, e.numero_empleado, e.nombre_completo, m.tipo_movimiento,
                m.sucursal_origen_id, so.nombre, m.sucursal_destino_id, sd.nombre,
                m.puesto_anterior, m.puesto_nuevo, m.patron_anterior, m.patron_nuevo,
                m.fecha_movimiento, m.motivo, m.observaciones, m.usuario_responsable, m.created_at
         FROM movimientos_personal m
         JOIN empleados e ON e.id = m.empleado_id
         LEFT JOIN sucursales so ON so.id = m.sucursal_origen_id
         LEFT JOIN sucursales sd ON sd.id = m.sucursal_destino_id
         WHERE m.empleado_id = ?1
         {order_mov}"
    ))?;
    let movimientos = mov_stmt
        .query_map(params![empleado_id], |r| {
            Ok(MovimientoPersonalItem {
                id: r.get(0)?,
                empleado_id: r.get(1)?,
                numero_empleado: r.get(2)?,
                nombre_completo: r.get(3)?,
                tipo_movimiento: r.get(4)?,
                sucursal_origen_id: r.get(5)?,
                sucursal_origen_nombre: r.get(6)?,
                sucursal_destino_id: r.get(7)?,
                sucursal_destino_nombre: r.get(8)?,
                puesto_anterior: r.get(9)?,
                puesto_nuevo: r.get(10)?,
                patron_anterior: r.get(11)?,
                patron_nuevo: r.get(12)?,
                fecha_movimiento: r.get(13)?,
                motivo: r.get(14)?,
                observaciones: r.get(15)?,
                usuario_responsable: r.get(16)?,
                created_at: r.get(17)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    // Cargar documentos por acontecimiento del empleado
    let mut docs_map: HashMap<i64, Vec<DocumentoAdjunto>> = HashMap::new();
    {
        let mut d_stmt = conn.prepare(
            "SELECT d.id, d.acontecimiento_id, d.nombre_archivo, d.mime_type,
                    d.tamano_bytes, d.subido_por, d.created_at
             FROM acontecimiento_documentos d
             JOIN empleado_acontecimientos a ON a.id = d.acontecimiento_id
             WHERE a.empleado_id = ?1
             ORDER BY d.id ASC",
        )?;
        let d_rows = d_stmt.query_map(params![empleado_id], |r| {
            Ok(DocumentoAdjunto {
                id: r.get(0)?,
                acontecimiento_id: r.get(1)?,
                nombre_archivo: r.get(2)?,
                mime_type: r.get(3)?,
                tamano_bytes: r.get(4)?,
                subido_por: r.get(5)?,
                created_at: r.get(6)?,
            })
        })?;
        for r in d_rows {
            let doc = r?;
            docs_map.entry(doc.acontecimiento_id).or_default().push(doc);
        }
    }

    let order_ev = if orden_asc {
        "ORDER BY fecha_acontecimiento ASC, id ASC"
    } else {
        "ORDER BY fecha_acontecimiento DESC, id DESC"
    };
    let mut ev_stmt = conn.prepare(&format!(
        "SELECT id, empleado_id, fecha_acontecimiento, categoria, subtipo, titulo,
                descripcion, motivo, observaciones, origen, es_sensible,
                usuario_responsable, fuente_tabla, fuente_id, created_at
         FROM empleado_acontecimientos
         WHERE empleado_id = ?1
         {order_ev}"
    ))?;
    let ev_rows = ev_stmt.query_map(params![empleado_id], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            r.get::<_, i64>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, String>(4)?,
            r.get::<_, String>(5)?,
            r.get::<_, String>(6)?,
            r.get::<_, String>(7)?,
            r.get::<_, String>(8)?,
            r.get::<_, String>(9)?,
            r.get::<_, i64>(10)? == 1,
            r.get::<_, String>(11)?,
            r.get::<_, Option<String>>(12)?,
            r.get::<_, Option<i64>>(13)?,
            r.get::<_, String>(14)?,
        ))
    })?;

    let mut acontecimientos = Vec::new();
    let mut total_automaticos = 0usize;
    let mut total_manuales = 0usize;
    let mut total_sensibles_ocultos = 0usize;

    for r in ev_rows {
        let (
            id,
            emp_id,
            fecha_acontecimiento,
            categoria,
            subtipo,
            titulo,
            descripcion,
            motivo,
            observaciones,
            origen,
            es_sensible,
            usuario_responsable,
            fuente_tabla,
            fuente_id,
            created_at,
        ) = r?;

        if origen == "AUTOMATICO" {
            total_automaticos += 1;
        } else {
            total_manuales += 1;
        }

        let ocultar = es_sensible && !puede_ver_sensibles;
        if ocultar {
            total_sensibles_ocultos += 1;
        }

        let docs = if ocultar {
            Vec::new()
        } else {
            docs_map.remove(&id).unwrap_or_default()
        };

        acontecimientos.push(AcontecimientoDetalle {
            id,
            empleado_id: emp_id,
            fecha_acontecimiento,
            categoria,
            subtipo,
            titulo: if ocultar {
                "Registro administrativo/médico protegido".to_string()
            } else {
                titulo
            },
            descripcion: if ocultar {
                "Contenido sensible restringido a usuarios con rol ADMIN o NOMINA.".to_string()
            } else {
                descripcion
            },
            motivo: if ocultar {
                "Restringido".to_string()
            } else {
                motivo
            },
            observaciones: if ocultar {
                String::new()
            } else {
                observaciones
            },
            origen,
            es_sensible,
            protegido_sensible: ocultar,
            usuario_responsable,
            fuente_tabla,
            fuente_id,
            created_at,
            documentos: docs,
        });
    }

    Ok(ExpedienteEmpleado {
        empleado_id,
        numero_empleado,
        nombre_completo,
        sucursal_nombre,
        puesto,
        patron,
        estado,
        cobertura_activa,
        movimientos,
        acontecimientos,
        total_automaticos,
        total_manuales,
        total_sensibles_ocultos,
    })
}

/// Consulta auditada del expediente (registra lectura en `audit_log` cuando la realiza un usuario).
pub fn obtener_expediente_empleado_auditado(
    conn: &mut Connection,
    empleado_id: i64,
    orden_asc: bool,
    puede_ver_sensibles: bool,
    usuario: &str,
) -> AppResult<ExpedienteEmpleado> {
    let exp = obtener_expediente_empleado(conn, empleado_id, orden_asc, puede_ver_sensibles)?;
    registrar_auditoria(
        conn,
        "empleado_acontecimientos",
        Some(empleado_id),
        "CONSULTA_EXPEDIENTE",
        if puede_ver_sensibles {
            "Consulta de expediente histórico completo"
        } else {
            "Consulta de expediente con filtro de privacidad"
        },
        None,
        None,
        usuario,
    )?;
    Ok(exp)
}

/// Agrega manualmente un acontecimiento (ej. conflicto con cliente, reporte interno, reconocimiento)
/// opcionalmente con un documento adjunto guardado en `docs_dir`.
pub fn crear_acontecimiento_manual(
    conn: &mut Connection,
    docs_dir: Option<&Path>,
    input: CrearAcontecimientoManualInput,
    usuario: &str,
) -> AppResult<AcontecimientoDetalle> {
    let categoria = validar_categoria_acontecimiento(&input.categoria)?;
    let subtipo = input.subtipo.trim().to_uppercase().replace([' ', '-'], "_");
    if subtipo.is_empty() {
        return Err(AppError::Validacion(
            "El subtipo de acontecimiento es obligatorio".into(),
        ));
    }
    let titulo = input.titulo.trim().to_string();
    if titulo.is_empty() {
        return Err(AppError::Validacion(
            "El título del acontecimiento es obligatorio".into(),
        ));
    }
    let motivo = input.motivo.trim().to_string();
    if motivo.is_empty() {
        return Err(AppError::Validacion(
            "El motivo del acontecimiento es obligatorio".into(),
        ));
    }
    let fecha = parse_fecha_iso(&input.fecha_acontecimiento, "fecha_acontecimiento")?
        .format("%Y-%m-%d")
        .to_string();
    let descripcion = input.descripcion.trim().to_string();
    let observaciones = input.observaciones.trim().to_string();
    let es_sensible = input.es_sensible || subtipo_es_sensible_por_defecto(&subtipo);

    let emp_existe: Option<i64> = conn
        .query_row(
            "SELECT id FROM empleados WHERE id = ?1",
            params![input.empleado_id],
            |r| r.get(0),
        )
        .optional()?;
    if emp_existe.is_none() {
        return Err(AppError::NoEncontrado(format!(
            "Empleado con id {} no encontrado",
            input.empleado_id
        )));
    }

    let doc_guardado = if let Some(ref doc_in) = input.documento {
        let dir = docs_dir.ok_or_else(|| {
            AppError::Integridad("Directorio de documentos de expediente no disponible".into())
        })?;
        Some(guardar_archivo_expediente(dir, input.empleado_id, doc_in)?)
    } else {
        None
    };

    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO empleado_acontecimientos (
            empleado_id, fecha_acontecimiento, categoria, subtipo, titulo,
            descripcion, motivo, observaciones, origen, es_sensible,
            usuario_responsable, fuente_tabla, fuente_id, clave_unica
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'MANUAL', ?9, ?10, NULL, NULL, NULL)",
        params![
            input.empleado_id,
            fecha,
            categoria,
            subtipo,
            titulo,
            descripcion,
            motivo,
            observaciones,
            if es_sensible { 1 } else { 0 },
            usuario,
        ],
    )?;
    let ev_id = tx.last_insert_rowid();

    let mut documentos = Vec::new();
    if let Some((nombre_arch, rel_path, tamano, mime)) = doc_guardado {
        tx.execute(
            "INSERT INTO acontecimiento_documentos (
                acontecimiento_id, nombre_archivo, ruta_relativa, mime_type, tamano_bytes, subido_por
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![ev_id, nombre_arch, rel_path, mime, tamano, usuario],
        )?;
        let doc_id = tx.last_insert_rowid();
        documentos.push(DocumentoAdjunto {
            id: doc_id,
            acontecimiento_id: ev_id,
            nombre_archivo: nombre_arch,
            mime_type: mime,
            tamano_bytes: tamano,
            subido_por: usuario.to_string(),
            created_at: Local::now().format("%Y-%m-%dT%H:%M:%fZ").to_string(),
        });
    }

    registrar_auditoria(
        &tx,
        "empleado_acontecimientos",
        Some(ev_id),
        "CREAR_ACONTECIMIENTO_MANUAL",
        &motivo,
        None,
        Some(
            &serde_json::json!({
                "empleado_id": input.empleado_id,
                "categoria": categoria,
                "subtipo": subtipo,
                "titulo": titulo,
                "es_sensible": es_sensible,
                "con_documento": !documentos.is_empty()
            })
            .to_string(),
        ),
        usuario,
    )?;
    tx.commit()?;

    let mut det = obtener_acontecimiento_por_id(conn, ev_id)?;
    if !documentos.is_empty() && det.documentos.is_empty() {
        det.documentos = documentos;
    }
    Ok(det)
}

/// Adjunta un documento adicional a un acontecimiento existente del expediente.
pub fn adjuntar_documento_acontecimiento(
    conn: &mut Connection,
    docs_dir: &Path,
    acontecimiento_id: i64,
    doc: DocumentoAdjuntoInput,
    usuario: &str,
) -> AppResult<DocumentoAdjunto> {
    let emp_id: i64 = conn
        .query_row(
            "SELECT empleado_id FROM empleado_acontecimientos WHERE id = ?1",
            params![acontecimiento_id],
            |r| r.get(0),
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => AppError::NoEncontrado(format!(
                "Acontecimiento {acontecimiento_id} no encontrado"
            )),
            other => AppError::Sqlite(other),
        })?;

    let (nombre_arch, rel_path, tamano, mime) = guardar_archivo_expediente(docs_dir, emp_id, &doc)?;

    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO acontecimiento_documentos (
            acontecimiento_id, nombre_archivo, ruta_relativa, mime_type, tamano_bytes, subido_por
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![acontecimiento_id, nombre_arch, rel_path, mime, tamano, usuario],
    )?;
    let doc_id = tx.last_insert_rowid();

    registrar_auditoria(
        &tx,
        "acontecimiento_documentos",
        Some(doc_id),
        "ADJUNTAR_DOCUMENTO",
        &format!("Adjunto '{nombre_arch}' a acontecimiento #{acontecimiento_id}"),
        None,
        Some(
            &serde_json::json!({
                "acontecimiento_id": acontecimiento_id,
                "empleado_id": emp_id,
                "nombre_archivo": nombre_arch,
                "tamano_bytes": tamano
            })
            .to_string(),
        ),
        usuario,
    )?;
    tx.commit()?;

    conn.query_row(
        "SELECT id, acontecimiento_id, nombre_archivo, mime_type, tamano_bytes, subido_por, created_at
         FROM acontecimiento_documentos WHERE id = ?1",
        params![doc_id],
        |r| {
            Ok(DocumentoAdjunto {
                id: r.get(0)?,
                acontecimiento_id: r.get(1)?,
                nombre_archivo: r.get(2)?,
                mime_type: r.get(3)?,
                tamano_bytes: r.get(4)?,
                subido_por: r.get(5)?,
                created_at: r.get(6)?,
            })
        },
    )
    .map_err(AppError::Sqlite)
}

/// Descarga de forma segura un documento adjunto verificando permisos sobre acontecimientos sensibles.
pub fn leer_documento_acontecimiento(
    conn: &mut Connection,
    docs_dir: &Path,
    documento_id: i64,
    puede_ver_sensibles: bool,
    usuario: &str,
) -> AppResult<DocumentoDescarga> {
    let (acontecimiento_id, nombre_archivo, ruta_relativa, mime_type, es_sensible): (
        i64,
        String,
        String,
        String,
        bool,
    ) = conn
        .query_row(
            "SELECT d.acontecimiento_id, d.nombre_archivo, d.ruta_relativa, d.mime_type, a.es_sensible
             FROM acontecimiento_documentos d
             JOIN empleado_acontecimientos a ON a.id = d.acontecimiento_id
             WHERE d.id = ?1",
            params![documento_id],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get::<_, i64>(4)? == 1,
                ))
            },
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => AppError::NoEncontrado(format!(
                "Documento {documento_id} no encontrado"
            )),
            other => AppError::Sqlite(other),
        })?;

    if es_sensible && !puede_ver_sensibles {
        return Err(AppError::ReglaNegocio(
            "No tienes autorización para consultar documentos de acontecimientos sensibles".into(),
        ));
    }

    fs::create_dir_all(docs_dir)?;
    let canon_base = fs::canonicalize(docs_dir)?;
    let full_path: PathBuf = docs_dir.join(&ruta_relativa);
    let canon_file = fs::canonicalize(&full_path)?;
    if !canon_file.starts_with(&canon_base) {
        return Err(AppError::Validacion(
            "Ruta de documento fuera del directorio autorizado".into(),
        ));
    }

    let bytes = fs::read(&canon_file)?;
    registrar_auditoria(
        conn,
        "acontecimiento_documentos",
        Some(documento_id),
        "CONSULTA_DOCUMENTO",
        &format!("Descarga/lectura de documento '{nombre_archivo}' (evento #{acontecimiento_id})"),
        None,
        None,
        usuario,
    )?;

    Ok(DocumentoDescarga {
        nombre_archivo,
        mime_type,
        bytes,
    })
}

/// Elimina únicamente un acontecimiento `MANUAL` con motivo obligatorio y registro en `audit_log`.
pub fn eliminar_acontecimiento_manual(
    conn: &mut Connection,
    acontecimiento_id: i64,
    motivo: &str,
    usuario: &str,
) -> AppResult<()> {
    let mot = motivo.trim();
    if mot.is_empty() {
        return Err(AppError::Validacion(
            "El motivo para eliminar el acontecimiento es obligatorio".into(),
        ));
    }
    let actual = obtener_acontecimiento_por_id(conn, acontecimiento_id)?;
    if actual.origen != "MANUAL" {
        return Err(AppError::ReglaNegocio(
            "No se pueden eliminar acontecimientos generados automáticamente por el sistema".into(),
        ));
    }

    let tx = conn.transaction()?;
    tx.execute(
        "DELETE FROM empleado_acontecimientos WHERE id = ?1",
        params![acontecimiento_id],
    )?;
    registrar_auditoria(
        &tx,
        "empleado_acontecimientos",
        Some(acontecimiento_id),
        "ELIMINAR_ACONTECIMIENTO_MANUAL",
        mot,
        Some(&serde_json::to_string(&actual).unwrap_or_default()),
        None,
        usuario,
    )?;
    tx.commit()?;
    Ok(())
}

fn obtener_acontecimiento_por_id(conn: &Connection, id: i64) -> AppResult<AcontecimientoDetalle> {
    let mut d_stmt = conn.prepare(
        "SELECT id, acontecimiento_id, nombre_archivo, mime_type, tamano_bytes, subido_por, created_at
         FROM acontecimiento_documentos WHERE acontecimiento_id = ?1 ORDER BY id ASC",
    )?;
    let documentos = d_stmt
        .query_map(params![id], |r| {
            Ok(DocumentoAdjunto {
                id: r.get(0)?,
                acontecimiento_id: r.get(1)?,
                nombre_archivo: r.get(2)?,
                mime_type: r.get(3)?,
                tamano_bytes: r.get(4)?,
                subido_por: r.get(5)?,
                created_at: r.get(6)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    conn.query_row(
        "SELECT id, empleado_id, fecha_acontecimiento, categoria, subtipo, titulo,
                descripcion, motivo, observaciones, origen, es_sensible,
                usuario_responsable, fuente_tabla, fuente_id, created_at
         FROM empleado_acontecimientos
         WHERE id = ?1",
        params![id],
        |r| {
            Ok(AcontecimientoDetalle {
                id: r.get(0)?,
                empleado_id: r.get(1)?,
                fecha_acontecimiento: r.get(2)?,
                categoria: r.get(3)?,
                subtipo: r.get(4)?,
                titulo: r.get(5)?,
                descripcion: r.get(6)?,
                motivo: r.get(7)?,
                observaciones: r.get(8)?,
                origen: r.get(9)?,
                es_sensible: r.get::<_, i64>(10)? == 1,
                protegido_sensible: false,
                usuario_responsable: r.get(11)?,
                fuente_tabla: r.get(12)?,
                fuente_id: r.get(13)?,
                created_at: r.get(14)?,
                documentos,
            })
        },
    )
    .map_err(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => {
            AppError::NoEncontrado(format!("Acontecimiento {id} no encontrado"))
        }
        other => AppError::Sqlite(other),
    })
}
