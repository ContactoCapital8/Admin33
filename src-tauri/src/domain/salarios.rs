use rusqlite::{params, Connection, OptionalExtension};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};

use crate::domain::audit::registrar_auditoria;
use crate::domain::expediente::{registrar_acontecimiento_tx, NuevoAcontecimientoAuto};
use crate::domain::parse_fecha_iso;
use crate::error::{AppError, AppResult};
use crate::money::decimal_a_centavos;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SalarioHistorial {
    pub id: i64,
    pub empleado_id: i64,
    pub sueldo_base_centavos: i64,
    pub sueldo_diario_centavos: i64,
    pub fecha_inicio: String,
    pub fecha_fin: Option<String>,
    pub motivo_cambio: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CambiarSalarioInput {
    pub empleado_id: i64,
    pub sueldo_base_centavos: i64,
    /// Si es `None`, se calcula exactamente `sueldo_base_centavos / dias_periodo` usando `Decimal`.
    pub sueldo_diario_centavos: Option<i64>,
    pub dias_periodo_referencia: Option<i64>,
    pub fecha_inicio: String,
    pub motivo_cambio: String,
}

/// Calcula el sueldo diario exacto en centavos a partir del sueldo base del periodo sin usar flotantes.
pub fn calcular_sueldo_diario_centavos(
    sueldo_base_centavos: i64,
    dias_periodo: i64,
) -> AppResult<i64> {
    if sueldo_base_centavos <= 0 {
        return Err(AppError::Validacion(
            "El sueldo base debe ser mayor a cero".into(),
        ));
    }
    if dias_periodo <= 0 {
        return Err(AppError::Validacion(
            "Los días del periodo de referencia deben ser mayores a cero".into(),
        ));
    }
    let base_dec = Decimal::new(sueldo_base_centavos, 2);
    let dias_dec = Decimal::new(dias_periodo, 0);
    let diario_dec = base_dec / dias_dec;
    let centavos = decimal_a_centavos(diario_dec).ok_or_else(|| {
        AppError::Validacion("Desbordamiento al calcular sueldo diario en centavos".into())
    })?;
    if centavos <= 0 {
        return Err(AppError::Validacion(
            "El sueldo diario resultante debe ser al menos 1 centavo".into(),
        ));
    }
    Ok(centavos)
}

/// Lista el historial completo de salarios de un empleado ordenado del más reciente al más antiguo.
pub fn listar_historial_salarios(
    conn: &Connection,
    empleado_id: i64,
) -> AppResult<Vec<SalarioHistorial>> {
    let mut stmt = conn.prepare(
        "SELECT id, empleado_id, sueldo_base_centavos, sueldo_diario_centavos,
                fecha_inicio, fecha_fin, motivo_cambio, created_at
         FROM salarios_historial
         WHERE empleado_id = ?1
         ORDER BY fecha_inicio DESC, id DESC",
    )?;

    let rows = stmt.query_map(params![empleado_id], |row| {
        Ok(SalarioHistorial {
            id: row.get(0)?,
            empleado_id: row.get(1)?,
            sueldo_base_centavos: row.get(2)?,
            sueldo_diario_centavos: row.get(3)?,
            fecha_inicio: row.get(4)?,
            fecha_fin: row.get(5)?,
            motivo_cambio: row.get(6)?,
            created_at: row.get(7)?,
        })
    })?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

/// Obtiene el salario vigente para una fecha de corte específica (Candado 2).
/// Garantiza que cálculos de periodos pasados usen el salario que regía en esa fecha.
pub fn salario_vigente_en_fecha(
    conn: &Connection,
    empleado_id: i64,
    fecha_corte: &str,
) -> AppResult<Option<SalarioHistorial>> {
    let _ = parse_fecha_iso(fecha_corte, "fecha_corte")?;
    conn.query_row(
        "SELECT id, empleado_id, sueldo_base_centavos, sueldo_diario_centavos,
                fecha_inicio, fecha_fin, motivo_cambio, created_at
         FROM salarios_historial
         WHERE empleado_id = ?1
           AND fecha_inicio <= ?2
           AND (fecha_fin IS NULL OR fecha_fin >= ?2)
         ORDER BY fecha_inicio DESC, id DESC
         LIMIT 1",
        params![empleado_id, fecha_corte.trim()],
        |row| {
            Ok(SalarioHistorial {
                id: row.get(0)?,
                empleado_id: row.get(1)?,
                sueldo_base_centavos: row.get(2)?,
                sueldo_diario_centavos: row.get(3)?,
                fecha_inicio: row.get(4)?,
                fecha_fin: row.get(5)?,
                motivo_cambio: row.get(6)?,
                created_at: row.get(7)?,
            })
        },
    )
    .optional()
    .map_err(AppError::Sqlite)
}

/// Registra un nuevo salario vigente cerrando automáticamente la vigencia abierta anterior
/// sin alterar periodos pasados ni recibos cerrados.
pub fn cambiar_salario(
    conn: &mut Connection,
    input: CambiarSalarioInput,
) -> AppResult<SalarioHistorial> {
    cambiar_salario_con_usuario(conn, input, "SISTEMA_LOCAL")
}

pub fn cambiar_salario_con_usuario(
    conn: &mut Connection,
    input: CambiarSalarioInput,
    usuario: &str,
) -> AppResult<SalarioHistorial> {
    if input.sueldo_base_centavos <= 0 {
        return Err(AppError::Validacion(
            "El sueldo base debe ser mayor a cero".into(),
        ));
    }
    let motivo = input.motivo_cambio.trim().to_string();
    if motivo.is_empty() {
        return Err(AppError::Validacion(
            "El motivo del cambio salarial es obligatorio".into(),
        ));
    }

    let nueva_fecha = parse_fecha_iso(&input.fecha_inicio, "fecha_inicio")?;
    let nueva_fecha_str = nueva_fecha.format("%Y-%m-%d").to_string();

    let sueldo_diario = match input.sueldo_diario_centavos {
        Some(d) => {
            if d <= 0 {
                return Err(AppError::Validacion(
                    "El sueldo diario debe ser mayor a cero".into(),
                ));
            }
            d
        }
        None => {
            let dias = input.dias_periodo_referencia.unwrap_or(15);
            calcular_sueldo_diario_centavos(input.sueldo_base_centavos, dias)?
        }
    };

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
            "No se puede registrar un cambio salarial a un empleado dado de BAJA".into(),
        ));
    }

    // Impedir retroactividad sobre periodos ya CERRADOS con recibo emitido para este empleado.
    let ultimo_periodo_cerrado: Option<String> = tx
        .query_row(
            "SELECT MAX(p.fecha_fin)
             FROM recibos r
             JOIN periodos p ON p.id = r.periodo_id
             WHERE r.empleado_id = ?1 AND p.estado = 'CERRADO'",
            params![input.empleado_id],
            |row| row.get(0),
        )
        .optional()?
        .flatten();

    if let Some(ref max_fin_cerrado) = ultimo_periodo_cerrado {
        let fin_cerrado_date = parse_fecha_iso(max_fin_cerrado, "periodo_cerrado.fecha_fin")?;
        if nueva_fecha <= fin_cerrado_date {
            return Err(AppError::ReglaNegocio(format!(
                "La fecha de vigencia ({nueva_fecha_str}) debe ser posterior al último periodo CERRADO ({max_fin_cerrado})"
            )));
        }
    }

    let vigente_actual: Option<(i64, String, i64, i64)> = tx
        .query_row(
            "SELECT id, fecha_inicio, sueldo_base_centavos, sueldo_diario_centavos
             FROM salarios_historial
             WHERE empleado_id = ?1 AND fecha_fin IS NULL",
            params![input.empleado_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .optional()?;

    let mut anterior_json: Option<String> = None;

    if let Some((vig_id, vig_inicio_str, vig_base, vig_diario)) = vigente_actual {
        let vig_inicio = parse_fecha_iso(&vig_inicio_str, "salario_actual.fecha_inicio")?;
        if nueva_fecha < vig_inicio {
            return Err(AppError::ReglaNegocio(format!(
                "La nueva fecha de vigencia ({nueva_fecha_str}) no puede ser anterior al salario vigente actual ({vig_inicio_str})"
            )));
        }

        let fecha_cierre = if nueva_fecha > vig_inicio {
            nueva_fecha
                .pred_opt()
                .ok_or_else(|| AppError::Validacion("Fecha fuera de rango".into()))?
        } else {
            vig_inicio
        };
        let fecha_cierre_str = fecha_cierre.format("%Y-%m-%d").to_string();

        tx.execute(
            "UPDATE salarios_historial SET fecha_fin = ?1 WHERE id = ?2",
            params![fecha_cierre_str, vig_id],
        )?;

        anterior_json = Some(
            serde_json::json!({
                "salario_anterior_id": vig_id,
                "sueldo_base_centavos": vig_base,
                "sueldo_diario_centavos": vig_diario,
                "fecha_fin_cerrada": fecha_cierre_str
            })
            .to_string(),
        );
    }

    tx.execute(
        "INSERT INTO salarios_historial (
            empleado_id, sueldo_base_centavos, sueldo_diario_centavos,
            fecha_inicio, fecha_fin, motivo_cambio
         ) VALUES (?1, ?2, ?3, ?4, NULL, ?5)",
        params![
            input.empleado_id,
            input.sueldo_base_centavos,
            sueldo_diario,
            nueva_fecha_str,
            motivo
        ],
    )?;
    let nuevo_id = tx.last_insert_rowid();

    let nuevo_json = serde_json::json!({
        "salario_id": nuevo_id,
        "empleado_id": input.empleado_id,
        "sueldo_base_centavos": input.sueldo_base_centavos,
        "sueldo_diario_centavos": sueldo_diario,
        "fecha_inicio": nueva_fecha_str,
        "motivo_cambio": motivo
    })
    .to_string();

    let anterior_pesos = anterior_json
        .as_deref()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(s).ok())
        .and_then(|v| v.get("sueldo_base_centavos").and_then(|n| n.as_i64()));
    let desc_ev = match anterior_pesos {
        Some(ant) => format!(
            "Sueldo base actualizado de ${}.{:02} a ${}.{:02} (vigente desde {})",
            ant / 100,
            ant.unsigned_abs() % 100,
            input.sueldo_base_centavos / 100,
            input.sueldo_base_centavos.unsigned_abs() % 100,
            nueva_fecha_str
        ),
        None => format!(
            "Sueldo base fijado en ${}.{:02} (vigente desde {})",
            input.sueldo_base_centavos / 100,
            input.sueldo_base_centavos.unsigned_abs() % 100,
            nueva_fecha_str
        ),
    };

    registrar_acontecimiento_tx(
        &tx,
        NuevoAcontecimientoAuto {
            empleado_id: input.empleado_id,
            fecha_acontecimiento: &nueva_fecha_str,
            categoria: "INFORMACION_ECONOMICA",
            subtipo: "CAMBIO_SALARIAL",
            titulo: "Cambio salarial",
            descripcion: &desc_ev,
            motivo: &motivo,
            observaciones: "",
            es_sensible: false,
            usuario_responsable: usuario,
            fuente_tabla: "salarios_historial",
            fuente_id: Some(nuevo_id),
            clave_unica: format!("AUTO:salarios_historial:{nuevo_id}"),
        },
    )?;

    registrar_auditoria(
        &tx,
        "salarios_historial",
        Some(nuevo_id),
        "CAMBIO_SALARIO",
        &motivo,
        anterior_json.as_deref(),
        Some(&nuevo_json),
        usuario,
    )?;

    tx.commit()?;

    tx_get_salario_by_id(conn, nuevo_id)
}

fn tx_get_salario_by_id(conn: &Connection, id: i64) -> AppResult<SalarioHistorial> {
    conn.query_row(
        "SELECT id, empleado_id, sueldo_base_centavos, sueldo_diario_centavos,
                fecha_inicio, fecha_fin, motivo_cambio, created_at
         FROM salarios_historial
         WHERE id = ?1",
        params![id],
        |row| {
            Ok(SalarioHistorial {
                id: row.get(0)?,
                empleado_id: row.get(1)?,
                sueldo_base_centavos: row.get(2)?,
                sueldo_diario_centavos: row.get(3)?,
                fecha_inicio: row.get(4)?,
                fecha_fin: row.get(5)?,
                motivo_cambio: row.get(6)?,
                created_at: row.get(7)?,
            })
        },
    )
    .map_err(AppError::Sqlite)
}
