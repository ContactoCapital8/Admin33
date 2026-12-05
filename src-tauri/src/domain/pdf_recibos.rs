use std::fmt::Write as _;

use crate::domain::impresion::{ReciboParaImprimir, ResumenEfectivoPeriodo};
use crate::domain::periodos::Periodo;

/// Formatea centavos enteros `i64` como `$1,234.56` sin usar punto flotante.
pub fn fmt_mxn(centavos: i64) -> String {
    let sign = if centavos < 0 { "-" } else { "" };
    let abs = centavos.unsigned_abs();
    let pesos = abs / 100;
    let dec = abs % 100;
    let pesos_str = pesos.to_string();
    let mut con_comas = String::with_capacity(pesos_str.len() + 4);
    for (idx, ch) in pesos_str.chars().rev().enumerate() {
        if idx > 0 && idx % 3 == 0 {
            con_comas.push(',');
        }
        con_comas.push(ch);
    }
    let pesos_fmt: String = con_comas.chars().rev().collect();
    format!("{sign}${pesos_fmt}.{dec:02}")
}

/// Convierte texto UTF-8 a bytes WinAnsi (CP1252) y escapa caracteres reservados de PDF (`\`, `(`, `)`).
fn escape_pdf_winansi(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 8);
    for ch in input.chars() {
        let code = match ch {
            '\\' => {
                out.push_str("\\\\");
                continue;
            }
            '(' => {
                out.push_str("\\(");
                continue;
            }
            ')' => {
                out.push_str("\\)");
                continue;
            }
            ' '..='~' => ch as u32,
            'á' => 0xE1,
            'é' => 0xE9,
            'í' => 0xED,
            'ó' => 0xF3,
            'ú' => 0xFA,
            'Á' => 0xC1,
            'É' => 0xC9,
            'Í' => 0xCD,
            'Ó' => 0xD3,
            'Ú' => 0xDA,
            'ñ' => 0xF1,
            'Ñ' => 0xD1,
            'ü' => 0xFC,
            'Ü' => 0xDC,
            '¡' => 0xA1,
            '¿' => 0xBF,
            '°' => 0xB0,
            '·' => 0xB7,
            '—' | '–' => '-' as u32,
            '→' => '>' as u32,
            _ => '?' as u32,
        };
        if code <= 0x7E {
            out.push(char::from_u32(code).unwrap_or('?'));
        } else {
            let _ = write!(out, "\\{:03o}", code);
        }
    }
    out
}

fn truncar(s: &str, max_chars: usize) -> String {
    let count = s.chars().count();
    if count <= max_chars {
        s.to_string()
    } else {
        let mut t: String = s.chars().take(max_chars.saturating_sub(1)).collect();
        t.push('.');
        t
    }
}

fn pdf_text(stream: &mut String, font: &str, size: f32, x: f32, y: f32, text: &str) {
    let escaped = escape_pdf_winansi(text);
    let _ = writeln!(
        stream,
        "BT /{font} {size:.1} Tf 1 0 0 1 {x:.1} {y:.1} Tm ({escaped}) Tj ET"
    );
}

fn pdf_line(stream: &mut String, x1: f32, y1: f32, x2: f32, y2: f32, width: f32) {
    let _ = writeln!(stream, "{width:.2} w {x1:.1} {y1:.1} m {x2:.1} {y2:.1} l S");
}

fn pdf_rect(stream: &mut String, x: f32, y: f32, w: f32, h: f32, width: f32) {
    let _ = writeln!(stream, "{width:.2} w {x:.1} {y:.1} {w:.1} {h:.1} re S");
}

/// Dibuja un recibo media carta dentro de un bloque de 612 x 396 pt cuyo origen vertical es `base_y` (396 arriba, 0 abajo).
fn dibujar_recibo_media_carta(
    stream: &mut String,
    item: &ReciboParaImprimir,
    periodo: &Periodo,
    base_y: f32,
) {
    let left = 28.0;
    let right = 584.0;
    let width = right - left;
    let top = base_y + 374.0;

    // Marco exterior del recibo
    pdf_rect(stream, left, base_y + 18.0, width, 358.0, 0.8);

    // Encabezado
    let titulo_recibo = if item.recibo.tipo_recibo == "HORAS_EXTRA" {
        "VALE HORAS EXTRA (MEDIA CARTA)"
    } else {
        "RECIBO DE NOMINA (MEDIA CARTA)"
    };
    pdf_text(
        stream,
        "F2",
        11.0,
        left + 10.0,
        top - 16.0,
        titulo_recibo,
    );
    pdf_text(
        stream,
        "F1",
        8.5,
        left + 320.0,
        top - 16.0,
        &format!(
            "Patron: {} | Periodo: {} ({} al {})",
            item.recibo.patron_usado, periodo.codigo, periodo.fecha_inicio, periodo.fecha_fin
        ),
    );
    pdf_line(stream, left, top - 24.0, right, top - 24.0, 0.5);

    // Datos del empleado
    pdf_text(
        stream,
        "F2",
        9.5,
        left + 10.0,
        top - 38.0,
        &format!(
            "{} - {}",
            item.recibo.numero_empleado,
            truncar(&item.recibo.nombre_completo, 42)
        ),
    );
    pdf_text(
        stream,
        "F1",
        8.5,
        left + 10.0,
        top - 51.0,
        &format!(
            "Sucursal: {}  |  Puesto: {}  |  Esquema: {}",
            truncar(&item.recibo.sucursal_nombre, 20),
            truncar(&item.puesto, 20),
            item.recibo.esquema_pago_usado
        ),
    );
    pdf_text(
        stream,
        "F3",
        8.0,
        left + 360.0,
        top - 38.0,
        &format!(
            "S. Base: {}  |  S. Diario: {}",
            fmt_mxn(item.recibo.sueldo_base_usado_centavos),
            fmt_mxn(item.recibo.sueldo_diario_usado_centavos)
        ),
    );
    pdf_text(
        stream,
        "F1",
        8.0,
        left + 360.0,
        top - 51.0,
        &format!("Fecha pago: {}  |  Estado: {}", periodo.fecha_pago, periodo.estado),
    );
    pdf_line(stream, left, top - 58.0, right, top - 58.0, 0.5);

    // Columnas Percepciones (izquierda) y Deducciones (derecha)
    let col_mid = left + width / 2.0;
    pdf_line(stream, col_mid, base_y + 92.0, col_mid, top - 58.0, 0.4);
    pdf_text(stream, "F2", 8.5, left + 10.0, top - 71.0, "PERCEPCIONES");
    pdf_text(stream, "F2", 8.5, col_mid + 10.0, top - 71.0, "DEDUCCIONES");
    pdf_line(stream, left, top - 76.0, right, top - 76.0, 0.4);

    let percepciones: Vec<_> = item
        .partidas
        .iter()
        .filter(|p| p.naturaleza == "PERCEPCION")
        .collect();
    let deducciones: Vec<_> = item
        .partidas
        .iter()
        .filter(|p| p.naturaleza == "DEDUCCION")
        .collect();

    let max_rows = 12usize;
    let mut y = top - 90.0;
    for p in percepciones.iter().take(max_rows) {
        pdf_text(
            stream,
            "F1",
            8.0,
            left + 10.0,
            y,
            &truncar(&p.concepto, 32),
        );
        pdf_text(
            stream,
            "F3",
            8.0,
            col_mid - 74.0,
            y,
            &format!("{:>11}", fmt_mxn(p.monto_centavos)),
        );
        y -= 14.0;
    }

    let mut y_ded = top - 90.0;
    for d in deducciones.iter().take(max_rows) {
        pdf_text(
            stream,
            "F1",
            8.0,
            col_mid + 10.0,
            y_ded,
            &truncar(&d.concepto, 32),
        );
        pdf_text(
            stream,
            "F3",
            8.0,
            right - 74.0,
            y_ded,
            &format!("{:>11}", fmt_mxn(d.monto_centavos)),
        );
        y_ded -= 14.0;
    }

    // Totales y dispersión
    let tot_y = base_y + 92.0;
    pdf_line(stream, left, tot_y, right, tot_y, 0.6);
    pdf_text(
        stream,
        "F2",
        8.5,
        left + 10.0,
        tot_y - 14.0,
        &format!(
            "Total Percepciones: {}",
            fmt_mxn(item.recibo.total_percepciones_centavos)
        ),
    );
    pdf_text(
        stream,
        "F2",
        8.5,
        col_mid + 10.0,
        tot_y - 14.0,
        &format!(
            "Total Deducciones: {}",
            fmt_mxn(item.recibo.total_deducciones_centavos)
        ),
    );
    pdf_line(stream, left, tot_y - 21.0, right, tot_y - 21.0, 0.5);

    pdf_text(
        stream,
        "F2",
        10.5,
        left + 10.0,
        tot_y - 36.0,
        &format!("NETO A PAGAR: {}", fmt_mxn(item.recibo.neto_centavos)),
    );
    pdf_text(
        stream,
        "F3",
        8.5,
        left + 230.0,
        tot_y - 36.0,
        &format!(
            "Tarjeta: {}  |  Efectivo: {}",
            fmt_mxn(item.recibo.pago_tarjeta_centavos),
            fmt_mxn(item.recibo.pago_efectivo_centavos)
        ),
    );

    // Firma del empleado
    pdf_line(stream, right - 190.0, base_y + 38.0, right - 15.0, base_y + 38.0, 0.5);
    pdf_text(
        stream,
        "F1",
        7.5,
        right - 165.0,
        base_y + 27.0,
        "Firma de conformidad del trabajador",
    );
    pdf_text(
        stream,
        "F1",
        7.0,
        left + 10.0,
        base_y + 27.0,
        &format!(
            "Recibo #{}  |  Calculado: {}",
            item.recibo.id,
            truncar(&item.recibo.calculado_at, 19)
        ),
    );
}

/// Ensambla un documento PDF 1.4 válido a partir de flujos de contenido por página (612 x 792 pt Carta US).
fn compilar_pdf_carta(paginas_streams: Vec<String>) -> Vec<u8> {
    // Objetos fijos:
    // 1: Catalog, 2: Pages, 3: Helvetica (F1), 4: Helvetica-Bold (F2), 5: Courier (F3)
    // Por cada página i (0..n): Page obj = 6 + 2*i, Content stream obj = 7 + 2*i
    let mut objetos: Vec<Vec<u8>> = Vec::new();
    let num_pages = paginas_streams.len();

    let kids_refs: String = (0..num_pages)
        .map(|i| format!("{} 0 R", 6 + i * 2))
        .collect::<Vec<_>>()
        .join(" ");

    objetos.push(b"<< /Type /Catalog /Pages 2 0 R >>".to_vec());
    objetos.push(format!("<< /Type /Pages /Kids [{kids_refs}] /Count {num_pages} >>").into_bytes());
    objetos.push(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>".to_vec());
    objetos.push(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>".to_vec());
    objetos.push(b"<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>".to_vec());

    for (i, content) in paginas_streams.iter().enumerate() {
        let content_obj_id = 7 + i * 2;
        let page_obj = format!(
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents {content_obj_id} 0 R >>"
        );
        objetos.push(page_obj.into_bytes());

        let content_bytes = content.as_bytes();
        let mut stream_obj = format!("<< /Length {} >>\nstream\n", content_bytes.len()).into_bytes();
        stream_obj.extend_from_slice(content_bytes);
        stream_obj.extend_from_slice(b"\nendstream");
        objetos.push(stream_obj);
    }

    let mut pdf = Vec::new();
    pdf.extend_from_slice(b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
    let mut offsets: Vec<usize> = Vec::with_capacity(objetos.len() + 1);
    offsets.push(0);

    for (idx, body) in objetos.iter().enumerate() {
        offsets.push(pdf.len());
        let header = format!("{} 0 obj\n", idx + 1);
        pdf.extend_from_slice(header.as_bytes());
        pdf.extend_from_slice(body);
        pdf.extend_from_slice(b"\nendobj\n");
    }

    let xref_offset = pdf.len();
    let total_objs = objetos.len() + 1;
    pdf.extend_from_slice(format!("xref\n0 {total_objs}\n").as_bytes());
    pdf.extend_from_slice(b"0000000000 65535 f \n");
    for off in offsets.iter().skip(1) {
        pdf.extend_from_slice(format!("{off:010} 00000 n \n").as_bytes());
    }
    pdf.extend_from_slice(
        format!("trailer\n<< /Size {total_objs} /Root 1 0 R >>\nstartxref\n{xref_offset}\n%%EOF\n")
            .as_bytes(),
    );
    pdf
}

/// Genera un PDF en formato Media Carta (2 recibos por hoja Carta) listo para impresoras normales.
pub fn generar_pdf_recibos_media_carta(
    recibos: &[ReciboParaImprimir],
    periodo: &Periodo,
) -> Vec<u8> {
    if recibos.is_empty() {
        let mut s = String::new();
        pdf_text(&mut s, "F2", 12.0, 40.0, 740.0, "Sin recibos para imprimir");
        return compilar_pdf_carta(vec![s]);
    }

    let mut paginas = Vec::new();
    for pair in recibos.chunks(2) {
        let mut stream = String::with_capacity(4096);
        dibujar_recibo_media_carta(&mut stream, &pair[0], periodo, 396.0);
        if let Some(segundo) = pair.get(1) {
            // Línea punteada de corte al centro de la hoja carta
            stream.push_str("[4 4] 0 d ");
            pdf_line(&mut stream, 18.0, 396.0, 594.0, 396.0, 0.5);
            stream.push_str("[] 0 d ");
            dibujar_recibo_media_carta(&mut stream, segundo, periodo, 0.0);
        }
        paginas.push(stream);
    }

    compilar_pdf_carta(paginas)
}

/// Genera el PDF de la Hoja Resumen de Efectivo por Sucursal con desglose de billetes y monedas.
pub fn generar_pdf_resumen_efectivo(
    resumen: &ResumenEfectivoPeriodo,
    periodo: &Periodo,
) -> Vec<u8> {
    let mut paginas = Vec::new();
    let mut stream = String::with_capacity(4096);
    let mut y = 750.0f32;

    let iniciar_pagina = |s: &mut String, yy: &mut f32| {
        pdf_text(
            s,
            "F2",
            13.0,
            32.0,
            755.0,
            "HOJA RESUMEN DE EFECTIVO POR SUCURSAL Y DESGLOSE DE BILLETES",
        );
        pdf_text(
            s,
            "F1",
            9.0,
            32.0,
            740.0,
            &format!(
                "Periodo: {} - {} ({} al {})  |  Fecha pago: {}",
                periodo.codigo, periodo.nombre, periodo.fecha_inicio, periodo.fecha_fin, periodo.fecha_pago
            ),
        );
        pdf_text(
            s,
            "F2",
            9.5,
            32.0,
            724.0,
            &format!(
                "Total General Efectivo: {}   |   Total Tarjeta: {}   |   Sobres: {}",
                fmt_mxn(resumen.total_efectivo_centavos),
                fmt_mxn(resumen.total_tarjeta_centavos),
                resumen.total_sobres
            ),
        );
        pdf_line(s, 32.0, 716.0, 580.0, 716.0, 0.8);
        *yy = 698.0;
    };

    iniciar_pagina(&mut stream, &mut y);

    for suc in &resumen.sucursales {
        if y < 140.0 {
            paginas.push(stream);
            stream = String::with_capacity(4096);
            iniciar_pagina(&mut stream, &mut y);
        }

        pdf_text(
            &mut stream,
            "F2",
            10.5,
            32.0,
            y,
            &format!(
                "{} — Sobres: {}  |  Efectivo: {}  |  Tarjeta: {}",
                suc.sucursal_nombre,
                suc.cantidad_sobres,
                fmt_mxn(suc.total_efectivo_centavos),
                fmt_mxn(suc.total_tarjeta_centavos)
            ),
        );
        y -= 15.0;

        let desglose_line: Vec<String> = suc
            .desglose_denominaciones
            .iter()
            .filter(|d| d.cantidad > 0)
            .map(|d| format!("{} x {}", d.cantidad, d.etiqueta))
            .collect();

        if desglose_line.is_empty() {
            pdf_text(&mut stream, "F1", 8.5, 42.0, y, "Sin pagos en efectivo en esta sucursal.");
            y -= 16.0;
        } else {
            // Dividir denominaciones en renglones legibles de hasta 4 ítems.
            for chunk in desglose_line.chunks(4) {
                pdf_text(&mut stream, "F3", 8.5, 42.0, y, &chunk.join("   |   "));
                y -= 13.0;
            }
        }
        pdf_line(&mut stream, 32.0, y + 4.0, 580.0, y + 4.0, 0.4);
        y -= 14.0;
    }

    // Resumen global consolidado de billetes
    if y < 130.0 {
        paginas.push(stream);
        stream = String::with_capacity(4096);
        iniciar_pagina(&mut stream, &mut y);
    }
    pdf_text(
        &mut stream,
        "F2",
        10.5,
        32.0,
        y,
        "CONSOLIDADO TOTAL DE DENOMINACIONES PARA RETIRO BANCARIO:",
    );
    y -= 16.0;
    for d in resumen.desglose_global.iter().filter(|d| d.cantidad > 0) {
        pdf_text(
            &mut stream,
            "F3",
            9.0,
            42.0,
            y,
            &format!(
                "{:<10} {:>4} pza(s)  =  {}",
                d.etiqueta,
                d.cantidad,
                fmt_mxn(d.subtotal_centavos)
            ),
        );
        y -= 13.0;
        if y < 40.0 {
            paginas.push(stream);
            stream = String::with_capacity(4096);
            iniciar_pagina(&mut stream, &mut y);
        }
    }

    paginas.push(stream);
    compilar_pdf_carta(paginas)
}
