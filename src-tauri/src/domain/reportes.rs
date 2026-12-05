use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

use chrono::Local;
use rusqlite::Connection;
use rust_decimal::Decimal;
use rust_xlsxwriter::{Format, Workbook};
use serde::Serialize;

use crate::domain::nomina::obtener_resumen_nomina_periodo;
use crate::domain::periodos::obtener_periodo;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize)]
pub struct ExcelExportadoInfo {
    pub ruta_archivo: String,
    pub total_recibos: usize,
    pub periodo_codigo: String,
}

/// Convierte centavos enteros a número decimal de Excel (solo en la capa final de serialización a celda).
pub(crate) fn centavos_a_excel_num(centavos: i64) -> AppResult<f64> {
    Decimal::new(centavos, 2)
        .to_string()
        .parse::<f64>()
        .map_err(|_| AppError::Validacion("Error convirtiendo monto a celda Excel".into()))
}

/// Exporta la pre-nómina / nómina de un periodo a Excel (`.xlsx`) con fórmulas nativas (`=F-G`, `=SUM`, `=SUMIF`, `=COUNTIF`).
pub fn exportar_nomina_xlsx_periodo(
    conn: &Connection,
    periodo_id: i64,
    output_dir: &Path,
) -> AppResult<ExcelExportadoInfo> {
    let periodo = obtener_periodo(conn, periodo_id)?;
    let resumen = obtener_resumen_nomina_periodo(conn, periodo_id)?;
    if resumen.recibos.is_empty() {
        return Err(AppError::ReglaNegocio(
            "El periodo no tiene recibos calculados para exportar a Excel".into(),
        ));
    }

    let mut workbook = Workbook::new();

    let fmt_titulo = Format::new().set_bold().set_font_size(13);
    let fmt_header = Format::new().set_bold().set_background_color(0x1F2937).set_font_color(0xFFFFFF);
    let fmt_moneda = Format::new().set_num_format("$#,##0.00");
    let fmt_moneda_bold = Format::new().set_bold().set_num_format("$#,##0.00");
    let fmt_bold = Format::new().set_bold();

    // ========================================================================
    // Hoja 1: Nomina_Detalle
    // ========================================================================
    let ws1 = workbook.add_worksheet();
    ws1.set_name("Nomina_Detalle")
        .map_err(|e| AppError::Validacion(e.to_string()))?;

    ws1.write_string_with_format(
        0,
        0,
        &format!("Nómina {} — {} ({} al {}) [{}]", periodo.codigo, periodo.nombre, periodo.fecha_inicio, periodo.fecha_fin, periodo.estado),
        &fmt_titulo,
    )
    .map_err(|e| AppError::Validacion(e.to_string()))?;

    let headers1 = [
        "No. Empleado",
        "Nombre Completo",
        "Sucursal",
        "Esquema",
        "Sueldo Base",
        "Percepciones",
        "Deducciones",
        "Neto (Fórmula)",
        "Tarjeta",
        "Efectivo",
        "Estado",
        "Patrón",
        "Tipo Recibo",
    ];
    for (col, h) in headers1.iter().enumerate() {
        ws1.write_string_with_format(2, col as u16, *h, &fmt_header)
            .map_err(|e| AppError::Validacion(e.to_string()))?;
    }

    let first_data_row = 4u32; // Excel 1-indexed (row index 3 -> Excel row 4)
    let mut sucursales_set: BTreeSet<String> = BTreeSet::new();

    for (idx, r) in resumen.recibos.iter().enumerate() {
        let row_idx = 3 + idx as u32;
        let excel_row = row_idx + 1;
        sucursales_set.insert(r.sucursal_nombre.clone());

        ws1.write_string(row_idx, 0, &r.numero_empleado)
            .map_err(|e| AppError::Validacion(e.to_string()))?;
        ws1.write_string(row_idx, 1, &r.nombre_completo)
            .map_err(|e| AppError::Validacion(e.to_string()))?;
        ws1.write_string(row_idx, 2, &r.sucursal_nombre)
            .map_err(|e| AppError::Validacion(e.to_string()))?;
        ws1.write_string(row_idx, 3, &r.esquema_pago_usado)
            .map_err(|e| AppError::Validacion(e.to_string()))?;
        ws1.write_number_with_format(
            row_idx,
            4,
            centavos_a_excel_num(r.sueldo_base_usado_centavos)?,
            &fmt_moneda,
        )
        .map_err(|e| AppError::Validacion(e.to_string()))?;
        ws1.write_number_with_format(
            row_idx,
            5,
            centavos_a_excel_num(r.total_percepciones_centavos)?,
            &fmt_moneda,
        )
        .map_err(|e| AppError::Validacion(e.to_string()))?;
        ws1.write_number_with_format(
            row_idx,
            6,
            centavos_a_excel_num(r.total_deducciones_centavos)?,
            &fmt_moneda,
        )
        .map_err(|e| AppError::Validacion(e.to_string()))?;
        // Fórmula exacta Neto = Percepciones - Deducciones
        ws1.write_formula_with_format(
            row_idx,
            7,
            format!("=F{excel_row}-G{excel_row}").as_str(),
            &fmt_moneda,
        )
        .map_err(|e| AppError::Validacion(e.to_string()))?;
        ws1.write_number_with_format(
            row_idx,
            8,
            centavos_a_excel_num(r.pago_tarjeta_centavos)?,
            &fmt_moneda,
        )
        .map_err(|e| AppError::Validacion(e.to_string()))?;
        ws1.write_number_with_format(
            row_idx,
            9,
            centavos_a_excel_num(r.pago_efectivo_centavos)?,
            &fmt_moneda,
        )
        .map_err(|e| AppError::Validacion(e.to_string()))?;
        ws1.write_string(
            row_idx,
            10,
            if r.congelado { "CONGELADO" } else { &r.estado_calculo },
        )
        .map_err(|e| AppError::Validacion(e.to_string()))?;
        ws1.write_string(row_idx, 11, &r.patron_usado)
            .map_err(|e| AppError::Validacion(e.to_string()))?;
        ws1.write_string(row_idx, 12, &r.tipo_recibo)
            .map_err(|e| AppError::Validacion(e.to_string()))?;
    }

    let last_data_row = first_data_row + resumen.recibos.len() as u32 - 1;
    let total_row_idx = 3 + resumen.recibos.len() as u32;
    ws1.write_string_with_format(total_row_idx, 0, "TOTALES", &fmt_bold)
        .map_err(|e| AppError::Validacion(e.to_string()))?;

    for (col, letter) in [(4u16, "E"), (5, "F"), (6, "G"), (7, "H"), (8, "I"), (9, "J")] {
        ws1.write_formula_with_format(
            total_row_idx,
            col,
            format!("=SUM({letter}{first_data_row}:{letter}{last_data_row})").as_str(),
            &fmt_moneda_bold,
        )
        .map_err(|e| AppError::Validacion(e.to_string()))?;
    }
    ws1.autofit();

    // ========================================================================
    // Hoja 2: Resumen_Sucursales (con fórmulas COUNTIF / SUMIF hacia Nomina_Detalle)
    // ========================================================================
    let ws2 = workbook.add_worksheet();
    ws2.set_name("Resumen_Sucursales")
        .map_err(|e| AppError::Validacion(e.to_string()))?;

    ws2.write_string_with_format(0, 0, "Resumen por Sucursal (Fórmulas Dinámicas)", &fmt_titulo)
        .map_err(|e| AppError::Validacion(e.to_string()))?;

    let headers2 = [
        "Sucursal",
        "Empleados",
        "Percepciones",
        "Deducciones",
        "Neto",
        "Tarjeta",
        "Efectivo",
    ];
    for (col, h) in headers2.iter().enumerate() {
        ws2.write_string_with_format(2, col as u16, *h, &fmt_header)
            .map_err(|e| AppError::Validacion(e.to_string()))?;
    }

    let suc_range = format!("Nomina_Detalle!$C${first_data_row}:$C${last_data_row}");
    let suc_list: Vec<String> = sucursales_set.into_iter().collect();
    for (idx, suc_nombre) in suc_list.iter().enumerate() {
        let r_idx = 3 + idx as u32;
        let erow = r_idx + 1;
        ws2.write_string(r_idx, 0, suc_nombre)
            .map_err(|e| AppError::Validacion(e.to_string()))?;
        ws2.write_formula(r_idx, 1, format!("=COUNTIF({suc_range},A{erow})").as_str())
            .map_err(|e| AppError::Validacion(e.to_string()))?;

        for (col, letter) in [(2u16, "F"), (3, "G"), (4, "H"), (5, "I"), (6, "J")] {
            let sum_range = format!("Nomina_Detalle!${letter}${first_data_row}:${letter}${last_data_row}");
            ws2.write_formula_with_format(
                r_idx,
                col,
                format!("=SUMIF({suc_range},A{erow},{sum_range})").as_str(),
                &fmt_moneda,
            )
            .map_err(|e| AppError::Validacion(e.to_string()))?;
        }
    }

    let suc_first_row = 4u32;
    let suc_last_row = suc_first_row + suc_list.len() as u32 - 1;
    let suc_tot_idx = 3 + suc_list.len() as u32;
    ws2.write_string_with_format(suc_tot_idx, 0, "GRAN TOTAL", &fmt_bold)
        .map_err(|e| AppError::Validacion(e.to_string()))?;
    ws2.write_formula_with_format(
        suc_tot_idx,
        1,
        format!("=SUM(B{suc_first_row}:B{suc_last_row})").as_str(),
        &fmt_bold,
    )
    .map_err(|e| AppError::Validacion(e.to_string()))?;
    for (col, letter) in [(2u16, "C"), (3, "D"), (4, "E"), (5, "F"), (6, "G")] {
        ws2.write_formula_with_format(
            suc_tot_idx,
            col,
            format!("=SUM({letter}{suc_first_row}:{letter}{suc_last_row})").as_str(),
            &fmt_moneda_bold,
        )
        .map_err(|e| AppError::Validacion(e.to_string()))?;
    }
    ws2.autofit();

    // ========================================================================
    // Hoja 3: Bitacora_Audit
    // ========================================================================
    let ws3 = workbook.add_worksheet();
    ws3.set_name("Bitacora_Audit")
        .map_err(|e| AppError::Validacion(e.to_string()))?;
    let headers3 = ["ID", "Fecha", "Tabla", "Acción", "Motivo", "Usuario"];
    for (col, h) in headers3.iter().enumerate() {
        ws3.write_string_with_format(0, col as u16, *h, &fmt_header)
            .map_err(|e| AppError::Validacion(e.to_string()))?;
    }

    let mut log_stmt = conn.prepare(
        "SELECT id, created_at, tabla, accion, motivo, usuario
         FROM audit_log
         ORDER BY id DESC
         LIMIT 200",
    )?;
    let log_rows = log_stmt.query_map([], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, String>(4)?,
            r.get::<_, String>(5)?,
        ))
    })?;
    for (idx, row_res) in log_rows.enumerate() {
        let (id, created, tabla, accion, motivo, usuario) = row_res?;
        let r_idx = 1 + idx as u32;
        ws3.write_number(r_idx, 0, id as f64)
            .map_err(|e| AppError::Validacion(e.to_string()))?;
        ws3.write_string(r_idx, 1, &created)
            .map_err(|e| AppError::Validacion(e.to_string()))?;
        ws3.write_string(r_idx, 2, &tabla)
            .map_err(|e| AppError::Validacion(e.to_string()))?;
        ws3.write_string(r_idx, 3, &accion)
            .map_err(|e| AppError::Validacion(e.to_string()))?;
        ws3.write_string(r_idx, 4, &motivo)
            .map_err(|e| AppError::Validacion(e.to_string()))?;
        ws3.write_string(r_idx, 5, &usuario)
            .map_err(|e| AppError::Validacion(e.to_string()))?;
    }
    ws3.autofit();

    fs::create_dir_all(output_dir)?;
    let ts = Local::now().format("%Y%m%d_%H%M%S");
    let path: PathBuf = output_dir.join(format!("nomina_{}_{ts}.xlsx", periodo.codigo));
    workbook
        .save(&path)
        .map_err(|e| AppError::Validacion(format!("Error al guardar archivo Excel: {e}")))?;

    Ok(ExcelExportadoInfo {
        ruta_archivo: path.to_string_lossy().into_owned(),
        total_recibos: resumen.recibos.len(),
        periodo_codigo: periodo.codigo,
    })
}
