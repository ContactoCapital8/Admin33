use std::collections::HashSet;
use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};

use calamine::{open_workbook_auto_from_rs, Data, Reader};
use chrono::{Datelike, Local, NaiveDate};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::domain::audit::registrar_auditoria;
use crate::domain::parse_fecha_iso;
use crate::error::{AppError, AppResult};

const MAX_BYTES_ADJUNTO: usize = 12 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RespuestaEncuesta {
    pub pregunta: String,
    pub respuesta: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SolicitudArchivo {
    pub id: i64,
    pub solicitud_id: i64,
    pub nombre_archivo: String,
    pub mime_type: String,
    pub tamano_bytes: i64,
    pub tipo_documento: String,
    pub subido_por: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SolicitudResumen {
    pub id: i64,
    pub fecha_recepcion: String,
    pub marca_temporal_raw: Option<String>,
    pub nombre_completo: String,
    pub telefono: String,
    pub correo: String,
    pub puesto_aplica: String,
    pub sucursal_interes_id: Option<i64>,
    pub sucursal_interes_nombre: Option<String>,
    pub fuente: String,
    pub estatus: String,
    pub notas_reclutador: String,
    pub tiene_encuesta: bool,
    pub total_respuestas_encuesta: usize,
    pub total_archivos: usize,
    pub empleado_contratado_id: Option<i64>,
    pub empleado_contratado_numero: Option<String>,
    pub usuario_responsable: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SolicitudDetalle {
    pub solicitud: SolicitudResumen,
    pub encuesta: Vec<RespuestaEncuesta>,
    pub encuesta_vinculada_at: Option<String>,
    pub archivos: Vec<SolicitudArchivo>,
}

#[derive(Debug, Clone, Serialize)]
pub struct TableroSolicitudesResumen {
    pub total: usize,
    pub nuevos: usize,
    pub en_preseleccion: usize,
    pub entrevista: usize,
    pub aprobados: usize,
    pub descartados: usize,
    pub puestos_disponibles: Vec<String>,
    pub solicitudes: Vec<SolicitudResumen>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ArchivoSolicitudInput {
    pub nombre_archivo: String,
    pub bytes: Vec<u8>,
    #[serde(default)]
    pub mime_type: Option<String>,
    #[serde(default = "default_tipo_doc")]
    pub tipo_documento: String,
}

fn default_tipo_doc() -> String {
    "SOLICITUD".into()
}

#[derive(Debug, Clone, Deserialize)]
pub struct GuardarSolicitudInput {
    pub id: Option<i64>,
    pub fecha_recepcion: String,
    pub nombre_completo: String,
    #[serde(default)]
    pub telefono: String,
    #[serde(default)]
    pub correo: String,
    pub puesto_aplica: String,
    #[serde(default)]
    pub sucursal_interes_id: Option<i64>,
    pub fuente: String,
    #[serde(default = "default_estatus_nuevo")]
    pub estatus: String,
    #[serde(default)]
    pub notas_reclutador: String,
    #[serde(default)]
    pub archivo_inicial: Option<ArchivoSolicitudInput>,
}

fn default_estatus_nuevo() -> String {
    "NUEVO".into()
}

#[derive(Debug, Clone, Serialize)]
pub struct ArchivoSolicitudDescarga {
    pub nombre_archivo: String,
    pub mime_type: String,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FilaGoogleFormsPreview {
    pub fila_numero: usize,
    pub fecha_recepcion: String,
    pub marca_temporal_raw: String,
    pub nombre_completo: String,
    pub telefono: String,
    pub correo: String,
    pub puesto_aplica: String,
    pub sucursal_texto: String,
    pub sucursal_sugerida_id: Option<i64>,
    /// NUEVO | COINCIDE_MANUAL | DUPLICADO | INVALIDO
    pub estado_deteccion: String,
    /// CREAR_NUEVO | VINCULAR_ENCUESTA | OMITIR
    pub accion_sugerida: String,
    pub solicitud_coincidente_id: Option<i64>,
    pub solicitud_coincidente_nombre: Option<String>,
    pub motivo_deteccion: String,
    pub encuesta: Vec<RespuestaEncuesta>,
}

#[derive(Debug, Clone, Serialize)]
pub struct GoogleFormsImportPreview {
    pub nombre_archivo: String,
    pub total_filas: usize,
    pub nuevas_count: usize,
    pub coincidencias_manuales_count: usize,
    pub duplicadas_count: usize,
    pub invalidas_count: usize,
    pub columnas_detectadas: Vec<String>,
    pub filas: Vec<FilaGoogleFormsPreview>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct FilaConfirmarGoogleForms {
    pub fecha_recepcion: String,
    pub marca_temporal_raw: String,
    pub nombre_completo: String,
    #[serde(default)]
    pub telefono: String,
    #[serde(default)]
    pub correo: String,
    pub puesto_aplica: String,
    #[serde(default)]
    pub sucursal_interes_id: Option<i64>,
    /// CREAR_NUEVO | VINCULAR_ENCUESTA | OMITIR
    pub accion: String,
    #[serde(default)]
    pub solicitud_destino_id: Option<i64>,
    #[serde(default)]
    pub encuesta: Vec<RespuestaEncuesta>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ResultadoImportGoogleForms {
    pub creadas: usize,
    pub vinculadas: usize,
    pub omitidas: usize,
}

fn validar_fuente(raw: &str) -> AppResult<&'static str> {
    match raw.trim().to_uppercase().as_str() {
        "SOLICITUD_FISICA" | "FISICA" => Ok("SOLICITUD_FISICA"),
        "WHATSAPP" => Ok("WHATSAPP"),
        "GOOGLE_FORMS" => Ok("GOOGLE_FORMS"),
        "OTRO" => Ok("OTRO"),
        _ => Err(AppError::Validacion(
            "Fuente inválida (usa SOLICITUD_FISICA, WHATSAPP, GOOGLE_FORMS u OTRO)".into(),
        )),
    }
}

fn validar_estatus(raw: &str) -> AppResult<&'static str> {
    match raw.trim().to_uppercase().as_str() {
        "NUEVO" => Ok("NUEVO"),
        "EN_PRESELECCION" => Ok("EN_PRESELECCION"),
        "ENTREVISTA" => Ok("ENTREVISTA"),
        "APROBADO" => Ok("APROBADO"),
        "DESCARTADO" => Ok("DESCARTADO"),
        _ => Err(AppError::Validacion(
            "Estatus inválido (usa NUEVO, EN_PRESELECCION, ENTREVISTA, APROBADO o DESCARTADO)"
                .into(),
        )),
    }
}

fn validar_tipo_documento(raw: &str) -> AppResult<&'static str> {
    match raw.trim().to_uppercase().as_str() {
        "SOLICITUD" => Ok("SOLICITUD"),
        "CV" => Ok("CV"),
        "IDENTIFICACION" => Ok("IDENTIFICACION"),
        "OTRO" => Ok("OTRO"),
        _ => Err(AppError::Validacion(
            "Tipo de documento inválido (usa SOLICITUD, CV, IDENTIFICACION u OTRO)".into(),
        )),
    }
}

pub fn normalizar_telefono(raw: &str) -> String {
    let digits: String = raw.chars().filter(|c| c.is_ascii_digit()).collect();
    if digits.len() > 10 {
        digits[digits.len() - 10..].to_string()
    } else {
        digits
    }
}

fn normalizar_texto_comparacion(raw: &str) -> String {
    raw.trim()
        .to_uppercase()
        .replace('Á', "A")
        .replace('É', "E")
        .replace('Í', "I")
        .replace('Ó', "O")
        .replace('Ú', "U")
        .replace('Ü', "U")
        .replace('Ñ', "N")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn sanitizar_nombre_archivo(raw: &str) -> String {
    let base = Path::new(raw.trim())
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("archivo");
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
        "adjunto.bin".to_string()
    } else {
        clean
    }
}

const SELECT_SOLICITUD: &str = "
    SELECT se.id, se.fecha_recepcion, se.marca_temporal_raw, se.nombre_completo,
           se.telefono, se.correo, se.puesto_aplica, se.sucursal_interes_id,
           su.nombre, se.fuente, se.estatus, se.notas_reclutador,
           se.encuesta_json,
           (SELECT COUNT(*) FROM solicitud_archivos sa WHERE sa.solicitud_id = se.id) AS total_archivos,
           se.empleado_contratado_id, emp.numero_empleado,
           se.usuario_responsable, se.created_at, se.updated_at
    FROM solicitudes_empleo se
    LEFT JOIN sucursales su ON su.id = se.sucursal_interes_id
    LEFT JOIN empleados emp ON emp.id = se.empleado_contratado_id
";

fn map_solicitud_resumen(r: &rusqlite::Row<'_>) -> rusqlite::Result<SolicitudResumen> {
    let encuesta_raw: Option<String> = r.get(12)?;
    let (tiene_encuesta, total_respuestas) = match encuesta_raw.as_deref() {
        Some(raw) if !raw.trim().is_empty() => {
            let parsed = serde_json::from_str::<Vec<RespuestaEncuesta>>(raw).unwrap_or_default();
            (true, parsed.len())
        }
        _ => (false, 0),
    };
    Ok(SolicitudResumen {
        id: r.get(0)?,
        fecha_recepcion: r.get(1)?,
        marca_temporal_raw: r.get(2)?,
        nombre_completo: r.get(3)?,
        telefono: r.get(4)?,
        correo: r.get(5)?,
        puesto_aplica: r.get(6)?,
        sucursal_interes_id: r.get(7)?,
        sucursal_interes_nombre: r.get(8)?,
        fuente: r.get(9)?,
        estatus: r.get(10)?,
        notas_reclutador: r.get(11)?,
        tiene_encuesta,
        total_respuestas_encuesta: total_respuestas,
        total_archivos: r.get::<_, i64>(13)? as usize,
        empleado_contratado_id: r.get(14)?,
        empleado_contratado_numero: r.get(15)?,
        usuario_responsable: r.get(16)?,
        created_at: r.get(17)?,
        updated_at: r.get(18)?,
    })
}

/// Lista todas las solicitudes de empleo con filtros opcionales y contadores por estatus.
pub fn listar_solicitudes_empleo(
    conn: &Connection,
    estatus: Option<&str>,
    puesto: Option<&str>,
    busqueda: Option<&str>,
) -> AppResult<TableroSolicitudesResumen> {
    let mut sql_all = String::from(SELECT_SOLICITUD);
    sql_all.push_str(" ORDER BY se.fecha_recepcion DESC, se.id DESC");
    let mut stmt = conn.prepare(&sql_all)?;
    let todas = stmt
        .query_map([], map_solicitud_resumen)?
        .collect::<Result<Vec<_>, _>>()?;

    let mut nuevos = 0usize;
    let mut en_preseleccion = 0usize;
    let mut entrevista = 0usize;
    let mut aprobados = 0usize;
    let mut descartados = 0usize;
    let mut puestos_set = std::collections::BTreeSet::new();

    for s in &todas {
        if !s.puesto_aplica.trim().is_empty() {
            puestos_set.insert(s.puesto_aplica.trim().to_string());
        }
        match s.estatus.as_str() {
            "NUEVO" => nuevos += 1,
            "EN_PRESELECCION" => en_preseleccion += 1,
            "ENTREVISTA" => entrevista += 1,
            "APROBADO" => aprobados += 1,
            "DESCARTADO" => descartados += 1,
            _ => {}
        }
    }

    let est_filtro = estatus
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("TODOS"))
        .map(|s| s.to_uppercase());
    let puesto_filtro = puesto
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("TODOS"))
        .map(normalizar_texto_comparacion);
    let q_filtro = busqueda
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(normalizar_texto_comparacion);

    let filtradas: Vec<SolicitudResumen> = todas
        .iter()
        .filter(|s| {
            if let Some(ref ef) = est_filtro {
                if &s.estatus != ef {
                    return false;
                }
            }
            if let Some(ref pf) = puesto_filtro {
                if &normalizar_texto_comparacion(&s.puesto_aplica) != pf {
                    return false;
                }
            }
            if let Some(ref qf) = q_filtro {
                let hay = normalizar_texto_comparacion(&format!(
                    "{} {} {} {} {} {}",
                    s.nombre_completo,
                    s.telefono,
                    s.correo,
                    s.puesto_aplica,
                    s.sucursal_interes_nombre.as_deref().unwrap_or(""),
                    s.notas_reclutador
                ));
                if !hay.contains(qf) {
                    return false;
                }
            }
            true
        })
        .cloned()
        .collect();

    Ok(TableroSolicitudesResumen {
        total: todas.len(),
        nuevos,
        en_preseleccion,
        entrevista,
        aprobados,
        descartados,
        puestos_disponibles: puestos_set.into_iter().collect(),
        solicitudes: filtradas,
    })
}

/// Obtiene el expediente completo de una solicitud: datos básicos, encuesta de preselección y adjuntos.
pub fn obtener_solicitud_detalle(conn: &Connection, id: i64) -> AppResult<SolicitudDetalle> {
    let mut sql = String::from(SELECT_SOLICITUD);
    sql.push_str(" WHERE se.id = ?1");
    let solicitud = conn
        .query_row(&sql, params![id], map_solicitud_resumen)
        .optional()?
        .ok_or_else(|| AppError::NoEncontrado(format!("Solicitud {id} no encontrada")))?;

    let (encuesta_raw, encuesta_vinculada_at): (Option<String>, Option<String>) = conn.query_row(
        "SELECT encuesta_json, encuesta_vinculada_at FROM solicitudes_empleo WHERE id = ?1",
        params![id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let encuesta = match encuesta_raw.as_deref() {
        Some(raw) if !raw.trim().is_empty() => {
            serde_json::from_str::<Vec<RespuestaEncuesta>>(raw).unwrap_or_default()
        }
        _ => Vec::new(),
    };

    let mut arch_stmt = conn.prepare(
        "SELECT id, solicitud_id, nombre_archivo, mime_type, tamano_bytes,
                tipo_documento, subido_por, created_at
         FROM solicitud_archivos
         WHERE solicitud_id = ?1
         ORDER BY created_at DESC, id DESC",
    )?;
    let archivos = arch_stmt
        .query_map(params![id], |r| {
            Ok(SolicitudArchivo {
                id: r.get(0)?,
                solicitud_id: r.get(1)?,
                nombre_archivo: r.get(2)?,
                mime_type: r.get(3)?,
                tamano_bytes: r.get(4)?,
                tipo_documento: r.get(5)?,
                subido_por: r.get(6)?,
                created_at: r.get(7)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(SolicitudDetalle {
        solicitud,
        encuesta,
        encuesta_vinculada_at,
        archivos,
    })
}

fn guardar_archivo_en_disco(
    docs_dir: &Path,
    solicitud_id: i64,
    archivo: &ArchivoSolicitudInput,
) -> AppResult<(String, String, i64)> {
    if archivo.bytes.is_empty() {
        return Err(AppError::Validacion(
            "El archivo adjunto está vacío".into(),
        ));
    }
    if archivo.bytes.len() > MAX_BYTES_ADJUNTO {
        return Err(AppError::Validacion(
            "El archivo adjunto excede el límite permitido de 12 MB".into(),
        ));
    }
    let clean_name = sanitizar_nombre_archivo(&archivo.nombre_archivo);
    let stamp = Local::now().format("%Y%m%d%H%M%S%3f");
    let subdir = format!("sol_{solicitud_id}");
    let rel_path = format!("{subdir}/{stamp}_{clean_name}");
    let full_dir = docs_dir.join(&subdir);
    fs::create_dir_all(&full_dir)?;
    let full_file = docs_dir.join(&rel_path);
    fs::write(&full_file, &archivo.bytes)?;
    Ok((clean_name, rel_path, archivo.bytes.len() as i64))
}

/// Crea o actualiza una solicitud de empleo manual (física, WhatsApp u otro), opcionalmente con adjunto inicial.
pub fn guardar_solicitud_empleo(
    conn: &mut Connection,
    docs_dir: Option<&Path>,
    input: GuardarSolicitudInput,
    usuario: &str,
) -> AppResult<SolicitudDetalle> {
    let nombre = input.nombre_completo.trim().to_string();
    if nombre.is_empty() {
        return Err(AppError::Validacion(
            "El nombre completo del candidato es obligatorio".into(),
        ));
    }
    let puesto = input.puesto_aplica.trim().to_string();
    if puesto.is_empty() {
        return Err(AppError::Validacion(
            "El puesto al que aplica es obligatorio".into(),
        ));
    }
    let fecha_rec = parse_fecha_iso(&input.fecha_recepcion, "fecha_recepcion")?
        .format("%Y-%m-%d")
        .to_string();
    let fuente = validar_fuente(&input.fuente)?;
    let estatus = validar_estatus(&input.estatus)?;
    let tel = input.telefono.trim().to_string();
    let tel_norm = normalizar_telefono(&tel);
    let correo = input.correo.trim().to_string();
    let notas = input.notas_reclutador.trim().to_string();

    if let Some(ref arch) = input.archivo_inicial {
        let _ = validar_tipo_documento(&arch.tipo_documento)?;
        if docs_dir.is_none() {
            return Err(AppError::Integridad(
                "No se especificó directorio para guardar el archivo adjunto".into(),
            ));
        }
    }

    let tx = conn.transaction()?;

    if let Some(sid) = input.sucursal_interes_id {
        let ok: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM sucursales WHERE id = ?1)",
            params![sid],
            |r| r.get(0),
        )?;
        if !ok {
            return Err(AppError::NoEncontrado(format!(
                "Sucursal {sid} no encontrada"
            )));
        }
    }

    let sol_id = if let Some(id) = input.id {
        let updated = tx.execute(
            "UPDATE solicitudes_empleo
             SET fecha_recepcion = ?1,
                 nombre_completo = ?2,
                 telefono = ?3,
                 telefono_normalizado = ?4,
                 correo = ?5,
                 puesto_aplica = ?6,
                 sucursal_interes_id = ?7,
                 fuente = ?8,
                 estatus = ?9,
                 notas_reclutador = ?10,
                 updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             WHERE id = ?11",
            params![
                fecha_rec,
                nombre,
                tel,
                tel_norm,
                correo,
                puesto,
                input.sucursal_interes_id,
                fuente,
                estatus,
                notas,
                id,
            ],
        )?;
        if updated == 0 {
            return Err(AppError::NoEncontrado(format!(
                "Solicitud {id} no encontrada"
            )));
        }
        registrar_auditoria(
            &tx,
            "solicitudes_empleo",
            Some(id),
            "ACTUALIZAR_SOLICITUD",
            &nombre,
            None,
            Some(&serde_json::json!({ "estatus": estatus, "puesto": puesto }).to_string()),
            usuario,
        )?;
        id
    } else {
        tx.execute(
            "INSERT INTO solicitudes_empleo (
                fecha_recepcion, nombre_completo, telefono, telefono_normalizado,
                correo, puesto_aplica, sucursal_interes_id, fuente, estatus,
                notas_reclutador, usuario_responsable
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            params![
                fecha_rec,
                nombre,
                tel,
                tel_norm,
                correo,
                puesto,
                input.sucursal_interes_id,
                fuente,
                estatus,
                notas,
                usuario,
            ],
        )?;
        let new_id = tx.last_insert_rowid();
        registrar_auditoria(
            &tx,
            "solicitudes_empleo",
            Some(new_id),
            "CREAR_SOLICITUD",
            &nombre,
            None,
            Some(&serde_json::json!({ "fuente": fuente, "puesto": puesto }).to_string()),
            usuario,
        )?;
        new_id
    };

    if let (Some(arch), Some(dir)) = (input.archivo_inicial, docs_dir) {
        let tipo_doc = validar_tipo_documento(&arch.tipo_documento)?;
        let (clean_name, rel_path, tamano) = guardar_archivo_en_disco(dir, sol_id, &arch)?;
        let mime = arch
            .mime_type
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("application/octet-stream");
        tx.execute(
            "INSERT INTO solicitud_archivos (
                solicitud_id, nombre_archivo, ruta_relativa, mime_type, tamano_bytes, tipo_documento, subido_por
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![sol_id, clean_name, rel_path, mime, tamano, tipo_doc, usuario],
        )?;
        tx.execute(
            "UPDATE solicitudes_empleo
             SET archivo_solicitud_ruta = COALESCE(archivo_solicitud_ruta, ?1)
             WHERE id = ?2",
            params![rel_path, sol_id],
        )?;
    }

    tx.commit()?;
    obtener_solicitud_detalle(conn, sol_id)
}

/// Cambia el estatus del proceso de selección y actualiza notas si se proporcionan.
pub fn cambiar_estatus_solicitud(
    conn: &mut Connection,
    id: i64,
    estatus: &str,
    notas_reclutador: Option<&str>,
    usuario: &str,
) -> AppResult<SolicitudDetalle> {
    let est = validar_estatus(estatus)?;
    let actual = obtener_solicitud_detalle(conn, id)?;
    let tx = conn.transaction()?;

    if let Some(n) = notas_reclutador {
        tx.execute(
            "UPDATE solicitudes_empleo
             SET estatus = ?1, notas_reclutador = ?2,
                 updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             WHERE id = ?3",
            params![est, n.trim(), id],
        )?;
    } else {
        tx.execute(
            "UPDATE solicitudes_empleo
             SET estatus = ?1,
                 updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             WHERE id = ?2",
            params![est, id],
        )?;
    }

    registrar_auditoria(
        &tx,
        "solicitudes_empleo",
        Some(id),
        "CAMBIAR_ESTATUS_SOLICITUD",
        &actual.solicitud.nombre_completo,
        Some(&actual.solicitud.estatus),
        Some(est),
        usuario,
    )?;
    tx.commit()?;
    obtener_solicitud_detalle(conn, id)
}

/// Adjunta un archivo PDF/imagen/CV a una solicitud existente.
pub fn adjuntar_archivo_solicitud(
    conn: &mut Connection,
    docs_dir: &Path,
    solicitud_id: i64,
    archivo: ArchivoSolicitudInput,
    usuario: &str,
) -> AppResult<SolicitudArchivo> {
    let exists: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM solicitudes_empleo WHERE id = ?1)",
        params![solicitud_id],
        |r| r.get(0),
    )?;
    if !exists {
        return Err(AppError::NoEncontrado(format!(
            "Solicitud {solicitud_id} no encontrada"
        )));
    }
    let tipo_doc = validar_tipo_documento(&archivo.tipo_documento)?;
    let (clean_name, rel_path, tamano) = guardar_archivo_en_disco(docs_dir, solicitud_id, &archivo)?;
    let mime = archivo
        .mime_type
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("application/octet-stream")
        .to_string();

    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO solicitud_archivos (
            solicitud_id, nombre_archivo, ruta_relativa, mime_type, tamano_bytes, tipo_documento, subido_por
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![solicitud_id, clean_name, rel_path, mime, tamano, tipo_doc, usuario],
    )?;
    let arch_id = tx.last_insert_rowid();
    tx.execute(
        "UPDATE solicitudes_empleo
         SET archivo_solicitud_ruta = COALESCE(archivo_solicitud_ruta, ?1),
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?2",
        params![rel_path, solicitud_id],
    )?;
    registrar_auditoria(
        &tx,
        "solicitud_archivos",
        Some(arch_id),
        "ADJUNTAR_ARCHIVO_SOLICITUD",
        &clean_name,
        None,
        Some(&format!("solicitud_id={solicitud_id}")),
        usuario,
    )?;
    tx.commit()?;

    conn.query_row(
        "SELECT id, solicitud_id, nombre_archivo, mime_type, tamano_bytes,
                tipo_documento, subido_por, created_at
         FROM solicitud_archivos WHERE id = ?1",
        params![arch_id],
        |r| {
            Ok(SolicitudArchivo {
                id: r.get(0)?,
                solicitud_id: r.get(1)?,
                nombre_archivo: r.get(2)?,
                mime_type: r.get(3)?,
                tamano_bytes: r.get(4)?,
                tipo_documento: r.get(5)?,
                subido_por: r.get(6)?,
                created_at: r.get(7)?,
            })
        },
    )
    .map_err(AppError::Sqlite)
}

/// Lee un archivo adjunto de solicitud validando que pertenezca al directorio sandbox.
pub fn leer_archivo_solicitud(
    conn: &Connection,
    docs_dir: &Path,
    archivo_id: i64,
) -> AppResult<ArchivoSolicitudDescarga> {
    let (nombre_archivo, ruta_relativa, mime_type): (String, String, String) = conn
        .query_row(
            "SELECT nombre_archivo, ruta_relativa, mime_type
             FROM solicitud_archivos WHERE id = ?1",
            params![archivo_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => {
                AppError::NoEncontrado(format!("Archivo {archivo_id} no encontrado"))
            }
            other => AppError::Sqlite(other),
        })?;

    fs::create_dir_all(docs_dir)?;
    let canon_base = fs::canonicalize(docs_dir)?;
    let full_path: PathBuf = docs_dir.join(&ruta_relativa);
    let canon_file = fs::canonicalize(&full_path)?;
    if !canon_file.starts_with(&canon_base) {
        return Err(AppError::Validacion(
            "Ruta de archivo fuera del directorio autorizado".into(),
        ));
    }
    let bytes = fs::read(canon_file)?;
    Ok(ArchivoSolicitudDescarga {
        nombre_archivo,
        mime_type,
        bytes,
    })
}

/// Elimina un archivo adjunto de una solicitud.
pub fn eliminar_archivo_solicitud(
    conn: &mut Connection,
    docs_dir: &Path,
    archivo_id: i64,
    usuario: &str,
) -> AppResult<()> {
    let (solicitud_id, nombre_archivo, ruta_relativa): (i64, String, String) = conn
        .query_row(
            "SELECT solicitud_id, nombre_archivo, ruta_relativa
             FROM solicitud_archivos WHERE id = ?1",
            params![archivo_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => {
                AppError::NoEncontrado(format!("Archivo {archivo_id} no encontrado"))
            }
            other => AppError::Sqlite(other),
        })?;

    if let Ok(canon_base) = fs::canonicalize(docs_dir) {
        if let Ok(canon_file) = fs::canonicalize(docs_dir.join(&ruta_relativa)) {
            if canon_file.starts_with(&canon_base) {
                let _ = fs::remove_file(canon_file);
            }
        }
    }

    let tx = conn.transaction()?;
    tx.execute("DELETE FROM solicitud_archivos WHERE id = ?1", params![archivo_id])?;
    tx.execute(
        "UPDATE solicitudes_empleo
         SET archivo_solicitud_ruta = (
             SELECT ruta_relativa FROM solicitud_archivos
             WHERE solicitud_id = ?1 ORDER BY id DESC LIMIT 1
         )
         WHERE id = ?1 AND archivo_solicitud_ruta = ?2",
        params![solicitud_id, ruta_relativa],
    )?;
    registrar_auditoria(
        &tx,
        "solicitud_archivos",
        Some(archivo_id),
        "ELIMINAR_ARCHIVO_SOLICITUD",
        &nombre_archivo,
        Some(&ruta_relativa),
        None,
        usuario,
    )?;
    tx.commit()?;
    Ok(())
}

/// Vincula una solicitud con el empleado recién creado al contratarlo.
pub fn vincular_empleado_a_solicitud(
    conn: &mut Connection,
    solicitud_id: i64,
    empleado_id: i64,
    usuario: &str,
) -> AppResult<SolicitudDetalle> {
    let actual = obtener_solicitud_detalle(conn, solicitud_id)?;
    let (emp_num, emp_nom): (String, String) = conn
        .query_row(
            "SELECT numero_empleado, nombre_completo FROM empleados WHERE id = ?1",
            params![empleado_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => {
                AppError::NoEncontrado(format!("Empleado {empleado_id} no encontrado"))
            }
            other => AppError::Sqlite(other),
        })?;

    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE solicitudes_empleo
         SET empleado_contratado_id = ?1,
             estatus = 'APROBADO',
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?2",
        params![empleado_id, solicitud_id],
    )?;
    registrar_auditoria(
        &tx,
        "solicitudes_empleo",
        Some(solicitud_id),
        "CONTRATAR_CANDIDATO",
        &actual.solicitud.nombre_completo,
        Some(&actual.solicitud.estatus),
        Some(&format!("empleado={emp_num} ({emp_nom})")),
        usuario,
    )?;
    tx.commit()?;
    obtener_solicitud_detalle(conn, solicitud_id)
}

// ============================================================================
// Importador Offline de Google Forms (CSV / XLSX)
// ============================================================================

fn celda_formulario_a_texto(cell: &Data) -> String {
    match cell {
        Data::Empty => String::new(),
        Data::String(s) => s.trim().to_string(),
        Data::Int(i) => i.to_string(),
        Data::Float(f) => {
            if f.fract().abs() < 1e-6 {
                format!("{f:.0}")
            } else {
                f.to_string()
            }
        }
        Data::Bool(b) => {
            if *b {
                "Sí".into()
            } else {
                "No".into()
            }
        }
        Data::DateTime(dt) => dt.to_string(),
        Data::DateTimeIso(s) | Data::DurationIso(s) => s.trim().to_string(),
        Data::Error(e) => format!("{e:?}"),
    }
}

/// Parser CSV RFC-4180 compatible con BOM UTF-8, campos entrecomillados, saltos de línea internos y `;` o `,`.
pub fn parsear_csv_tabla(texto_raw: &str) -> Vec<Vec<String>> {
    let texto = texto_raw.trim_start_matches('\u{feff}');
    // Detectar delimitador mirando la primera línea fuera de comillas
    let first_line = texto.lines().next().unwrap_or("");
    let comma_count = first_line.matches(',').count();
    let semi_count = first_line.matches(';').count();
    let delim = if semi_count > comma_count { ';' } else { ',' };

    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut cur_row: Vec<String> = Vec::new();
    let mut cur_field = String::new();
    let mut in_quotes = false;
    let mut chars = texto.chars().peekable();

    while let Some(ch) = chars.next() {
        if in_quotes {
            if ch == '"' {
                if chars.peek() == Some(&'"') {
                    cur_field.push('"');
                    chars.next();
                } else {
                    in_quotes = false;
                }
            } else {
                cur_field.push(ch);
            }
        } else if ch == '"' && cur_field.is_empty() {
            in_quotes = true;
        } else if ch == delim {
            cur_row.push(cur_field.trim().to_string());
            cur_field.clear();
        } else if ch == '\r' {
            if chars.peek() == Some(&'\n') {
                chars.next();
            }
            cur_row.push(cur_field.trim().to_string());
            cur_field.clear();
            if cur_row.iter().any(|c| !c.is_empty()) {
                rows.push(cur_row);
            }
            cur_row = Vec::new();
        } else if ch == '\n' {
            cur_row.push(cur_field.trim().to_string());
            cur_field.clear();
            if cur_row.iter().any(|c| !c.is_empty()) {
                rows.push(cur_row);
            }
            cur_row = Vec::new();
        } else {
            cur_field.push(ch);
        }
    }

    if !cur_field.is_empty() || !cur_row.is_empty() {
        cur_row.push(cur_field.trim().to_string());
        if cur_row.iter().any(|c| !c.is_empty()) {
            rows.push(cur_row);
        }
    }
    rows
}

fn extraer_tabla_archivo(bytes: &[u8], nombre_archivo: &str) -> AppResult<Vec<Vec<String>>> {
    let lower = nombre_archivo.trim().to_lowercase();
    if lower.ends_with(".csv") || lower.ends_with(".tsv") || lower.ends_with(".txt") {
        let texto = std::str::from_utf8(bytes).map_err(|_| {
            AppError::Validacion(
                "El archivo CSV debe estar guardado en codificación UTF-8".into(),
            )
        })?;
        let rows = parsear_csv_tabla(texto);
        if rows.len() < 2 {
            return Err(AppError::Validacion(
                "El archivo CSV no contiene encabezados y respuestas".into(),
            ));
        }
        return Ok(rows);
    }

    let mut wb = open_workbook_auto_from_rs(Cursor::new(bytes.to_vec())).map_err(|e| {
        AppError::Validacion(format!(
            "No se pudo abrir el archivo Excel/CSV '{nombre_archivo}': {e}"
        ))
    })?;
    let sheets = wb.sheet_names().to_vec();
    let Some(first_sheet) = sheets.first() else {
        return Err(AppError::Validacion("El archivo Excel no contiene hojas".into()));
    };
    let range = wb
        .worksheet_range(first_sheet)
        .map_err(|e| AppError::Validacion(format!("Error leyendo hoja '{first_sheet}': {e}")))?;

    let mut rows: Vec<Vec<String>> = Vec::new();
    for r in range.rows() {
        let vals: Vec<String> = r.iter().map(celda_formulario_a_texto).collect();
        if vals.iter().any(|v| !v.is_empty()) {
            rows.push(vals);
        }
    }
    if rows.len() < 2 {
        return Err(AppError::Validacion(
            "La hoja de Excel no contiene encabezados y respuestas".into(),
        ));
    }
    Ok(rows)
}

#[derive(Default)]
struct ColumnasGoogleForms {
    marca_temporal: Option<usize>,
    nombre: Option<usize>,
    telefono: Option<usize>,
    correo: Option<usize>,
    puesto: Option<usize>,
    sucursal: Option<usize>,
}

fn detectar_columnas_google_forms(headers: &[String]) -> ColumnasGoogleForms {
    let mut map = ColumnasGoogleForms::default();
    for (idx, h) in headers.iter().enumerate() {
        let u = normalizar_texto_comparacion(h);
        if u.is_empty() {
            continue;
        }
        if map.marca_temporal.is_none()
            && (u.contains("MARCA TEMPORAL")
                || u.contains("TIMESTAMP")
                || u.contains("FECHA DE RESPUESTA")
                || u == "FECHA")
        {
            map.marca_temporal = Some(idx);
        } else if map.nombre.is_none()
            && (u.contains("NOMBRE COMPLETO")
                || u == "NOMBRE"
                || u.starts_with("NOMBRE ")
                || u.contains("CANDIDATO")
                || u.contains("POSTULANTE"))
        {
            map.nombre = Some(idx);
        } else if map.telefono.is_none()
            && (u.contains("TELEFONO")
                || u.contains("WHATSAPP")
                || u.contains("CELULAR")
                || u.contains("MOVIL")
                || u == "TEL")
        {
            map.telefono = Some(idx);
        } else if map.correo.is_none()
            && (u.contains("CORREO") || u.contains("EMAIL") || u.contains("E-MAIL"))
        {
            map.correo = Some(idx);
        } else if map.puesto.is_none()
            && (u.contains("PUESTO") || u.contains("VACANTE") || u.contains("CARGO"))
        {
            map.puesto = Some(idx);
        } else if map.sucursal.is_none()
            && (u.contains("SUCURSAL") || u.contains("TIENDA") || u.contains("UBICACION"))
        {
            map.sucursal = Some(idx);
        }
    }
    map
}

fn normalizar_fecha_respuesta(raw: &str, fallback_hoy: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return fallback_hoy.to_string();
    }
    let fecha_parte = trimmed.split([' ', 'T']).next().unwrap_or(trimmed).trim();
    if NaiveDate::parse_from_str(fecha_parte, "%Y-%m-%d").is_ok() {
        return fecha_parte.to_string();
    }
    let sep = if fecha_parte.contains('/') {
        '/'
    } else if fecha_parte.contains('-') {
        '-'
    } else {
        return fallback_hoy.to_string();
    };
    let parts: Vec<&str> = fecha_parte.split(sep).collect();
    if parts.len() == 3 {
        let p0: u32 = parts[0].parse().unwrap_or(0);
        let p1: u32 = parts[1].parse().unwrap_or(0);
        let p2: i32 = parts[2].parse().unwrap_or(0);
        if p0 >= 1900 {
            if let Some(d) = NaiveDate::from_ymd_opt(p0 as i32, p1, p2 as u32) {
                return d.format("%Y-%m-%d").to_string();
            }
        } else if p2 >= 1900 {
            // Prefiere DD/MM/YYYY (Google Forms en español), o MM/DD/YYYY si p1 > 12
            let (dia, mes) = if p1 > 12 { (p1, p0) } else { (p0, p1) };
            if let Some(d) = NaiveDate::from_ymd_opt(p2, mes, dia) {
                return d.format("%Y-%m-%d").to_string();
            }
            if let Some(d) = NaiveDate::from_ymd_opt(p2, dia, mes) {
                return d.format("%Y-%m-%d").to_string();
            }
        }
    }
    // Soporte serial numérico de Excel si llegara como entero
    if let Ok(days) = trimmed.parse::<f64>() {
        if days > 20_000.0 && days < 80_000.0 {
            if let Some(epoch) = NaiveDate::from_ymd_opt(1899, 12, 30) {
                let d = epoch + chrono::Duration::days(days.trunc() as i64);
                return d.format("%Y-%m-%d").to_string();
            }
        }
    }
    let _ = Local::now().year();
    fallback_hoy.to_string()
}

/// Previsualiza un archivo CSV o XLSX exportado de Google Forms, detectando columnas,
/// preguntas/respuestas completas y posibles duplicados o candidatos manuales vinculables.
pub fn previsualizar_google_forms_archivo(
    conn: &Connection,
    bytes: &[u8],
    nombre_archivo: &str,
) -> AppResult<GoogleFormsImportPreview> {
    let rows = extraer_tabla_archivo(bytes, nombre_archivo)?;
    let headers = &rows[0];
    let mapa = detectar_columnas_google_forms(headers);
    if mapa.nombre.is_none() {
        return Err(AppError::Validacion(
            "No se detectó la columna de Nombre del candidato en el archivo de Google Forms"
                .into(),
        ));
    }

    // Cargar sucursales activas para sugerir sucursal por nombre/código
    let mut suc_stmt = conn.prepare("SELECT id, codigo, nombre FROM sucursales")?;
    let sucursales_ref: Vec<(i64, String, String)> = suc_stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
        .collect::<Result<Vec<_>, _>>()?;

    // Cargar solicitudes existentes para detección de duplicados y vinculación manual
    struct ExistenteSol {
        id: i64,
        nombre_norm: String,
        nombre_orig: String,
        tel_norm: String,
        fecha_rec: String,
        marca_raw: Option<String>,
        tiene_encuesta: bool,
    }
    let mut ex_stmt = conn.prepare(
        "SELECT id, nombre_completo, telefono_normalizado, fecha_recepcion,
                marca_temporal_raw, encuesta_json
         FROM solicitudes_empleo",
    )?;
    let existentes: Vec<ExistenteSol> = ex_stmt
        .query_map([], |r| {
            let nom: String = r.get(1)?;
            let enc: Option<String> = r.get(5)?;
            Ok(ExistenteSol {
                id: r.get(0)?,
                nombre_norm: normalizar_texto_comparacion(&nom),
                nombre_orig: nom,
                tel_norm: r.get(2)?,
                fecha_rec: r.get(3)?,
                marca_raw: r.get(4)?,
                tiene_encuesta: enc.map(|s| !s.trim().is_empty()).unwrap_or(false),
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let hoy = Local::now().format("%Y-%m-%d").to_string();
    let mut seen_phones_archivo: HashSet<String> = HashSet::new();
    let mut seen_name_fecha_archivo: HashSet<(String, String)> = HashSet::new();

    let basic_indices: HashSet<usize> = [
        mapa.marca_temporal,
        mapa.nombre,
        mapa.telefono,
        mapa.correo,
        mapa.puesto,
        mapa.sucursal,
    ]
    .into_iter()
    .flatten()
    .collect();

    let mut columnas_detectadas = Vec::new();
    if let Some(i) = mapa.marca_temporal {
        columnas_detectadas.push(format!("Marca temporal ← {}", headers[i]));
    }
    if let Some(i) = mapa.nombre {
        columnas_detectadas.push(format!("Nombre ← {}", headers[i]));
    }
    if let Some(i) = mapa.telefono {
        columnas_detectadas.push(format!("Teléfono ← {}", headers[i]));
    }
    if let Some(i) = mapa.correo {
        columnas_detectadas.push(format!("Correo ← {}", headers[i]));
    }
    if let Some(i) = mapa.puesto {
        columnas_detectadas.push(format!("Puesto ← {}", headers[i]));
    }
    if let Some(i) = mapa.sucursal {
        columnas_detectadas.push(format!("Sucursal ← {}", headers[i]));
    }

    let mut nuevas_count = 0usize;
    let mut coincidencias_manuales_count = 0usize;
    let mut duplicadas_count = 0usize;
    let mut invalidas_count = 0usize;
    let mut filas = Vec::new();

    for (idx, row) in rows[1..].iter().enumerate() {
        let fila_num = idx + 2;
        let get_col = |opt: Option<usize>| -> String {
            opt.and_then(|i| row.get(i)).cloned().unwrap_or_default().trim().to_string()
        };

        let marca_raw = get_col(mapa.marca_temporal);
        let fecha_rec = normalizar_fecha_respuesta(&marca_raw, &hoy);
        let nombre = get_col(mapa.nombre);
        let telefono = get_col(mapa.telefono);
        let correo = get_col(mapa.correo);
        let puesto_raw = get_col(mapa.puesto);
        let puesto = if puesto_raw.is_empty() {
            "Por definir".to_string()
        } else {
            puesto_raw
        };
        let suc_texto = get_col(mapa.sucursal);

        // Construir encuesta con todas las demás preguntas y respuestas
        let mut encuesta = Vec::new();
        for (c_idx, h) in headers.iter().enumerate() {
            if basic_indices.contains(&c_idx) || h.trim().is_empty() {
                continue;
            }
            let resp = row.get(c_idx).cloned().unwrap_or_default().trim().to_string();
            encuesta.push(RespuestaEncuesta {
                pregunta: h.trim().to_string(),
                respuesta: resp,
            });
        }

        let suc_norm = normalizar_texto_comparacion(&suc_texto);
        let sucursal_sugerida_id = if suc_norm.is_empty() {
            None
        } else {
            sucursales_ref
                .iter()
                .find(|(_, cod, nom)| {
                    let cn = normalizar_texto_comparacion(cod);
                    let nn = normalizar_texto_comparacion(nom);
                    nn == suc_norm || cn == suc_norm || nn.contains(&suc_norm)
                })
                .map(|(id, _, _)| *id)
        };

        if nombre.is_empty() {
            invalidas_count += 1;
            filas.push(FilaGoogleFormsPreview {
                fila_numero: fila_num,
                fecha_recepcion: fecha_rec,
                marca_temporal_raw: marca_raw,
                nombre_completo: "(Sin nombre)".into(),
                telefono,
                correo,
                puesto_aplica: puesto,
                sucursal_texto: suc_texto,
                sucursal_sugerida_id,
                estado_deteccion: "INVALIDO".into(),
                accion_sugerida: "OMITIR".into(),
                solicitud_coincidente_id: None,
                solicitud_coincidente_nombre: None,
                motivo_deteccion: "Fila sin nombre de candidato".into(),
                encuesta,
            });
            continue;
        }

        let tel_norm = normalizar_telefono(&telefono);
        let nom_norm = normalizar_texto_comparacion(&nombre);

        // Detección de duplicado dentro del mismo archivo
        let dup_en_archivo = (!tel_norm.is_empty() && seen_phones_archivo.contains(&tel_norm))
            || seen_name_fecha_archivo.contains(&(nom_norm.clone(), fecha_rec.clone()));

        if dup_en_archivo {
            duplicadas_count += 1;
            filas.push(FilaGoogleFormsPreview {
                fila_numero: fila_num,
                fecha_recepcion: fecha_rec,
                marca_temporal_raw: marca_raw,
                nombre_completo: nombre,
                telefono,
                correo,
                puesto_aplica: puesto,
                sucursal_texto: suc_texto,
                sucursal_sugerida_id,
                estado_deteccion: "DUPLICADO".into(),
                accion_sugerida: "OMITIR".into(),
                solicitud_coincidente_id: None,
                solicitud_coincidente_nombre: None,
                motivo_deteccion: "Respuesta repetida dentro del mismo archivo".into(),
                encuesta,
            });
            continue;
        }

        if !tel_norm.is_empty() {
            seen_phones_archivo.insert(tel_norm.clone());
        }
        seen_name_fecha_archivo.insert((nom_norm.clone(), fecha_rec.clone()));

        // Buscar coincidencia en la base de datos local
        let match_db = existentes
            .iter()
            .find(|ex| !tel_norm.is_empty() && ex.tel_norm == tel_norm)
            .or_else(|| {
                existentes.iter().find(|ex| {
                    ex.nombre_norm == nom_norm
                        && (ex.fecha_rec == fecha_rec
                            || (!marca_raw.is_empty()
                                && ex.marca_raw.as_deref() == Some(marca_raw.as_str())))
                })
            })
            .or_else(|| {
                // Coincidencia con candidato manual sin encuesta (mismo nombre)
                existentes
                    .iter()
                    .find(|ex| ex.nombre_norm == nom_norm && !ex.tiene_encuesta)
            });

        if let Some(ex) = match_db {
            if !ex.tiene_encuesta {
                coincidencias_manuales_count += 1;
                filas.push(FilaGoogleFormsPreview {
                    fila_numero: fila_num,
                    fecha_recepcion: fecha_rec,
                    marca_temporal_raw: marca_raw,
                    nombre_completo: nombre,
                    telefono,
                    correo,
                    puesto_aplica: puesto,
                    sucursal_texto: suc_texto,
                    sucursal_sugerida_id,
                    estado_deteccion: "COINCIDE_MANUAL".into(),
                    accion_sugerida: "VINCULAR_ENCUESTA".into(),
                    solicitud_coincidente_id: Some(ex.id),
                    solicitud_coincidente_nombre: Some(ex.nombre_orig.clone()),
                    motivo_deteccion: format!(
                        "Coincide con registro manual #{} ({}). Se vinculará la encuesta.",
                        ex.id, ex.nombre_orig
                    ),
                    encuesta,
                });
            } else {
                duplicadas_count += 1;
                filas.push(FilaGoogleFormsPreview {
                    fila_numero: fila_num,
                    fecha_recepcion: fecha_rec,
                    marca_temporal_raw: marca_raw,
                    nombre_completo: nombre,
                    telefono,
                    correo,
                    puesto_aplica: puesto,
                    sucursal_texto: suc_texto,
                    sucursal_sugerida_id,
                    estado_deteccion: "DUPLICADO".into(),
                    accion_sugerida: "OMITIR".into(),
                    solicitud_coincidente_id: Some(ex.id),
                    solicitud_coincidente_nombre: Some(ex.nombre_orig.clone()),
                    motivo_deteccion: format!(
                        "Ya existe solicitud #{} ({}) con encuesta registrada.",
                        ex.id, ex.nombre_orig
                    ),
                    encuesta,
                });
            }
        } else {
            nuevas_count += 1;
            filas.push(FilaGoogleFormsPreview {
                fila_numero: fila_num,
                fecha_recepcion: fecha_rec,
                marca_temporal_raw: marca_raw,
                nombre_completo: nombre,
                telefono,
                correo,
                puesto_aplica: puesto,
                sucursal_texto: suc_texto,
                sucursal_sugerida_id,
                estado_deteccion: "NUEVO".into(),
                accion_sugerida: "CREAR_NUEVO".into(),
                solicitud_coincidente_id: None,
                solicitud_coincidente_nombre: None,
                motivo_deteccion: "Nuevo candidato de Google Forms".into(),
                encuesta,
            });
        }
    }

    Ok(GoogleFormsImportPreview {
        nombre_archivo: nombre_archivo.to_string(),
        total_filas: filas.len(),
        nuevas_count,
        coincidencias_manuales_count,
        duplicadas_count,
        invalidas_count,
        columnas_detectadas,
        filas,
    })
}

/// Confirma la importación de filas previsualizadas de Google Forms (creando nuevos candidatos
/// o vinculando la encuesta a candidatos manuales existentes).
pub fn confirmar_importacion_google_forms(
    conn: &mut Connection,
    filas: Vec<FilaConfirmarGoogleForms>,
    usuario: &str,
) -> AppResult<ResultadoImportGoogleForms> {
    let mut creadas = 0usize;
    let mut vinculadas = 0usize;
    let mut omitidas = 0usize;

    let tx = conn.transaction()?;

    for f in filas {
        let accion = f.accion.trim().to_uppercase();
        if accion == "OMITIR" {
            omitidas += 1;
            continue;
        }

        let nombre = f.nombre_completo.trim().to_string();
        if nombre.is_empty() {
            omitidas += 1;
            continue;
        }
        let fecha_rec = parse_fecha_iso(&f.fecha_recepcion, "fecha_recepcion")?
            .format("%Y-%m-%d")
            .to_string();
        let encuesta_json = serde_json::to_string(&f.encuesta)
            .map_err(|e| AppError::Validacion(format!("Error serializando encuesta: {e}")))?;

        if accion == "VINCULAR_ENCUESTA" {
            let Some(dest_id) = f.solicitud_destino_id else {
                return Err(AppError::Validacion(format!(
                    "Falta solicitud destino para vincular encuesta de '{nombre}'"
                )));
            };
            let tel = f.telefono.trim();
            let tel_norm = normalizar_telefono(tel);
            let correo = f.correo.trim();
            let updated = tx.execute(
                "UPDATE solicitudes_empleo
                 SET encuesta_json = ?1,
                     marca_temporal_raw = CASE WHEN ?2 != '' THEN ?2 ELSE marca_temporal_raw END,
                     telefono = CASE WHEN telefono = '' AND ?3 != '' THEN ?3 ELSE telefono END,
                     telefono_normalizado = CASE WHEN telefono_normalizado = '' AND ?4 != '' THEN ?4 ELSE telefono_normalizado END,
                     correo = CASE WHEN correo = '' AND ?5 != '' THEN ?5 ELSE correo END,
                     encuesta_vinculada_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                     updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                 WHERE id = ?6",
                params![
                    encuesta_json,
                    f.marca_temporal_raw.trim(),
                    tel,
                    tel_norm,
                    correo,
                    dest_id,
                ],
            )?;
            if updated == 0 {
                return Err(AppError::NoEncontrado(format!(
                    "Solicitud {dest_id} no encontrada para vincular"
                )));
            }
            vinculadas += 1;
            continue;
        }

        if accion == "CREAR_NUEVO" {
            let tel = f.telefono.trim().to_string();
            let tel_norm = normalizar_telefono(&tel);
            let correo = f.correo.trim().to_string();
            let puesto = if f.puesto_aplica.trim().is_empty() {
                "Por definir".to_string()
            } else {
                f.puesto_aplica.trim().to_string()
            };

            // Última salvaguarda anti-duplicados dentro de la misma transacción
            let ya_existe: bool = if !tel_norm.is_empty() {
                tx.query_row(
                    "SELECT EXISTS(SELECT 1 FROM solicitudes_empleo WHERE telefono_normalizado = ?1)",
                    params![tel_norm],
                    |r| r.get(0),
                )?
            } else {
                tx.query_row(
                    "SELECT EXISTS(
                        SELECT 1 FROM solicitudes_empleo
                        WHERE lower(nombre_completo) = lower(?1) AND fecha_recepcion = ?2
                    )",
                    params![nombre, fecha_rec],
                    |r| r.get(0),
                )?
            };
            if ya_existe {
                omitidas += 1;
                continue;
            }

            tx.execute(
                "INSERT INTO solicitudes_empleo (
                    fecha_recepcion, marca_temporal_raw, nombre_completo,
                    telefono, telefono_normalizado, correo, puesto_aplica,
                    sucursal_interes_id, fuente, estatus,
                    encuesta_json, encuesta_vinculada_at, usuario_responsable
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'GOOGLE_FORMS', 'NUEVO', ?9, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?10)",
                params![
                    fecha_rec,
                    f.marca_temporal_raw.trim(),
                    nombre,
                    tel,
                    tel_norm,
                    correo,
                    puesto,
                    f.sucursal_interes_id,
                    encuesta_json,
                    usuario,
                ],
            )?;
            creadas += 1;
            continue;
        }

        return Err(AppError::Validacion(format!(
            "Acción inválida '{accion}' al confirmar importación"
        )));
    }

    registrar_auditoria(
        &tx,
        "solicitudes_empleo",
        None,
        "IMPORTAR_GOOGLE_FORMS",
        &format!("Importación Google Forms: {creadas} nuevas, {vinculadas} vinculadas, {omitidas} omitidas"),
        None,
        Some(&serde_json::json!({ "creadas": creadas, "vinculadas": vinculadas, "omitidas": omitidas }).to_string()),
        usuario,
    )?;

    tx.commit()?;
    Ok(ResultadoImportGoogleForms {
        creadas,
        vinculadas,
        omitidas,
    })
}
