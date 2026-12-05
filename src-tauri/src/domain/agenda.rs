use chrono::NaiveDate;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::domain::audit::registrar_auditoria;
use crate::domain::parse_fecha_iso;
use crate::domain::personal_tablero::{
    mover_empleado_permanente, registrar_cobertura_sucursal, MoverEmpleadoPermanenteInput,
    RegistrarCoberturaInput,
};
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgendaEvento {
    pub id: i64,
    pub titulo: String,
    pub descripcion: String,
    pub categoria: String,
    pub prioridad: String,
    pub fecha_inicio: String,
    pub fecha_fin: String,
    pub hora_inicio: Option<String>,
    pub hora_fin: Option<String>,
    pub todo_el_dia: bool,
    pub estado: String,
    pub empleado_id: Option<i64>,
    pub empleado_nombre: Option<String>,
    pub numero_empleado: Option<String>,
    pub sucursal_id: Option<i64>,
    pub sucursal_nombre: Option<String>,
    pub sucursal_destino_id: Option<i64>,
    pub sucursal_destino_nombre: Option<String>,
    pub tipo_movimiento_plan: Option<String>,
    pub movimiento_ejecutado_tabla: Option<String>,
    pub movimiento_ejecutado_id: Option<i64>,
    pub color: String,
    pub notas: String,
    pub usuario_responsable: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct AgendaItemUnificado {
    pub clave: String,
    /// AGENDA_MANUAL | COBERTURA | VACACIONES | MOVIMIENTO_HISTORIAL | ANIVERSARIO
    pub fuente: String,
    pub fuente_id: Option<i64>,
    pub editable: bool,
    pub titulo: String,
    pub descripcion: String,
    pub categoria: String,
    pub prioridad: String,
    pub fecha_inicio: String,
    pub fecha_fin: String,
    pub hora_inicio: Option<String>,
    pub hora_fin: Option<String>,
    pub todo_el_dia: bool,
    pub estado: String,
    pub empleado_id: Option<i64>,
    pub empleado_nombre: Option<String>,
    pub numero_empleado: Option<String>,
    pub sucursal_id: Option<i64>,
    pub sucursal_nombre: Option<String>,
    pub sucursal_destino_id: Option<i64>,
    pub sucursal_destino_nombre: Option<String>,
    pub tipo_movimiento_plan: Option<String>,
    pub movimiento_ejecutado_id: Option<i64>,
    pub color: String,
    pub notas: String,
    pub usuario_responsable: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct AgendaResumenRango {
    pub fecha_desde: String,
    pub fecha_hasta: String,
    pub total_items: usize,
    pub pendientes_count: usize,
    pub movimientos_planificados_count: usize,
    pub vacaciones_count: usize,
    pub coberturas_count: usize,
    pub items: Vec<AgendaItemUnificado>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GuardarEventoAgendaInput {
    pub id: Option<i64>,
    pub titulo: String,
    #[serde(default)]
    pub descripcion: String,
    pub categoria: String,
    #[serde(default = "default_prioridad")]
    pub prioridad: String,
    pub fecha_inicio: String,
    #[serde(default)]
    pub fecha_fin: Option<String>,
    #[serde(default)]
    pub hora_inicio: Option<String>,
    #[serde(default)]
    pub hora_fin: Option<String>,
    #[serde(default = "default_true")]
    pub todo_el_dia: bool,
    #[serde(default = "default_estado")]
    pub estado: String,
    #[serde(default)]
    pub empleado_id: Option<i64>,
    #[serde(default)]
    pub sucursal_id: Option<i64>,
    #[serde(default)]
    pub sucursal_destino_id: Option<i64>,
    #[serde(default)]
    pub tipo_movimiento_plan: Option<String>,
    #[serde(default = "default_color")]
    pub color: String,
    #[serde(default)]
    pub notas: String,
}

fn default_prioridad() -> String {
    "MEDIA".into()
}
fn default_estado() -> String {
    "PENDIENTE".into()
}
fn default_color() -> String {
    "emerald".into()
}
fn default_true() -> bool {
    true
}

fn normalizar_categoria(raw: &str) -> AppResult<&'static str> {
    match raw.trim().to_uppercase().as_str() {
        "MOVIMIENTO" => Ok("MOVIMIENTO"),
        "VACACIONES" => Ok("VACACIONES"),
        "RECORDATORIO" => Ok("RECORDATORIO"),
        "TAREA_RH" => Ok("TAREA_RH"),
        "REUNION" => Ok("REUNION"),
        "CONTRATO" => Ok("CONTRATO"),
        "OTRO" => Ok("OTRO"),
        _ => Err(AppError::Validacion(
            "Categoría de agenda inválida (usa MOVIMIENTO, VACACIONES, RECORDATORIO, TAREA_RH, REUNION, CONTRATO u OTRO)"
                .into(),
        )),
    }
}

fn normalizar_prioridad(raw: &str) -> AppResult<&'static str> {
    match raw.trim().to_uppercase().as_str() {
        "BAJA" => Ok("BAJA"),
        "MEDIA" => Ok("MEDIA"),
        "ALTA" => Ok("ALTA"),
        "URGENTE" => Ok("URGENTE"),
        _ => Err(AppError::Validacion(
            "Prioridad inválida (usa BAJA, MEDIA, ALTA o URGENTE)".into(),
        )),
    }
}

fn normalizar_estado(raw: &str) -> AppResult<&'static str> {
    match raw.trim().to_uppercase().as_str() {
        "PENDIENTE" => Ok("PENDIENTE"),
        "EN_PROGRESO" => Ok("EN_PROGRESO"),
        "COMPLETADA" => Ok("COMPLETADA"),
        "CANCELADA" => Ok("CANCELADA"),
        _ => Err(AppError::Validacion(
            "Estado de agenda inválido (usa PENDIENTE, EN_PROGRESO, COMPLETADA o CANCELADA)"
                .into(),
        )),
    }
}

fn validar_hora_opcional(raw: Option<&str>, campo: &str) -> AppResult<Option<String>> {
    let Some(val) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let parts: Vec<&str> = val.split(':').collect();
    if parts.len() != 2 {
        return Err(AppError::Validacion(format!(
            "El campo '{campo}' debe tener formato HH:MM"
        )));
    }
    let h: u32 = parts[0].parse().map_err(|_| {
        AppError::Validacion(format!("Hora inválida en '{campo}': {val}"))
    })?;
    let m: u32 = parts[1].parse().map_err(|_| {
        AppError::Validacion(format!("Minuto inválido en '{campo}': {val}"))
    })?;
    if h > 23 || m > 59 {
        return Err(AppError::Validacion(format!(
            "Hora fuera de rango (00:00–23:59) en '{campo}': {val}"
        )));
    }
    Ok(Some(format!("{h:02}:{m:02}")))
}

const SELECT_EVENTO_AGENDA: &str = "
    SELECT a.id, a.titulo, a.descripcion, a.categoria, a.prioridad,
           a.fecha_inicio, a.fecha_fin, a.hora_inicio, a.hora_fin, a.todo_el_dia,
           a.estado, a.empleado_id, e.nombre_completo, e.numero_empleado,
           a.sucursal_id, s.nombre, a.sucursal_destino_id, sd.nombre,
           a.tipo_movimiento_plan, a.movimiento_ejecutado_tabla, a.movimiento_ejecutado_id,
           a.color, a.notas, a.usuario_responsable, a.created_at, a.updated_at
    FROM agenda_eventos a
    LEFT JOIN empleados e ON e.id = a.empleado_id
    LEFT JOIN sucursales s ON s.id = a.sucursal_id
    LEFT JOIN sucursales sd ON sd.id = a.sucursal_destino_id
";

fn map_evento_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<AgendaEvento> {
    Ok(AgendaEvento {
        id: r.get(0)?,
        titulo: r.get(1)?,
        descripcion: r.get(2)?,
        categoria: r.get(3)?,
        prioridad: r.get(4)?,
        fecha_inicio: r.get(5)?,
        fecha_fin: r.get(6)?,
        hora_inicio: r.get(7)?,
        hora_fin: r.get(8)?,
        todo_el_dia: r.get::<_, i64>(9)? != 0,
        estado: r.get(10)?,
        empleado_id: r.get(11)?,
        empleado_nombre: r.get(12)?,
        numero_empleado: r.get(13)?,
        sucursal_id: r.get(14)?,
        sucursal_nombre: r.get(15)?,
        sucursal_destino_id: r.get(16)?,
        sucursal_destino_nombre: r.get(17)?,
        tipo_movimiento_plan: r.get(18)?,
        movimiento_ejecutado_tabla: r.get(19)?,
        movimiento_ejecutado_id: r.get(20)?,
        color: r.get(21)?,
        notas: r.get(22)?,
        usuario_responsable: r.get(23)?,
        created_at: r.get(24)?,
        updated_at: r.get(25)?,
    })
}

pub fn obtener_evento_agenda(conn: &Connection, id: i64) -> AppResult<AgendaEvento> {
    let mut sql = String::from(SELECT_EVENTO_AGENDA);
    sql.push_str(" WHERE a.id = ?1");
    conn.query_row(&sql, params![id], map_evento_row)
        .optional()?
        .ok_or_else(|| AppError::NoEncontrado(format!("Evento de agenda {id} no encontrado")))
}

/// Crea o actualiza un evento manual en la agenda dinámica.
pub fn guardar_evento_agenda(
    conn: &mut Connection,
    input: GuardarEventoAgendaInput,
    usuario: &str,
) -> AppResult<AgendaEvento> {
    let titulo = input.titulo.trim().to_string();
    if titulo.is_empty() {
        return Err(AppError::Validacion(
            "El título del evento en agenda es obligatorio".into(),
        ));
    }

    let categoria = normalizar_categoria(&input.categoria)?;
    let prioridad = normalizar_prioridad(&input.prioridad)?;
    let estado = normalizar_estado(&input.estado)?;
    let f_ini = parse_fecha_iso(&input.fecha_inicio, "fecha_inicio")?;
    let f_fin = match input.fecha_fin.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => parse_fecha_iso(raw, "fecha_fin")?,
        None => f_ini,
    };
    if f_fin < f_ini {
        return Err(AppError::Validacion(
            "La fecha final no puede ser anterior a la fecha inicial".into(),
        ));
    }

    let hora_inicio = if input.todo_el_dia {
        None
    } else {
        validar_hora_opcional(input.hora_inicio.as_deref(), "hora_inicio")?
    };
    let hora_fin = if input.todo_el_dia {
        None
    } else {
        validar_hora_opcional(input.hora_fin.as_deref(), "hora_fin")?
    };

    let tipo_mov_plan = match input
        .tipo_movimiento_plan
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some("COBERTURA_TEMPORAL") => Some("COBERTURA_TEMPORAL".to_string()),
        Some("TRANSFERENCIA_PERMANENTE") => Some("TRANSFERENCIA_PERMANENTE".to_string()),
        Some(_) => {
            return Err(AppError::Validacion(
                "Tipo de movimiento planificado inválido (usa COBERTURA_TEMPORAL o TRANSFERENCIA_PERMANENTE)"
                    .into(),
            ));
        }
        None => None,
    };

    if categoria == "MOVIMIENTO" && tipo_mov_plan.is_some() {
        if input.empleado_id.is_none() || input.sucursal_destino_id.is_none() {
            return Err(AppError::Validacion(
                "Un movimiento planificado requiere elegir el empleado y la sucursal destino"
                    .into(),
            ));
        }
    }

    let color = match input.color.trim().to_lowercase().as_str() {
        "emerald" | "indigo" | "amber" | "sky" | "rose" | "violet" => {
            input.color.trim().to_lowercase()
        }
        _ => "emerald".to_string(),
    };

    let f_ini_str = f_ini.format("%Y-%m-%d").to_string();
    let f_fin_str = f_fin.format("%Y-%m-%d").to_string();
    let desc = input.descripcion.trim().to_string();
    let notas = input.notas.trim().to_string();

    let tx = conn.transaction()?;

    // Validar empleado y sucursal si vienen informados
    let mut sucursal_efectiva = input.sucursal_id;
    if let Some(eid) = input.empleado_id {
        let emp_suc: Option<i64> = tx
            .query_row(
                "SELECT sucursal_id FROM empleados WHERE id = ?1",
                params![eid],
                |r| r.get(0),
            )
            .optional()?;
        let Some(emp_sid) = emp_suc else {
            return Err(AppError::NoEncontrado(format!(
                "Empleado {eid} no encontrado"
            )));
        };
        if sucursal_efectiva.is_none() {
            sucursal_efectiva = Some(emp_sid);
        }
    }

    if let Some(sid) = sucursal_efectiva {
        let ok: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM sucursales WHERE id = ?1)",
            params![sid],
            |r| r.get(0),
        )?;
        if !ok {
            return Err(AppError::NoEncontrado(format!("Sucursal {sid} no encontrada")));
        }
    }
    if let Some(dsid) = input.sucursal_destino_id {
        let ok: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM sucursales WHERE id = ?1)",
            params![dsid],
            |r| r.get(0),
        )?;
        if !ok {
            return Err(AppError::NoEncontrado(format!(
                "Sucursal destino {dsid} no encontrada"
            )));
        }
    }

    let evento_id = if let Some(id) = input.id {
        let updated = tx.execute(
            "UPDATE agenda_eventos
             SET titulo = ?1,
                 descripcion = ?2,
                 categoria = ?3,
                 prioridad = ?4,
                 fecha_inicio = ?5,
                 fecha_fin = ?6,
                 hora_inicio = ?7,
                 hora_fin = ?8,
                 todo_el_dia = ?9,
                 estado = ?10,
                 empleado_id = ?11,
                 sucursal_id = ?12,
                 sucursal_destino_id = ?13,
                 tipo_movimiento_plan = ?14,
                 color = ?15,
                 notas = ?16,
                 updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             WHERE id = ?17",
            params![
                titulo,
                desc,
                categoria,
                prioridad,
                f_ini_str,
                f_fin_str,
                hora_inicio,
                hora_fin,
                if input.todo_el_dia { 1 } else { 0 },
                estado,
                input.empleado_id,
                sucursal_efectiva,
                input.sucursal_destino_id,
                tipo_mov_plan,
                color,
                notas,
                id,
            ],
        )?;
        if updated == 0 {
            return Err(AppError::NoEncontrado(format!(
                "Evento de agenda {id} no encontrado"
            )));
        }
        registrar_auditoria(
            &tx,
            "agenda_eventos",
            Some(id),
            "ACTUALIZAR_EVENTO_AGENDA",
            &titulo,
            None,
            Some(&serde_json::json!({ "fecha_inicio": f_ini_str, "estado": estado }).to_string()),
            usuario,
        )?;
        id
    } else {
        tx.execute(
            "INSERT INTO agenda_eventos (
                titulo, descripcion, categoria, prioridad,
                fecha_inicio, fecha_fin, hora_inicio, hora_fin, todo_el_dia,
                estado, empleado_id, sucursal_id, sucursal_destino_id,
                tipo_movimiento_plan, color, notas, usuario_responsable
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)",
            params![
                titulo,
                desc,
                categoria,
                prioridad,
                f_ini_str,
                f_fin_str,
                hora_inicio,
                hora_fin,
                if input.todo_el_dia { 1 } else { 0 },
                estado,
                input.empleado_id,
                sucursal_efectiva,
                input.sucursal_destino_id,
                tipo_mov_plan,
                color,
                notas,
                usuario,
            ],
        )?;
        let new_id = tx.last_insert_rowid();
        registrar_auditoria(
            &tx,
            "agenda_eventos",
            Some(new_id),
            "CREAR_EVENTO_AGENDA",
            &titulo,
            None,
            Some(&serde_json::json!({ "categoria": categoria, "fecha_inicio": f_ini_str }).to_string()),
            usuario,
        )?;
        new_id
    };

    tx.commit()?;
    obtener_evento_agenda(conn, evento_id)
}

/// Reprograma rápidamente fechas (ej. Drag & Drop en el calendario) o cambia estado de un evento.
pub fn actualizar_estado_o_fecha_agenda(
    conn: &mut Connection,
    id: i64,
    fecha_inicio: Option<String>,
    fecha_fin: Option<String>,
    estado: Option<String>,
    usuario: &str,
) -> AppResult<AgendaEvento> {
    let actual = obtener_evento_agenda(conn, id)?;
    let nueva_ini = match fecha_inicio.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => parse_fecha_iso(raw, "fecha_inicio")?,
        None => parse_fecha_iso(&actual.fecha_inicio, "fecha_inicio")?,
    };
    let nueva_fin = match fecha_fin.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => parse_fecha_iso(raw, "fecha_fin")?,
        None => {
            // Si movemos solo la fecha inicial en Drag & Drop, preservamos la duración en días
            let prev_ini = parse_fecha_iso(&actual.fecha_inicio, "fecha_inicio")?;
            let prev_fin = parse_fecha_iso(&actual.fecha_fin, "fecha_fin")?;
            let duracion = prev_fin.signed_duration_since(prev_ini);
            nueva_ini + duracion
        }
    };
    if nueva_fin < nueva_ini {
        return Err(AppError::Validacion(
            "La fecha final no puede ser anterior a la inicial".into(),
        ));
    }

    let nuevo_estado = match estado.as_deref() {
        Some(e) => normalizar_estado(e)?,
        None => actual.estado.as_str(),
    };

    let f_ini_str = nueva_ini.format("%Y-%m-%d").to_string();
    let f_fin_str = nueva_fin.format("%Y-%m-%d").to_string();

    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE agenda_eventos
         SET fecha_inicio = ?1, fecha_fin = ?2, estado = ?3,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?4",
        params![f_ini_str, f_fin_str, nuevo_estado, id],
    )?;
    registrar_auditoria(
        &tx,
        "agenda_eventos",
        Some(id),
        "REPROGRAMAR_O_CAMBIAR_ESTADO_AGENDA",
        &actual.titulo,
        Some(&format!("{}..{} [{}]", actual.fecha_inicio, actual.fecha_fin, actual.estado)),
        Some(&format!("{f_ini_str}..{f_fin_str} [{nuevo_estado}]")),
        usuario,
    )?;
    tx.commit()?;
    obtener_evento_agenda(conn, id)
}

/// Elimina un evento manual de la agenda.
pub fn eliminar_evento_agenda(conn: &mut Connection, id: i64, usuario: &str) -> AppResult<()> {
    let actual = obtener_evento_agenda(conn, id)?;
    let tx = conn.transaction()?;
    tx.execute("DELETE FROM agenda_eventos WHERE id = ?1", params![id])?;
    registrar_auditoria(
        &tx,
        "agenda_eventos",
        Some(id),
        "ELIMINAR_EVENTO_AGENDA",
        &actual.titulo,
        Some(&actual.fecha_inicio),
        None,
        usuario,
    )?;
    tx.commit()?;
    Ok(())
}

/// Ejecuta en el Tablero Personal un movimiento previamente planificado en la Agenda.
pub fn ejecutar_movimiento_desde_agenda(
    conn: &mut Connection,
    evento_id: i64,
    usuario: &str,
) -> AppResult<AgendaEvento> {
    let ev = obtener_evento_agenda(conn, evento_id)?;
    if ev.categoria != "MOVIMIENTO" {
        return Err(AppError::ReglaNegocio(
            "Solo los eventos de categoría MOVIMIENTO pueden aplicarse al Tablero Personal"
                .into(),
        ));
    }
    if ev.movimiento_ejecutado_id.is_some() {
        return Err(AppError::ReglaNegocio(
            "Este movimiento planificado ya fue aplicado anteriormente al Tablero".into(),
        ));
    }
    let Some(empleado_id) = ev.empleado_id else {
        return Err(AppError::Validacion(
            "Asigna primero un empleado al movimiento planificado".into(),
        ));
    };
    let Some(sucursal_destino_id) = ev.sucursal_destino_id else {
        return Err(AppError::Validacion(
            "Asigna primero la sucursal destino al movimiento planificado".into(),
        ));
    };
    let Some(tipo_plan) = ev.tipo_movimiento_plan.as_deref() else {
        return Err(AppError::Validacion(
            "Especifica si el movimiento será COBERTURA_TEMPORAL o TRANSFERENCIA_PERMANENTE"
                .into(),
        ));
    };

    let motivo = if ev.descripcion.trim().is_empty() {
        ev.titulo.clone()
    } else {
        ev.descripcion.clone()
    };

    let (tabla_ejec, id_ejec): (&'static str, i64) = match tipo_plan {
        "COBERTURA_TEMPORAL" => {
            let cob = registrar_cobertura_sucursal(
                conn,
                RegistrarCoberturaInput {
                    empleado_id,
                    sucursal_destino_id,
                    fecha_inicio: ev.fecha_inicio.clone(),
                    fecha_fin: ev.fecha_fin.clone(),
                    motivo,
                    observaciones: ev.notas.clone(),
                },
                usuario,
            )?;
            ("coberturas_sucursal", cob.id)
        }
        "TRANSFERENCIA_PERMANENTE" => {
            let mov = mover_empleado_permanente(
                conn,
                MoverEmpleadoPermanenteInput {
                    empleado_id,
                    sucursal_destino_id,
                    puesto_nuevo: None,
                    patron_nuevo: None,
                    fecha_movimiento: ev.fecha_inicio.clone(),
                    motivo,
                    observaciones: ev.notas.clone(),
                },
                usuario,
            )?;
            ("movimientos_personal", mov.id)
        }
        _ => {
            return Err(AppError::Validacion("Tipo de movimiento inválido".into()));
        }
    };

    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE agenda_eventos
         SET estado = 'COMPLETADA',
             movimiento_ejecutado_tabla = ?1,
             movimiento_ejecutado_id = ?2,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?3",
        params![tabla_ejec, id_ejec, evento_id],
    )?;
    registrar_auditoria(
        &tx,
        "agenda_eventos",
        Some(evento_id),
        "EJECUTAR_MOVIMIENTO_AGENDA",
        &ev.titulo,
        None,
        Some(&format!("{tabla_ejec}#{id_ejec}")),
        usuario,
    )?;
    tx.commit()?;

    obtener_evento_agenda(conn, evento_id)
}

/// Obtiene la agenda dinámica unificada para un rango `[fecha_desde, fecha_hasta]`,
/// integrando eventos manuales, coberturas del tablero, vacaciones planificadas,
/// movimientos formales y aniversarios laborales.
pub fn obtener_agenda_rango(
    conn: &Connection,
    fecha_desde: &str,
    fecha_hasta: &str,
    sucursal_id: Option<i64>,
    empleado_id: Option<i64>,
) -> AppResult<AgendaResumenRango> {
    let f_desde = parse_fecha_iso(fecha_desde, "fecha_desde")?;
    let f_hasta = parse_fecha_iso(fecha_hasta, "fecha_hasta")?;
    if f_hasta < f_desde {
        return Err(AppError::Validacion(
            "La fecha final del rango no puede ser anterior a la inicial".into(),
        ));
    }
    let desde_str = f_desde.format("%Y-%m-%d").to_string();
    let hasta_str = f_hasta.format("%Y-%m-%d").to_string();

    let mut items: Vec<AgendaItemUnificado> = Vec::new();
    let mut pendientes_count = 0usize;
    let mut movimientos_planificados_count = 0usize;
    let mut vacaciones_count = 0usize;
    let mut coberturas_count = 0usize;

    // 1. Eventos manuales de agenda_eventos que se traslapen con [desde, hasta]
    {
        let mut sql = String::from(SELECT_EVENTO_AGENDA);
        sql.push_str(" WHERE a.fecha_inicio <= ?2 AND a.fecha_fin >= ?1 ");
        let mut params_vec: Vec<rusqlite::types::Value> = vec![
            rusqlite::types::Value::Text(desde_str.clone()),
            rusqlite::types::Value::Text(hasta_str.clone()),
        ];
        if let Some(sid) = sucursal_id {
            sql.push_str(" AND (a.sucursal_id = ? OR a.sucursal_destino_id = ?)");
            params_vec.push(rusqlite::types::Value::Integer(sid));
            params_vec.push(rusqlite::types::Value::Integer(sid));
        }
        if let Some(eid) = empleado_id {
            sql.push_str(" AND a.empleado_id = ?");
            params_vec.push(rusqlite::types::Value::Integer(eid));
        }
        sql.push_str(" ORDER BY a.fecha_inicio ASC, COALESCE(a.hora_inicio, '00:00') ASC, a.id ASC");

        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(rusqlite::params_from_iter(params_vec), map_evento_row)?;
        for r in rows {
            let ev = r?;
            if ev.estado == "PENDIENTE" || ev.estado == "EN_PROGRESO" {
                pendientes_count += 1;
            }
            if ev.categoria == "MOVIMIENTO" && ev.estado != "CANCELADA" {
                movimientos_planificados_count += 1;
            }
            items.push(AgendaItemUnificado {
                clave: format!("AGENDA:{}", ev.id),
                fuente: "AGENDA_MANUAL".into(),
                fuente_id: Some(ev.id),
                editable: true,
                titulo: ev.titulo,
                descripcion: ev.descripcion,
                categoria: ev.categoria,
                prioridad: ev.prioridad,
                fecha_inicio: ev.fecha_inicio,
                fecha_fin: ev.fecha_fin,
                hora_inicio: ev.hora_inicio,
                hora_fin: ev.hora_fin,
                todo_el_dia: ev.todo_el_dia,
                estado: ev.estado,
                empleado_id: ev.empleado_id,
                empleado_nombre: ev.empleado_nombre,
                numero_empleado: ev.numero_empleado,
                sucursal_id: ev.sucursal_id,
                sucursal_nombre: ev.sucursal_nombre,
                sucursal_destino_id: ev.sucursal_destino_id,
                sucursal_destino_nombre: ev.sucursal_destino_nombre,
                tipo_movimiento_plan: ev.tipo_movimiento_plan,
                movimiento_ejecutado_id: ev.movimiento_ejecutado_id,
                color: ev.color,
                notas: ev.notas,
                usuario_responsable: ev.usuario_responsable,
            });
        }
    }

    // 2. Coberturas temporales del Tablero (coberturas_sucursal)
    {
        let mut sql = String::from(
            "SELECT c.id, c.empleado_id, e.nombre_completo, e.numero_empleado,
                    c.sucursal_origen_id, so.nombre, c.sucursal_destino_id, sd.nombre,
                    c.fecha_inicio, c.fecha_fin, c.motivo, c.observaciones, c.estado,
                    c.usuario_responsable
             FROM coberturas_sucursal c
             JOIN empleados e ON e.id = c.empleado_id
             JOIN sucursales so ON so.id = c.sucursal_origen_id
             JOIN sucursales sd ON sd.id = c.sucursal_destino_id
             WHERE c.estado IN ('PROGRAMADA', 'ACTIVA', 'FINALIZADA')
               AND c.fecha_inicio <= ?2 AND c.fecha_fin >= ?1",
        );
        let mut params_vec: Vec<rusqlite::types::Value> = vec![
            rusqlite::types::Value::Text(desde_str.clone()),
            rusqlite::types::Value::Text(hasta_str.clone()),
        ];
        if let Some(sid) = sucursal_id {
            sql.push_str(" AND (c.sucursal_origen_id = ? OR c.sucursal_destino_id = ?)");
            params_vec.push(rusqlite::types::Value::Integer(sid));
            params_vec.push(rusqlite::types::Value::Integer(sid));
        }
        if let Some(eid) = empleado_id {
            sql.push_str(" AND c.empleado_id = ?");
            params_vec.push(rusqlite::types::Value::Integer(eid));
        }
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(rusqlite::params_from_iter(params_vec), |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, i64>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, i64>(6)?,
                r.get::<_, String>(7)?,
                r.get::<_, String>(8)?,
                r.get::<_, String>(9)?,
                r.get::<_, String>(10)?,
                r.get::<_, String>(11)?,
                r.get::<_, String>(12)?,
                r.get::<_, String>(13)?,
            ))
        })?;
        for r in rows {
            let (
                cid,
                eid,
                enom,
                enum_,
                so_id,
                so_nom,
                sd_id,
                sd_nom,
                fini,
                ffin,
                motivo,
                obs,
                est,
                usr,
            ) = r?;
            coberturas_count += 1;
            items.push(AgendaItemUnificado {
                clave: format!("COBERTURA:{cid}"),
                fuente: "COBERTURA".into(),
                fuente_id: Some(cid),
                editable: false,
                titulo: format!("Cobertura: {enom} → {sd_nom}"),
                descripcion: format!("Adscripción {so_nom}. Motivo: {motivo}"),
                categoria: "MOVIMIENTO".into(),
                prioridad: "ALTA".into(),
                fecha_inicio: fini,
                fecha_fin: ffin,
                hora_inicio: None,
                hora_fin: None,
                todo_el_dia: true,
                estado: est,
                empleado_id: Some(eid),
                empleado_nombre: Some(enom),
                numero_empleado: Some(enum_),
                sucursal_id: Some(so_id),
                sucursal_nombre: Some(so_nom),
                sucursal_destino_id: Some(sd_id),
                sucursal_destino_nombre: Some(sd_nom),
                tipo_movimiento_plan: Some("COBERTURA_TEMPORAL".into()),
                movimiento_ejecutado_id: Some(cid),
                color: "amber".into(),
                notas: obs,
                usuario_responsable: usr,
            });
        }
    }

    // 3. Vacaciones planificadas (vacaciones_plan)
    {
        let mut sql = String::from(
            "SELECT v.id, v.empleado_id, e.nombre_completo, e.numero_empleado,
                    v.sucursal_id, s.nombre, v.fecha_inicio, v.fecha_fin,
                    v.dias_solicitados, v.estado, v.motivo, v.observaciones,
                    v.usuario_responsable, ec.nombre_completo
             FROM vacaciones_plan v
             JOIN empleados e ON e.id = v.empleado_id
             JOIN sucursales s ON s.id = v.sucursal_id
             LEFT JOIN empleados ec ON ec.id = v.cubierto_por_empleado_id
             WHERE v.estado != 'CANCELADA'
               AND v.fecha_inicio <= ?2 AND v.fecha_fin >= ?1",
        );
        let mut params_vec: Vec<rusqlite::types::Value> = vec![
            rusqlite::types::Value::Text(desde_str.clone()),
            rusqlite::types::Value::Text(hasta_str.clone()),
        ];
        if let Some(sid) = sucursal_id {
            sql.push_str(" AND v.sucursal_id = ?");
            params_vec.push(rusqlite::types::Value::Integer(sid));
        }
        if let Some(eid) = empleado_id {
            sql.push_str(" AND v.empleado_id = ?");
            params_vec.push(rusqlite::types::Value::Integer(eid));
        }
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(rusqlite::params_from_iter(params_vec), |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, i64>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, String>(6)?,
                r.get::<_, String>(7)?,
                r.get::<_, i64>(8)?,
                r.get::<_, String>(9)?,
                r.get::<_, String>(10)?,
                r.get::<_, String>(11)?,
                r.get::<_, String>(12)?,
                r.get::<_, Option<String>>(13)?,
            ))
        })?;
        for r in rows {
            let (
                vid,
                eid,
                enom,
                enum_,
                sid,
                snom,
                fini,
                ffin,
                dias,
                est,
                motivo,
                obs,
                usr,
                cubierto,
            ) = r?;
            vacaciones_count += 1;
            let cubre_txt = cubierto
                .map(|c| format!(" · Cubre: {c}"))
                .unwrap_or_default();
            items.push(AgendaItemUnificado {
                clave: format!("VACACION:{vid}"),
                fuente: "VACACIONES".into(),
                fuente_id: Some(vid),
                editable: false,
                titulo: format!("Vacaciones: {enom} ({dias}d)"),
                descripcion: format!("Sucursal {snom}{cubre_txt} · {motivo}"),
                categoria: "VACACIONES".into(),
                prioridad: "MEDIA".into(),
                fecha_inicio: fini,
                fecha_fin: ffin,
                hora_inicio: None,
                hora_fin: None,
                todo_el_dia: true,
                estado: est,
                empleado_id: Some(eid),
                empleado_nombre: Some(enom),
                numero_empleado: Some(enum_),
                sucursal_id: Some(sid),
                sucursal_nombre: Some(snom),
                sucursal_destino_id: None,
                sucursal_destino_nombre: None,
                tipo_movimiento_plan: None,
                movimiento_ejecutado_id: Some(vid),
                color: "sky".into(),
                notas: obs,
                usuario_responsable: usr,
            });
        }
    }

    // 4. Aniversarios laborales de empleados activos dentro del rango
    {
        let mut sql = String::from(
            "SELECT e.id, e.nombre_completo, e.numero_empleado, e.sucursal_id, s.nombre, e.fecha_ingreso
             FROM empleados e
             JOIN sucursales s ON s.id = e.sucursal_id
             WHERE e.estado = 'ACTIVO'",
        );
        let mut params_vec: Vec<rusqlite::types::Value> = Vec::new();
        if let Some(sid) = sucursal_id {
            sql.push_str(" AND e.sucursal_id = ?");
            params_vec.push(rusqlite::types::Value::Integer(sid));
        }
        if let Some(eid) = empleado_id {
            sql.push_str(" AND e.id = ?");
            params_vec.push(rusqlite::types::Value::Integer(eid));
        }
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(rusqlite::params_from_iter(params_vec), |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, i64>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
            ))
        })?;
        use chrono::Datelike;
        let anio_ini = f_desde.year();
        let anio_fin = f_hasta.year();
        for r in rows {
            let (eid, enom, enum_, sid, snom, fing_str) = r?;
            let Ok(fing) = NaiveDate::parse_from_str(fing_str.trim(), "%Y-%m-%d") else {
                continue;
            };
            for yr in anio_ini..=anio_fin {
                if yr <= fing.year() {
                    continue;
                }
                let day = if fing.month() == 2 && fing.day() == 29 && !is_leap(yr) {
                    28
                } else {
                    fing.day()
                };
                if let Some(aniv) = NaiveDate::from_ymd_opt(yr, fing.month(), day) {
                    if aniv >= f_desde && aniv <= f_hasta {
                        let anios = yr - fing.year();
                        let aniv_str = aniv.format("%Y-%m-%d").to_string();
                        items.push(AgendaItemUnificado {
                            clave: format!("ANIV:{eid}:{yr}"),
                            fuente: "ANIVERSARIO".into(),
                            fuente_id: Some(eid),
                            editable: false,
                            titulo: format!("Aniversario ({anios} año/s): {enom}"),
                            descripcion: format!(
                                "Renovación de derecho vacacional · Sucursal {snom} (Ingreso {fing_str})"
                            ),
                            categoria: "RECORDATORIO".into(),
                            prioridad: "BAJA".into(),
                            fecha_inicio: aniv_str.clone(),
                            fecha_fin: aniv_str,
                            hora_inicio: None,
                            hora_fin: None,
                            todo_el_dia: true,
                            estado: "PENDIENTE".into(),
                            empleado_id: Some(eid),
                            empleado_nombre: Some(enom.clone()),
                            numero_empleado: Some(enum_.clone()),
                            sucursal_id: Some(sid),
                            sucursal_nombre: Some(snom.clone()),
                            sucursal_destino_id: None,
                            sucursal_destino_nombre: None,
                            tipo_movimiento_plan: None,
                            movimiento_ejecutado_id: None,
                            color: "violet".into(),
                            notas: String::new(),
                            usuario_responsable: "SISTEMA_LOCAL".into(),
                        });
                    }
                }
            }
        }
    }

    items.sort_by(|a, b| {
        a.fecha_inicio
            .cmp(&b.fecha_inicio)
            .then_with(|| a.hora_inicio.cmp(&b.hora_inicio))
            .then_with(|| a.clave.cmp(&b.clave))
    });

    Ok(AgendaResumenRango {
        fecha_desde: desde_str,
        fecha_hasta: hasta_str,
        total_items: items.len(),
        pendientes_count,
        movimientos_planificados_count,
        vacaciones_count,
        coberturas_count,
        items,
    })
}

fn is_leap(year: i32) -> bool {
    (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0)
}
