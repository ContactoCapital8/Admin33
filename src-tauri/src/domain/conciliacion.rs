use std::collections::{HashMap, HashSet};
use std::io::Cursor;

use calamine::{open_workbook_auto_from_rs, Data, Reader};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::domain::audit::registrar_auditoria;
use crate::domain::periodos::obtener_periodo;
use crate::error::{AppError, AppResult};
use crate::money::parse_escalado_100;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConciliacionResumen {
    pub id: i64,
    pub periodo_id: i64,
    pub nombre_archivo: String,
    pub origen: String,
    pub total_filas: usize,
    pub total_discrepancias: usize,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HallazgoConciliacion {
    pub id: i64,
    pub conciliacion_id: i64,
    pub empleado_id: Option<i64>,
    pub numero_empleado_raw: String,
    pub nombre_raw: String,
    pub tipo_hallazgo: String,
    pub monto_sistema_centavos: i64,
    pub monto_excel_centavos: i64,
    pub detalle: String,
    pub resuelto: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct ConciliacionResultado {
    pub conciliacion: ConciliacionResumen,
    pub hallazgos: Vec<HallazgoConciliacion>,
}

#[derive(Debug, Clone)]
struct FilaContadora {
    linea: usize,
    numero_empleado: String,
    nombre: String,
    sueldo_base_centavos: Option<i64>,
    prestamo_centavos: i64,
    neto_centavos: i64,
}

pub(crate) fn cell_to_string(cell: &Data) -> String {
    match cell {
        Data::Empty => String::new(),
        Data::String(s) => s.trim().to_string(),
        Data::Int(i) => i.to_string(),
        Data::Float(f) => format!("{f:.2}"),
        Data::Bool(b) => b.to_string(),
        Data::DateTime(dt) => dt.to_string(),
        Data::DateTimeIso(s) | Data::DurationIso(s) => s.trim().to_string(),
        Data::Error(e) => format!("{e:?}"),
    }
}

pub(crate) fn cell_to_centavos(cell: &Data, campo: &str) -> AppResult<i64> {
    match cell {
        Data::Empty => Ok(0),
        Data::Int(i) => {
            if *i < 0 {
                return Err(AppError::Validacion(format!(
                    "El campo '{campo}' no puede ser negativo"
                )));
            }
            Ok(i * 100)
        }
        Data::Float(f) => {
            let s = format!("{f:.2}");
            parse_escalado_100(&s, campo)
        }
        Data::String(s) => {
            if s.trim().is_empty() {
                Ok(0)
            } else {
                parse_escalado_100(s, campo)
            }
        }
        _ => Err(AppError::Validacion(format!(
            "Celda no numérica en '{campo}'"
        ))),
    }
}

fn detectar_indices_encabezado(headers: &[String]) -> Option<(usize, Option<usize>, Option<usize>, Option<usize>, usize)> {
    let mut idx_num = None;
    let mut idx_nom = None;
    let mut idx_sueldo = None;
    let mut idx_prestamo = None;
    let mut idx_neto = None;

    for (i, h) in headers.iter().enumerate() {
        let up = h
            .trim()
            .to_uppercase()
            .replace('Á', "A")
            .replace('É', "E")
            .replace('Í', "I")
            .replace('Ó', "O")
            .replace('Ú', "U");

        if idx_num.is_none()
            && (up.contains("NUMERO") || up.contains("NO.") || up == "NO" || up == "CLAVE" || up == "EMP" || up.contains("EMPLEADO_ID"))
        {
            idx_num = Some(i);
        } else if idx_nom.is_none() && (up.contains("NOMBRE") || up == "EMPLEADO") {
            idx_nom = Some(i);
        } else if idx_sueldo.is_none() && (up.contains("SUELDO") || up.contains("SALARIO")) {
            idx_sueldo = Some(i);
        } else if idx_prestamo.is_none() && (up.contains("PRESTAMO") || up.contains("VALE") || up.contains("ABONO")) {
            idx_prestamo = Some(i);
        } else if idx_neto.is_none() && (up.contains("NETO") || up.contains("PAGAR") || up == "TOTAL") {
            idx_neto = Some(i);
        }
    }

    match (idx_num, idx_neto) {
        (Some(n), Some(net)) => Some((n, idx_nom, idx_sueldo, idx_prestamo, net)),
        _ => None,
    }
}

/// Parsea texto pegado (`Ctrl+V`) de contabilidad.
/// Sin encabezados reconocidos asume: `numero_empleado | nombre | sueldo_base | prestamo | neto`
/// (o `numero_empleado | nombre | neto` si hay 3 columnas).
fn parsear_filas_texto(texto: &str) -> AppResult<Vec<FilaContadora>> {
    let mut raw_rows: Vec<Vec<String>> = Vec::new();
    for line in texto.lines() {
        let clean = line.trim_end_matches('\r');
        if clean.trim().is_empty() {
            continue;
        }
        let sep = if clean.contains('\t') {
            '\t'
        } else if clean.contains(';') {
            ';'
        } else {
            ','
        };
        raw_rows.push(clean.split(sep).map(|s| s.trim().to_string()).collect());
    }

    if raw_rows.is_empty() {
        return Err(AppError::Validacion(
            "La tabla pegada está vacía".into(),
        ));
    }

    let mut start_idx = 0usize;
    let header_map = detectar_indices_encabezado(&raw_rows[0]);
    if header_map.is_some() {
        start_idx = 1;
    }

    let mut out = Vec::new();
    for (offset, cols) in raw_rows.iter().skip(start_idx).enumerate() {
        let linea = start_idx + offset + 1;
        let (idx_num, idx_nom, idx_sueldo, idx_prestamo, idx_neto) = match header_map {
            Some(m) => m,
            None => match cols.len() {
                3 => (0, Some(1), None, None, 2),
                4 => (0, Some(1), Some(2), None, 3),
                _ => (0, Some(1), Some(2), Some(3), 4),
            },
        };

        let numero = cols
            .get(idx_num)
            .map(|s| s.trim().to_uppercase())
            .unwrap_or_default();
        if numero.is_empty() {
            continue;
        }
        let nombre = idx_nom
            .and_then(|i| cols.get(i))
            .cloned()
            .unwrap_or_default();
        let sueldo = match idx_sueldo.and_then(|i| cols.get(i)).map(String::as_str) {
            Some(s) if !s.trim().is_empty() => Some(parse_escalado_100(s, "sueldo_excel")?),
            _ => None,
        };
        let prestamo = match idx_prestamo.and_then(|i| cols.get(i)).map(String::as_str) {
            Some(s) if !s.trim().is_empty() => parse_escalado_100(s, "prestamo_excel")?,
            _ => 0,
        };
        let neto_str = cols.get(idx_neto).map(String::as_str).unwrap_or("0");
        let neto = if neto_str.trim().is_empty() {
            0
        } else {
            parse_escalado_100(neto_str, "neto_excel")?
        };

        out.push(FilaContadora {
            linea,
            numero_empleado: numero,
            nombre,
            sueldo_base_centavos: sueldo,
            prestamo_centavos: prestamo,
            neto_centavos: neto,
        });
    }

    if out.is_empty() {
        return Err(AppError::Validacion(
            "No se encontraron filas de empleados en la tabla pegada".into(),
        ));
    }
    Ok(out)
}

/// Parsea bytes de un archivo `.xlsx` / `.xls` usando `calamine` sin usar flotantes en montos.
fn parsear_filas_xlsx_bytes(bytes: &[u8]) -> AppResult<Vec<FilaContadora>> {
    let cursor = Cursor::new(bytes);
    let mut workbook = open_workbook_auto_from_rs(cursor).map_err(|e| {
        AppError::Validacion(format!("No se pudo leer el archivo Excel (.xlsx/.xls): {e}"))
    })?;

    let first_sheet = workbook
        .sheet_names()
        .first()
        .cloned()
        .ok_or_else(|| AppError::Validacion("El libro Excel no contiene hojas".into()))?;

    let range = workbook
        .worksheet_range(&first_sheet)
        .map_err(|e| AppError::Validacion(format!("Error al leer hoja '{first_sheet}': {e}")))?;

    let rows: Vec<&[Data]> = range.rows().collect();
    if rows.is_empty() {
        return Err(AppError::Validacion("La hoja de Excel está vacía".into()));
    }

    let first_strs: Vec<String> = rows[0].iter().map(cell_to_string).collect();
    let header_map = detectar_indices_encabezado(&first_strs);
    let start_idx = if header_map.is_some() { 1 } else { 0 };

    let mut out = Vec::new();
    for (offset, row) in rows.iter().skip(start_idx).enumerate() {
        if row.iter().all(|c| matches!(c, Data::Empty)) {
            continue;
        }
        let linea = start_idx + offset + 1;
        let (idx_num, idx_nom, idx_sueldo, idx_prestamo, idx_neto) = match header_map {
            Some(m) => m,
            None => match row.len() {
                3 => (0, Some(1), None, None, 2),
                4 => (0, Some(1), Some(2), None, 3),
                _ => (0, Some(1), Some(2), Some(3), 4),
            },
        };

        let numero = row
            .get(idx_num)
            .map(cell_to_string)
            .unwrap_or_default()
            .trim()
            .to_uppercase();
        if numero.is_empty() {
            continue;
        }
        let nombre = idx_nom
            .and_then(|i| row.get(i))
            .map(cell_to_string)
            .unwrap_or_default();
        let sueldo = match idx_sueldo.and_then(|i| row.get(i)) {
            Some(Data::Empty) | None => None,
            Some(c) => Some(cell_to_centavos(c, "sueldo_excel")?),
        };
        let prestamo = match idx_prestamo.and_then(|i| row.get(i)) {
            Some(c) => cell_to_centavos(c, "prestamo_excel")?,
            None => 0,
        };
        let neto = match row.get(idx_neto) {
            Some(c) => cell_to_centavos(c, "neto_excel")?,
            None => 0,
        };

        out.push(FilaContadora {
            linea,
            numero_empleado: numero,
            nombre,
            sueldo_base_centavos: sueldo,
            prestamo_centavos: prestamo,
            neto_centavos: neto,
        });
    }

    if out.is_empty() {
        return Err(AppError::Validacion(
            "No se encontraron registros válidos en el archivo Excel".into(),
        ));
    }
    Ok(out)
}

pub fn auditar_excel_texto(
    conn: &mut Connection,
    periodo_id: i64,
    nombre_origen: &str,
    texto_tabla: &str,
) -> AppResult<ConciliacionResultado> {
    let filas = parsear_filas_texto(texto_tabla)?;
    ejecutar_conciliacion(conn, periodo_id, nombre_origen, "PEGADO_TABLA", &filas)
}

pub fn auditar_excel_bytes(
    conn: &mut Connection,
    periodo_id: i64,
    nombre_archivo: &str,
    bytes: &[u8],
) -> AppResult<ConciliacionResultado> {
    let filas = parsear_filas_xlsx_bytes(bytes)?;
    ejecutar_conciliacion(conn, periodo_id, nombre_archivo, "ARCHIVO_XLSX", &filas)
}

fn ejecutar_conciliacion(
    conn: &mut Connection,
    periodo_id: i64,
    nombre_archivo: &str,
    origen: &str,
    filas: &[FilaContadora],
) -> AppResult<ConciliacionResultado> {
    let _periodo = obtener_periodo(conn, periodo_id)?;

    struct ReciboSistema {
        empleado_id: i64,
        numero_empleado: String,
        nombre_completo: String,
        sueldo_base_centavos: i64,
        prestamo_abono_centavos: i64,
        neto_centavos: i64,
    }

    let mut mapa_recibos: HashMap<String, ReciboSistema> = HashMap::new();
    {
        let mut stmt = conn.prepare(
            "SELECT r.empleado_id, UPPER(e.numero_empleado), e.nombre_completo,
                    r.sueldo_base_usado_centavos,
                    COALESCE((
                        SELECT SUM(rp.monto_centavos)
                        FROM recibo_partidas rp
                        WHERE rp.recibo_id = r.id AND rp.categoria = 'PRESTAMO_ABONO'
                    ), 0) AS abono_pr,
                    r.neto_centavos
             FROM recibos r
             JOIN empleados e ON e.id = r.empleado_id
             WHERE r.periodo_id = ?1 AND r.tipo_recibo = 'ORDINARIO'",
        )?;
        let rows = stmt.query_map(params![periodo_id], |r| {
            Ok(ReciboSistema {
                empleado_id: r.get(0)?,
                numero_empleado: r.get(1)?,
                nombre_completo: r.get(2)?,
                sueldo_base_centavos: r.get(3)?,
                prestamo_abono_centavos: r.get(4)?,
                neto_centavos: r.get(5)?,
            })
        })?;
        for r in rows {
            let item = r?;
            mapa_recibos.insert(item.numero_empleado.clone(), item);
        }
    }

    if mapa_recibos.is_empty() {
        return Err(AppError::ReglaNegocio(
            "El periodo seleccionado aún no tiene recibos calculados para auditar".into(),
        ));
    }

    struct HallazgoNuevo {
        empleado_id: Option<i64>,
        numero_empleado_raw: String,
        nombre_raw: String,
        tipo_hallazgo: String,
        monto_sistema_centavos: i64,
        monto_excel_centavos: i64,
        detalle: String,
    }

    let mut hallazgos: Vec<HallazgoNuevo> = Vec::new();
    let mut conteo_por_numero: HashMap<String, Vec<&FilaContadora>> = HashMap::new();
    let mut vistos_en_excel: HashSet<String> = HashSet::new();

    for f in filas {
        conteo_por_numero
            .entry(f.numero_empleado.clone())
            .or_default()
            .push(f);
        vistos_en_excel.insert(f.numero_empleado.clone());
    }

    // 1. Detectar PAGO_DOBLE por repetición en Excel de contabilidad.
    for (num, ocurrencias) in &conteo_por_numero {
        if ocurrencias.len() > 1 {
            let suma_neto: i64 = ocurrencias.iter().map(|f| f.neto_centavos).sum();
            let rec = mapa_recibos.get(num);
            hallazgos.push(HallazgoNuevo {
                empleado_id: rec.map(|r| r.empleado_id),
                numero_empleado_raw: num.clone(),
                nombre_raw: ocurrencias[0].nombre.clone(),
                tipo_hallazgo: "PAGO_DOBLE".into(),
                monto_sistema_centavos: rec.map(|r| r.neto_centavos).unwrap_or(0),
                monto_excel_centavos: suma_neto,
                detalle: format!(
                    "Aparece {} veces en el Excel de contabilidad (suma netos: {} centavos)",
                    ocurrencias.len(),
                    suma_neto
                ),
            });
        }
    }

    // 2. Comparar cada fila contra el recibo autorizado del sistema.
    for f in filas {
        let Some(rec) = mapa_recibos.get(&f.numero_empleado) else {
            hallazgos.push(HallazgoNuevo {
                empleado_id: None,
                numero_empleado_raw: f.numero_empleado.clone(),
                nombre_raw: f.nombre.clone(),
                tipo_hallazgo: "EMPLEADO_NO_ENCONTRADO".into(),
                monto_sistema_centavos: 0,
                monto_excel_centavos: f.neto_centavos,
                detalle: format!(
                    "Línea {} del Excel: empleado '{}' no existe en la pre-nómina del periodo",
                    f.linea, f.numero_empleado
                ),
            });
            continue;
        };

        if let Some(sueldo_excel) = f.sueldo_base_centavos {
            if sueldo_excel != rec.sueldo_base_centavos {
                hallazgos.push(HallazgoNuevo {
                    empleado_id: Some(rec.empleado_id),
                    numero_empleado_raw: f.numero_empleado.clone(),
                    nombre_raw: rec.nombre_completo.clone(),
                    tipo_hallazgo: "CAMBIO_SUELDO_NO_AUTORIZADO".into(),
                    monto_sistema_centavos: rec.sueldo_base_centavos,
                    monto_excel_centavos: sueldo_excel,
                    detalle: format!(
                        "Sueldo base en Excel ({sueldo_excel}) difiere del autorizado en sistema ({})",
                        rec.sueldo_base_centavos
                    ),
                });
            }
        }

        if rec.prestamo_abono_centavos > 0 && f.prestamo_centavos != rec.prestamo_abono_centavos {
            hallazgos.push(HallazgoNuevo {
                empleado_id: Some(rec.empleado_id),
                numero_empleado_raw: f.numero_empleado.clone(),
                nombre_raw: rec.nombre_completo.clone(),
                tipo_hallazgo: "OMISION_PRESTAMO".into(),
                monto_sistema_centavos: rec.prestamo_abono_centavos,
                monto_excel_centavos: f.prestamo_centavos,
                detalle: format!(
                    "Sistema descuenta {} de préstamo, pero Excel trae {}",
                    rec.prestamo_abono_centavos, f.prestamo_centavos
                ),
            });
        }

        if f.neto_centavos != rec.neto_centavos {
            hallazgos.push(HallazgoNuevo {
                empleado_id: Some(rec.empleado_id),
                numero_empleado_raw: f.numero_empleado.clone(),
                nombre_raw: rec.nombre_completo.clone(),
                tipo_hallazgo: "DIFERENCIA_NETO".into(),
                monto_sistema_centavos: rec.neto_centavos,
                monto_excel_centavos: f.neto_centavos,
                detalle: format!(
                    "Neto en Excel ({}) difiere del calculado ({})",
                    f.neto_centavos, rec.neto_centavos
                ),
            });
        }
    }

    // 3. Detectar empleados del sistema omitidos en el Excel de contabilidad.
    for (num, rec) in &mapa_recibos {
        if !vistos_en_excel.contains(num) {
            hallazgos.push(HallazgoNuevo {
                empleado_id: Some(rec.empleado_id),
                numero_empleado_raw: num.clone(),
                nombre_raw: rec.nombre_completo.clone(),
                tipo_hallazgo: "FALTANTE_EN_EXCEL".into(),
                monto_sistema_centavos: rec.neto_centavos,
                monto_excel_centavos: 0,
                detalle: format!(
                    "Empleado {} ({}) calculado en sistema pero omitido en Excel",
                    num, rec.nombre_completo
                ),
            });
        }
    }

    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO conciliaciones_excel (
            periodo_id, nombre_archivo, origen, total_filas, total_discrepancias
         ) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![
            periodo_id,
            nombre_archivo,
            origen,
            filas.len() as i64,
            hallazgos.len() as i64
        ],
    )?;
    let conciliacion_id = tx.last_insert_rowid();

    for h in &hallazgos {
        tx.execute(
            "INSERT INTO conciliacion_hallazgos (
                conciliacion_id, empleado_id, numero_empleado_raw, nombre_raw,
                tipo_hallazgo, monto_sistema_centavos, monto_excel_centavos, detalle, resuelto
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0)",
            params![
                conciliacion_id,
                h.empleado_id,
                h.numero_empleado_raw,
                h.nombre_raw,
                h.tipo_hallazgo,
                h.monto_sistema_centavos,
                h.monto_excel_centavos,
                h.detalle
            ],
        )?;
    }

    registrar_auditoria(
        &tx,
        "conciliaciones_excel",
        Some(conciliacion_id),
        "CONCILIACION_EXCEL",
        &format!("Auditoría de Excel de contabilidad ({origen})"),
        None,
        Some(
            &serde_json::json!({
                "periodo_id": periodo_id,
                "archivo": nombre_archivo,
                "total_filas": filas.len(),
                "total_discrepancias": hallazgos.len()
            })
            .to_string(),
        ),
        "SISTEMA_LOCAL",
    )?;
    tx.commit()?;

    obtener_conciliacion(conn, conciliacion_id)
}

pub fn listar_conciliaciones_periodo(
    conn: &Connection,
    periodo_id: i64,
) -> AppResult<Vec<ConciliacionResumen>> {
    let mut stmt = conn.prepare(
        "SELECT id, periodo_id, nombre_archivo, origen, total_filas, total_discrepancias, created_at
         FROM conciliaciones_excel
         WHERE periodo_id = ?1
         ORDER BY id DESC",
    )?;
    let rows = stmt.query_map(params![periodo_id], |r| {
        Ok(ConciliacionResumen {
            id: r.get(0)?,
            periodo_id: r.get(1)?,
            nombre_archivo: r.get(2)?,
            origen: r.get(3)?,
            total_filas: r.get::<_, i64>(4)? as usize,
            total_discrepancias: r.get::<_, i64>(5)? as usize,
            created_at: r.get(6)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn obtener_conciliacion(
    conn: &Connection,
    conciliacion_id: i64,
) -> AppResult<ConciliacionResultado> {
    let conciliacion = conn
        .query_row(
            "SELECT id, periodo_id, nombre_archivo, origen, total_filas, total_discrepancias, created_at
             FROM conciliaciones_excel
             WHERE id = ?1",
            params![conciliacion_id],
            |r| {
                Ok(ConciliacionResumen {
                    id: r.get(0)?,
                    periodo_id: r.get(1)?,
                    nombre_archivo: r.get(2)?,
                    origen: r.get(3)?,
                    total_filas: r.get::<_, i64>(4)? as usize,
                    total_discrepancias: r.get::<_, i64>(5)? as usize,
                    created_at: r.get(6)?,
                })
            },
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => {
                AppError::NoEncontrado(format!("Conciliación {conciliacion_id} no encontrada"))
            }
            other => AppError::Sqlite(other),
        })?;

    let mut stmt = conn.prepare(
        "SELECT id, conciliacion_id, empleado_id, numero_empleado_raw, nombre_raw,
                tipo_hallazgo, monto_sistema_centavos, monto_excel_centavos, detalle, resuelto
         FROM conciliacion_hallazgos
         WHERE conciliacion_id = ?1
         ORDER BY (tipo_hallazgo = 'PAGO_DOBLE') DESC, id ASC",
    )?;
    let rows = stmt.query_map(params![conciliacion_id], |r| {
        Ok(HallazgoConciliacion {
            id: r.get(0)?,
            conciliacion_id: r.get(1)?,
            empleado_id: r.get(2)?,
            numero_empleado_raw: r.get(3)?,
            nombre_raw: r.get(4)?,
            tipo_hallazgo: r.get(5)?,
            monto_sistema_centavos: r.get(6)?,
            monto_excel_centavos: r.get(7)?,
            detalle: r.get(8)?,
            resuelto: r.get::<_, i64>(9)? == 1,
        })
    })?;
    let mut hallazgos = Vec::new();
    for r in rows {
        hallazgos.push(r?);
    }

    Ok(ConciliacionResultado {
        conciliacion,
        hallazgos,
    })
}
