use chrono::NaiveDate;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::domain::audit::registrar_auditoria;
use crate::domain::expediente::{
    eliminar_acontecimientos_fuente_tx, registrar_acontecimiento_tx, NuevoAcontecimientoAuto,
};
use crate::domain::parse_fecha_iso;
use crate::domain::periodos::obtener_periodo;
use crate::error::{AppError, AppResult};
use crate::money::parse_escalado_100;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IncidenciaDetalle {
    pub id: i64,
    pub empleado_id: i64,
    pub numero_empleado: String,
    pub nombre_completo: String,
    pub sucursal_nombre: String,
    pub periodo_id: i64,
    pub tipo: String,
    pub recibo_destino: String,
    pub fecha: String,
    pub cantidad_centesimas: i64,
    pub monto_centavos: i64,
    pub descripcion: String,
    pub origen: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CrearIncidenciaInput {
    pub empleado_id: i64,
    pub periodo_id: i64,
    pub tipo: String,
    #[serde(default)]
    pub recibo_destino: Option<String>,
    pub fecha: String,
    pub cantidad_centesimas: i64,
    pub monto_centavos: i64,
    pub descripcion: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct FilaPegadaPreview {
    pub linea: usize,
    pub numero_empleado: String,
    pub empleado_id: Option<i64>,
    pub nombre_empleado: Option<String>,
    pub tipo: String,
    pub recibo_destino: String,
    pub fecha: String,
    pub cantidad_centesimas: i64,
    pub monto_centavos: i64,
    pub descripcion: String,
    pub valida: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PegadoPreview {
    pub filas: Vec<FilaPegadaPreview>,
    pub total_validas: usize,
    pub total_errores: usize,
}

/// Normaliza el tipo de incidencia aceptando abreviaturas y sinónimos frecuentes de Excel.
pub fn normalizar_tipo_incidencia(raw: &str) -> AppResult<String> {
    let norm = raw
        .trim()
        .to_uppercase()
        .replace('Á', "A")
        .replace('É', "E")
        .replace('Í', "I")
        .replace('Ó', "O")
        .replace('Ú', "U")
        .replace('.', "")
        .replace([' ', '-'], "_");

    let canonical = match norm.as_str() {
        "FALTA" | "FALTAS" | "F" => "FALTA",
        "RETARDO" | "RETARDOS" | "R" => "RETARDO",
        "PERMISO_CON_GOCE" | "PCG" | "PERMISO_GOCE" => "PERMISO_CON_GOCE",
        "PERMISO_SIN_GOCE" | "PSG" | "PERMISO" => "PERMISO_SIN_GOCE",
        "HORA_EXTRA" | "HORAS_EXTRA" | "HORAS_EXTRAS" | "HE" => "HORA_EXTRA",
        "HORA_EXTRA_SEPARADA" | "HORAS_EXTRA_SEPARADA" | "HE_SEPARADA" | "VALE_HORAS_EXTRA"
        | "HORA_EXTRA_EFECTIVO" => "HORA_EXTRA_SEPARADA",
        "HORAS_TRABAJADAS" | "HORAS" | "HRS_TRABAJADAS" | "HT" => "HORAS_TRABAJADAS",
        "BONO" | "BONOS" | "PREMIO" => "BONO",
        "PRIMA_DOMINICAL" | "P_DOM" | "PDOM" | "PRIMA_DOM" => "PRIMA_DOMINICAL",
        "APOYO" | "APOYOS" => "APOYO",
        "DESAYUNO" | "DESAYUNOS" | "COMIDA" => "DESAYUNO",
        "DESCUENTO" | "DESCUENTOS" | "DESC" => "DESCUENTO",
        "FONACOT" => "FONACOT",
        "INFONAVIT" | "INFO" => "INFONAVIT",
        "TICKETS" | "TICKET" | "TIKETS" | "TIKET" => "TICKETS",
        "FALTANTES" | "FALTANTE" | "FALTANTE_CAJA" => "FALTANTES",
        "INCAPACIDAD" | "INC" => "INCAPACIDAD",
        "VACACIONES" | "VACACION" | "VAC" => "VACACIONES",
        _ => {
            return Err(AppError::Validacion(format!(
                "Tipo de incidencia desconocido: '{raw}'"
            )));
        }
    };
    Ok(canonical.to_string())
}

pub fn normalizar_recibo_destino(tipo: &str, raw: Option<&str>) -> AppResult<String> {
    let default_dest = if tipo == "HORA_EXTRA_SEPARADA" {
        "HORAS_EXTRA"
    } else {
        "ORDINARIO"
    };
    let Some(val) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(default_dest.to_string());
    };
    let up = val.to_uppercase().replace([' ', '-'], "_");
    match up.as_str() {
        "ORDINARIO" => {
            if tipo == "HORA_EXTRA_SEPARADA" {
                Err(AppError::Validacion(
                    "El tipo HORA_EXTRA_SEPARADA siempre va al recibo HORAS_EXTRA".into(),
                ))
            } else {
                Ok("ORDINARIO".to_string())
            }
        }
        "HORAS_EXTRA" | "HORA_EXTRA" | "VALE" | "SEPARADO" => Ok("HORAS_EXTRA".to_string()),
        _ => Err(AppError::Validacion(format!(
            "Destino de recibo inválido '{val}'. Use ORDINARIO o HORAS_EXTRA"
        ))),
    }
}

/// Parsea fecha en formato `YYYY-MM-DD` o `DD/MM/YYYY` (frecuente al copiar de Excel).
fn parse_fecha_flexible(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    if let Ok(d) = NaiveDate::parse_from_str(trimmed, "%Y-%m-%d") {
        return Ok(d.format("%Y-%m-%d").to_string());
    }
    if let Ok(d) = NaiveDate::parse_from_str(trimmed, "%d/%m/%Y") {
        return Ok(d.format("%Y-%m-%d").to_string());
    }
    Err(AppError::Validacion(format!(
        "Fecha inválida '{trimmed}' (use YYYY-MM-DD o DD/MM/YYYY)"
    )))
}

fn es_tipo_monto_fijo(tipo: &str) -> bool {
    matches!(
        tipo,
        "BONO"
            | "DESCUENTO"
            | "PRIMA_DOMINICAL"
            | "APOYO"
            | "DESAYUNO"
            | "FONACOT"
            | "INFONAVIT"
            | "TICKETS"
            | "FALTANTES"
    )
}

fn validar_reglas_incidencia(
    tipo: &str,
    cantidad_centesimas: i64,
    monto_centavos: i64,
) -> AppResult<()> {
    if cantidad_centesimas < 0 || monto_centavos < 0 {
        return Err(AppError::Validacion(
            "Cantidad y monto de incidencia no pueden ser negativos".into(),
        ));
    }
    if es_tipo_monto_fijo(tipo) && monto_centavos == 0 {
        return Err(AppError::Validacion(format!(
            "El tipo {tipo} requiere un monto mayor a 0 centavos"
        )));
    }
    if !es_tipo_monto_fijo(tipo) && cantidad_centesimas == 0 && monto_centavos == 0 {
        return Err(AppError::Validacion(format!(
            "El tipo {tipo} requiere cantidad o monto mayor a 0"
        )));
    }
    Ok(())
}

/// Lista incidencias de un periodo con filtros opcionales de sucursal o empleado.
pub fn listar_incidencias_periodo(
    conn: &Connection,
    periodo_id: i64,
    sucursal_id: Option<i64>,
    empleado_id: Option<i64>,
) -> AppResult<Vec<IncidenciaDetalle>> {
    let mut sql = String::from(
        "SELECT i.id, i.empleado_id, e.numero_empleado, e.nombre_completo, s.nombre,
                i.periodo_id, i.tipo, i.recibo_destino, i.fecha, i.cantidad_centesimas,
                i.monto_centavos, i.descripcion, i.origen, i.created_at
         FROM incidencias i
         JOIN empleados e ON e.id = i.empleado_id
         JOIN sucursales s ON s.id = e.sucursal_id
         WHERE i.periodo_id = ?",
    );
    let mut params_vec: Vec<rusqlite::types::Value> =
        vec![rusqlite::types::Value::Integer(periodo_id)];

    if let Some(sid) = sucursal_id {
        sql.push_str(" AND e.sucursal_id = ?");
        params_vec.push(rusqlite::types::Value::Integer(sid));
    }
    if let Some(eid) = empleado_id {
        sql.push_str(" AND i.empleado_id = ?");
        params_vec.push(rusqlite::types::Value::Integer(eid));
    }
    sql.push_str(" ORDER BY i.fecha DESC, i.id DESC");

    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(params_vec), |row| {
        Ok(IncidenciaDetalle {
            id: row.get(0)?,
            empleado_id: row.get(1)?,
            numero_empleado: row.get(2)?,
            nombre_completo: row.get(3)?,
            sucursal_nombre: row.get(4)?,
            periodo_id: row.get(5)?,
            tipo: row.get(6)?,
            recibo_destino: row.get(7)?,
            fecha: row.get(8)?,
            cantidad_centesimas: row.get(9)?,
            monto_centavos: row.get(10)?,
            descripcion: row.get(11)?,
            origen: row.get(12)?,
            created_at: row.get(13)?,
        })
    })?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

/// Registra automáticamente una incidencia dentro del expediente histórico del empleado.
pub(crate) fn registrar_incidencia_en_expediente_tx(
    tx: &rusqlite::Transaction<'_>,
    incidencia_id: i64,
    empleado_id: i64,
    fecha: &str,
    tipo: &str,
    cantidad_centesimas: i64,
    monto_centavos: i64,
    descripcion: &str,
    origen: &str,
    usuario: &str,
) -> AppResult<()> {
    let cant_ent = cantidad_centesimas / 100;
    let cant_dec = cantidad_centesimas % 100;
    let monto_ent = monto_centavos / 100;
    let monto_dec = monto_centavos % 100;

    let mut partes = Vec::new();
    if cantidad_centesimas > 0 {
        partes.push(format!("Cant: {cant_ent}.{cant_dec:02}"));
    }
    if monto_centavos > 0 {
        partes.push(format!("Monto: ${monto_ent}.{monto_dec:02}"));
    }
    if !descripcion.trim().is_empty() {
        partes.push(descripcion.trim().to_string());
    }
    let desc_ev = if partes.is_empty() {
        format!("Registro de {tipo}")
    } else {
        partes.join(" · ")
    };

    let titulo = match tipo {
        "FALTA" => "Falta registrada",
        "RETARDO" => "Retardo registrado",
        "PERMISO_CON_GOCE" => "Permiso con goce",
        "PERMISO_SIN_GOCE" => "Permiso sin goce",
        "INCAPACIDAD" => "Incapacidad médica",
        "VACACIONES" => "Vacaciones",
        "HORA_EXTRA" | "HORA_EXTRA_SEPARADA" => "Horas extra",
        "HORAS_TRABAJADAS" => "Horas trabajadas",
        "PRIMA_DOMINICAL" => "Prima dominical",
        "BONO" => "Bono registrado",
        _ => "Incidencia laboral",
    };

    registrar_acontecimiento_tx(
        tx,
        NuevoAcontecimientoAuto {
            empleado_id,
            fecha_acontecimiento: fecha,
            categoria: "INCIDENCIA_LABORAL",
            subtipo: tipo,
            titulo: &format!("{titulo} ({tipo})"),
            descripcion: &desc_ev,
            motivo: origen,
            observaciones: "",
            es_sensible: tipo == "INCAPACIDAD",
            usuario_responsable: usuario,
            fuente_tabla: "incidencias",
            fuente_id: Some(incidencia_id),
            clave_unica: format!("AUTO:incidencias:{incidencia_id}"),
        },
    )
}

/// Registra una incidencia manual en un periodo en estado `BORRADOR`.
pub fn crear_incidencia(
    conn: &mut Connection,
    input: CrearIncidenciaInput,
) -> AppResult<IncidenciaDetalle> {
    crear_incidencia_con_usuario(conn, input, "SISTEMA_LOCAL")
}

pub fn crear_incidencia_con_usuario(
    conn: &mut Connection,
    input: CrearIncidenciaInput,
    usuario: &str,
) -> AppResult<IncidenciaDetalle> {
    let periodo = obtener_periodo(conn, input.periodo_id)?;
    if periodo.estado != "BORRADOR" {
        return Err(AppError::ReglaNegocio(format!(
            "El periodo {} está CERRADO: no se pueden registrar incidencias",
            periodo.codigo
        )));
    }

    let tipo = normalizar_tipo_incidencia(&input.tipo)?;
    let recibo_destino = normalizar_recibo_destino(&tipo, input.recibo_destino.as_deref())?;
    let fecha = parse_fecha_iso(&input.fecha, "fecha")?
        .format("%Y-%m-%d")
        .to_string();
    validar_reglas_incidencia(&tipo, input.cantidad_centesimas, input.monto_centavos)?;

    let descripcion = input.descripcion.trim().to_string();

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
            "No se pueden registrar incidencias a un empleado dado de BAJA".into(),
        ));
    }

    tx.execute(
        "INSERT INTO incidencias (
            empleado_id, periodo_id, tipo, recibo_destino, fecha, cantidad_centesimas,
            monto_centavos, descripcion, origen
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'MANUAL')",
        params![
            input.empleado_id,
            input.periodo_id,
            tipo,
            recibo_destino,
            fecha,
            input.cantidad_centesimas,
            input.monto_centavos,
            descripcion
        ],
    )?;
    let id = tx.last_insert_rowid();

    registrar_incidencia_en_expediente_tx(
        &tx,
        id,
        input.empleado_id,
        &fecha,
        &tipo,
        input.cantidad_centesimas,
        input.monto_centavos,
        &descripcion,
        "MANUAL",
        usuario,
    )?;

    let nuevo_json = serde_json::json!({
        "empleado_id": input.empleado_id,
        "periodo_id": input.periodo_id,
        "tipo": tipo,
        "recibo_destino": recibo_destino,
        "fecha": fecha,
        "cantidad_centesimas": input.cantidad_centesimas,
        "monto_centavos": input.monto_centavos,
        "origen": "MANUAL"
    })
    .to_string();

    registrar_auditoria(
        &tx,
        "incidencias",
        Some(id),
        "INSERT",
        "Registro manual de incidencia",
        None,
        Some(&nuevo_json),
        usuario,
    )?;
    tx.commit()?;

    obtener_incidencia_detalle(conn, id)
}

/// Elimina una incidencia de un periodo en `BORRADOR` dejando rastro en `audit_log`.
pub fn eliminar_incidencia(
    conn: &mut Connection,
    incidencia_id: i64,
    motivo: &str,
) -> AppResult<()> {
    let mot = motivo.trim();
    if mot.is_empty() {
        return Err(AppError::Validacion(
            "El motivo para eliminar la incidencia es obligatorio".into(),
        ));
    }

    let actual = obtener_incidencia_detalle(conn, incidencia_id)?;
    let periodo = obtener_periodo(conn, actual.periodo_id)?;
    if periodo.estado != "BORRADOR" {
        return Err(AppError::ReglaNegocio(format!(
            "El periodo {} está CERRADO: no se pueden eliminar incidencias",
            periodo.codigo
        )));
    }

    let tx = conn.transaction()?;
    eliminar_acontecimientos_fuente_tx(&tx, "incidencias", incidencia_id)?;
    tx.execute(
        "DELETE FROM incidencias WHERE id = ?1",
        params![incidencia_id],
    )?;
    registrar_auditoria(
        &tx,
        "incidencias",
        Some(incidencia_id),
        "DELETE",
        mot,
        Some(&serde_json::to_string(&actual).unwrap_or_default()),
        None,
        "SISTEMA_LOCAL",
    )?;
    tx.commit()?;
    Ok(())
}

/// Parsea y valida una tabla pegada desde Excel (`Ctrl+V` en formato TSV/CSV/;) sin persistirla.
/// Columnas esperadas: `numero_empleado | tipo | fecha | cantidad | monto | descripcion`
pub fn previsualizar_pegado_incidencias(
    conn: &Connection,
    periodo_id: i64,
    texto_tabla: &str,
) -> AppResult<PegadoPreview> {
    let periodo = obtener_periodo(conn, periodo_id)?;
    let mut filas = Vec::new();
    let mut total_validas = 0usize;
    let mut total_errores = 0usize;

    for (idx, raw_line) in texto_tabla.lines().enumerate() {
        let linea_num = idx + 1;
        let line = raw_line.trim_end_matches('\r');
        if line.trim().is_empty() {
            continue;
        }

        let sep = if line.contains('\t') {
            '\t'
        } else if line.contains(';') {
            ';'
        } else {
            ','
        };
        let cols: Vec<&str> = line.split(sep).map(|c| c.trim()).collect();

        // Saltar fila de encabezado si aplica.
        if idx == 0 {
            let first_up = cols.first().copied().unwrap_or("").to_uppercase();
            if matches!(
                first_up.as_str(),
                "NUMERO" | "NO" | "NO." | "NUMERO_EMPLEADO" | "EMPLEADO" | "NUM_EMPLEADO"
            ) {
                continue;
            }
        }

        let num_raw = cols.first().copied().unwrap_or("").to_uppercase();
        let tipo_raw = cols.get(1).copied().unwrap_or("");
        let fecha_raw = cols.get(2).copied().unwrap_or("");
        let cant_raw = cols.get(3).copied().unwrap_or("");
        let monto_raw = cols.get(4).copied().unwrap_or("");
        let desc_raw = cols.get(5).copied().unwrap_or("");
        let dest_raw = cols.get(6).copied();

        let mut row_errors: Vec<String> = Vec::new();

        let emp_found: Option<(i64, String, String)> = if num_raw.is_empty() {
            row_errors.push("Falta número de empleado".into());
            None
        } else {
            conn.query_row(
                "SELECT id, nombre_completo, estado FROM empleados WHERE UPPER(numero_empleado) = ?1",
                params![num_raw],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?
        };

        let (empleado_id, nombre_empleado) = match emp_found {
            Some((eid, nombre, estado)) => {
                if estado != "ACTIVO" {
                    row_errors.push(format!("Empleado {num_raw} está dado de BAJA"));
                }
                (Some(eid), Some(nombre))
            }
            None => {
                if !num_raw.is_empty() {
                    row_errors.push(format!("Empleado '{num_raw}' no encontrado"));
                }
                (None, None)
            }
        };

        let tipo_canon = match normalizar_tipo_incidencia(tipo_raw) {
            Ok(t) => t,
            Err(e) => {
                row_errors.push(e.to_string());
                tipo_raw.to_string()
            }
        };

        let recibo_destino = match normalizar_recibo_destino(&tipo_canon, dest_raw) {
            Ok(d) => d,
            Err(e) => {
                row_errors.push(e.to_string());
                "ORDINARIO".to_string()
            }
        };

        let fecha_canon = if fecha_raw.is_empty() {
            periodo.fecha_inicio.clone()
        } else {
            match parse_fecha_flexible(fecha_raw) {
                Ok(f) => f,
                Err(e) => {
                    row_errors.push(e.to_string());
                    fecha_raw.to_string()
                }
            }
        };

        let cantidad_centesimas = if cant_raw.is_empty() {
            if es_tipo_monto_fijo(&tipo_canon) {
                0
            } else {
                100
            }
        } else {
            match parse_escalado_100(cant_raw, "cantidad") {
                Ok(v) => v,
                Err(e) => {
                    row_errors.push(e.to_string());
                    0
                }
            }
        };

        let monto_centavos = if monto_raw.is_empty() {
            0
        } else {
            match parse_escalado_100(monto_raw, "monto") {
                Ok(v) => v,
                Err(e) => {
                    row_errors.push(e.to_string());
                    0
                }
            }
        };

        if row_errors.is_empty() {
            if let Err(e) = validar_reglas_incidencia(&tipo_canon, cantidad_centesimas, monto_centavos)
            {
                row_errors.push(e.to_string());
            }
        }

        let valida = row_errors.is_empty();
        if valida {
            total_validas += 1;
        } else {
            total_errores += 1;
        }

        filas.push(FilaPegadaPreview {
            linea: linea_num,
            numero_empleado: num_raw,
            empleado_id,
            nombre_empleado,
            tipo: tipo_canon,
            recibo_destino,
            fecha: fecha_canon,
            cantidad_centesimas,
            monto_centavos,
            descripcion: desc_raw.to_string(),
            valida,
            error: if row_errors.is_empty() {
                None
            } else {
                Some(row_errors.join("; "))
            },
        });
    }

    Ok(PegadoPreview {
        filas,
        total_validas,
        total_errores,
    })
}

/// Persiste en una única transacción todas las filas válidas de una tabla pegada desde Excel.
/// Rechaza el lote completo si existen errores de validación o si el periodo está `CERRADO`.
pub fn confirmar_pegado_incidencias(
    conn: &mut Connection,
    periodo_id: i64,
    texto_tabla: &str,
) -> AppResult<usize> {
    let periodo = obtener_periodo(conn, periodo_id)?;
    if periodo.estado != "BORRADOR" {
        return Err(AppError::ReglaNegocio(format!(
            "El periodo {} está CERRADO: no se pueden importar incidencias",
            periodo.codigo
        )));
    }

    let preview = previsualizar_pegado_incidencias(conn, periodo_id, texto_tabla)?;
    if preview.filas.is_empty() {
        return Err(AppError::Validacion(
            "No se detectaron filas de incidencias para importar".into(),
        ));
    }
    if preview.total_errores > 0 {
        return Err(AppError::Validacion(format!(
            "Hay {} fila(s) con error en el pegado. Corrígelas antes de importar.",
            preview.total_errores
        )));
    }

    let tx = conn.transaction()?;
    for fila in &preview.filas {
        let emp_id = fila.empleado_id.ok_or_else(|| {
            AppError::Validacion(format!("Fila {} sin empleado válido", fila.linea))
        })?;
        tx.execute(
            "INSERT INTO incidencias (
                empleado_id, periodo_id, tipo, recibo_destino, fecha, cantidad_centesimas,
                monto_centavos, descripcion, origen
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'EXCEL_PEGADO')",
            params![
                emp_id,
                periodo_id,
                fila.tipo,
                fila.recibo_destino,
                fila.fecha,
                fila.cantidad_centesimas,
                fila.monto_centavos,
                fila.descripcion
            ],
        )?;
        let inc_id = tx.last_insert_rowid();
        registrar_incidencia_en_expediente_tx(
            &tx,
            inc_id,
            emp_id,
            &fila.fecha,
            &fila.tipo,
            fila.cantidad_centesimas,
            fila.monto_centavos,
            &fila.descripcion,
            "EXCEL_PEGADO",
            "SISTEMA_LOCAL",
        )?;
    }

    let resumen_json = serde_json::json!({
        "periodo_id": periodo_id,
        "filas_importadas": preview.total_validas,
        "origen": "EXCEL_PEGADO"
    })
    .to_string();

    registrar_auditoria(
        &tx,
        "incidencias",
        Some(periodo_id),
        "IMPORT_EXCEL_PEGADO",
        "Importación masiva de incidencias pegadas desde Excel",
        None,
        Some(&resumen_json),
        "SISTEMA_LOCAL",
    )?;
    tx.commit()?;

    Ok(preview.total_validas)
}

fn obtener_incidencia_detalle(conn: &Connection, id: i64) -> AppResult<IncidenciaDetalle> {
    conn.query_row(
        "SELECT i.id, i.empleado_id, e.numero_empleado, e.nombre_completo, s.nombre,
                i.periodo_id, i.tipo, i.recibo_destino, i.fecha, i.cantidad_centesimas,
                i.monto_centavos, i.descripcion, i.origen, i.created_at
         FROM incidencias i
         JOIN empleados e ON e.id = i.empleado_id
         JOIN sucursales s ON s.id = e.sucursal_id
         WHERE i.id = ?1",
        params![id],
        |row| {
            Ok(IncidenciaDetalle {
                id: row.get(0)?,
                empleado_id: row.get(1)?,
                numero_empleado: row.get(2)?,
                nombre_completo: row.get(3)?,
                sucursal_nombre: row.get(4)?,
                periodo_id: row.get(5)?,
                tipo: row.get(6)?,
                recibo_destino: row.get(7)?,
                fecha: row.get(8)?,
                cantidad_centesimas: row.get(9)?,
                monto_centavos: row.get(10)?,
                descripcion: row.get(11)?,
                origen: row.get(12)?,
                created_at: row.get(13)?,
            })
        },
    )
    .map_err(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => {
            AppError::NoEncontrado(format!("Incidencia con id {id} no encontrada"))
        }
        other => AppError::Sqlite(other),
    })
}
