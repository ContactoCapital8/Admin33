use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::error::AppResult;

#[derive(Debug, Clone, Serialize)]
pub struct CostoSucursalAnalitica {
    pub sucursal_id: i64,
    pub sucursal_nombre: String,
    pub empleados_pagados: i64,
    pub total_percepciones_centavos: i64,
    pub total_deducciones_centavos: i64,
    pub total_neto_centavos: i64,
    pub total_tarjeta_centavos: i64,
    pub total_efectivo_centavos: i64,
    /// Participación del neto de esta sucursal en centésimas de porcentaje (ej. 4525 = 45.25%).
    pub participacion_centesimas_pct: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct AusentismoSucursal {
    pub sucursal_nombre: String,
    pub faltas_centesimas: i64,
    pub permisos_sin_goce_centesimas: i64,
    pub incapacidades_centesimas: i64,
    pub retardos_count: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct RotacionPersonal {
    pub activos_actuales: i64,
    pub bajas_totales: i64,
    pub altas_en_periodo: i64,
    pub bajas_en_periodo: i64,
    /// Tasa de rotación global en centésimas de porcentaje (bajas_totales * 10000 / base).
    pub tasa_rotacion_centesimas_pct: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct CarteraPrestamos {
    pub total_otorgado_centavos: i64,
    pub total_recuperado_centavos: i64,
    pub saldo_activo_centavos: i64,
    pub saldo_pausado_centavos: i64,
    pub saldo_congelado_baja_centavos: i64,
    pub folios_activos: i64,
    pub folios_pausados: i64,
    pub folios_congelados: i64,
    pub folios_liquidados: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct EvolucionPeriodo {
    pub periodo_id: i64,
    pub codigo: String,
    pub nombre: String,
    pub estado: String,
    pub empleados_pagados: i64,
    pub total_neto_centavos: i64,
    pub total_tarjeta_centavos: i64,
    pub total_efectivo_centavos: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct TableroAnalitica {
    pub periodo_analizado_id: Option<i64>,
    pub periodo_analizado_codigo: Option<String>,
    pub costo_por_sucursal: Vec<CostoSucursalAnalitica>,
    pub ausentismo_por_sucursal: Vec<AusentismoSucursal>,
    pub rotacion: RotacionPersonal,
    pub cartera_prestamos: CarteraPrestamos,
    pub evolucion_periodos: Vec<EvolucionPeriodo>,
}

/// Calcula el tablero completo de analítica local 100% en enteros sin punto flotante.
pub fn obtener_tablero_analitica(
    conn: &Connection,
    periodo_id_opt: Option<i64>,
) -> AppResult<TableroAnalitica> {
    let periodo_info: Option<(i64, String, String, String)> = match periodo_id_opt {
        Some(pid) => conn
            .query_row(
                "SELECT id, codigo, fecha_inicio, fecha_fin FROM periodos WHERE id = ?1",
                params![pid],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()?,
        None => conn
            .query_row(
                "SELECT p.id, p.codigo, p.fecha_inicio, p.fecha_fin
                 FROM periodos p
                 WHERE EXISTS (SELECT 1 FROM recibos r WHERE r.periodo_id = p.id)
                 ORDER BY p.fecha_fin DESC, p.id DESC
                 LIMIT 1",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()?,
    };

    let (periodo_analizado_id, periodo_analizado_codigo, p_inicio, p_fin) = match periodo_info {
        Some((id, cod, ini, fin)) => (Some(id), Some(cod), Some(ini), Some(fin)),
        None => (None, None, None, None),
    };

    // 1. Costo por sucursal del periodo seleccionado
    let mut costo_por_sucursal = Vec::new();
    if let Some(pid) = periodo_analizado_id {
        let mut stmt = conn.prepare(
            "SELECT s.id, s.nombre, COUNT(r.id),
                    COALESCE(SUM(r.total_percepciones_centavos), 0),
                    COALESCE(SUM(r.total_deducciones_centavos), 0),
                    COALESCE(SUM(r.neto_centavos), 0),
                    COALESCE(SUM(r.pago_tarjeta_centavos), 0),
                    COALESCE(SUM(r.pago_efectivo_centavos), 0)
             FROM recibos r
             JOIN sucursales s ON s.id = r.sucursal_id
             WHERE r.periodo_id = ?1
             GROUP BY s.id, s.nombre
             ORDER BY SUM(r.neto_centavos) DESC",
        )?;
        let rows = stmt.query_map(params![pid], |r| {
            Ok(CostoSucursalAnalitica {
                sucursal_id: r.get(0)?,
                sucursal_nombre: r.get(1)?,
                empleados_pagados: r.get(2)?,
                total_percepciones_centavos: r.get(3)?,
                total_deducciones_centavos: r.get(4)?,
                total_neto_centavos: r.get(5)?,
                total_tarjeta_centavos: r.get(6)?,
                total_efectivo_centavos: r.get(7)?,
                participacion_centesimas_pct: 0,
            })
        })?;
        for r in rows {
            costo_por_sucursal.push(r?);
        }
        let gran_neto: i128 = costo_por_sucursal
            .iter()
            .map(|c| c.total_neto_centavos as i128)
            .sum();
        if gran_neto > 0 {
            for c in &mut costo_por_sucursal {
                c.participacion_centesimas_pct =
                    ((c.total_neto_centavos as i128 * 10_000) / gran_neto) as i64;
            }
        }
    }

    // 2. Ausentismo por sucursal (en el periodo analizado o histórico si no hay periodo)
    let mut ausentismo_por_sucursal = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT s.nombre,
                    COALESCE(SUM(CASE WHEN i.tipo = 'FALTA' THEN i.cantidad_centesimas ELSE 0 END), 0),
                    COALESCE(SUM(CASE WHEN i.tipo = 'PERMISO_SIN_GOCE' THEN i.cantidad_centesimas ELSE 0 END), 0),
                    COALESCE(SUM(CASE WHEN i.tipo = 'INCAPACIDAD' THEN i.cantidad_centesimas ELSE 0 END), 0),
                    COALESCE(SUM(CASE WHEN i.tipo = 'RETARDO' THEN 1 ELSE 0 END), 0)
             FROM incidencias i
             JOIN empleados e ON e.id = i.empleado_id
             JOIN sucursales s ON s.id = e.sucursal_id
             WHERE (?1 IS NULL OR i.periodo_id = ?1)
             GROUP BY s.id, s.nombre
             ORDER BY s.nombre ASC",
        )?;
        let rows = stmt.query_map(params![periodo_analizado_id], |r| {
            Ok(AusentismoSucursal {
                sucursal_nombre: r.get(0)?,
                faltas_centesimas: r.get(1)?,
                permisos_sin_goce_centesimas: r.get(2)?,
                incapacidades_centesimas: r.get(3)?,
                retardos_count: r.get(4)?,
            })
        })?;
        for r in rows {
            ausentismo_por_sucursal.push(r?);
        }
    }

    // 3. Rotación de personal
    let activos_actuales: i64 = conn.query_row(
        "SELECT COUNT(*) FROM empleados WHERE estado = 'ACTIVO'",
        [],
        |r| r.get(0),
    )?;
    let bajas_totales: i64 = conn.query_row(
        "SELECT COUNT(*) FROM empleados WHERE estado = 'BAJA'",
        [],
        |r| r.get(0),
    )?;
    let (altas_en_periodo, bajas_en_periodo) = match (p_inicio, p_fin) {
        (Some(ini), Some(fin)) => {
            let altas: i64 = conn.query_row(
                "SELECT COUNT(*) FROM empleados WHERE fecha_ingreso BETWEEN ?1 AND ?2",
                params![ini, fin],
                |r| r.get(0),
            )?;
            let bajas: i64 = conn.query_row(
                "SELECT COUNT(*) FROM empleados WHERE estado = 'BAJA' AND fecha_baja BETWEEN ?1 AND ?2",
                params![ini, fin],
                |r| r.get(0),
            )?;
            (altas, bajas)
        }
        _ => (0, 0),
    };
    let total_historico = activos_actuales + bajas_totales;
    let tasa_rotacion_centesimas_pct = if total_historico > 0 {
        ((bajas_totales as i128 * 10_000) / total_historico as i128) as i64
    } else {
        0
    };

    // 4. Cartera de préstamos
    let cartera_prestamos = conn.query_row(
        "SELECT
            COALESCE(SUM(CASE WHEN estado != 'CANCELADO' THEN monto_total_centavos ELSE 0 END), 0),
            COALESCE(SUM(CASE WHEN estado != 'CANCELADO' THEN monto_total_centavos - saldo_pendiente_centavos ELSE 0 END), 0),
            COALESCE(SUM(CASE WHEN estado = 'ACTIVO' THEN saldo_pendiente_centavos ELSE 0 END), 0),
            COALESCE(SUM(CASE WHEN estado = 'PAUSADO' THEN saldo_pendiente_centavos ELSE 0 END), 0),
            COALESCE(SUM(CASE WHEN estado = 'CONGELADO_BAJA' THEN saldo_pendiente_centavos ELSE 0 END), 0),
            COALESCE(SUM(CASE WHEN estado = 'ACTIVO' THEN 1 ELSE 0 END), 0),
            COALESCE(SUM(CASE WHEN estado = 'PAUSADO' THEN 1 ELSE 0 END), 0),
            COALESCE(SUM(CASE WHEN estado = 'CONGELADO_BAJA' THEN 1 ELSE 0 END), 0),
            COALESCE(SUM(CASE WHEN estado = 'LIQUIDADO' THEN 1 ELSE 0 END), 0)
         FROM prestamos",
        [],
        |r| {
            Ok(CarteraPrestamos {
                total_otorgado_centavos: r.get(0)?,
                total_recuperado_centavos: r.get(1)?,
                saldo_activo_centavos: r.get(2)?,
                saldo_pausado_centavos: r.get(3)?,
                saldo_congelado_baja_centavos: r.get(4)?,
                folios_activos: r.get(5)?,
                folios_pausados: r.get(6)?,
                folios_congelados: r.get(7)?,
                folios_liquidados: r.get(8)?,
            })
        },
    )?;

    // 5. Evolución histórica de los últimos 12 periodos con recibos
    let mut evolucion_periodos = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT p.id, p.codigo, p.nombre, p.estado,
                    COUNT(r.id),
                    COALESCE(SUM(r.neto_centavos), 0),
                    COALESCE(SUM(r.pago_tarjeta_centavos), 0),
                    COALESCE(SUM(r.pago_efectivo_centavos), 0)
             FROM periodos p
             JOIN recibos r ON r.periodo_id = p.id
             GROUP BY p.id, p.codigo, p.nombre, p.estado
             ORDER BY p.fecha_inicio DESC, p.id DESC
             LIMIT 12",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(EvolucionPeriodo {
                periodo_id: r.get(0)?,
                codigo: r.get(1)?,
                nombre: r.get(2)?,
                estado: r.get(3)?,
                empleados_pagados: r.get(4)?,
                total_neto_centavos: r.get(5)?,
                total_tarjeta_centavos: r.get(6)?,
                total_efectivo_centavos: r.get(7)?,
            })
        })?;
        for r in rows {
            evolucion_periodos.push(r?);
        }
        evolucion_periodos.reverse();
    }

    Ok(TableroAnalitica {
        periodo_analizado_id,
        periodo_analizado_codigo,
        costo_por_sucursal,
        ausentismo_por_sucursal,
        rotacion: RotacionPersonal {
            activos_actuales,
            bajas_totales,
            altas_en_periodo,
            bajas_en_periodo,
            tasa_rotacion_centesimas_pct,
        },
        cartera_prestamos,
        evolucion_periodos,
    })
}
