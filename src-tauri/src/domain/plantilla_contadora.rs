use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};

use calamine::{open_workbook_auto, open_workbook_auto_from_rs, Reader};
use chrono::Local;
use rusqlite::{params, Connection, OptionalExtension};
use rust_xlsxwriter::{Format, Workbook};
use serde::{Deserialize, Serialize};

use crate::domain::audit::registrar_auditoria;
use crate::domain::conciliacion::{cell_to_centavos, cell_to_string};
use crate::domain::empleados::listar_empleados_con_filtro;
use crate::domain::incidencias::registrar_incidencia_en_expediente_tx;
use crate::domain::periodos::obtener_periodo;
use crate::domain::reportes::centavos_a_excel_num;
use crate::error::{AppError, AppResult};
use crate::money::parse_escalado_100;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DispersionTarjetaItem {
    pub empleado_id: i64,
    pub numero_empleado: String,
    pub nombre_completo: String,
    pub sucursal_nombre: String,
    pub patron: String,
    pub esquema_pago: String,
    pub tarjeta_centavos: i64,
    pub fuente: String,
    pub notas: String,
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GuardarDispersionTarjetaInput {
    pub periodo_id: i64,
    pub empleado_id: i64,
    pub tarjeta_centavos: i64,
    #[serde(default)]
    pub notas: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct PlantillaGeneradaInfo {
    pub ruta_archivo: String,
    pub periodo_codigo: String,
    pub total_empleados: usize,
    pub total_cesar: usize,
    pub total_rocio: usize,
}

#[derive(Debug, Clone, Deserialize)]
pub struct PlantillaContadoraInput {
    pub periodo_id: i64,
    #[serde(default)]
    pub ruta_xlsx: Option<String>,
    #[serde(default)]
    pub archivo_bytes: Option<Vec<u8>>,
    #[serde(default)]
    pub nombre_archivo: Option<String>,
    #[serde(default)]
    pub texto_tabla: Option<String>,
    #[serde(default)]
    pub hoja: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct FilaPlantillaPreview {
    pub linea: usize,
    pub hoja: String,
    pub numero_empleado: String,
    pub empleado_id: Option<i64>,
    pub nombre_empleado: Option<String>,
    pub patron: Option<String>,
    pub modalidad_sueldo: Option<String>,
    pub es_solo_horas_extra: bool,
    pub horas_centesimas: i64,
    pub sueldo_excel_centavos: i64,
    pub sueldo_calculado_sistema_centavos: i64,
    pub discrepancia_horas_centavos: i64,
    pub tarjeta_centavos: i64,
    pub prima_dominical_centavos: i64,
    pub vacaciones_centavos: i64,
    pub apoyo_centavos: i64,
    pub desayuno_centavos: i64,
    pub bonos_centavos: i64,
    pub faltas_centavos: i64,
    pub infonavit_centavos: i64,
    pub fonacot_centavos: i64,
    pub prestamo_excel_centavos: i64,
    pub prestamo_sistema_centavos: i64,
    pub tickets_centavos: i64,
    pub faltantes_centavos: i64,
    pub otros_descuentos_centavos: i64,
    pub horas_extra_separadas_centavos: i64,
    pub tickets_horas_extra_centavos: i64,
    pub notas: String,
    pub es_duplicado: bool,
    pub advertencias: Vec<String>,
    pub valida: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PlantillaImportPreview {
    pub periodo_id: i64,
    pub periodo_codigo: String,
    pub fuente_nombre: String,
    pub filas: Vec<FilaPlantillaPreview>,
    pub total_filas: usize,
    pub total_validas: usize,
    pub total_errores: usize,
    pub duplicados_detectados: usize,
    pub discrepancias_horas_detectadas: usize,
    pub diferencias_prestamo_detectadas: usize,
    pub total_tarjeta_centavos: i64,
    pub total_vales_horas_extra: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct ResultadoImportPlantilla {
    pub periodo_id: i64,
    pub dispersiones_actualizadas: usize,
    pub incidencias_creadas: usize,
    pub vales_horas_extra_creados: usize,
    pub advertencias_totales: usize,
}

/// Lista la captura de tarjeta variable del periodo para empleados activos (priorizando MIXTO_VARIABLE y MIXTO/TARJETA).
pub fn listar_dispersion_tarjeta_periodo(
    conn: &Connection,
    periodo_id: i64,
) -> AppResult<Vec<DispersionTarjetaItem>> {
    obtener_periodo(conn, periodo_id)?;
    let mut stmt = conn.prepare(
        "SELECT e.id, e.numero_empleado, e.nombre_completo, s.nombre, e.patron, e.esquema_pago,
                COALESCE(d.tarjeta_centavos,
                    CASE WHEN e.esquema_pago = 'MIXTO' THEN e.monto_tarjeta_fijo_centavos ELSE 0 END
                ) AS tarjeta_centavos,
                COALESCE(d.fuente, 'MANUAL') AS fuente,
                COALESCE(d.notas, '') AS notas,
                d.updated_at
         FROM empleados e
         JOIN sucursales s ON s.id = e.sucursal_id
         LEFT JOIN dispersion_tarjeta_periodo d
           ON d.empleado_id = e.id AND d.periodo_id = ?1
         WHERE e.estado = 'ACTIVO'
         ORDER BY e.patron ASC, s.nombre ASC, e.nombre_completo ASC",
    )?;
    let rows = stmt.query_map(params![periodo_id], |r| {
        Ok(DispersionTarjetaItem {
            empleado_id: r.get(0)?,
            numero_empleado: r.get(1)?,
            nombre_completo: r.get(2)?,
            sucursal_nombre: r.get(3)?,
            patron: r.get(4)?,
            esquema_pago: r.get(5)?,
            tarjeta_centavos: r.get(6)?,
            fuente: r.get(7)?,
            notas: r.get(8)?,
            updated_at: r.get(9)?,
        })
    })?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

/// Registra o actualiza manualmente el monto de tarjeta del periodo para un empleado.
pub fn guardar_dispersion_tarjeta(
    conn: &mut Connection,
    input: GuardarDispersionTarjetaInput,
) -> AppResult<()> {
    let periodo = obtener_periodo(conn, input.periodo_id)?;
    if periodo.estado != "BORRADOR" {
        return Err(AppError::ReglaNegocio(format!(
            "El periodo {} está CERRADO: no se puede editar la dispersión por tarjeta",
            periodo.codigo
        )));
    }
    if input.tarjeta_centavos < 0 {
        return Err(AppError::Validacion(
            "El monto de tarjeta no puede ser negativo".into(),
        ));
    }
    let estado_emp: Option<String> = conn
        .query_row(
            "SELECT estado FROM empleados WHERE id = ?1",
            params![input.empleado_id],
            |r| r.get(0),
        )
        .optional()?;
    match estado_emp.as_deref() {
        None => {
            return Err(AppError::NoEncontrado(format!(
                "Empleado {} no encontrado",
                input.empleado_id
            )))
        }
        Some("ACTIVO") => {}
        Some(_) => {
            return Err(AppError::ReglaNegocio(
                "No se puede asignar tarjeta a un empleado dado de BAJA".into(),
            ))
        }
    }

    let notas = input.notas.trim().to_string();
    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO dispersion_tarjeta_periodo (
            periodo_id, empleado_id, tarjeta_centavos, fuente, notas
         ) VALUES (?1, ?2, ?3, 'MANUAL', ?4)
         ON CONFLICT(periodo_id, empleado_id) DO UPDATE SET
            tarjeta_centavos = excluded.tarjeta_centavos,
            fuente = 'MANUAL',
            notas = excluded.notas,
            updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')",
        params![
            input.periodo_id,
            input.empleado_id,
            input.tarjeta_centavos,
            notas
        ],
    )?;

    registrar_auditoria(
        &tx,
        "dispersion_tarjeta_periodo",
        Some(input.empleado_id),
        "UPSERT_TARJETA",
        "Captura manual de tarjeta variable del periodo",
        None,
        Some(
            &serde_json::json!({
                "periodo_id": input.periodo_id,
                "empleado_id": input.empleado_id,
                "tarjeta_centavos": input.tarjeta_centavos,
                "notas": notas
            })
            .to_string(),
        ),
        "SISTEMA_LOCAL",
    )?;
    tx.commit()?;
    Ok(())
}

/// Genera la Plantilla Oficial Excel (`.xlsx`) para la Contadora con hojas separadas para `CESAR` y `ROCIO`
/// y fórmulas nativas compatibles con la reimportación automática a RH.
pub fn generar_plantilla_contadora_xlsx(
    conn: &Connection,
    periodo_id: i64,
    output_dir: &Path,
) -> AppResult<PlantillaGeneradaInfo> {
    let periodo = obtener_periodo(conn, periodo_id)?;
    let mut empleados = listar_empleados_con_filtro(conn, None, Some(true), None)?;
    if empleados.is_empty() {
        return Err(AppError::ReglaNegocio(
            "No hay empleados activos para generar la plantilla de contadora".into(),
        ));
    }
    empleados.sort_by(|a, b| {
        a.patron
            .cmp(&b.patron)
            .then_with(|| a.sucursal_nombre.cmp(&b.sucursal_nombre))
            .then_with(|| a.numero_empleado.cmp(&b.numero_empleado))
    });

    // Mapa de tarjeta capturada y préstamos activos por empleado para pre-llenado inteligente
    let mut dispersiones: HashMap<i64, i64> = HashMap::new();
    {
        let mut stmt = conn.prepare(
            "SELECT empleado_id, tarjeta_centavos FROM dispersion_tarjeta_periodo WHERE periodo_id = ?1",
        )?;
        let rows = stmt.query_map(params![periodo_id], |r| Ok((r.get(0)?, r.get(1)?)))?;
        for r in rows {
            let (eid, t) = r?;
            dispersiones.insert(eid, t);
        }
    }

    let mut prestamos_sugeridos: HashMap<i64, i64> = HashMap::new();
    {
        let mut stmt = conn.prepare(
            "SELECT empleado_id,
                    SUM(MIN(abono_periodico_centavos, saldo_pendiente_centavos))
             FROM prestamos
             WHERE estado = 'ACTIVO' AND saldo_pendiente_centavos > 0
             GROUP BY empleado_id",
        )?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
        for r in rows {
            let (eid, m) = r?;
            prestamos_sugeridos.insert(eid, m);
        }
    }

    let cesar_emps: Vec<_> = empleados.iter().filter(|e| e.patron == "CESAR").collect();
    let rocio_emps: Vec<_> = empleados.iter().filter(|e| e.patron == "ROCIO").collect();

    let mut workbook = Workbook::new();
    let fmt_title = Format::new().set_bold().set_font_size(13).set_font_color(0x064E3B);
    let fmt_note = Format::new().set_italic().set_font_size(9).set_font_color(0x374151);
    let fmt_hdr_base = Format::new()
        .set_bold()
        .set_background_color(0x065F46)
        .set_font_color(0xFFFFFF);
    let fmt_hdr_edit = Format::new()
        .set_bold()
        .set_background_color(0xB45309)
        .set_font_color(0xFFFFFF);
    let fmt_hdr_extra = Format::new()
        .set_bold()
        .set_background_color(0x1D4ED8)
        .set_font_color(0xFFFFFF);
    let fmt_moneda = Format::new().set_num_format("$#,##0.00");
    let fmt_moneda_edit = Format::new()
        .set_num_format("$#,##0.00")
        .set_background_color(0xFEF9C3);
    let fmt_num_edit = Format::new()
        .set_num_format("0.00")
        .set_background_color(0xFEF9C3);
    let fmt_moneda_calc = Format::new()
        .set_bold()
        .set_num_format("$#,##0.00")
        .set_background_color(0xECFDF5);
    let fmt_moneda_bold = Format::new().set_bold().set_num_format("$#,##0.00");
    let fmt_bold = Format::new().set_bold();

    let headers = [
        ("No. Emp", false, false),
        ("Nombre Completo", false, false),
        ("Sucursal", false, false),
        ("Modalidad", false, false),
        ("Sueldo / Tarifa Hr", false, false),
        ("Horas Trabajadas", true, false),
        ("Sueldo Calculado", false, false),
        ("Tarjeta", true, false),
        ("Base Efectivo", false, false),
        ("P. Dom", true, false),
        ("Vacaciones", true, false),
        ("Apoyo", true, false),
        ("Desayuno", true, false),
        ("Bonos (+)", true, false),
        ("Faltas (-)", true, false),
        ("INFONAVIT (-)", true, false),
        ("FONACOT (-)", true, false),
        ("Préstamo (-)", true, false),
        ("Tickets (-)", true, false),
        ("Faltantes (-)", true, false),
        ("Otros Desc (-)", true, false),
        ("ENTREGA EFECTIVO", false, false),
        ("Hrs Extra Separadas ($)", true, true),
        ("Tickets en Hrs Extra (-)", true, true),
        ("Observaciones", true, false),
    ];

    let mut resumen_hojas: Vec<(&str, usize, usize)> = Vec::new();
    for (patron_nombre, grupo) in [("CESAR", &cesar_emps), ("ROCIO", &rocio_emps)] {
        let ws = workbook.add_worksheet();
        ws.set_name(patron_nombre)
            .map_err(|e| AppError::Validacion(e.to_string()))?;

        ws.write_string_with_format(
            0,
            0,
            &format!(
                "PLANTILLA OFICIAL CONTADORA — PATRÓN {} — {} ({} al {})",
                patron_nombre, periodo.codigo, periodo.fecha_inicio, periodo.fecha_fin
            ),
            &fmt_title,
        )
        .map_err(|e| AppError::Validacion(e.to_string()))?;

        ws.write_string_with_format(
            1,
            0,
            "Captura solo columnas en amarillo (contadora) o azul (vales separados de horas extra). No borres No. Emp ni sobrescribas las fórmulas verdes.",
            &fmt_note,
        )
        .map_err(|e| AppError::Validacion(e.to_string()))?;

        for (col_idx, (titulo, editable, extra_sep)) in headers.iter().enumerate() {
            let fmt = if *extra_sep {
                &fmt_hdr_extra
            } else if *editable {
                &fmt_hdr_edit
            } else {
                &fmt_hdr_base
            };
            ws.write_string_with_format(3, col_idx as u16, *titulo, fmt)
                .map_err(|e| AppError::Validacion(e.to_string()))?;
        }

        let first_excel_row = 5u32;
        for (idx, emp) in grupo.iter().enumerate() {
            let r = 4u32 + idx as u32;
            let ex_r = r + 1;

            ws.write_string(r, 0, &emp.numero_empleado)
                .map_err(|e| AppError::Validacion(e.to_string()))?;
            ws.write_string(r, 1, &emp.nombre_completo)
                .map_err(|e| AppError::Validacion(e.to_string()))?;
            ws.write_string(r, 2, &emp.sucursal_nombre)
                .map_err(|e| AppError::Validacion(e.to_string()))?;
            ws.write_string(r, 3, &emp.modalidad_sueldo)
                .map_err(|e| AppError::Validacion(e.to_string()))?;

            let ref_monto = if emp.modalidad_sueldo == "POR_HORA" {
                emp.tarifa_hora_centavos
            } else {
                emp.sueldo_base_vigente_centavos.unwrap_or(0)
            };
            ws.write_number_with_format(r, 4, centavos_a_excel_num(ref_monto)?, &fmt_moneda)
                .map_err(|e| AppError::Validacion(e.to_string()))?;

            // F: Horas (0 por omisión si FIJO_PERIODO, editable para POR_HORA)
            ws.write_number_with_format(r, 5, 0.0, &fmt_num_edit)
                .map_err(|e| AppError::Validacion(e.to_string()))?;

            // G: Sueldo Calculado automático
            ws.write_formula_with_format(
                r,
                6,
                format!("=IF(D{ex_r}=\"POR_HORA\",ROUND(E{ex_r}*F{ex_r},2),E{ex_r})").as_str(),
                &fmt_moneda_calc,
            )
            .map_err(|e| AppError::Validacion(e.to_string()))?;

            // H: Tarjeta del periodo
            let tarjeta_pref = dispersiones.get(&emp.id).copied().unwrap_or_else(|| {
                if emp.esquema_pago == "MIXTO" {
                    emp.monto_tarjeta_fijo_centavos
                } else {
                    0
                }
            });
            ws.write_number_with_format(r, 7, centavos_a_excel_num(tarjeta_pref)?, &fmt_moneda_edit)
                .map_err(|e| AppError::Validacion(e.to_string()))?;

            // I: Base Efectivo = MAX(Sueldo Calculado - Tarjeta, 0)
            ws.write_formula_with_format(
                r,
                8,
                format!("=MAX(G{ex_r}-H{ex_r},0)").as_str(),
                &fmt_moneda_calc,
            )
            .map_err(|e| AppError::Validacion(e.to_string()))?;

            // J..U editable extras / deducciones (prellenando préstamo activo en R = col 17)
            for c in 9u16..=20u16 {
                let val_c = if c == 17 {
                    prestamos_sugeridos.get(&emp.id).copied().unwrap_or(0)
                } else {
                    0
                };
                ws.write_number_with_format(r, c, centavos_a_excel_num(val_c)?, &fmt_moneda_edit)
                    .map_err(|e| AppError::Validacion(e.to_string()))?;
            }

            // V: ENTREGA EFECTIVO
            ws.write_formula_with_format(
                r,
                21,
                format!(
                    "=I{ex_r}+J{ex_r}+K{ex_r}+L{ex_r}+M{ex_r}+N{ex_r}-O{ex_r}-P{ex_r}-Q{ex_r}-R{ex_r}-S{ex_r}-T{ex_r}-U{ex_r}"
                )
                .as_str(),
                &fmt_moneda_calc,
            )
            .map_err(|e| AppError::Validacion(e.to_string()))?;

            // W..X: Horas Extra Separadas
            ws.write_number_with_format(r, 22, 0.0, &fmt_moneda_edit)
                .map_err(|e| AppError::Validacion(e.to_string()))?;
            ws.write_number_with_format(r, 23, 0.0, &fmt_moneda_edit)
                .map_err(|e| AppError::Validacion(e.to_string()))?;
            ws.write_string(r, 24, "")
                .map_err(|e| AppError::Validacion(e.to_string()))?;
        }

        if !grupo.is_empty() {
            let tot_r = 4u32 + grupo.len() as u32;
            let last_excel_row = 4u32 + grupo.len() as u32;
            ws.write_string_with_format(tot_r, 1, &format!("TOTAL {patron_nombre}"), &fmt_bold)
                .map_err(|e| AppError::Validacion(e.to_string()))?;

            for (col_idx, col_letra) in [
                (6u16, "G"),
                (7, "H"),
                (8, "I"),
                (9, "J"),
                (10, "K"),
                (11, "L"),
                (12, "M"),
                (13, "N"),
                (14, "O"),
                (15, "P"),
                (16, "Q"),
                (17, "R"),
                (18, "S"),
                (19, "T"),
                (20, "U"),
                (21, "V"),
                (22, "W"),
                (23, "X"),
            ] {
                ws.write_formula_with_format(
                    tot_r,
                    col_idx,
                    format!("=SUM({col_letra}{first_excel_row}:{col_letra}{last_excel_row})")
                        .as_str(),
                    &fmt_moneda_bold,
                )
                .map_err(|e| AppError::Validacion(e.to_string()))?;
            }
            resumen_hojas.push((patron_nombre, grupo.len(), tot_r as usize + 1));
        } else {
            resumen_hojas.push((patron_nombre, 0, 5));
        }

        let _ = ws.set_column_width(0, 10.0);
        let _ = ws.set_column_width(1, 30.0);
        let _ = ws.set_column_width(2, 18.0);
        let _ = ws.set_column_width(3, 14.0);
        let _ = ws.set_column_width(4, 15.0);
        let _ = ws.set_column_width(5, 13.0);
        for c in 6u16..=23u16 {
            let _ = ws.set_column_width(c, 15.0);
        }
        let _ = ws.set_column_width(24, 24.0);
    }

    // Hoja Resumen Ejecutivo por Patrón
    let ws_res = workbook.add_worksheet();
    ws_res
        .set_name("RESUMEN")
        .map_err(|e| AppError::Validacion(e.to_string()))?;
    ws_res
        .write_string_with_format(
            0,
            0,
            &format!("RESUMEN PLANTILLA — {} ({})", periodo.codigo, periodo.nombre),
            &fmt_title,
        )
        .map_err(|e| AppError::Validacion(e.to_string()))?;

    for (idx, h) in [
        "Patrón",
        "Empleados",
        "Sueldo Bruto",
        "Tarjeta",
        "Entrega Efectivo",
        "Hrs Extra Separadas",
    ]
    .iter()
    .enumerate()
    {
        ws_res
            .write_string_with_format(2, idx as u16, *h, &fmt_hdr_base)
            .map_err(|e| AppError::Validacion(e.to_string()))?;
    }

    for (i, (patron_nombre, count, tot_excel_row)) in resumen_hojas.iter().enumerate() {
        let r = 3 + i as u32;
        ws_res
            .write_string_with_format(r, 0, *patron_nombre, &fmt_bold)
            .map_err(|e| AppError::Validacion(e.to_string()))?;
        ws_res
            .write_number(r, 1, *count as f64)
            .map_err(|e| AppError::Validacion(e.to_string()))?;
        if *count > 0 {
            for (c, sheet_col) in [(2u16, "G"), (3, "H"), (4, "V"), (5, "W")] {
                ws_res
                    .write_formula_with_format(
                        r,
                        c,
                        format!("='{patron_nombre}'!{sheet_col}{tot_excel_row}").as_str(),
                        &fmt_moneda,
                    )
                    .map_err(|e| AppError::Validacion(e.to_string()))?;
            }
        }
    }
    let _ = ws_res.set_column_width(0, 14.0);
    for c in 1u16..=5u16 {
        let _ = ws_res.set_column_width(c, 18.0);
    }

    fs::create_dir_all(output_dir)?;
    let ts = Local::now().format("%Y%m%d-%H%M%S");
    let ruta: PathBuf = output_dir.join(format!("plantilla-contadora-{}-{ts}.xlsx", periodo.codigo));
    workbook
        .save(&ruta)
        .map_err(|e| AppError::Validacion(format!("No se pudo guardar plantilla Excel: {e}")))?;

    Ok(PlantillaGeneradaInfo {
        ruta_archivo: ruta.to_string_lossy().to_string(),
        periodo_codigo: periodo.codigo,
        total_empleados: empleados.len(),
        total_cesar: cesar_emps.len(),
        total_rocio: rocio_emps.len(),
    })
}

#[derive(Default, Clone, Copy)]
struct MapaColumnasPlantilla {
    num_emp: Option<usize>,
    nombre: Option<usize>,
    horas: Option<usize>,
    sueldo_calculado: Option<usize>,
    tarjeta: Option<usize>,
    prima_dominical: Option<usize>,
    vacaciones: Option<usize>,
    apoyo: Option<usize>,
    desayuno: Option<usize>,
    bonos: Option<usize>,
    faltas: Option<usize>,
    infonavit: Option<usize>,
    fonacot: Option<usize>,
    prestamo: Option<usize>,
    tickets: Option<usize>,
    faltantes: Option<usize>,
    otros_descuentos: Option<usize>,
    horas_extra_sep: Option<usize>,
    tickets_he: Option<usize>,
    notas: Option<usize>,
}

fn norm_header(s: &str) -> String {
    s.trim()
        .to_uppercase()
        .replace('Á', "A")
        .replace('É', "E")
        .replace('Í', "I")
        .replace('Ó', "O")
        .replace('Ú', "U")
        .replace('Ñ', "N")
}

fn detectar_mapa_columnas(headers: &[String]) -> Option<MapaColumnasPlantilla> {
    let mut map = MapaColumnasPlantilla::default();
    let mut sueldo_fallback = None;

    for (i, h) in headers.iter().enumerate() {
        let u = norm_header(h);
        if u.is_empty() {
            continue;
        }
        if map.num_emp.is_none()
            && (u == "NO"
                || u == "NO."
                || u.contains("NO. EMP")
                || u.contains("NO EMP")
                || u.contains("NUMERO")
                || u == "CLAVE"
                || u == "EMP")
        {
            map.num_emp = Some(i);
        } else if map.nombre.is_none() && (u.contains("NOMBRE") || u == "EMPLEADO" || u == "TRABAJADOR") {
            map.nombre = Some(i);
        } else if map.horas.is_none() && (u == "HRS" || u == "HORAS" || u.contains("HORAS TRABAJADAS")) {
            map.horas = Some(i);
        } else if u.contains("SUELDO CALCULADO") {
            map.sueldo_calculado = Some(i);
        } else if sueldo_fallback.is_none()
            && (u == "SUELDO" || u.contains("SALARIO") || u == "IMPORTE")
        {
            sueldo_fallback = Some(i);
        } else if map.tarjeta.is_none() && u.contains("TARJETA") {
            map.tarjeta = Some(i);
        } else if map.prima_dominical.is_none()
            && (u.contains("P. DOM") || u.contains("P DOM") || u.contains("PDOM") || u.contains("DOMINICAL"))
        {
            map.prima_dominical = Some(i);
        } else if map.vacaciones.is_none() && u.contains("VACACION") {
            map.vacaciones = Some(i);
        } else if map.apoyo.is_none() && u.contains("APOYO") {
            map.apoyo = Some(i);
        } else if map.desayuno.is_none() && (u.contains("DESAYUNO") || u.contains("COMIDA")) {
            map.desayuno = Some(i);
        } else if map.bonos.is_none() && (u.contains("BONO") || u.contains("PREMIO")) {
            map.bonos = Some(i);
        } else if map.faltas.is_none() && (u == "FALTA" || u.starts_with("FALTAS")) {
            map.faltas = Some(i);
        } else if map.infonavit.is_none() && u.contains("INFONAVIT") {
            map.infonavit = Some(i);
        } else if map.fonacot.is_none() && u.contains("FONACOT") {
            map.fonacot = Some(i);
        } else if map.prestamo.is_none() && u.contains("PRESTAMO") {
            map.prestamo = Some(i);
        } else if map.tickets_he.is_none() && (u.contains("TICKET") || u.contains("TIKET")) && (u.contains("EXTRA") || u.contains("HE")) {
            map.tickets_he = Some(i);
        } else if map.tickets.is_none() && (u.contains("TICKET") || u.contains("TIKET")) {
            map.tickets = Some(i);
        } else if map.faltantes.is_none() && u.contains("FALTANTE") {
            map.faltantes = Some(i);
        } else if map.otros_descuentos.is_none() && (u.contains("OTROS DESC") || u == "DESCUENTO" || u == "DESCUENTOS") {
            map.otros_descuentos = Some(i);
        } else if map.horas_extra_sep.is_none()
            && (u.contains("HRS EXTRA") || u.contains("HORA EXTRA") || u.contains("HORAS EXTRA"))
        {
            map.horas_extra_sep = Some(i);
        } else if map.notas.is_none() && (u.contains("NOTA") || u.contains("OBSERVACION")) {
            map.notas = Some(i);
        }
    }

    if map.sueldo_calculado.is_none() {
        map.sueldo_calculado = sueldo_fallback;
    }

    // Requiere al menos No. Emp y alguna columna numérica relevante
    let has_data_col = map.tarjeta.is_some()
        || map.sueldo_calculado.is_some()
        || map.horas.is_some()
        || map.horas_extra_sep.is_some()
        || map.tickets.is_some()
        || map.prestamo.is_some();

    if map.num_emp.is_some() && has_data_col {
        Some(map)
    } else {
        None
    }
}

struct RawRowPlantilla {
    hoja: String,
    linea: usize,
    num_emp: String,
    horas: i64,
    sueldo_excel: i64,
    tarjeta: i64,
    p_dom: i64,
    vacaciones: i64,
    apoyo: i64,
    desayuno: i64,
    bonos: i64,
    faltas: i64,
    infonavit: i64,
    fonacot: i64,
    prestamo: i64,
    tickets: i64,
    faltantes: i64,
    otros_desc: i64,
    hrs_extra_sep: i64,
    tickets_he: i64,
    notas: String,
}

fn should_skip_row(num_emp: &str, nombre_raw: &str) -> bool {
    let n_up = norm_header(num_emp);
    let nom_up = norm_header(nombre_raw);
    if n_up.is_empty() && nom_up.is_empty() {
        return true;
    }
    if n_up.is_empty() {
        // Fila de subtotal o encabezado de bloque sin número de empleado
        return true;
    }
    n_up.starts_with("TOTAL") || n_up.starts_with("SUBTOTAL") || nom_up.starts_with("TOTAL ")
}

fn extraer_filas_workbook<R: std::io::Read + std::io::Seek>(
    mut wb: calamine::Sheets<R>,
    hoja_opt: Option<&str>,
    nombre: String,
) -> AppResult<(String, Vec<RawRowPlantilla>)> {
    let sheets: Vec<String> = if let Some(h) = hoja_opt.map(str::trim).filter(|s| !s.is_empty()) {
        vec![h.to_string()]
    } else {
        let all: Vec<String> = wb
            .sheet_names()
            .iter()
            .filter(|s| !s.eq_ignore_ascii_case("RESUMEN"))
            .cloned()
            .collect();
        if all.is_empty() {
            wb.sheet_names().to_vec()
        } else {
            all
        }
    };

    if sheets.is_empty() {
        return Err(AppError::Validacion("El archivo Excel no contiene hojas".into()));
    }

    let mut out = Vec::new();
    for sheet_name in sheets {
        let range = wb.worksheet_range(&sheet_name).map_err(|e| {
            AppError::Validacion(format!("No se pudo abrir la hoja '{sheet_name}': {e}"))
        })?;

        let rows_vec: Vec<Vec<calamine::Data>> = range.rows().map(|r| r.to_vec()).collect();
        let mut header_row_idx = None;
        let mut mapa = MapaColumnasPlantilla::default();
        for (idx, row) in rows_vec.iter().enumerate().take(15) {
            let hdrs: Vec<String> = row.iter().map(cell_to_string).collect();
            if let Some(m) = detectar_mapa_columnas(&hdrs) {
                header_row_idx = Some(idx);
                mapa = m;
                break;
            }
        }
        let Some(h_idx) = header_row_idx else {
            continue;
        };

        for (offset, row) in rows_vec[h_idx + 1..].iter().enumerate() {
            let get_str = |idx_opt: Option<usize>| -> String {
                idx_opt
                    .and_then(|i| row.get(i))
                    .map(cell_to_string)
                    .unwrap_or_default()
            };
            let get_cent = |idx_opt: Option<usize>, label: &str| -> AppResult<i64> {
                match idx_opt.and_then(|i| row.get(i)) {
                    Some(c) => cell_to_centavos(c, label),
                    None => Ok(0),
                }
            };

            let num_emp = get_str(mapa.num_emp).replace('#', "").trim().to_uppercase();
            let nombre_raw = get_str(mapa.nombre);
            if should_skip_row(&num_emp, &nombre_raw) {
                continue;
            }

            out.push(RawRowPlantilla {
                hoja: sheet_name.clone(),
                linea: h_idx + offset + 2,
                num_emp,
                horas: get_cent(mapa.horas, "Horas")?,
                sueldo_excel: get_cent(mapa.sueldo_calculado, "Sueldo Calculado")?,
                tarjeta: get_cent(mapa.tarjeta, "Tarjeta")?,
                p_dom: get_cent(mapa.prima_dominical, "P. Dom")?,
                vacaciones: get_cent(mapa.vacaciones, "Vacaciones")?,
                apoyo: get_cent(mapa.apoyo, "Apoyo")?,
                desayuno: get_cent(mapa.desayuno, "Desayuno")?,
                bonos: get_cent(mapa.bonos, "Bonos")?,
                faltas: get_cent(mapa.faltas, "Faltas")?,
                infonavit: get_cent(mapa.infonavit, "INFONAVIT")?,
                fonacot: get_cent(mapa.fonacot, "FONACOT")?,
                prestamo: get_cent(mapa.prestamo, "Préstamo")?,
                tickets: get_cent(mapa.tickets, "Tickets")?,
                faltantes: get_cent(mapa.faltantes, "Faltantes")?,
                otros_desc: get_cent(mapa.otros_descuentos, "Otros Descuentos")?,
                hrs_extra_sep: get_cent(mapa.horas_extra_sep, "Hrs Extra Separadas")?,
                tickets_he: get_cent(mapa.tickets_he, "Tickets Hrs Extra")?,
                notas: get_str(mapa.notas),
            });
        }
    }

    if out.is_empty() {
        return Err(AppError::Validacion(
            "No se encontraron filas de empleados con encabezados válidos en el Excel".into(),
        ));
    }

    Ok((nombre, out))
}

fn extraer_filas_xlsx(path_str: &str, hoja_opt: Option<&str>) -> AppResult<(String, Vec<RawRowPlantilla>)> {
    let path = Path::new(path_str.trim());
    if !path.exists() {
        return Err(AppError::NoEncontrado(format!(
            "Archivo Excel no encontrado: {}",
            path.display()
        )));
    }
    let wb = open_workbook_auto(path)
        .map_err(|e| AppError::Validacion(format!("No se pudo leer el archivo Excel: {e}")))?;
    let nombre = path
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "plantilla.xlsx".to_string());
    extraer_filas_workbook(wb, hoja_opt, nombre)
}

fn extraer_filas_bytes(
    bytes: &[u8],
    nombre_opt: Option<&str>,
    hoja_opt: Option<&str>,
) -> AppResult<(String, Vec<RawRowPlantilla>)> {
    let wb = open_workbook_auto_from_rs(Cursor::new(bytes.to_vec()))
        .map_err(|e| AppError::Validacion(format!("No se pudo leer el archivo Excel: {e}")))?;
    let nombre = nombre_opt
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("plantilla.xlsx")
        .to_string();
    extraer_filas_workbook(wb, hoja_opt, nombre)
}

fn extraer_filas_texto(texto: &str) -> AppResult<(String, Vec<RawRowPlantilla>)> {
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
        return Err(AppError::Validacion("La tabla pegada está vacía".into()));
    }

    let (start_idx, mapa) = if let Some(m) = detectar_mapa_columnas(&raw_rows[0]) {
        (1usize, m)
    } else {
        // Sin encabezado explícito: NoEmp | Horas | Sueldo | Tarjeta | PDom | Bonos | INFONAVIT | FONACOT | Prestamo | Tickets | Faltantes | HrsExtraSep | TicketsHE
        (
            0usize,
            MapaColumnasPlantilla {
                num_emp: Some(0),
                horas: Some(1),
                sueldo_calculado: Some(2),
                tarjeta: Some(3),
                prima_dominical: Some(4),
                bonos: Some(5),
                infonavit: Some(6),
                fonacot: Some(7),
                prestamo: Some(8),
                tickets: Some(9),
                faltantes: Some(10),
                horas_extra_sep: Some(11),
                tickets_he: Some(12),
                ..Default::default()
            },
        )
    };

    let parse_opt = |row: &[String], idx_opt: Option<usize>, label: &str| -> AppResult<i64> {
        let raw = idx_opt.and_then(|i| row.get(i)).map(String::as_str).unwrap_or("");
        if raw.trim().is_empty() {
            Ok(0)
        } else {
            parse_escalado_100(raw, label)
        }
    };

    let mut out = Vec::new();
    for (i, row) in raw_rows[start_idx..].iter().enumerate() {
        let num_emp = mapa
            .num_emp
            .and_then(|idx| row.get(idx))
            .map(|s| s.replace('#', "").trim().to_uppercase())
            .unwrap_or_default();
        let nombre_raw = mapa
            .nombre
            .and_then(|idx| row.get(idx))
            .cloned()
            .unwrap_or_default();
        if should_skip_row(&num_emp, &nombre_raw) {
            continue;
        }
        out.push(RawRowPlantilla {
            hoja: "PEGADO".to_string(),
            linea: start_idx + i + 1,
            num_emp,
            horas: parse_opt(row, mapa.horas, "Horas")?,
            sueldo_excel: parse_opt(row, mapa.sueldo_calculado, "Sueldo")?,
            tarjeta: parse_opt(row, mapa.tarjeta, "Tarjeta")?,
            p_dom: parse_opt(row, mapa.prima_dominical, "P. Dom")?,
            vacaciones: parse_opt(row, mapa.vacaciones, "Vacaciones")?,
            apoyo: parse_opt(row, mapa.apoyo, "Apoyo")?,
            desayuno: parse_opt(row, mapa.desayuno, "Desayuno")?,
            bonos: parse_opt(row, mapa.bonos, "Bonos")?,
            faltas: parse_opt(row, mapa.faltas, "Faltas")?,
            infonavit: parse_opt(row, mapa.infonavit, "INFONAVIT")?,
            fonacot: parse_opt(row, mapa.fonacot, "FONACOT")?,
            prestamo: parse_opt(row, mapa.prestamo, "Préstamo")?,
            tickets: parse_opt(row, mapa.tickets, "Tickets")?,
            faltantes: parse_opt(row, mapa.faltantes, "Faltantes")?,
            otros_desc: parse_opt(row, mapa.otros_descuentos, "Otros Desc")?,
            hrs_extra_sep: parse_opt(row, mapa.horas_extra_sep, "Hrs Extra Separadas")?,
            tickets_he: parse_opt(row, mapa.tickets_he, "Tickets HE")?,
            notas: mapa
                .notas
                .and_then(|idx| row.get(idx))
                .cloned()
                .unwrap_or_default(),
        });
    }

    if out.is_empty() {
        return Err(AppError::Validacion(
            "No se encontraron filas de empleados en la tabla pegada".into(),
        ));
    }

    Ok(("Tabla pegada".to_string(), out))
}

fn calcular_monto_horas_centavos(horas_centesimas: i64, tarifa_hora_centavos: i64) -> i64 {
    let prod = (horas_centesimas as i128) * (tarifa_hora_centavos as i128);
    ((prod + 50) / 100) as i64
}

fn fmt_pesos_corto(c: i64) -> String {
    let sign = if c < 0 { "-" } else { "" };
    let abs = c.unsigned_abs();
    format!("{sign}${}.{:02}", abs / 100, abs % 100)
}

/// Previsualiza el archivo Excel o tabla pegada de la Contadora validando duplicados, horas y préstamos.
pub fn previsualizar_plantilla_contadora(
    conn: &Connection,
    input: &PlantillaContadoraInput,
) -> AppResult<PlantillaImportPreview> {
    let periodo = obtener_periodo(conn, input.periodo_id)?;

    let (fuente_nombre, raw_rows) = if let Some(bytes) = input.archivo_bytes.as_deref().filter(|b| !b.is_empty()) {
        extraer_filas_bytes(bytes, input.nombre_archivo.as_deref(), input.hoja.as_deref())?
    } else if let Some(ruta) = input
        .ruta_xlsx
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        extraer_filas_xlsx(ruta, input.hoja.as_deref())?
    } else if let Some(txt) = input
        .texto_tabla
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        extraer_filas_texto(txt)?
    } else {
        return Err(AppError::Validacion(
            "Proporciona un archivo Excel (.xlsx) o pega la tabla de la Contadora".into(),
        ));
    };

    // Cargar índice de empleados (exacto y sin ceros a la izquierda para compatibilidad con Excel)
    let empleados = listar_empleados_con_filtro(conn, None, None, None)?;
    let mut por_num_exact: HashMap<String, usize> = HashMap::new();
    let mut por_num_sin_ceros: HashMap<String, usize> = HashMap::new();
    for (idx, emp) in empleados.iter().enumerate() {
        let up = emp.numero_empleado.trim().to_uppercase();
        let trimmed = up.trim_start_matches('0').to_string();
        por_num_exact.insert(up, idx);
        if !trimmed.is_empty() {
            por_num_sin_ceros.entry(trimmed).or_insert(idx);
        }
    }

    let mut prestamos_esperados: HashMap<i64, i64> = HashMap::new();
    {
        let mut stmt = conn.prepare(
            "SELECT empleado_id,
                    SUM(MIN(abono_periodico_centavos, saldo_pendiente_centavos))
             FROM prestamos
             WHERE estado = 'ACTIVO' AND saldo_pendiente_centavos > 0
             GROUP BY empleado_id",
        )?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
        for r in rows {
            let (eid, m) = r?;
            prestamos_esperados.insert(eid, m);
        }
    }

    let mut seen_ordinario: HashSet<i64> = HashSet::new();
    let mut filas = Vec::new();
    let mut total_validas = 0usize;
    let mut total_errores = 0usize;
    let mut duplicados_detectados = 0usize;
    let mut discrepancias_horas_detectadas = 0usize;
    let mut diferencias_prestamo_detectadas = 0usize;
    let mut total_tarjeta_centavos = 0i64;
    let mut total_vales_horas_extra = 0usize;

    for r in raw_rows {
        let mut errs = Vec::new();
        let mut advertencias = Vec::new();

        let emp_idx_opt = por_num_exact.get(&r.num_emp).copied().or_else(|| {
            let s = r.num_emp.trim_start_matches('0');
            if s.is_empty() {
                None
            } else {
                por_num_sin_ceros.get(s).copied()
            }
        });

        let emp_opt = emp_idx_opt.map(|idx| &empleados[idx]);
        let es_solo_horas_extra = r.horas == 0
            && r.sueldo_excel == 0
            && r.tarjeta == 0
            && r.p_dom == 0
            && r.vacaciones == 0
            && r.apoyo == 0
            && r.desayuno == 0
            && r.bonos == 0
            && r.faltas == 0
            && r.infonavit == 0
            && r.fonacot == 0
            && r.prestamo == 0
            && r.tickets == 0
            && r.faltantes == 0
            && r.otros_desc == 0
            && (r.hrs_extra_sep > 0 || r.tickets_he > 0);

        let mut es_duplicado = false;
        let mut sueldo_sistema = 0i64;
        let mut discrepancia_horas = 0i64;
        let mut prestamo_sistema = 0i64;

        if let Some(emp) = emp_opt {
            if emp.estado != "ACTIVO" {
                errs.push(format!("El empleado {} está dado de BAJA", emp.numero_empleado));
            }
            if !es_solo_horas_extra {
                if !seen_ordinario.insert(emp.id) {
                    es_duplicado = true;
                    duplicados_detectados += 1;
                    errs.push(format!(
                        "Pago ordinario duplicado en plantilla para #{} ({})",
                        emp.numero_empleado, emp.nombre_completo
                    ));
                }

                if emp.modalidad_sueldo == "POR_HORA" {
                    if r.horas <= 0 {
                        advertencias.push(
                            "Empleado POR_HORA sin horas capturadas en la plantilla".into(),
                        );
                    } else {
                        sueldo_sistema =
                            calcular_monto_horas_centavos(r.horas, emp.tarifa_hora_centavos);
                        if r.sueldo_excel > 0 && sueldo_sistema != r.sueldo_excel {
                            discrepancia_horas = r.sueldo_excel - sueldo_sistema;
                            discrepancias_horas_detectadas += 1;
                            advertencias.push(format!(
                                "Discrepancia en pago por hora: Sistema {} vs Contadora {}",
                                fmt_pesos_corto(sueldo_sistema),
                                fmt_pesos_corto(r.sueldo_excel)
                            ));
                        }
                    }
                } else {
                    sueldo_sistema = emp.sueldo_base_vigente_centavos.unwrap_or(0);
                }

                prestamo_sistema = prestamos_esperados.get(&emp.id).copied().unwrap_or(0);
                if prestamo_sistema != r.prestamo {
                    diferencias_prestamo_detectadas += 1;
                    if prestamo_sistema == 0 && r.prestamo > 0 {
                        advertencias.push(format!(
                            "Contadora descuenta préstamo {} sin préstamo activo en Sistema (se aplicará como descuento en efectivo)",
                            fmt_pesos_corto(r.prestamo)
                        ));
                    } else {
                        advertencias.push(format!(
                            "Préstamo difiere: Sistema {} vs Contadora {}",
                            fmt_pesos_corto(prestamo_sistema),
                            fmt_pesos_corto(r.prestamo)
                        ));
                    }
                }

                if r.tarjeta > sueldo_sistema && sueldo_sistema > 0 {
                    advertencias.push(format!(
                        "Tarjeta ({}) excede sueldo base calculado ({})",
                        fmt_pesos_corto(r.tarjeta),
                        fmt_pesos_corto(sueldo_sistema)
                    ));
                }
            }
            if r.hrs_extra_sep > 0 || r.tickets_he > 0 {
                total_vales_horas_extra += 1;
            }
            total_tarjeta_centavos += r.tarjeta;
        } else {
            errs.push(format!("No. empleado '{}' no encontrado en el catálogo", r.num_emp));
        }

        let valida = errs.is_empty();
        if valida {
            total_validas += 1;
        } else {
            total_errores += 1;
        }

        filas.push(FilaPlantillaPreview {
            linea: r.linea,
            hoja: r.hoja,
            numero_empleado: r.num_emp,
            empleado_id: emp_opt.map(|e| e.id),
            nombre_empleado: emp_opt.map(|e| e.nombre_completo.clone()),
            patron: emp_opt.map(|e| e.patron.clone()),
            modalidad_sueldo: emp_opt.map(|e| e.modalidad_sueldo.clone()),
            es_solo_horas_extra,
            horas_centesimas: r.horas,
            sueldo_excel_centavos: r.sueldo_excel,
            sueldo_calculado_sistema_centavos: sueldo_sistema,
            discrepancia_horas_centavos: discrepancia_horas,
            tarjeta_centavos: r.tarjeta,
            prima_dominical_centavos: r.p_dom,
            vacaciones_centavos: r.vacaciones,
            apoyo_centavos: r.apoyo,
            desayuno_centavos: r.desayuno,
            bonos_centavos: r.bonos,
            faltas_centavos: r.faltas,
            infonavit_centavos: r.infonavit,
            fonacot_centavos: r.fonacot,
            prestamo_excel_centavos: r.prestamo,
            prestamo_sistema_centavos: prestamo_sistema,
            tickets_centavos: r.tickets,
            faltantes_centavos: r.faltantes,
            otros_descuentos_centavos: r.otros_desc,
            horas_extra_separadas_centavos: r.hrs_extra_sep,
            tickets_horas_extra_centavos: r.tickets_he,
            notas: r.notas,
            es_duplicado,
            advertencias,
            valida,
            error: if errs.is_empty() {
                None
            } else {
                Some(errs.join("; "))
            },
        });
    }

    Ok(PlantillaImportPreview {
        periodo_id: periodo.id,
        periodo_codigo: periodo.codigo,
        fuente_nombre,
        total_filas: filas.len(),
        total_validas,
        total_errores,
        duplicados_detectados,
        discrepancias_horas_detectadas,
        diferencias_prestamo_detectadas,
        total_tarjeta_centavos,
        total_vales_horas_extra,
        filas,
    })
}

/// Importa la plantilla validada al periodo en `BORRADOR` (reemplazando cargas previas de `PLANTILLA_CONTADORA`).
pub fn confirmar_plantilla_contadora(
    conn: &mut Connection,
    input: PlantillaContadoraInput,
) -> AppResult<ResultadoImportPlantilla> {
    let periodo = obtener_periodo(conn, input.periodo_id)?;
    if periodo.estado != "BORRADOR" {
        return Err(AppError::ReglaNegocio(format!(
            "El periodo {} está CERRADO: no se puede importar plantilla de contadora",
            periodo.codigo
        )));
    }

    let preview = previsualizar_plantilla_contadora(conn, &input)?;
    if preview.total_errores > 0 {
        return Err(AppError::Validacion(format!(
            "Existen {} fila(s) con error (incluyendo {} duplicado(s)). Corrige la plantilla antes de importar.",
            preview.total_errores, preview.duplicados_detectados
        )));
    }

    let mut esquema_por_emp: HashMap<i64, (String, String)> = HashMap::new();
    for e in listar_empleados_con_filtro(conn, None, Some(true), None)? {
        esquema_por_emp.insert(e.id, (e.esquema_pago, e.modalidad_sueldo));
    }

    let tx = conn.transaction()?;

    // Reemplazar carga anterior de PLANTILLA_CONTADORA (y sus eventos ligados) para que la reimportación sea idempotente
    tx.execute(
        "DELETE FROM empleado_acontecimientos
         WHERE origen = 'AUTOMATICO' AND fuente_tabla = 'incidencias'
           AND fuente_id IN (SELECT id FROM incidencias WHERE periodo_id = ?1 AND origen = 'PLANTILLA_CONTADORA')",
        params![input.periodo_id],
    )?;
    tx.execute(
        "DELETE FROM incidencias WHERE periodo_id = ?1 AND origen = 'PLANTILLA_CONTADORA'",
        params![input.periodo_id],
    )?;
    tx.execute(
        "DELETE FROM dispersion_tarjeta_periodo WHERE periodo_id = ?1 AND fuente = 'PLANTILLA_CONTADORA'",
        params![input.periodo_id],
    )?;

    let mut dispersiones_actualizadas = 0usize;
    let mut incidencias_creadas = 0usize;
    let mut vales_horas_extra_creados = 0usize;
    let mut advertencias_totales = 0usize;

    let mut insertar_inc = |emp_id: i64,
                            tipo: &str,
                            recibo_destino: &str,
                            cantidad: i64,
                            monto: i64,
                            desc: &str|
     -> AppResult<()> {
        tx.execute(
            "INSERT INTO incidencias (
                empleado_id, periodo_id, tipo, recibo_destino, fecha,
                cantidad_centesimas, monto_centavos, descripcion, origen
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'PLANTILLA_CONTADORA')",
            params![
                emp_id,
                input.periodo_id,
                tipo,
                recibo_destino,
                periodo.fecha_inicio,
                cantidad,
                monto,
                desc
            ],
        )?;
        let inc_id = tx.last_insert_rowid();
        registrar_incidencia_en_expediente_tx(
            &tx,
            inc_id,
            emp_id,
            &periodo.fecha_inicio,
            tipo,
            cantidad,
            monto,
            desc,
            "PLANTILLA_CONTADORA",
            "SISTEMA_LOCAL",
        )?;
        incidencias_creadas += 1;
        Ok(())
    };

    for f in &preview.filas {
        let Some(emp_id) = f.empleado_id else {
            continue;
        };
        advertencias_totales += f.advertencias.len();

        let (esquema, modalidad) = esquema_por_emp
            .get(&emp_id)
            .cloned()
            .unwrap_or_else(|| ("EFECTIVO".to_string(), "FIJO_PERIODO".to_string()));

        if !f.es_solo_horas_extra && (f.tarjeta_centavos > 0 || esquema == "MIXTO_VARIABLE") {
            tx.execute(
                "INSERT INTO dispersion_tarjeta_periodo (
                    periodo_id, empleado_id, tarjeta_centavos, fuente, notas
                 ) VALUES (?1, ?2, ?3, 'PLANTILLA_CONTADORA', ?4)
                 ON CONFLICT(periodo_id, empleado_id) DO UPDATE SET
                    tarjeta_centavos = excluded.tarjeta_centavos,
                    fuente = 'PLANTILLA_CONTADORA',
                    notas = excluded.notas,
                    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')",
                params![input.periodo_id, emp_id, f.tarjeta_centavos, f.notas],
            )?;
            dispersiones_actualizadas += 1;
        }

        if !f.es_solo_horas_extra {
            if modalidad == "POR_HORA" && f.horas_centesimas > 0 {
                insertar_inc(
                    emp_id,
                    "HORAS_TRABAJADAS",
                    "ORDINARIO",
                    f.horas_centesimas,
                    f.sueldo_calculado_sistema_centavos,
                    "Horas trabajadas (Plantilla Contadora)",
                )?;
            }

            for (tipo, monto, etiqueta) in [
                ("PRIMA_DOMINICAL", f.prima_dominical_centavos, "Prima Dominical (Plantilla)"),
                ("VACACIONES", f.vacaciones_centavos, "Vacaciones (Plantilla)"),
                ("APOYO", f.apoyo_centavos, "Apoyo (Plantilla)"),
                ("DESAYUNO", f.desayuno_centavos, "Desayuno (Plantilla)"),
                ("BONO", f.bonos_centavos, "Bono / Otros (+) (Plantilla)"),
                ("FALTA", f.faltas_centavos, "Faltas (Plantilla)"),
                ("INFONAVIT", f.infonavit_centavos, "INFONAVIT (Plantilla)"),
                ("FONACOT", f.fonacot_centavos, "FONACOT (Plantilla)"),
                ("TICKETS", f.tickets_centavos, "Tickets crédito personal (Plantilla)"),
                ("FALTANTES", f.faltantes_centavos, "Faltantes corte de caja (Plantilla)"),
                ("DESCUENTO", f.otros_descuentos_centavos, "Otros descuentos (Plantilla)"),
            ] {
                if monto > 0 {
                    let cant = if tipo == "FALTA" { 100 } else { 0 };
                    insertar_inc(emp_id, tipo, "ORDINARIO", cant, monto, etiqueta)?;
                }
            }

            // Si la Contadora reportó préstamo pero no existe en el módulo Préstamos, lo reflejamos como descuento para cuadrar entrega.
            if f.prestamo_excel_centavos > 0 && f.prestamo_sistema_centavos == 0 {
                insertar_inc(
                    emp_id,
                    "DESCUENTO",
                    "ORDINARIO",
                    0,
                    f.prestamo_excel_centavos,
                    "Préstamo Contadora (pendiente alta en módulo Préstamos)",
                )?;
            }
        }

        if f.horas_extra_separadas_centavos > 0 {
            insertar_inc(
                emp_id,
                "HORA_EXTRA_SEPARADA",
                "HORAS_EXTRA",
                100,
                f.horas_extra_separadas_centavos,
                "Horas extra pagadas en vale separado (Plantilla)",
            )?;
            vales_horas_extra_creados += 1;
        }
        if f.tickets_horas_extra_centavos > 0 {
            insertar_inc(
                emp_id,
                "TICKETS",
                "HORAS_EXTRA",
                0,
                f.tickets_horas_extra_centavos,
                "Tickets descontados en vale horas extra (Plantilla)",
            )?;
        }
    }

    registrar_auditoria(
        &tx,
        "incidencias",
        Some(input.periodo_id),
        "IMPORT_PLANTILLA_CONTADORA",
        &format!("Importación de plantilla de Contadora ({})", preview.fuente_nombre),
        None,
        Some(
            &serde_json::json!({
                "periodo_id": input.periodo_id,
                "dispersiones_actualizadas": dispersiones_actualizadas,
                "incidencias_creadas": incidencias_creadas,
                "vales_horas_extra_creados": vales_horas_extra_creados,
                "discrepancias_horas": preview.discrepancias_horas_detectadas
            })
            .to_string(),
        ),
        "SISTEMA_LOCAL",
    )?;
    tx.commit()?;

    Ok(ResultadoImportPlantilla {
        periodo_id: input.periodo_id,
        dispersiones_actualizadas,
        incidencias_creadas,
        vales_horas_extra_creados,
        advertencias_totales,
    })
}
