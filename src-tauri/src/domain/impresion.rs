use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use chrono::Local;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::domain::audit::registrar_auditoria;
use crate::domain::escpos::{enviar_raw_a_impresora_windows, generar_ticket_escpos};
use crate::domain::nomina::{
    obtener_recibo_con_partidas, separar_esquema_pago, PartidaRecibo, ReciboConPartidas,
    ReciboNomina,
};
use crate::domain::pdf_recibos::{
    generar_pdf_recibos_media_carta, generar_pdf_resumen_efectivo,
};
use crate::domain::periodos::obtener_periodo;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReciboParaImprimir {
    pub recibo: ReciboNomina,
    pub puesto: String,
    pub partidas: Vec<PartidaRecibo>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AgregarAjusteReciboInput {
    pub recibo_id: i64,
    pub naturaleza: String,
    pub concepto: String,
    pub monto_centavos: i64,
    pub motivo: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DenominacionCantidad {
    pub valor_centavos: i64,
    pub etiqueta: String,
    pub cantidad: i64,
    pub subtotal_centavos: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct ResumenEfectivoSucursal {
    pub sucursal_id: i64,
    pub sucursal_nombre: String,
    pub cantidad_empleados: usize,
    pub cantidad_sobres: usize,
    pub total_efectivo_centavos: i64,
    pub total_tarjeta_centavos: i64,
    pub desglose_denominaciones: Vec<DenominacionCantidad>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ResumenEfectivoPeriodo {
    pub periodo_id: i64,
    pub total_empleados: usize,
    pub total_sobres: usize,
    pub total_efectivo_centavos: i64,
    pub total_tarjeta_centavos: i64,
    pub sucursales: Vec<ResumenEfectivoSucursal>,
    pub desglose_global: Vec<DenominacionCantidad>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ImpresionLote {
    pub id: i64,
    pub periodo_id: i64,
    pub formato: String,
    pub estado: String,
    pub total_recibos: usize,
    pub ultimo_indice_impreso: usize,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ImpresionItemDetalle {
    pub id: i64,
    pub lote_id: i64,
    pub recibo_id: i64,
    pub orden: usize,
    pub numero_empleado: String,
    pub nombre_completo: String,
    pub sucursal_nombre: String,
    pub esquema_pago_usado: String,
    pub neto_centavos: i64,
    pub estado: String,
    pub error_msg: String,
    pub impreso_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ImpresionLoteDetalle {
    pub lote: ImpresionLote,
    pub items: Vec<ImpresionItemDetalle>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PdfGeneradoInfo {
    pub ruta_archivo: String,
    pub total_recibos: usize,
    pub total_paginas: usize,
    pub lote_id: Option<i64>,
}

const DENOMINACIONES_MXN: &[(i64, &str)] = &[
    (100_000, "$1,000"),
    (50_000, "$500"),
    (20_000, "$200"),
    (10_000, "$100"),
    (5_000, "$50"),
    (2_000, "$20"),
    (1_000, "$10"),
    (500, "$5"),
    (200, "$2"),
    (100, "$1"),
    (50, "$0.50"),
    (20, "$0.20"),
    (10, "$0.10"),
    (5, "$0.05"),
    (1, "$0.01"),
];

/// Desglosa un monto en centavos exactos en billetes y monedas MXN.
pub fn desglosar_efectivo_centavos(monto_centavos: i64) -> Vec<DenominacionCantidad> {
    let mut restante = monto_centavos.max(0);
    let mut out = Vec::with_capacity(DENOMINACIONES_MXN.len());
    for &(valor, etiqueta) in DENOMINACIONES_MXN {
        let cantidad = if restante >= valor {
            restante / valor
        } else {
            0
        };
        restante -= cantidad * valor;
        out.push(DenominacionCantidad {
            valor_centavos: valor,
            etiqueta: etiqueta.to_string(),
            cantidad,
            subtotal_centavos: cantidad * valor,
        });
    }
    out
}

fn sumar_desgloses(acumulado: &mut [i64; 15], parcial: &[DenominacionCantidad]) {
    for (idx, item) in parcial.iter().enumerate() {
        acumulado[idx] += item.cantidad;
    }
}

fn construir_desglose_desde_contadores(contadores: &[i64; 15]) -> Vec<DenominacionCantidad> {
    DENOMINACIONES_MXN
        .iter()
        .enumerate()
        .map(|(idx, &(valor, etiqueta))| {
            let cant = contadores[idx];
            DenominacionCantidad {
                valor_centavos: valor,
                etiqueta: etiqueta.to_string(),
                cantidad: cant,
                subtotal_centavos: cant * valor,
            }
        })
        .collect()
}

/// Recalcula los totales y dispersión de un recibo en `BORRADOR` a partir de sus partidas en SQLite.
fn recalcular_totales_recibo_en_tx(tx: &Connection, recibo_id: i64) -> AppResult<()> {
    let (esquema, tarjeta_fija, tarjeta_variable, tipo_recibo, congelado): (
        String,
        i64,
        i64,
        String,
        i64,
    ) = tx.query_row(
        "SELECT r.esquema_pago_usado, e.monto_tarjeta_fijo_centavos,
                COALESCE((
                    SELECT d.tarjeta_centavos
                    FROM dispersion_tarjeta_periodo d
                    WHERE d.periodo_id = r.periodo_id AND d.empleado_id = r.empleado_id
                ), 0),
                r.tipo_recibo, r.congelado
         FROM recibos r
         JOIN empleados e ON e.id = r.empleado_id
         WHERE r.id = ?1",
        params![recibo_id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
    )?;

    if congelado == 1 {
        return Err(AppError::ReglaNegocio(
            "El recibo pertenece a un periodo CERRADO y es inmutable".into(),
        ));
    }

    let total_percepciones: i64 = tx.query_row(
        "SELECT COALESCE(SUM(monto_centavos), 0)
         FROM recibo_partidas
         WHERE recibo_id = ?1 AND naturaleza = 'PERCEPCION'",
        params![recibo_id],
        |r| r.get(0),
    )?;
    let total_deducciones: i64 = tx.query_row(
        "SELECT COALESCE(SUM(monto_centavos), 0)
         FROM recibo_partidas
         WHERE recibo_id = ?1 AND naturaleza = 'DEDUCCION'",
        params![recibo_id],
        |r| r.get(0),
    )?;

    let neto = total_percepciones - total_deducciones;
    let (pago_tarjeta, pago_efectivo) = if tipo_recibo == "HORAS_EXTRA" {
        (0, neto.max(0))
    } else {
        let tarjeta_ref = if esquema == "MIXTO_VARIABLE" {
            tarjeta_variable
        } else {
            tarjeta_fija
        };
        separar_esquema_pago(neto, &esquema, tarjeta_ref)?
    };

    tx.execute(
        "UPDATE recibos
         SET total_percepciones_centavos = ?1,
             total_deducciones_centavos = ?2,
             neto_centavos = ?3,
             pago_tarjeta_centavos = ?4,
             pago_efectivo_centavos = ?5,
             calculado_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?6",
        params![
            total_percepciones,
            total_deducciones,
            neto,
            pago_tarjeta,
            pago_efectivo,
            recibo_id
        ],
    )?;

    Ok(())
}

/// Candado 4: Agrega una partida de ajuste auditado (`AJUSTE_AUDITADO`) con motivo obligatorio,
/// recalcula automáticamente el neto y la dispersión y guarda registro en `audit_log`.
pub fn agregar_ajuste_auditado_recibo(
    conn: &mut Connection,
    input: AgregarAjusteReciboInput,
) -> AppResult<ReciboConPartidas> {
    let nat = input.naturaleza.trim().to_uppercase();
    if nat != "PERCEPCION" && nat != "DEDUCCION" {
        return Err(AppError::Validacion(
            "La naturaleza del ajuste debe ser PERCEPCION o DEDUCCION".into(),
        ));
    }
    let concepto = input.concepto.trim().to_string();
    if concepto.is_empty() {
        return Err(AppError::Validacion(
            "El concepto del ajuste es obligatorio".into(),
        ));
    }
    if input.monto_centavos <= 0 {
        return Err(AppError::Validacion(
            "El monto del ajuste debe ser mayor a cero".into(),
        ));
    }
    let motivo = input.motivo.trim().to_string();
    if motivo.is_empty() {
        return Err(AppError::Validacion(
            "El motivo del ajuste auditado es obligatorio".into(),
        ));
    }

    let antes = obtener_recibo_con_partidas(conn, input.recibo_id)?;
    if antes.recibo.congelado {
        return Err(AppError::ReglaNegocio(
            "No se pueden agregar ajustes a un recibo de un periodo CERRADO".into(),
        ));
    }

    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO recibo_partidas (
            recibo_id, naturaleza, categoria, concepto, monto_centavos,
            es_ajuste_manual, motivo_ajuste
         ) VALUES (?1, ?2, 'AJUSTE_AUDITADO', ?3, ?4, 1, ?5)",
        params![input.recibo_id, nat, concepto, input.monto_centavos, motivo],
    )?;
    let partida_id = tx.last_insert_rowid();

    recalcular_totales_recibo_en_tx(&tx, input.recibo_id)?;

    let neto_nuevo: i64 = tx.query_row(
        "SELECT neto_centavos FROM recibos WHERE id = ?1",
        params![input.recibo_id],
        |r| r.get(0),
    )?;

    registrar_auditoria(
        &tx,
        "recibo_partidas",
        Some(partida_id),
        "AJUSTE_RECIBO",
        &motivo,
        Some(&serde_json::json!({"neto_anterior": antes.recibo.neto_centavos}).to_string()),
        Some(
            &serde_json::json!({
                "recibo_id": input.recibo_id,
                "naturaleza": nat,
                "concepto": concepto,
                "monto_centavos": input.monto_centavos,
                "neto_nuevo": neto_nuevo
            })
            .to_string(),
        ),
        "SISTEMA_LOCAL",
    )?;

    tx.commit()?;
    obtener_recibo_con_partidas(conn, input.recibo_id)
}

/// Elimina únicamente una partida manual (`es_ajuste_manual = 1`) en `BORRADOR`, recalculando neto y registrando en `audit_log`.
pub fn eliminar_ajuste_auditado_recibo(
    conn: &mut Connection,
    partida_id: i64,
    motivo: &str,
) -> AppResult<ReciboConPartidas> {
    let mot = motivo.trim();
    if mot.is_empty() {
        return Err(AppError::Validacion(
            "El motivo para eliminar el ajuste es obligatorio".into(),
        ));
    }

    let (recibo_id, es_manual, concepto, monto): (i64, i64, String, i64) = conn
        .query_row(
            "SELECT recibo_id, es_ajuste_manual, concepto, monto_centavos
             FROM recibo_partidas WHERE id = ?1",
            params![partida_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => {
                AppError::NoEncontrado(format!("Partida {partida_id} no encontrada"))
            }
            other => AppError::Sqlite(other),
        })?;

    if es_manual != 1 {
        return Err(AppError::ReglaNegocio(
            "Solo se pueden eliminar ajustes manuales auditados; las partidas calculadas provienen de incidencias o salario".into(),
        ));
    }

    let antes = obtener_recibo_con_partidas(conn, recibo_id)?;
    if antes.recibo.congelado {
        return Err(AppError::ReglaNegocio(
            "No se pueden eliminar ajustes de un periodo CERRADO".into(),
        ));
    }

    let tx = conn.transaction()?;
    tx.execute(
        "DELETE FROM recibo_partidas WHERE id = ?1",
        params![partida_id],
    )?;
    recalcular_totales_recibo_en_tx(&tx, recibo_id)?;

    registrar_auditoria(
        &tx,
        "recibo_partidas",
        Some(partida_id),
        "ELIMINAR_AJUSTE_RECIBO",
        mot,
        Some(
            &serde_json::json!({
                "recibo_id": recibo_id,
                "concepto": concepto,
                "monto_centavos": monto,
                "neto_anterior": antes.recibo.neto_centavos
            })
            .to_string(),
        ),
        None,
        "SISTEMA_LOCAL",
    )?;
    tx.commit()?;

    obtener_recibo_con_partidas(conn, recibo_id)
}

/// Marca o desmarca un recibo en `BORRADOR` como `REVISADO`.
pub fn marcar_recibo_revisado(
    conn: &mut Connection,
    recibo_id: i64,
    revisado: bool,
) -> AppResult<ReciboConPartidas> {
    let det = obtener_recibo_con_partidas(conn, recibo_id)?;
    if det.recibo.congelado {
        return Err(AppError::ReglaNegocio(
            "El recibo ya está congelado en un periodo CERRADO".into(),
        ));
    }
    let nuevo_estado = if revisado { "REVISADO" } else { "CALCULADO" };
    conn.execute(
        "UPDATE recibos
         SET estado_calculo = ?1,
             revisado_at = CASE WHEN ?1 = 'REVISADO' THEN strftime('%Y-%m-%dT%H:%M:%fZ', 'now') ELSE NULL END
         WHERE id = ?2",
        params![nuevo_estado, recibo_id],
    )?;
    obtener_recibo_con_partidas(conn, recibo_id)
}

/// Calcula la hoja resumen de efectivo por sucursal sumando los billetes y monedas
/// necesarios para armar **cada sobre individual** de los empleados.
pub fn obtener_resumen_efectivo_sucursales(
    conn: &Connection,
    periodo_id: i64,
) -> AppResult<ResumenEfectivoPeriodo> {
    let _ = obtener_periodo(conn, periodo_id)?;

    let mut stmt = conn.prepare(
        "SELECT r.sucursal_id, s.nombre, r.empleado_id, r.pago_efectivo_centavos, r.pago_tarjeta_centavos
         FROM recibos r
         JOIN sucursales s ON s.id = r.sucursal_id
         WHERE r.periodo_id = ?1
         ORDER BY s.nombre ASC, r.id ASC",
    )?;

    struct AcumSucursal {
        nombre: String,
        empleados_vistos: std::collections::HashSet<i64>,
        sobres: usize,
        efectivo: i64,
        tarjeta: i64,
        piezas: [i64; 15],
    }

    let mut mapa: BTreeMap<i64, AcumSucursal> = BTreeMap::new();
    let mut global_piezas = [0i64; 15];
    let mut empleados_globales: std::collections::HashSet<i64> = std::collections::HashSet::new();
    let mut total_sobres = 0usize;
    let mut total_efectivo = 0i64;
    let mut total_tarjeta = 0i64;

    let rows = stmt.query_map(params![periodo_id], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, i64>(2)?,
            r.get::<_, i64>(3)?,
            r.get::<_, i64>(4)?,
        ))
    })?;

    for row in rows {
        let (suc_id, suc_nombre, emp_id, efectivo, tarjeta) = row?;
        let entry = mapa.entry(suc_id).or_insert_with(|| AcumSucursal {
            nombre: suc_nombre,
            empleados_vistos: std::collections::HashSet::new(),
            sobres: 0,
            efectivo: 0,
            tarjeta: 0,
            piezas: [0i64; 15],
        });
        entry.empleados_vistos.insert(emp_id);
        entry.efectivo += efectivo;
        entry.tarjeta += tarjeta;

        empleados_globales.insert(emp_id);
        total_efectivo += efectivo;
        total_tarjeta += tarjeta;

        if efectivo > 0 {
            entry.sobres += 1;
            total_sobres += 1;
            let desglose_sobre = desglosar_efectivo_centavos(efectivo);
            sumar_desgloses(&mut entry.piezas, &desglose_sobre);
            sumar_desgloses(&mut global_piezas, &desglose_sobre);
        }
    }

    let mut sucursales: Vec<ResumenEfectivoSucursal> = mapa
        .into_iter()
        .map(|(sucursal_id, a)| ResumenEfectivoSucursal {
            sucursal_id,
            sucursal_nombre: a.nombre,
            cantidad_empleados: a.empleados_vistos.len(),
            cantidad_sobres: a.sobres,
            total_efectivo_centavos: a.efectivo,
            total_tarjeta_centavos: a.tarjeta,
            desglose_denominaciones: construir_desglose_desde_contadores(&a.piezas),
        })
        .collect();
    sucursales.sort_by(|a, b| a.sucursal_nombre.cmp(&b.sucursal_nombre));

    Ok(ResumenEfectivoPeriodo {
        periodo_id,
        total_empleados: empleados_globales.len(),
        total_sobres,
        total_efectivo_centavos: total_efectivo,
        total_tarjeta_centavos: total_tarjeta,
        sucursales,
        desglose_global: construir_desglose_desde_contadores(&global_piezas),
    })
}

fn cargar_recibos_para_imprimir(
    conn: &Connection,
    periodo_id: i64,
    sucursal_id: Option<i64>,
    esquema_pago: Option<&str>,
) -> AppResult<Vec<ReciboParaImprimir>> {
    let mut sql = String::from(
        "SELECT r.id, e.puesto
         FROM recibos r
         JOIN empleados e ON e.id = r.empleado_id
         JOIN sucursales s ON s.id = r.sucursal_id
         WHERE r.periodo_id = ?",
    );
    let mut params_vec: Vec<rusqlite::types::Value> =
        vec![rusqlite::types::Value::Integer(periodo_id)];

    if let Some(sid) = sucursal_id {
        sql.push_str(" AND r.sucursal_id = ?");
        params_vec.push(rusqlite::types::Value::Integer(sid));
    }
    if let Some(esq) = esquema_pago.map(str::trim).filter(|s| !s.is_empty()) {
        sql.push_str(" AND r.esquema_pago_usado = ?");
        params_vec.push(rusqlite::types::Value::Text(esq.to_uppercase()));
    }
    sql.push_str(
        " ORDER BY r.patron_usado ASC, s.nombre ASC, e.nombre_completo ASC, (r.tipo_recibo = 'ORDINARIO') DESC",
    );

    let mut stmt = conn.prepare(&sql)?;
    let ids: Vec<(i64, String)> = stmt
        .query_map(rusqlite::params_from_iter(params_vec), |r| {
            Ok((r.get(0)?, r.get(1)?))
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut out = Vec::with_capacity(ids.len());
    for (recibo_id, puesto) in ids {
        let det = obtener_recibo_con_partidas(conn, recibo_id)?;
        out.push(ReciboParaImprimir {
            recibo: det.recibo,
            puesto,
            partidas: det.partidas,
        });
    }
    Ok(out)
}

/// Crea un lote de impresión persistente en SQLite para control y recuperación ante atascos.
pub fn crear_lote_impresion(
    conn: &mut Connection,
    periodo_id: i64,
    formato: &str,
    sucursal_id: Option<i64>,
    esquema_pago: Option<&str>,
) -> AppResult<ImpresionLoteDetalle> {
    let fmt_canon = formato.trim().to_uppercase();
    if fmt_canon != "MEDIA_CARTA_PDF" && fmt_canon != "TERMICA_80MM_ESCPOS" {
        return Err(AppError::Validacion(
            "Formato inválido: use MEDIA_CARTA_PDF o TERMICA_80MM_ESCPOS".into(),
        ));
    }

    let _ = obtener_periodo(conn, periodo_id)?;
    let recibos = cargar_recibos_para_imprimir(conn, periodo_id, sucursal_id, esquema_pago)?;
    if recibos.is_empty() {
        return Err(AppError::ReglaNegocio(
            "No hay recibos que coincidan con los filtros para crear el lote".into(),
        ));
    }

    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO impresion_lotes (periodo_id, formato, estado, total_recibos, ultimo_indice_impreso)
         VALUES (?1, ?2, 'PENDIENTE', ?3, 0)",
        params![periodo_id, fmt_canon, recibos.len() as i64],
    )?;
    let lote_id = tx.last_insert_rowid();

    for (idx, item) in recibos.iter().enumerate() {
        tx.execute(
            "INSERT INTO impresion_items (lote_id, recibo_id, orden, estado, error_msg)
             VALUES (?1, ?2, ?3, 'PENDIENTE', '')",
            params![lote_id, item.recibo.id, (idx + 1) as i64],
        )?;
    }

    registrar_auditoria(
        &tx,
        "impresion_lotes",
        Some(lote_id),
        "CREAR_LOTE_IMPRESION",
        &format!("Lote {fmt_canon} creado con {} recibo(s)", recibos.len()),
        None,
        None,
        "SISTEMA_LOCAL",
    )?;
    tx.commit()?;

    obtener_lote_detalle(conn, lote_id)
}

pub fn listar_lotes_periodo(conn: &Connection, periodo_id: i64) -> AppResult<Vec<ImpresionLote>> {
    let mut stmt = conn.prepare(
        "SELECT id, periodo_id, formato, estado, total_recibos, ultimo_indice_impreso,
                created_at, updated_at
         FROM impresion_lotes
         WHERE periodo_id = ?1
         ORDER BY id DESC",
    )?;
    let rows = stmt.query_map(params![periodo_id], |r| {
        Ok(ImpresionLote {
            id: r.get(0)?,
            periodo_id: r.get(1)?,
            formato: r.get(2)?,
            estado: r.get(3)?,
            total_recibos: r.get::<_, i64>(4)? as usize,
            ultimo_indice_impreso: r.get::<_, i64>(5)? as usize,
            created_at: r.get(6)?,
            updated_at: r.get(7)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn obtener_lote_detalle(conn: &Connection, lote_id: i64) -> AppResult<ImpresionLoteDetalle> {
    let lote = conn
        .query_row(
            "SELECT id, periodo_id, formato, estado, total_recibos, ultimo_indice_impreso,
                    created_at, updated_at
             FROM impresion_lotes WHERE id = ?1",
            params![lote_id],
            |r| {
                Ok(ImpresionLote {
                    id: r.get(0)?,
                    periodo_id: r.get(1)?,
                    formato: r.get(2)?,
                    estado: r.get(3)?,
                    total_recibos: r.get::<_, i64>(4)? as usize,
                    ultimo_indice_impreso: r.get::<_, i64>(5)? as usize,
                    created_at: r.get(6)?,
                    updated_at: r.get(7)?,
                })
            },
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => {
                AppError::NoEncontrado(format!("Lote de impresión {lote_id} no encontrado"))
            }
            other => AppError::Sqlite(other),
        })?;

    let mut stmt = conn.prepare(
        "SELECT ii.id, ii.lote_id, ii.recibo_id, ii.orden,
                e.numero_empleado, e.nombre_completo, s.nombre,
                r.esquema_pago_usado, r.neto_centavos, ii.estado, ii.error_msg, ii.impreso_at
         FROM impresion_items ii
         JOIN recibos r ON r.id = ii.recibo_id
         JOIN empleados e ON e.id = r.empleado_id
         JOIN sucursales s ON s.id = r.sucursal_id
         WHERE ii.lote_id = ?1
         ORDER BY ii.orden ASC",
    )?;
    let rows = stmt.query_map(params![lote_id], |r| {
        Ok(ImpresionItemDetalle {
            id: r.get(0)?,
            lote_id: r.get(1)?,
            recibo_id: r.get(2)?,
            orden: r.get::<_, i64>(3)? as usize,
            numero_empleado: r.get(4)?,
            nombre_completo: r.get(5)?,
            sucursal_nombre: r.get(6)?,
            esquema_pago_usado: r.get(7)?,
            neto_centavos: r.get(8)?,
            estado: r.get(9)?,
            error_msg: r.get(10)?,
            impreso_at: r.get(11)?,
        })
    })?;

    let mut items = Vec::new();
    for r in rows {
        items.push(r?);
    }
    Ok(ImpresionLoteDetalle { lote, items })
}

/// Genera un PDF Media Carta (2 recibos por hoja) en `output_dir` para impresión en impresoras normales.
/// Permite generar desde `desde_orden` (por defecto 1) para reimprimir solo a partir de donde se atascó una hoja.
pub fn generar_pdf_lote_en_disco(
    conn: &mut Connection,
    lote_id: i64,
    desde_orden: usize,
    output_dir: &Path,
) -> AppResult<PdfGeneradoInfo> {
    let detalle = obtener_lote_detalle(conn, lote_id)?;
    let periodo = obtener_periodo(conn, detalle.lote.periodo_id)?;
    let orden_min = desde_orden.max(1);

    let pendientes: Vec<&ImpresionItemDetalle> = detalle
        .items
        .iter()
        .filter(|i| i.orden >= orden_min)
        .collect();
    if pendientes.is_empty() {
        return Err(AppError::Validacion(
            "No hay recibos pendientes a partir del orden indicado".into(),
        ));
    }

    let mut recibos_pdf = Vec::with_capacity(pendientes.len());
    for it in &pendientes {
        let det = obtener_recibo_con_partidas(conn, it.recibo_id)?;
        let puesto: String = conn.query_row(
            "SELECT puesto FROM empleados WHERE id = ?1",
            params![det.recibo.empleado_id],
            |r| r.get(0),
        )?;
        recibos_pdf.push(ReciboParaImprimir {
            recibo: det.recibo,
            puesto,
            partidas: det.partidas,
        });
    }

    let bytes = generar_pdf_recibos_media_carta(&recibos_pdf, &periodo);
    fs::create_dir_all(output_dir)?;
    let ts = Local::now().format("%Y%m%d_%H%M%S");
    let filename = format!("recibos_{}_lote{lote_id}_desde{orden_min}_{ts}.pdf", periodo.codigo);
    let path: PathBuf = output_dir.join(filename);
    fs::write(&path, bytes)?;

    let total_recibos = recibos_pdf.len();
    let total_paginas = (total_recibos + 1) / 2;
    let max_orden = pendientes.last().map(|i| i.orden).unwrap_or(0);

    let tx = conn.transaction()?;
    for it in &pendientes {
        tx.execute(
            "UPDATE impresion_items
             SET estado = 'IMPRESO', error_msg = '',
                 impreso_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             WHERE id = ?1",
            params![it.id],
        )?;
    }
    tx.execute(
        "UPDATE impresion_lotes
         SET estado = 'COMPLETADO', ultimo_indice_impreso = ?1,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?2",
        params![max_orden as i64, lote_id],
    )?;
    tx.commit()?;

    Ok(PdfGeneradoInfo {
        ruta_archivo: path.to_string_lossy().into_owned(),
        total_recibos,
        total_paginas,
        lote_id: Some(lote_id),
    })
}

/// Genera en disco el PDF de Hoja Resumen de Efectivo por Sucursal con desglose de billetes.
pub fn generar_pdf_resumen_efectivo_en_disco(
    conn: &Connection,
    periodo_id: i64,
    output_dir: &Path,
) -> AppResult<PdfGeneradoInfo> {
    let periodo = obtener_periodo(conn, periodo_id)?;
    let resumen = obtener_resumen_efectivo_sucursales(conn, periodo_id)?;
    let bytes = generar_pdf_resumen_efectivo(&resumen, &periodo);

    fs::create_dir_all(output_dir)?;
    let ts = Local::now().format("%Y%m%d_%H%M%S");
    let filename = format!("resumen_efectivo_{}_{ts}.pdf", periodo.codigo);
    let path = output_dir.join(filename);
    fs::write(&path, bytes)?;

    Ok(PdfGeneradoInfo {
        ruta_archivo: path.to_string_lossy().into_owned(),
        total_recibos: resumen.total_sobres,
        total_paginas: 1,
        lote_id: None,
    })
}

/// Imprime en lote por impresora térmica 80 mm ESC/POS recibo por recibo con persistencia paso a paso
/// para recuperación exacta si ocurre un atasco o desconexión.
pub fn ejecutar_impresion_lote_escpos(
    conn: &mut Connection,
    lote_id: i64,
    nombre_impresora: &str,
    desde_orden: Option<usize>,
) -> AppResult<ImpresionLoteDetalle> {
    if nombre_impresora.trim().is_empty() {
        return Err(AppError::Validacion(
            "Selecciona una impresora térmica ESC/POS antes de imprimir".into(),
        ));
    }

    let detalle = obtener_lote_detalle(conn, lote_id)?;
    let periodo = obtener_periodo(conn, detalle.lote.periodo_id)?;
    let orden_inicio = desde_orden
        .unwrap_or(detalle.lote.ultimo_indice_impreso + 1)
        .max(1);

    conn.execute(
        "UPDATE impresion_lotes SET estado = 'EN_PROCESO', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?1",
        params![lote_id],
    )?;

    for item in detalle
        .items
        .iter()
        .filter(|i| i.orden >= orden_inicio && i.estado != "IMPRESO")
    {
        let det = obtener_recibo_con_partidas(conn, item.recibo_id)?;
        let puesto: String = conn.query_row(
            "SELECT puesto FROM empleados WHERE id = ?1",
            params![det.recibo.empleado_id],
            |r| r.get(0),
        )?;
        let rec_print = ReciboParaImprimir {
            recibo: det.recibo,
            puesto,
            partidas: det.partidas,
        };
        let escpos_bytes = generar_ticket_escpos(&rec_print, &periodo);

        match enviar_raw_a_impresora_windows(nombre_impresora, &escpos_bytes) {
            Ok(()) => {
                conn.execute(
                    "UPDATE impresion_items
                     SET estado = 'IMPRESO', error_msg = '',
                         impreso_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?1",
                    params![item.id],
                )?;
                conn.execute(
                    "UPDATE impresion_lotes
                     SET ultimo_indice_impreso = ?1,
                         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?2",
                    params![item.orden as i64, lote_id],
                )?;
            }
            Err(e) => {
                let err_txt = e.to_string();
                conn.execute(
                    "UPDATE impresion_items SET estado = 'ERROR', error_msg = ?1 WHERE id = ?2",
                    params![err_txt, item.id],
                )?;
                conn.execute(
                    "UPDATE impresion_lotes
                     SET estado = 'INTERRUMPIDO',
                         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?1",
                    params![lote_id],
                )?;
                return Err(AppError::Io(std::io::Error::new(
                    std::io::ErrorKind::BrokenPipe,
                    format!(
                        "Impresión interrumpida en recibo #{} ({}): {}. Puedes reanudar desde ese recibo.",
                        item.orden, item.numero_empleado, err_txt
                    ),
                )));
            }
        }
    }

    conn.execute(
        "UPDATE impresion_lotes
         SET estado = 'COMPLETADO',
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?1",
        params![lote_id],
    )?;

    obtener_lote_detalle(conn, lote_id)
}

/// Permite reportar manualmente un atasco de papel desde el recibo N (`orden_atasco`),
/// revirtiendo de `orden_atasco` en adelante a `PENDIENTE` para reimprimir exactamente desde allí.
pub fn reportar_atasco_y_preparar_reanudacion(
    conn: &mut Connection,
    lote_id: i64,
    orden_atasco: usize,
) -> AppResult<ImpresionLoteDetalle> {
    if orden_atasco == 0 {
        return Err(AppError::Validacion(
            "El número de orden del recibo atascado debe ser >= 1".into(),
        ));
    }
    let detalle = obtener_lote_detalle(conn, lote_id)?;
    if orden_atasco > detalle.lote.total_recibos {
        return Err(AppError::Validacion(format!(
            "El orden {orden_atasco} excede el total de recibos del lote ({})",
            detalle.lote.total_recibos
        )));
    }

    let ultimo_bueno = orden_atasco - 1;
    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE impresion_items
         SET estado = 'PENDIENTE', error_msg = 'Reimpresión por atasco de papel', impreso_at = NULL
         WHERE lote_id = ?1 AND orden >= ?2",
        params![lote_id, orden_atasco as i64],
    )?;
    tx.execute(
        "UPDATE impresion_lotes
         SET estado = 'INTERRUMPIDO', ultimo_indice_impreso = ?1,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?2",
        params![ultimo_bueno as i64, lote_id],
    )?;
    registrar_auditoria(
        &tx,
        "impresion_lotes",
        Some(lote_id),
        "ATASCO_RECUPERACION",
        &format!("Preparada recuperación de lote desde recibo #{orden_atasco}"),
        None,
        None,
        "SISTEMA_LOCAL",
    )?;
    tx.commit()?;

    obtener_lote_detalle(conn, lote_id)
}
