use std::collections::HashMap;

use chrono::Local;
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};

use crate::domain::audit::registrar_auditoria;
use crate::domain::empleados::validar_patron;
use crate::domain::expediente::{registrar_acontecimiento_tx, NuevoAcontecimientoAuto};
use crate::domain::parse_fecha_iso;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CoberturaItem {
    pub id: i64,
    pub empleado_id: i64,
    pub numero_empleado: String,
    pub nombre_completo: String,
    pub patron: String,
    pub sucursal_origen_id: i64,
    pub sucursal_origen_nombre: String,
    pub sucursal_destino_id: i64,
    pub sucursal_destino_nombre: String,
    pub fecha_inicio: String,
    pub fecha_fin: String,
    pub motivo: String,
    pub observaciones: String,
    pub estado: String,
    pub usuario_responsable: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MovimientoPersonalItem {
    pub id: i64,
    pub empleado_id: i64,
    pub numero_empleado: String,
    pub nombre_completo: String,
    pub tipo_movimiento: String,
    pub sucursal_origen_id: Option<i64>,
    pub sucursal_origen_nombre: Option<String>,
    pub sucursal_destino_id: Option<i64>,
    pub sucursal_destino_nombre: Option<String>,
    pub puesto_anterior: Option<String>,
    pub puesto_nuevo: Option<String>,
    pub patron_anterior: Option<String>,
    pub patron_nuevo: Option<String>,
    pub fecha_movimiento: String,
    pub motivo: String,
    pub observaciones: String,
    pub usuario_responsable: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct EmpleadoTarjetaTablero {
    pub id: i64,
    pub numero_empleado: String,
    pub nombre_completo: String,
    pub puesto: String,
    pub patron: String,
    pub sucursal_adscripcion_id: i64,
    pub sucursal_adscripcion_nombre: String,
    pub sucursal_operativa_id: i64,
    pub sucursal_operativa_nombre: String,
    pub estado_empleado: String,
    pub es_cobertura_externa: bool,
    pub cubriendo_en_otra: bool,
    pub cobertura_activa: Option<CoberturaItem>,
    pub situacion_operativa: String,
    pub motivo_situacion_corto: String,
    pub tiene_restriccion: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct SucursalColumnaTablero {
    pub id: i64,
    pub codigo: String,
    pub nombre: String,
    pub direccion: String,
    pub activa: bool,
    pub adscritos_count: usize,
    pub cubriendo_aqui_count: usize,
    pub cubriendo_afuera_count: usize,
    pub disponibles_count: usize,
    pub no_disponibles_count: usize,
    pub tarjetas: Vec<EmpleadoTarjetaTablero>,
    pub personal_prestado_afuera: Vec<EmpleadoTarjetaTablero>,
}

#[derive(Debug, Clone, Serialize)]
pub struct TableroDistribucion {
    pub fecha_referencia: String,
    pub total_empleados_activos: usize,
    pub total_en_cobertura: usize,
    pub total_no_disponibles: usize,
    pub sucursales: Vec<SucursalColumnaTablero>,
    pub coberturas_activas_y_programadas: Vec<CoberturaItem>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct RegistrarCoberturaInput {
    pub empleado_id: i64,
    pub sucursal_destino_id: i64,
    pub fecha_inicio: String,
    pub fecha_fin: String,
    pub motivo: String,
    #[serde(default)]
    pub observaciones: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct MoverEmpleadoPermanenteInput {
    pub empleado_id: i64,
    pub sucursal_destino_id: i64,
    #[serde(default)]
    pub puesto_nuevo: Option<String>,
    #[serde(default)]
    pub patron_nuevo: Option<String>,
    pub fecha_movimiento: String,
    pub motivo: String,
    #[serde(default)]
    pub observaciones: String,
}

pub struct NuevoMovimientoTx<'a> {
    pub empleado_id: i64,
    pub tipo_movimiento: &'a str,
    pub sucursal_origen_id: Option<i64>,
    pub sucursal_destino_id: Option<i64>,
    pub puesto_anterior: Option<&'a str>,
    pub puesto_nuevo: Option<&'a str>,
    pub patron_anterior: Option<&'a str>,
    pub patron_nuevo: Option<&'a str>,
    pub fecha_movimiento: &'a str,
    pub motivo: &'a str,
    pub observaciones: &'a str,
    pub usuario_responsable: &'a str,
}

/// Inserta un movimiento formal en `movimientos_personal` dentro de la transacción activa.
pub fn registrar_movimiento_tx(tx: &Transaction<'_>, mov: NuevoMovimientoTx<'_>) -> AppResult<i64> {
    tx.execute(
        "INSERT INTO movimientos_personal (
            empleado_id, tipo_movimiento, sucursal_origen_id, sucursal_destino_id,
            puesto_anterior, puesto_nuevo, patron_anterior, patron_nuevo,
            fecha_movimiento, motivo, observaciones, usuario_responsable
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
        params![
            mov.empleado_id,
            mov.tipo_movimiento,
            mov.sucursal_origen_id,
            mov.sucursal_destino_id,
            mov.puesto_anterior,
            mov.puesto_nuevo,
            mov.patron_anterior,
            mov.patron_nuevo,
            mov.fecha_movimiento,
            mov.motivo,
            mov.observaciones,
            mov.usuario_responsable,
        ],
    )?;
    Ok(tx.last_insert_rowid())
}

const SELECT_COBERTURA: &str = "
    SELECT c.id, c.empleado_id, e.numero_empleado, e.nombre_completo, e.patron,
           c.sucursal_origen_id, so.nombre, c.sucursal_destino_id, sd.nombre,
           c.fecha_inicio, c.fecha_fin, c.motivo, c.observaciones, c.estado,
           c.usuario_responsable, c.created_at
    FROM coberturas_sucursal c
    JOIN empleados e ON e.id = c.empleado_id
    JOIN sucursales so ON so.id = c.sucursal_origen_id
    JOIN sucursales sd ON sd.id = c.sucursal_destino_id
";

fn map_cobertura_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<CoberturaItem> {
    Ok(CoberturaItem {
        id: r.get(0)?,
        empleado_id: r.get(1)?,
        numero_empleado: r.get(2)?,
        nombre_completo: r.get(3)?,
        patron: r.get(4)?,
        sucursal_origen_id: r.get(5)?,
        sucursal_origen_nombre: r.get(6)?,
        sucursal_destino_id: r.get(7)?,
        sucursal_destino_nombre: r.get(8)?,
        fecha_inicio: r.get(9)?,
        fecha_fin: r.get(10)?,
        motivo: r.get(11)?,
        observaciones: r.get(12)?,
        estado: r.get(13)?,
        usuario_responsable: r.get(14)?,
        created_at: r.get(15)?,
    })
}

pub fn obtener_cobertura_activa_empleado(
    conn: &Connection,
    empleado_id: i64,
    fecha_ref: &str,
) -> AppResult<Option<CoberturaItem>> {
    let mut sql = String::from(SELECT_COBERTURA);
    sql.push_str(
        " WHERE c.empleado_id = ?1
            AND c.estado IN ('ACTIVA', 'PROGRAMADA')
            AND c.fecha_inicio <= ?2 AND c.fecha_fin >= ?2
          ORDER BY c.fecha_inicio DESC, c.id DESC
          LIMIT 1",
    );
    conn.query_row(&sql, params![empleado_id, fecha_ref], map_cobertura_row)
        .optional()
        .map_err(AppError::Sqlite)
}

/// Construye el Tablero Visual de Distribución por Sucursal sin exponer detalles médicos/sensibles.
pub fn obtener_tablero_distribucion(
    conn: &Connection,
    fecha_referencia_opt: Option<&str>,
) -> AppResult<TableroDistribucion> {
    let fecha_ref = match fecha_referencia_opt.map(str::trim).filter(|s| !s.is_empty()) {
        Some(f) => parse_fecha_iso(f, "fecha_referencia")?.format("%Y-%m-%d").to_string(),
        None => Local::now().format("%Y-%m-%d").to_string(),
    };

    // 1. Cargar sucursales activas
    struct SucRow {
        id: i64,
        codigo: String,
        nombre: String,
        direccion: String,
        activa: bool,
    }
    let mut suc_stmt = conn.prepare(
        "SELECT id, codigo, nombre, direccion, activa
         FROM sucursales
         ORDER BY activa DESC, nombre ASC",
    )?;
    let suc_list = suc_stmt
        .query_map([], |r| {
            Ok(SucRow {
                id: r.get(0)?,
                codigo: r.get(1)?,
                nombre: r.get(2)?,
                direccion: r.get(3)?,
                activa: r.get::<_, i64>(4)? == 1,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    // 2. Coberturas activas/programadas vigentes
    let mut cob_sql = String::from(SELECT_COBERTURA);
    cob_sql.push_str(
        " WHERE c.estado IN ('ACTIVA', 'PROGRAMADA')
          ORDER BY c.fecha_inicio ASC, c.id ASC",
    );
    let mut cob_stmt = conn.prepare(&cob_sql)?;
    let coberturas_activas_y_programadas = cob_stmt
        .query_map([], map_cobertura_row)?
        .collect::<Result<Vec<_>, _>>()?;

    let mut cobertura_en_fecha_por_emp: HashMap<i64, CoberturaItem> = HashMap::new();
    for c in &coberturas_activas_y_programadas {
        if c.fecha_inicio <= fecha_ref && c.fecha_fin >= fecha_ref {
            cobertura_en_fecha_por_emp
                .entry(c.empleado_id)
                .or_insert_with(|| c.clone());
        }
    }

    // 3. Detectar restricciones operativas neutras (sin exponer contenido médico/conflicto)
    // Si tiene INCAPACIDAD, VACACIONES, FALTA o PERMISO_SIN_GOCE exactamente en `fecha_referencia`
    // o vacaciones planificadas vigentes (`vacaciones_plan`) en ese rango de fechas.
    let mut restriccion_por_emp: HashMap<i64, String> = HashMap::new();
    {
        let mut inc_stmt = conn.prepare(
            "SELECT empleado_id, tipo
             FROM incidencias
             WHERE fecha = ?1
               AND tipo IN ('INCAPACIDAD', 'VACACIONES', 'FALTA', 'PERMISO_SIN_GOCE')
             ORDER BY id DESC",
        )?;
        let rows = inc_stmt.query_map(params![fecha_ref], |r| {
            Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))
        })?;
        for r in rows {
            let (eid, tipo) = r?;
            restriccion_por_emp.entry(eid).or_insert_with(|| match tipo.as_str() {
                "VACACIONES" => "Vacaciones programadas".to_string(),
                "INCAPACIDAD" | "FALTA" | "PERMISO_SIN_GOCE" => {
                    "Con incidencia operativa / no disponible".to_string()
                }
                _ => "No disponible".to_string(),
            });
        }

        let mut vac_stmt = conn.prepare(
            "SELECT empleado_id, estado
             FROM vacaciones_plan
             WHERE estado IN ('PROGRAMADA', 'APROBADA', 'EN_CURSO')
               AND fecha_inicio <= ?1
               AND fecha_fin >= ?1
             ORDER BY id DESC",
        )?;
        let vac_rows = vac_stmt.query_map(params![fecha_ref], |r| {
            Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))
        })?;
        for vr in vac_rows {
            let (eid, est) = vr?;
            restriccion_por_emp.entry(eid).or_insert_with(|| {
                if est == "EN_CURSO" {
                    "De vacaciones".to_string()
                } else {
                    "Vacaciones programadas".to_string()
                }
            });
        }
    }

    // 4. Cargar empleados
    struct EmpRow {
        id: i64,
        numero_empleado: String,
        nombre_completo: String,
        puesto: String,
        patron: String,
        sucursal_id: i64,
        sucursal_nombre: String,
        estado: String,
    }
    let mut emp_stmt = conn.prepare(
        "SELECT e.id, e.numero_empleado, e.nombre_completo, e.puesto, e.patron,
                e.sucursal_id, s.nombre, e.estado
         FROM empleados e
         JOIN sucursales s ON s.id = e.sucursal_id
         ORDER BY (e.estado = 'ACTIVO') DESC, e.nombre_completo ASC",
    )?;
    let empleados = emp_stmt
        .query_map([], |r| {
            Ok(EmpRow {
                id: r.get(0)?,
                numero_empleado: r.get(1)?,
                nombre_completo: r.get(2)?,
                puesto: r.get(3)?,
                patron: r.get(4)?,
                sucursal_id: r.get(5)?,
                sucursal_nombre: r.get(6)?,
                estado: r.get(7)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut columnas_map: HashMap<i64, SucursalColumnaTablero> = HashMap::new();
    for s in &suc_list {
        columnas_map.insert(
            s.id,
            SucursalColumnaTablero {
                id: s.id,
                codigo: s.codigo.clone(),
                nombre: s.nombre.clone(),
                direccion: s.direccion.clone(),
                activa: s.activa,
                adscritos_count: 0,
                cubriendo_aqui_count: 0,
                cubriendo_afuera_count: 0,
                disponibles_count: 0,
                no_disponibles_count: 0,
                tarjetas: Vec::new(),
                personal_prestado_afuera: Vec::new(),
            },
        );
    }

    let mut total_empleados_activos = 0usize;
    let mut total_en_cobertura = 0usize;
    let mut total_no_disponibles = 0usize;

    for e in empleados {
        let es_baja = e.estado != "ACTIVO";
        if !es_baja {
            total_empleados_activos += 1;
        }
        let cob_opt = if !es_baja {
            cobertura_en_fecha_por_emp.get(&e.id).cloned()
        } else {
            None
        };
        let rest_opt = restriccion_por_emp.get(&e.id).cloned();

        let (suc_op_id, suc_op_nom, es_externa) = if let Some(ref cob) = cob_opt {
            (
                cob.sucursal_destino_id,
                cob.sucursal_destino_nombre.clone(),
                true,
            )
        } else {
            (e.sucursal_id, e.sucursal_nombre.clone(), false)
        };

        let tiene_restriccion = es_baja || rest_opt.is_some();
        let (situacion_operativa, motivo_corto) = if es_baja {
            ("BAJA".to_string(), "Empleado dado de baja".to_string())
        } else if let Some(ref r_msg) = rest_opt {
            ("NO_DISPONIBLE".to_string(), r_msg.clone())
        } else if let Some(ref cob) = cob_opt {
            (
                "CUBRIENDO_SUCURSAL".to_string(),
                format!("Cobertura hasta {}", cob.fecha_fin),
            )
        } else {
            ("DISPONIBLE".to_string(), "Disponible en sucursal".to_string())
        };

        if !es_baja && tiene_restriccion {
            total_no_disponibles += 1;
        }
        if es_externa {
            total_en_cobertura += 1;
        }

        // Contar adscripción administrativa en sucursal de origen (solo activos para adscritos operativos)
        if let Some(col_origen) = columnas_map.get_mut(&e.sucursal_id) {
            if !es_baja {
                col_origen.adscritos_count += 1;
            }
        }

        let tarjeta = EmpleadoTarjetaTablero {
            id: e.id,
            numero_empleado: e.numero_empleado,
            nombre_completo: e.nombre_completo,
            puesto: e.puesto,
            patron: e.patron,
            sucursal_adscripcion_id: e.sucursal_id,
            sucursal_adscripcion_nombre: e.sucursal_nombre,
            sucursal_operativa_id: suc_op_id,
            sucursal_operativa_nombre: suc_op_nom,
            estado_empleado: e.estado,
            es_cobertura_externa: es_externa,
            cubriendo_en_otra: es_externa,
            cobertura_activa: cob_opt.clone(),
            situacion_operativa: situacion_operativa.clone(),
            motivo_situacion_corto: motivo_corto,
            tiene_restriccion,
        };

        if es_externa {
            if let Some(col_origen) = columnas_map.get_mut(&e.sucursal_id) {
                col_origen.cubriendo_afuera_count += 1;
                col_origen.personal_prestado_afuera.push(tarjeta.clone());
            }
            if let Some(col_dest) = columnas_map.get_mut(&suc_op_id) {
                col_dest.cubriendo_aqui_count += 1;
                if !tiene_restriccion {
                    col_dest.disponibles_count += 1;
                } else {
                    col_dest.no_disponibles_count += 1;
                }
                col_dest.tarjetas.push(tarjeta);
            }
        } else if let Some(col) = columnas_map.get_mut(&e.sucursal_id) {
            if !es_baja {
                if !tiene_restriccion {
                    col.disponibles_count += 1;
                } else {
                    col.no_disponibles_count += 1;
                }
            }
            col.tarjetas.push(tarjeta);
        }
    }

    let mut sucursales = Vec::new();
    for s in suc_list {
        if let Some(col) = columnas_map.remove(&s.id) {
            if col.activa || !col.tarjetas.is_empty() {
                sucursales.push(col);
            }
        }
    }

    Ok(TableroDistribucion {
        fecha_referencia: fecha_ref,
        total_empleados_activos,
        total_en_cobertura,
        total_no_disponibles,
        sucursales,
        coberturas_activas_y_programadas,
    })
}

/// Registra una cobertura temporal entre sucursales SIN alterar `empleados.sucursal_id`,
/// dejando rastro automático en el expediente y en `audit_log`.
pub fn registrar_cobertura_sucursal(
    conn: &mut Connection,
    input: RegistrarCoberturaInput,
    usuario: &str,
) -> AppResult<CoberturaItem> {
    let motivo = input.motivo.trim().to_string();
    if motivo.is_empty() {
        return Err(AppError::Validacion(
            "El motivo de la cobertura temporal es obligatorio".into(),
        ));
    }
    let f_ini = parse_fecha_iso(&input.fecha_inicio, "fecha_inicio")?;
    let f_fin = parse_fecha_iso(&input.fecha_fin, "fecha_fin")?;
    if f_fin < f_ini {
        return Err(AppError::Validacion(
            "La fecha de término de cobertura no puede ser anterior al inicio".into(),
        ));
    }
    let f_ini_str = f_ini.format("%Y-%m-%d").to_string();
    let f_fin_str = f_fin.format("%Y-%m-%d").to_string();
    let obs = input.observaciones.trim().to_string();

    let tx = conn.transaction()?;

    let (estado_emp, origen_id, origen_nom, emp_nom): (String, i64, String, String) = tx
        .query_row(
            "SELECT e.estado, e.sucursal_id, s.nombre, e.nombre_completo
             FROM empleados e
             JOIN sucursales s ON s.id = e.sucursal_id
             WHERE e.id = ?1",
            params![input.empleado_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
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
            "No se puede asignar cobertura a un empleado dado de BAJA".into(),
        ));
    }
    if origen_id == input.sucursal_destino_id {
        return Err(AppError::Validacion(
            "La sucursal de destino debe ser distinta a la sucursal de adscripción actual".into(),
        ));
    }

    let (dest_activa, dest_nom): (i64, String) = tx
        .query_row(
            "SELECT activa, nombre FROM sucursales WHERE id = ?1",
            params![input.sucursal_destino_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => AppError::NoEncontrado(format!(
                "Sucursal destino {} no encontrada",
                input.sucursal_destino_id
            )),
            other => AppError::Sqlite(other),
        })?;
    if dest_activa == 0 {
        return Err(AppError::ReglaNegocio(
            "No se puede asignar cobertura a una sucursal inactiva".into(),
        ));
    }

    // Impedir coberturas empalmadas activas/programadas
    let solape: i64 = tx.query_row(
        "SELECT COUNT(*)
         FROM coberturas_sucursal
         WHERE empleado_id = ?1
           AND estado IN ('ACTIVA', 'PROGRAMADA')
           AND fecha_inicio <= ?3
           AND fecha_fin >= ?2",
        params![input.empleado_id, f_ini_str, f_fin_str],
        |r| r.get(0),
    )?;
    if solape > 0 {
        return Err(AppError::ReglaNegocio(
            "El empleado ya tiene una cobertura activa o programada que se empalma con esas fechas"
                .into(),
        ));
    }

    let hoy = Local::now().format("%Y-%m-%d").to_string();
    let estado_cob = if f_ini_str > hoy {
        "PROGRAMADA"
    } else {
        "ACTIVA"
    };

    tx.execute(
        "INSERT INTO coberturas_sucursal (
            empleado_id, sucursal_origen_id, sucursal_destino_id,
            fecha_inicio, fecha_fin, motivo, observaciones, estado, usuario_responsable
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            input.empleado_id,
            origen_id,
            input.sucursal_destino_id,
            f_ini_str,
            f_fin_str,
            motivo,
            obs,
            estado_cob,
            usuario,
        ],
    )?;
    let cob_id = tx.last_insert_rowid();

    let desc_ev = format!(
        "Cobertura temporal de {origen_nom} hacia {dest_nom} ({f_ini_str} al {f_fin_str}). Mantiene adscripción en {origen_nom}."
    );
    registrar_acontecimiento_tx(
        &tx,
        NuevoAcontecimientoAuto {
            empleado_id: input.empleado_id,
            fecha_acontecimiento: &f_ini_str,
            categoria: "MOVIMIENTO_LABORAL",
            subtipo: "COBERTURA_TEMPORAL",
            titulo: &format!("Cobertura temporal en {dest_nom}"),
            descripcion: &desc_ev,
            motivo: &motivo,
            observaciones: &obs,
            es_sensible: false,
            usuario_responsable: usuario,
            fuente_tabla: "coberturas_sucursal",
            fuente_id: Some(cob_id),
            clave_unica: format!("AUTO:coberturas_sucursal:{cob_id}"),
        },
    )?;

    registrar_auditoria(
        &tx,
        "coberturas_sucursal",
        Some(cob_id),
        "REGISTRAR_COBERTURA",
        &motivo,
        None,
        Some(
            &serde_json::json!({
                "empleado": emp_nom,
                "origen_id": origen_id,
                "destino_id": input.sucursal_destino_id,
                "fecha_inicio": f_ini_str,
                "fecha_fin": f_fin_str,
                "estado": estado_cob
            })
            .to_string(),
        ),
        usuario,
    )?;

    tx.commit()?;
    obtener_cobertura_por_id(conn, cob_id)
}

/// Finaliza o cancela una cobertura temporal abierta.
pub fn cerrar_cobertura_sucursal(
    conn: &mut Connection,
    cobertura_id: i64,
    nuevo_estado: &str,
    motivo: &str,
    usuario: &str,
) -> AppResult<CoberturaItem> {
    let est = nuevo_estado.trim().to_uppercase();
    if !matches!(est.as_str(), "FINALIZADA" | "CANCELADA") {
        return Err(AppError::Validacion(
            "El estado de cierre debe ser FINALIZADA o CANCELADA".into(),
        ));
    }
    let mot = motivo.trim();
    if mot.is_empty() {
        return Err(AppError::Validacion(
            "El motivo para finalizar/cancelar la cobertura es obligatorio".into(),
        ));
    }

    let actual = obtener_cobertura_por_id(conn, cobertura_id)?;
    if !matches!(actual.estado.as_str(), "ACTIVA" | "PROGRAMADA") {
        return Err(AppError::ReglaNegocio(format!(
            "La cobertura #{cobertura_id} ya está en estado {}",
            actual.estado
        )));
    }

    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE coberturas_sucursal
         SET estado = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?2",
        params![est, cobertura_id],
    )?;

    registrar_auditoria(
        &tx,
        "coberturas_sucursal",
        Some(cobertura_id),
        "CERRAR_COBERTURA",
        mot,
        Some(&serde_json::json!({"estado": actual.estado}).to_string()),
        Some(&serde_json::json!({"estado": est}).to_string()),
        usuario,
    )?;
    tx.commit()?;
    obtener_cobertura_por_id(conn, cobertura_id)
}

/// Realiza un movimiento permanente de adscripción (cambio de sucursal, y opcionalmente puesto o patrón),
/// preservando historial en `movimientos_personal`, expediente y `audit_log`.
pub fn mover_empleado_permanente(
    conn: &mut Connection,
    input: MoverEmpleadoPermanenteInput,
    usuario: &str,
) -> AppResult<MovimientoPersonalItem> {
    let motivo = input.motivo.trim().to_string();
    if motivo.is_empty() {
        return Err(AppError::Validacion(
            "El motivo del movimiento permanente es obligatorio".into(),
        ));
    }
    let fecha = parse_fecha_iso(&input.fecha_movimiento, "fecha_movimiento")?
        .format("%Y-%m-%d")
        .to_string();
    let obs = input.observaciones.trim().to_string();

    let tx = conn.transaction()?;
    let (estado_emp, orig_suc_id, orig_suc_nom, orig_puesto, orig_patron): (
        String,
        i64,
        String,
        String,
        String,
    ) = tx
        .query_row(
            "SELECT e.estado, e.sucursal_id, s.nombre, e.puesto, e.patron
             FROM empleados e
             JOIN sucursales s ON s.id = e.sucursal_id
             WHERE e.id = ?1",
            params![input.empleado_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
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
            "No se puede trasladar permanentemente a un empleado dado de BAJA".into(),
        ));
    }

    let (dest_activa, dest_suc_nom): (i64, String) = tx
        .query_row(
            "SELECT activa, nombre FROM sucursales WHERE id = ?1",
            params![input.sucursal_destino_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => AppError::NoEncontrado(format!(
                "Sucursal destino {} no encontrada",
                input.sucursal_destino_id
            )),
            other => AppError::Sqlite(other),
        })?;
    if dest_activa == 0 {
        return Err(AppError::ReglaNegocio(
            "No se puede trasladar un empleado a una sucursal inactiva".into(),
        ));
    }

    let puesto_nuevo = input
        .puesto_nuevo
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&orig_puesto)
        .to_string();

    let patron_nuevo = match input
        .patron_nuevo
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(p) => validar_patron(p)?,
        None => orig_patron.clone(),
    };

    let cambio_suc = orig_suc_id != input.sucursal_destino_id;
    let cambio_puesto = puesto_nuevo != orig_puesto;
    let cambio_patron = patron_nuevo != orig_patron;

    if !cambio_suc && !cambio_puesto && !cambio_patron {
        return Err(AppError::Validacion(
            "El movimiento permanente debe cambiar la sucursal, el puesto o el patrón".into(),
        ));
    }

    if cambio_suc {
        let cob_abiertas: i64 = tx.query_row(
            "SELECT COUNT(*) FROM coberturas_sucursal
             WHERE empleado_id = ?1 AND estado IN ('ACTIVA', 'PROGRAMADA')",
            params![input.empleado_id],
            |r| r.get(0),
        )?;
        if cob_abiertas > 0 {
            return Err(AppError::ReglaNegocio(
                "Finaliza o cancela primero la cobertura temporal activa/programada antes de cambiar la adscripción permanente"
                    .into(),
            ));
        }
    }

    tx.execute(
        "UPDATE empleados
         SET sucursal_id = ?1, puesto = ?2, patron = ?3,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?4",
        params![
            input.sucursal_destino_id,
            puesto_nuevo,
            patron_nuevo,
            input.empleado_id
        ],
    )?;

    let mut primer_mov_id = 0i64;
    if cambio_suc {
        let mid = registrar_movimiento_tx(
            &tx,
            NuevoMovimientoTx {
                empleado_id: input.empleado_id,
                tipo_movimiento: "CAMBIO_SUCURSAL",
                sucursal_origen_id: Some(orig_suc_id),
                sucursal_destino_id: Some(input.sucursal_destino_id),
                puesto_anterior: None,
                puesto_nuevo: None,
                patron_anterior: None,
                patron_nuevo: None,
                fecha_movimiento: &fecha,
                motivo: &motivo,
                observaciones: &obs,
                usuario_responsable: usuario,
            },
        )?;
        if primer_mov_id == 0 {
            primer_mov_id = mid;
        }
        registrar_acontecimiento_tx(
            &tx,
            NuevoAcontecimientoAuto {
                empleado_id: input.empleado_id,
                fecha_acontecimiento: &fecha,
                categoria: "MOVIMIENTO_LABORAL",
                subtipo: "CAMBIO_SUCURSAL",
                titulo: &format!("Cambio de adscripción a {dest_suc_nom}"),
                descripcion: &format!("Traslado permanente de {orig_suc_nom} a {dest_suc_nom}"),
                motivo: &motivo,
                observaciones: &obs,
                es_sensible: false,
                usuario_responsable: usuario,
                fuente_tabla: "movimientos_personal",
                fuente_id: Some(mid),
                clave_unica: format!("AUTO:movimientos_personal:{mid}"),
            },
        )?;
    }

    if cambio_puesto {
        let mid = registrar_movimiento_tx(
            &tx,
            NuevoMovimientoTx {
                empleado_id: input.empleado_id,
                tipo_movimiento: "CAMBIO_PUESTO",
                sucursal_origen_id: Some(orig_suc_id),
                sucursal_destino_id: Some(input.sucursal_destino_id),
                puesto_anterior: Some(&orig_puesto),
                puesto_nuevo: Some(&puesto_nuevo),
                patron_anterior: None,
                patron_nuevo: None,
                fecha_movimiento: &fecha,
                motivo: &motivo,
                observaciones: &obs,
                usuario_responsable: usuario,
            },
        )?;
        if primer_mov_id == 0 {
            primer_mov_id = mid;
        }
        registrar_acontecimiento_tx(
            &tx,
            NuevoAcontecimientoAuto {
                empleado_id: input.empleado_id,
                fecha_acontecimiento: &fecha,
                categoria: "MOVIMIENTO_LABORAL",
                subtipo: "CAMBIO_PUESTO",
                titulo: &format!("Cambio de puesto: {puesto_nuevo}"),
                descripcion: &format!("Puesto anterior: {orig_puesto} -> Nuevo: {puesto_nuevo}"),
                motivo: &motivo,
                observaciones: &obs,
                es_sensible: false,
                usuario_responsable: usuario,
                fuente_tabla: "movimientos_personal",
                fuente_id: Some(mid),
                clave_unica: format!("AUTO:movimientos_personal:{mid}"),
            },
        )?;
    }

    if cambio_patron {
        let mid = registrar_movimiento_tx(
            &tx,
            NuevoMovimientoTx {
                empleado_id: input.empleado_id,
                tipo_movimiento: "CAMBIO_PATRON",
                sucursal_origen_id: None,
                sucursal_destino_id: None,
                puesto_anterior: None,
                puesto_nuevo: None,
                patron_anterior: Some(&orig_patron),
                patron_nuevo: Some(&patron_nuevo),
                fecha_movimiento: &fecha,
                motivo: &motivo,
                observaciones: &obs,
                usuario_responsable: usuario,
            },
        )?;
        if primer_mov_id == 0 {
            primer_mov_id = mid;
        }
        registrar_acontecimiento_tx(
            &tx,
            NuevoAcontecimientoAuto {
                empleado_id: input.empleado_id,
                fecha_acontecimiento: &fecha,
                categoria: "MOVIMIENTO_LABORAL",
                subtipo: "CAMBIO_PATRON",
                titulo: &format!("Cambio de patrón: {patron_nuevo}"),
                descripcion: &format!("Patrón anterior: {orig_patron} -> Nuevo: {patron_nuevo}"),
                motivo: &motivo,
                observaciones: &obs,
                es_sensible: false,
                usuario_responsable: usuario,
                fuente_tabla: "movimientos_personal",
                fuente_id: Some(mid),
                clave_unica: format!("AUTO:movimientos_personal:{mid}"),
            },
        )?;
    }

    registrar_auditoria(
        &tx,
        "empleados",
        Some(input.empleado_id),
        "MOVIMIENTO_PERMANENTE",
        &motivo,
        Some(
            &serde_json::json!({
                "sucursal_id": orig_suc_id,
                "puesto": orig_puesto,
                "patron": orig_patron
            })
            .to_string(),
        ),
        Some(
            &serde_json::json!({
                "sucursal_id": input.sucursal_destino_id,
                "puesto": puesto_nuevo,
                "patron": patron_nuevo
            })
            .to_string(),
        ),
        usuario,
    )?;

    tx.commit()?;
    obtener_movimiento_por_id(conn, primer_mov_id)
}

fn obtener_cobertura_por_id(conn: &Connection, id: i64) -> AppResult<CoberturaItem> {
    let mut sql = String::from(SELECT_COBERTURA);
    sql.push_str(" WHERE c.id = ?1");
    conn.query_row(&sql, params![id], map_cobertura_row)
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => {
                AppError::NoEncontrado(format!("Cobertura {id} no encontrada"))
            }
            other => AppError::Sqlite(other),
        })
}

fn obtener_movimiento_por_id(conn: &Connection, id: i64) -> AppResult<MovimientoPersonalItem> {
    conn.query_row(
        "SELECT m.id, m.empleado_id, e.numero_empleado, e.nombre_completo, m.tipo_movimiento,
                m.sucursal_origen_id, so.nombre, m.sucursal_destino_id, sd.nombre,
                m.puesto_anterior, m.puesto_nuevo, m.patron_anterior, m.patron_nuevo,
                m.fecha_movimiento, m.motivo, m.observaciones, m.usuario_responsable, m.created_at
         FROM movimientos_personal m
         JOIN empleados e ON e.id = m.empleado_id
         LEFT JOIN sucursales so ON so.id = m.sucursal_origen_id
         LEFT JOIN sucursales sd ON sd.id = m.sucursal_destino_id
         WHERE m.id = ?1",
        params![id],
        |r| {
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
        },
    )
    .map_err(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => {
            AppError::NoEncontrado(format!("Movimiento {id} no encontrado"))
        }
        other => AppError::Sqlite(other),
    })
}
