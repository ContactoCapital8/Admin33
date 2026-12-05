use std::collections::HashMap;

use chrono::{Datelike, Local, NaiveDate};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::domain::audit::registrar_auditoria;
use crate::domain::expediente::{
    eliminar_acontecimientos_fuente_tx, registrar_acontecimiento_tx, NuevoAcontecimientoAuto,
};
use crate::domain::incidencias::{crear_incidencia_con_usuario, CrearIncidenciaInput};
use crate::domain::parse_fecha_iso;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VacacionPlanDetalle {
    pub id: i64,
    pub empleado_id: i64,
    pub numero_empleado: String,
    pub nombre_completo: String,
    pub puesto: String,
    pub patron: String,
    pub sucursal_id: i64,
    pub sucursal_nombre: String,
    pub anio_correspondiente: i32,
    pub fecha_inicio: String,
    pub fecha_fin: String,
    pub dias_solicitados: i64,
    pub prima_vacacional_incluida: bool,
    pub estado: String,
    pub cubierto_por_empleado_id: Option<i64>,
    pub cubierto_por_nombre: Option<String>,
    pub motivo: String,
    pub observaciones: String,
    pub incidencia_sincronizada_id: Option<i64>,
    pub usuario_responsable: String,
    pub aprobado_por: Option<String>,
    pub traslape_sucursal_count: usize,
    pub traslape_sucursal_nombres: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct SaldoVacacionesEmpleado {
    pub empleado_id: i64,
    pub numero_empleado: String,
    pub nombre_completo: String,
    pub puesto: String,
    pub patron: String,
    pub sucursal_id: i64,
    pub sucursal_nombre: String,
    pub fecha_ingreso: String,
    pub anios_antiguedad: i32,
    pub dias_derecho_lft: i64,
    pub dias_programados: i64,
    pub dias_disfrutados: i64,
    pub dias_disponibles: i64,
    pub excede_saldo: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct TableroVacacionesResumen {
    pub anio: i32,
    pub fecha_hoy: String,
    pub total_empleados_activos: usize,
    pub total_planes_activos: usize,
    pub en_curso_hoy_count: usize,
    pub programadas_o_aprobadas_count: usize,
    pub traslapes_sucursal_count: usize,
    pub pendientes_sincronizar_nomina: usize,
    pub saldos: Vec<SaldoVacacionesEmpleado>,
    pub planes: Vec<VacacionPlanDetalle>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ProgramarVacacionesInput {
    pub empleado_id: i64,
    pub fecha_inicio: String,
    pub fecha_fin: String,
    pub dias_solicitados: i64,
    #[serde(default)]
    pub prima_vacacional_incluida: bool,
    #[serde(default)]
    pub aprobar_inmediato: bool,
    #[serde(default)]
    pub cubierto_por_empleado_id: Option<i64>,
    #[serde(default = "default_motivo_vac")]
    pub motivo: String,
    #[serde(default)]
    pub observaciones: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ReprogramarVacacionesInput {
    pub id: i64,
    pub fecha_inicio: String,
    pub fecha_fin: String,
    pub dias_solicitados: i64,
    #[serde(default)]
    pub cubierto_por_empleado_id: Option<i64>,
    #[serde(default)]
    pub observaciones: String,
}

fn default_motivo_vac() -> String {
    "Periodo vacacional".into()
}

/// Calcula los días de vacaciones correspondientes según la Ley Federal del Trabajo (México).
pub fn dias_lft_por_antiguedad(anios_cumplidos: i32) -> i64 {
    if anios_cumplidos <= 1 {
        12
    } else if anios_cumplidos == 2 {
        14
    } else if anios_cumplidos == 3 {
        16
    } else if anios_cumplidos == 4 {
        18
    } else if anios_cumplidos == 5 {
        20
    } else {
        let bloque = ((anios_cumplidos - 1) / 5) as i64;
        20 + bloque * 2
    }
}

fn anios_antiguedad_en_anio(fecha_ingreso: &str, anio_objetivo: i32) -> i32 {
    let Ok(fing) = NaiveDate::parse_from_str(fecha_ingreso.trim(), "%Y-%m-%d") else {
        return 1;
    };
    let diff = anio_objetivo - fing.year();
    if diff < 1 {
        1
    } else {
        diff
    }
}

fn validar_estado_vacaciones(raw: &str) -> AppResult<&'static str> {
    match raw.trim().to_uppercase().as_str() {
        "PROGRAMADA" => Ok("PROGRAMADA"),
        "APROBADA" => Ok("APROBADA"),
        "EN_CURSO" => Ok("EN_CURSO"),
        "COMPLETADA" => Ok("COMPLETADA"),
        "CANCELADA" => Ok("CANCELADA"),
        _ => Err(AppError::Validacion(
            "Estado vacacional inválido (usa PROGRAMADA, APROBADA, EN_CURSO, COMPLETADA o CANCELADA)"
                .into(),
        )),
    }
}

const SELECT_VACACION: &str = "
    SELECT v.id, v.empleado_id, e.numero_empleado, e.nombre_completo, e.puesto, e.patron,
           v.sucursal_id, s.nombre, v.anio_correspondiente, v.fecha_inicio, v.fecha_fin,
           v.dias_solicitados, v.prima_vacacional_incluida, v.estado,
           v.cubierto_por_empleado_id, ec.nombre_completo, v.motivo, v.observaciones,
           v.incidencia_sincronizada_id, v.usuario_responsable, v.aprobado_por,
           v.created_at, v.updated_at
    FROM vacaciones_plan v
    JOIN empleados e ON e.id = v.empleado_id
    JOIN sucursales s ON s.id = v.sucursal_id
    LEFT JOIN empleados ec ON ec.id = v.cubierto_por_empleado_id
";

fn map_vacacion_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<VacacionPlanDetalle> {
    Ok(VacacionPlanDetalle {
        id: r.get(0)?,
        empleado_id: r.get(1)?,
        numero_empleado: r.get(2)?,
        nombre_completo: r.get(3)?,
        puesto: r.get(4)?,
        patron: r.get(5)?,
        sucursal_id: r.get(6)?,
        sucursal_nombre: r.get(7)?,
        anio_correspondiente: r.get(8)?,
        fecha_inicio: r.get(9)?,
        fecha_fin: r.get(10)?,
        dias_solicitados: r.get(11)?,
        prima_vacacional_incluida: r.get::<_, i64>(12)? != 0,
        estado: r.get(13)?,
        cubierto_por_empleado_id: r.get(14)?,
        cubierto_por_nombre: r.get(15)?,
        motivo: r.get(16)?,
        observaciones: r.get(17)?,
        incidencia_sincronizada_id: r.get(18)?,
        usuario_responsable: r.get(19)?,
        aprobado_por: r.get(20)?,
        traslape_sucursal_count: 0,
        traslape_sucursal_nombres: Vec::new(),
        created_at: r.get(21)?,
        updated_at: r.get(22)?,
    })
}

pub fn obtener_vacacion_detalle(conn: &Connection, id: i64) -> AppResult<VacacionPlanDetalle> {
    let mut sql = String::from(SELECT_VACACION);
    sql.push_str(" WHERE v.id = ?1");
    conn.query_row(&sql, params![id], map_vacacion_row)
        .optional()?
        .ok_or_else(|| AppError::NoEncontrado(format!("Plan vacacional {id} no encontrado")))
}

/// Obtiene el tablero anual de planificación de vacaciones (saldos LFT, planes y detección de traslapes).
pub fn obtener_planificacion_vacaciones(
    conn: &Connection,
    anio: Option<i32>,
    sucursal_id: Option<i64>,
) -> AppResult<TableroVacacionesResumen> {
    let hoy = Local::now().format("%Y-%m-%d").to_string();
    let anio_ref = anio.unwrap_or_else(|| Local::now().year());

    // 1. Cargar empleados activos
    struct EmpVacRow {
        id: i64,
        numero: String,
        nombre: String,
        puesto: String,
        patron: String,
        sucursal_id: i64,
        sucursal_nombre: String,
        fecha_ingreso: String,
    }
    let mut sql_emp = String::from(
        "SELECT e.id, e.numero_empleado, e.nombre_completo, e.puesto, e.patron,
                e.sucursal_id, s.nombre, e.fecha_ingreso
         FROM empleados e
         JOIN sucursales s ON s.id = e.sucursal_id
         WHERE e.estado = 'ACTIVO'",
    );
    let mut emp_params: Vec<rusqlite::types::Value> = Vec::new();
    if let Some(sid) = sucursal_id {
        sql_emp.push_str(" AND e.sucursal_id = ?");
        emp_params.push(rusqlite::types::Value::Integer(sid));
    }
    sql_emp.push_str(" ORDER BY s.nombre ASC, e.nombre_completo ASC");

    let mut emp_stmt = conn.prepare(&sql_emp)?;
    let empleados = emp_stmt
        .query_map(rusqlite::params_from_iter(emp_params), |r| {
            Ok(EmpVacRow {
                id: r.get(0)?,
                numero: r.get(1)?,
                nombre: r.get(2)?,
                puesto: r.get(3)?,
                patron: r.get(4)?,
                sucursal_id: r.get(5)?,
                sucursal_nombre: r.get(6)?,
                fecha_ingreso: r.get(7)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    // 2. Cargar planes del año (o que toquen ese año)
    let mut sql_planes = String::from(SELECT_VACACION);
    sql_planes.push_str(
        " WHERE (v.anio_correspondiente = ?1 OR substr(v.fecha_inicio, 1, 4) = ?2 OR substr(v.fecha_fin, 1, 4) = ?2)",
    );
    let mut plan_params: Vec<rusqlite::types::Value> = vec![
        rusqlite::types::Value::Integer(anio_ref as i64),
        rusqlite::types::Value::Text(anio_ref.to_string()),
    ];
    if let Some(sid) = sucursal_id {
        sql_planes.push_str(" AND v.sucursal_id = ?");
        plan_params.push(rusqlite::types::Value::Integer(sid));
    }
    sql_planes.push_str(" ORDER BY v.fecha_inicio ASC, v.id DESC");

    let mut plan_stmt = conn.prepare(&sql_planes)?;
    let mut planes = plan_stmt
        .query_map(rusqlite::params_from_iter(plan_params), map_vacacion_row)?
        .collect::<Result<Vec<_>, _>>()?;

    // 3. Detectar traslapes entre compañeros de la misma sucursal (estado != CANCELADA)
    let snapshot_para_traslape: Vec<(i64, i64, i64, String, String, String, String)> = planes
        .iter()
        .filter(|p| p.estado != "CANCELADA")
        .map(|p| {
            (
                p.id,
                p.empleado_id,
                p.sucursal_id,
                p.fecha_inicio.clone(),
                p.fecha_fin.clone(),
                p.nombre_completo.clone(),
                p.estado.clone(),
            )
        })
        .collect();

    let mut traslapes_sucursal_count = 0usize;
    let mut programados_por_emp: HashMap<i64, i64> = HashMap::new();
    let mut disfrutados_por_emp: HashMap<i64, i64> = HashMap::new();
    let mut total_planes_activos = 0usize;
    let mut en_curso_hoy_count = 0usize;
    let mut programadas_o_aprobadas_count = 0usize;
    let mut pendientes_sincronizar_nomina = 0usize;

    for p in &mut planes {
        if p.estado == "CANCELADA" {
            continue;
        }
        total_planes_activos += 1;
        if p.estado == "EN_CURSO" || (p.estado == "APROBADA" && p.fecha_inicio <= hoy && p.fecha_fin >= hoy) {
            en_curso_hoy_count += 1;
        }
        if p.estado == "PROGRAMADA" || p.estado == "APROBADA" {
            programadas_o_aprobadas_count += 1;
        }
        if p.incidencia_sincronizada_id.is_none() && (p.estado == "APROBADA" || p.estado == "EN_CURSO" || p.estado == "COMPLETADA") {
            pendientes_sincronizar_nomina += 1;
        }

        if p.anio_correspondiente == anio_ref {
            match p.estado.as_str() {
                "PROGRAMADA" | "APROBADA" => {
                    *programados_por_emp.entry(p.empleado_id).or_insert(0) += p.dias_solicitados;
                }
                "EN_CURSO" | "COMPLETADA" => {
                    *disfrutados_por_emp.entry(p.empleado_id).or_insert(0) += p.dias_solicitados;
                }
                _ => {}
            }
        }

        let mut traslapes_nom: Vec<String> = Vec::new();
        for (oid, oeid, osid, oini, ofin, onom, _) in &snapshot_para_traslape {
            if *oid != p.id
                && *oeid != p.empleado_id
                && *osid == p.sucursal_id
                && *oini <= p.fecha_fin
                && *ofin >= p.fecha_inicio
            {
                traslapes_nom.push(onom.clone());
            }
        }
        if !traslapes_nom.is_empty() {
            traslapes_sucursal_count += 1;
        }
        p.traslape_sucursal_count = traslapes_nom.len();
        p.traslape_sucursal_nombres = traslapes_nom;
    }

    // 4. Armar saldos LFT por empleado
    let saldos: Vec<SaldoVacacionesEmpleado> = empleados
        .iter()
        .map(|e| {
            let anios = anios_antiguedad_en_anio(&e.fecha_ingreso, anio_ref);
            let derecho = dias_lft_por_antiguedad(anios);
            let prog = *programados_por_emp.get(&e.id).unwrap_or(&0);
            let disfr = *disfrutados_por_emp.get(&e.id).unwrap_or(&0);
            let usados = prog + disfr;
            SaldoVacacionesEmpleado {
                empleado_id: e.id,
                numero_empleado: e.numero.clone(),
                nombre_completo: e.nombre.clone(),
                puesto: e.puesto.clone(),
                patron: e.patron.clone(),
                sucursal_id: e.sucursal_id,
                sucursal_nombre: e.sucursal_nombre.clone(),
                fecha_ingreso: e.fecha_ingreso.clone(),
                anios_antiguedad: anios,
                dias_derecho_lft: derecho,
                dias_programados: prog,
                dias_disfrutados: disfr,
                dias_disponibles: (derecho - usados).max(0),
                excede_saldo: usados > derecho,
            }
        })
        .collect();

    Ok(TableroVacacionesResumen {
        anio: anio_ref,
        fecha_hoy: hoy,
        total_empleados_activos: empleados.len(),
        total_planes_activos,
        en_curso_hoy_count,
        programadas_o_aprobadas_count,
        traslapes_sucursal_count,
        pendientes_sincronizar_nomina,
        saldos,
        planes,
    })
}

/// Programa un periodo de vacaciones, verifica no-empalme del empleado y deja rastro en Expediente.
pub fn programar_vacaciones(
    conn: &mut Connection,
    input: ProgramarVacacionesInput,
    usuario: &str,
) -> AppResult<VacacionPlanDetalle> {
    let f_ini = parse_fecha_iso(&input.fecha_inicio, "fecha_inicio")?;
    let f_fin = parse_fecha_iso(&input.fecha_fin, "fecha_fin")?;
    if f_fin < f_ini {
        return Err(AppError::Validacion(
            "La fecha de término de vacaciones no puede ser anterior al inicio".into(),
        ));
    }
    if input.dias_solicitados <= 0 {
        return Err(AppError::Validacion(
            "Los días de vacaciones solicitados deben ser mayores a cero".into(),
        ));
    }
    let dias_calendario = (f_fin - f_ini).num_days() + 1;
    if input.dias_solicitados > dias_calendario {
        return Err(AppError::Validacion(format!(
            "Los días solicitados ({}) no pueden exceder los días calendario del rango ({dias_calendario})",
            input.dias_solicitados
        )));
    }

    let motivo = if input.motivo.trim().is_empty() {
        default_motivo_vac()
    } else {
        input.motivo.trim().to_string()
    };
    let obs = input.observaciones.trim().to_string();
    let f_ini_str = f_ini.format("%Y-%m-%d").to_string();
    let f_fin_str = f_fin.format("%Y-%m-%d").to_string();
    let anio = f_ini.year();

    let tx = conn.transaction()?;

    let (emp_estado, suc_id, suc_nom, emp_nom): (String, i64, String, String) = tx
        .query_row(
            "SELECT e.estado, e.sucursal_id, s.nombre, e.nombre_completo
             FROM empleados e
             JOIN sucursales s ON s.id = e.sucursal_id
             WHERE e.id = ?1",
            params![input.empleado_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => {
                AppError::NoEncontrado(format!("Empleado {} no encontrado", input.empleado_id))
            }
            other => AppError::Sqlite(other),
        })?;

    if emp_estado != "ACTIVO" {
        return Err(AppError::ReglaNegocio(
            "No se pueden programar vacaciones a un empleado dado de BAJA".into(),
        ));
    }

    if let Some(cub_id) = input.cubierto_por_empleado_id {
        if cub_id == input.empleado_id {
            return Err(AppError::Validacion(
                "El empleado no puede cubrir sus propias vacaciones".into(),
            ));
        }
        let cub_estado: Option<String> = tx
            .query_row(
                "SELECT estado FROM empleados WHERE id = ?1",
                params![cub_id],
                |r| r.get(0),
            )
            .optional()?;
        match cub_estado.as_deref() {
            Some("ACTIVO") => {}
            Some(_) => {
                return Err(AppError::ReglaNegocio(
                    "El empleado designado como cobertura está dado de BAJA".into(),
                ));
            }
            None => {
                return Err(AppError::NoEncontrado(format!(
                    "Empleado cobertura {cub_id} no encontrado"
                )));
            }
        }
    }

    // Impedir traslape para el mismo empleado
    let solape_emp: i64 = tx.query_row(
        "SELECT COUNT(*)
         FROM vacaciones_plan
         WHERE empleado_id = ?1
           AND estado != 'CANCELADA'
           AND fecha_inicio <= ?3
           AND fecha_fin >= ?2",
        params![input.empleado_id, f_ini_str, f_fin_str],
        |r| r.get(0),
    )?;
    if solape_emp > 0 {
        return Err(AppError::ReglaNegocio(
            "El empleado ya tiene otro periodo vacacional registrado en esas fechas".into(),
        ));
    }

    let estado = if input.aprobar_inmediato {
        "APROBADA"
    } else {
        "PROGRAMADA"
    };
    let aprobado_por = if input.aprobar_inmediato {
        Some(usuario)
    } else {
        None
    };

    tx.execute(
        "INSERT INTO vacaciones_plan (
            empleado_id, sucursal_id, anio_correspondiente, fecha_inicio, fecha_fin,
            dias_solicitados, prima_vacacional_incluida, estado, cubierto_por_empleado_id,
            motivo, observaciones, usuario_responsable, aprobado_por
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
        params![
            input.empleado_id,
            suc_id,
            anio,
            f_ini_str,
            f_fin_str,
            input.dias_solicitados,
            if input.prima_vacacional_incluida { 1 } else { 0 },
            estado,
            input.cubierto_por_empleado_id,
            motivo,
            obs,
            usuario,
            aprobado_por,
        ],
    )?;
    let vac_id = tx.last_insert_rowid();

    registrar_acontecimiento_tx(
        &tx,
        NuevoAcontecimientoAuto {
            empleado_id: input.empleado_id,
            fecha_acontecimiento: &f_ini_str,
            categoria: "SITUACION_ADMINISTRATIVA",
            subtipo: "VACACIONES_PROGRAMADAS",
            titulo: &format!("Vacaciones ({} días) · {estado}", input.dias_solicitados),
            descripcion: &format!(
                "Periodo vacacional del {f_ini_str} al {f_fin_str} en {suc_nom} ({} días)",
                input.dias_solicitados
            ),
            motivo: &motivo,
            observaciones: &obs,
            es_sensible: false,
            usuario_responsable: usuario,
            fuente_tabla: "vacaciones_plan",
            fuente_id: Some(vac_id),
            clave_unica: format!("AUTO:vacaciones_plan:{vac_id}"),
        },
    )?;

    registrar_auditoria(
        &tx,
        "vacaciones_plan",
        Some(vac_id),
        "PROGRAMAR_VACACIONES",
        &motivo,
        None,
        Some(
            &serde_json::json!({
                "empleado": emp_nom,
                "fecha_inicio": f_ini_str,
                "fecha_fin": f_fin_str,
                "dias": input.dias_solicitados,
                "estado": estado
            })
            .to_string(),
        ),
        usuario,
    )?;

    tx.commit()?;
    obtener_vacacion_detalle(conn, vac_id)
}

/// Cambia el estado de un plan vacacional (APROBADA, EN_CURSO, COMPLETADA o CANCELADA).
pub fn actualizar_estado_vacaciones(
    conn: &mut Connection,
    id: i64,
    nuevo_estado: &str,
    motivo: &str,
    usuario: &str,
) -> AppResult<VacacionPlanDetalle> {
    let estado = validar_estado_vacaciones(nuevo_estado)?;
    let actual = obtener_vacacion_detalle(conn, id)?;
    if actual.estado == "CANCELADA" && estado != "CANCELADA" {
        return Err(AppError::ReglaNegocio(
            "No se puede reactivar un plan de vacaciones cancelado; registra uno nuevo".into(),
        ));
    }
    let mot = motivo.trim();
    if estado == "CANCELADA" && mot.is_empty() {
        return Err(AppError::Validacion(
            "Debes indicar un motivo para cancelar las vacaciones".into(),
        ));
    }

    let aprobado_por = if estado == "APROBADA" {
        Some(usuario.to_string())
    } else {
        actual.aprobado_por.clone()
    };

    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE vacaciones_plan
         SET estado = ?1, aprobado_por = ?2,
             observaciones = CASE WHEN ?3 != '' THEN
                 CASE WHEN observaciones = '' THEN ?3 ELSE observaciones || ' | ' || ?3 END
             ELSE observaciones END,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?4",
        params![
            estado,
            aprobado_por,
            if estado == "CANCELADA" {
                format!("Cancelado: {mot}")
            } else {
                mot.to_string()
            },
            id,
        ],
    )?;

    if estado == "CANCELADA" {
        eliminar_acontecimientos_fuente_tx(&tx, "vacaciones_plan", id)?;
    } else {
        tx.execute(
            "UPDATE empleado_acontecimientos
             SET titulo = ?1
             WHERE fuente_tabla = 'vacaciones_plan' AND fuente_id = ?2",
            params![format!("Vacaciones ({} días) · {estado}", actual.dias_solicitados), id],
        )?;
    }

    registrar_auditoria(
        &tx,
        "vacaciones_plan",
        Some(id),
        "ACTUALIZAR_ESTADO_VACACIONES",
        if mot.is_empty() { estado } else { mot },
        Some(&actual.estado),
        Some(estado),
        usuario,
    )?;
    tx.commit()?;
    obtener_vacacion_detalle(conn, id)
}

/// Reprograma fechas/días/cobertura de vacaciones en estado PROGRAMADA o APROBADA.
pub fn reprogramar_vacaciones(
    conn: &mut Connection,
    input: ReprogramarVacacionesInput,
    usuario: &str,
) -> AppResult<VacacionPlanDetalle> {
    let actual = obtener_vacacion_detalle(conn, input.id)?;
    if actual.estado != "PROGRAMADA" && actual.estado != "APROBADA" {
        return Err(AppError::ReglaNegocio(
            "Solo se pueden reprogramar vacaciones en estado PROGRAMADA o APROBADA".into(),
        ));
    }
    if actual.incidencia_sincronizada_id.is_some() {
        return Err(AppError::ReglaNegocio(
            "Este periodo ya fue sincronizado con Pre-nómina; elimina la incidencia primero si deseas cambiar fechas"
                .into(),
        ));
    }

    let f_ini = parse_fecha_iso(&input.fecha_inicio, "fecha_inicio")?;
    let f_fin = parse_fecha_iso(&input.fecha_fin, "fecha_fin")?;
    if f_fin < f_ini {
        return Err(AppError::Validacion(
            "La fecha de término no puede ser anterior al inicio".into(),
        ));
    }
    if input.dias_solicitados <= 0 {
        return Err(AppError::Validacion(
            "Los días solicitados deben ser mayores a cero".into(),
        ));
    }
    let dias_cal = (f_fin - f_ini).num_days() + 1;
    if input.dias_solicitados > dias_cal {
        return Err(AppError::Validacion(format!(
            "Los días solicitados ({}) exceden el rango calendario ({dias_cal})",
            input.dias_solicitados
        )));
    }

    let f_ini_str = f_ini.format("%Y-%m-%d").to_string();
    let f_fin_str = f_fin.format("%Y-%m-%d").to_string();
    let anio = f_ini.year();
    let obs = input.observaciones.trim().to_string();

    let tx = conn.transaction()?;
    let solape: i64 = tx.query_row(
        "SELECT COUNT(*)
         FROM vacaciones_plan
         WHERE empleado_id = ?1 AND id != ?2 AND estado != 'CANCELADA'
           AND fecha_inicio <= ?4 AND fecha_fin >= ?3",
        params![actual.empleado_id, input.id, f_ini_str, f_fin_str],
        |r| r.get(0),
    )?;
    if solape > 0 {
        return Err(AppError::ReglaNegocio(
            "Las nuevas fechas se traslapan con otro plan vacacional del mismo empleado".into(),
        ));
    }

    tx.execute(
        "UPDATE vacaciones_plan
         SET anio_correspondiente = ?1,
             fecha_inicio = ?2,
             fecha_fin = ?3,
             dias_solicitados = ?4,
             cubierto_por_empleado_id = ?5,
             observaciones = ?6,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?7",
        params![
            anio,
            f_ini_str,
            f_fin_str,
            input.dias_solicitados,
            input.cubierto_por_empleado_id,
            obs,
            input.id,
        ],
    )?;

    tx.execute(
        "UPDATE empleado_acontecimientos
         SET fecha_acontecimiento = ?1,
             titulo = ?2,
             descripcion = ?3,
             observaciones = ?4
         WHERE fuente_tabla = 'vacaciones_plan' AND fuente_id = ?5",
        params![
            f_ini_str,
            format!("Vacaciones ({} días) · {}", input.dias_solicitados, actual.estado),
            format!(
                "Periodo vacacional reprogramado del {f_ini_str} al {f_fin_str} ({} días)",
                input.dias_solicitados
            ),
            obs,
            input.id,
        ],
    )?;

    registrar_auditoria(
        &tx,
        "vacaciones_plan",
        Some(input.id),
        "REPROGRAMAR_VACACIONES",
        "Reprogramación de fechas",
        Some(&format!("{}..{}", actual.fecha_inicio, actual.fecha_fin)),
        Some(&format!("{f_ini_str}..{f_fin_str}")),
        usuario,
    )?;
    tx.commit()?;
    obtener_vacacion_detalle(conn, input.id)
}

/// Sincroniza un plan vacacional aprobado/en curso como incidencia `VACACIONES` en un periodo `BORRADOR`.
pub fn sincronizar_vacaciones_a_periodo(
    conn: &mut Connection,
    vacacion_id: i64,
    periodo_id: i64,
    usuario: &str,
) -> AppResult<VacacionPlanDetalle> {
    let vac = obtener_vacacion_detalle(conn, vacacion_id)?;
    if vac.estado == "CANCELADA" {
        return Err(AppError::ReglaNegocio(
            "No se pueden enviar a nómina vacaciones canceladas".into(),
        ));
    }
    if vac.incidencia_sincronizada_id.is_some() {
        return Err(AppError::ReglaNegocio(
            "Este periodo vacacional ya está sincronizado con una incidencia en Pre-nómina".into(),
        ));
    }

    let inc = crear_incidencia_con_usuario(
        conn,
        CrearIncidenciaInput {
            empleado_id: vac.empleado_id,
            periodo_id,
            tipo: "VACACIONES".into(),
            recibo_destino: None,
            fecha: vac.fecha_inicio.clone(),
            cantidad_centesimas: vac.dias_solicitados * 100,
            monto_centavos: 0,
            descripcion: format!(
                "Vacaciones planificadas {} al {} ({} días)",
                vac.fecha_inicio, vac.fecha_fin, vac.dias_solicitados
            ),
        },
        usuario,
    )?;

    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE vacaciones_plan
         SET incidencia_sincronizada_id = ?1,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?2",
        params![inc.id, vacacion_id],
    )?;
    registrar_auditoria(
        &tx,
        "vacaciones_plan",
        Some(vacacion_id),
        "SINCRONIZAR_VACACIONES_NOMINA",
        "Envío a incidencias de Pre-nómina",
        None,
        Some(&format!("periodo_id={periodo_id}, incidencia_id={}", inc.id)),
        usuario,
    )?;
    tx.commit()?;

    obtener_vacacion_detalle(conn, vacacion_id)
}
