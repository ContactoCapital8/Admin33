use crate::domain::impresion::ReciboParaImprimir;
use crate::domain::pdf_recibos::fmt_mxn;
use crate::domain::periodos::Periodo;
use crate::error::{AppError, AppResult};

/// Convierte texto UTF-8 a bytes CP1252 (WPC1252) compatible con Epson TM-T200 (`ESC t 16`).
fn to_cp1252(s: &str) -> Vec<u8> {
    s.chars()
        .map(|c| match c {
            ' '..='~' | '\n' | '\r' => c as u8,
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
            '—' | '–' => b'-',
            _ => b'?',
        })
        .collect()
}

fn linea_48(izq: &str, der: &str) -> String {
    let max_izq = 48usize.saturating_sub(der.chars().count() + 1);
    let izq_trim: String = izq.chars().take(max_izq).collect();
    let pad = 48usize.saturating_sub(izq_trim.chars().count() + der.chars().count());
    format!("{izq_trim}{}{der}\n", " ".repeat(pad))
}

/// Genera la secuencia binaria ESC/POS para ticket térmico de 80 mm (48 columnas, Epson TM-T200).
pub fn generar_ticket_escpos(item: &ReciboParaImprimir, periodo: &Periodo) -> Vec<u8> {
    let mut buf: Vec<u8> = Vec::with_capacity(1024);

    // ESC @ (Reset) + ESC t 16 (WPC1252)
    buf.extend_from_slice(&[0x1B, 0x40, 0x1B, 0x74, 0x10]);

    // Encabezado centrado y en negrita
    buf.extend_from_slice(&[0x1B, 0x61, 0x01, 0x1B, 0x45, 0x01]);
    let titulo = if item.recibo.tipo_recibo == "HORAS_EXTRA" {
        "VALE DE HORAS EXTRA\n"
    } else {
        "RECIBO DE NOMINA\n"
    };
    buf.extend_from_slice(&to_cp1252(titulo));
    buf.extend_from_slice(&[0x1B, 0x45, 0x00]);
    buf.extend_from_slice(&to_cp1252(&format!(
        "Patron: {} | {}\n",
        item.recibo.patron_usado, item.recibo.sucursal_nombre
    )));
    buf.extend_from_slice(&to_cp1252(&format!(
        "Periodo: {} ({} al {})\n",
        periodo.codigo, periodo.fecha_inicio, periodo.fecha_fin
    )));

    // Alinear a la izquierda
    buf.extend_from_slice(&[0x1B, 0x61, 0x00]);
    buf.extend_from_slice(&to_cp1252(&format!("{}\n", "-".repeat(48))));
    buf.extend_from_slice(&to_cp1252(&format!(
        "Emp: {} - {}\n",
        item.recibo.numero_empleado, item.recibo.nombre_completo
    )));
    buf.extend_from_slice(&to_cp1252(&format!(
        "Puesto: {} | Pago: {}\n",
        item.puesto, item.recibo.esquema_pago_usado
    )));
    buf.extend_from_slice(&to_cp1252(&format!(
        "S.Base: {}  S.Diario: {}\n",
        fmt_mxn(item.recibo.sueldo_base_usado_centavos),
        fmt_mxn(item.recibo.sueldo_diario_usado_centavos)
    )));
    buf.extend_from_slice(&to_cp1252(&format!("{}\n", "-".repeat(48))));

    // Percepciones
    buf.extend_from_slice(&[0x1B, 0x45, 0x01]);
    buf.extend_from_slice(&to_cp1252("PERCEPCIONES\n"));
    buf.extend_from_slice(&[0x1B, 0x45, 0x00]);
    for p in item.partidas.iter().filter(|p| p.naturaleza == "PERCEPCION") {
        buf.extend_from_slice(&to_cp1252(&linea_48(&p.concepto, &fmt_mxn(p.monto_centavos))));
    }

    // Deducciones
    let deds: Vec<_> = item
        .partidas
        .iter()
        .filter(|p| p.naturaleza == "DEDUCCION")
        .collect();
    if !deds.is_empty() {
        buf.extend_from_slice(&[0x1B, 0x45, 0x01]);
        buf.extend_from_slice(&to_cp1252("DEDUCCIONES\n"));
        buf.extend_from_slice(&[0x1B, 0x45, 0x00]);
        for d in deds {
            buf.extend_from_slice(&to_cp1252(&linea_48(&d.concepto, &fmt_mxn(d.monto_centavos))));
        }
    }

    buf.extend_from_slice(&to_cp1252(&format!("{}\n", "-".repeat(48))));
    buf.extend_from_slice(&to_cp1252(&linea_48(
        "Total Percepciones:",
        &fmt_mxn(item.recibo.total_percepciones_centavos),
    )));
    buf.extend_from_slice(&to_cp1252(&linea_48(
        "Total Deducciones:",
        &fmt_mxn(item.recibo.total_deducciones_centavos),
    )));

    // Neto destacado (negrita + doble altura)
    buf.extend_from_slice(&[0x1B, 0x45, 0x01, 0x1D, 0x21, 0x01]);
    buf.extend_from_slice(&to_cp1252(&linea_48(
        "NETO A PAGAR:",
        &fmt_mxn(item.recibo.neto_centavos),
    )));
    buf.extend_from_slice(&[0x1D, 0x21, 0x00, 0x1B, 0x45, 0x00]);

    buf.extend_from_slice(&to_cp1252(&linea_48(
        "Deposito Tarjeta:",
        &fmt_mxn(item.recibo.pago_tarjeta_centavos),
    )));
    buf.extend_from_slice(&to_cp1252(&linea_48(
        "Sobre Efectivo:",
        &fmt_mxn(item.recibo.pago_efectivo_centavos),
    )));

    buf.extend_from_slice(&to_cp1252("\n\nFirma: _______________________________\n"));
    buf.extend_from_slice(&to_cp1252(&format!(
        "Recibo #{}  Fecha pago: {}\n\n\n\n",
        item.recibo.id, periodo.fecha_pago
    )));

    // Corte parcial Epson TM-T200 (GS V 66 3)
    buf.extend_from_slice(&[0x1D, 0x56, 0x42, 0x03]);
    buf
}

/// Lista las impresoras instaladas localmente en Windows usando PowerShell/WMI sin conexión externa.
pub fn listar_impresoras_locales() -> AppResult<Vec<String>> {
    #[cfg(windows)]
    {
        use std::process::Command;
        let output = Command::new("powershell")
            .args([
                "-NoProfile",
                "-Command",
                "Get-Printer | Select-Object -ExpandProperty Name",
            ])
            .output()?;

        if !output.status.success() {
            return Ok(Vec::new());
        }
        let stdout = String::from_utf8_lossy(&output.stdout);
        let list = stdout
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .map(String::from)
            .collect();
        Ok(list)
    }
    #[cfg(not(windows))]
    {
        Ok(Vec::new())
    }
}

/// Envía bytes ESC/POS RAW directamente a una impresora de Windows mediante `winspool.drv`.
#[cfg(windows)]
pub fn enviar_raw_a_impresora_windows(nombre_impresora: &str, bytes: &[u8]) -> AppResult<()> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr;

    #[repr(C)]
    struct DocInfo1W {
        p_doc_name: *mut u16,
        p_output_file: *mut u16,
        p_datatype: *mut u16,
    }

    #[link(name = "winspool")]
    extern "system" {
        fn OpenPrinterW(
            p_printer_name: *const u16,
            ph_printer: *mut *mut std::ffi::c_void,
            p_default: *const std::ffi::c_void,
        ) -> i32;
        fn StartDocPrinterW(
            h_printer: *mut std::ffi::c_void,
            level: u32,
            p_doc_info: *const DocInfo1W,
        ) -> u32;
        fn StartPagePrinter(h_printer: *mut std::ffi::c_void) -> i32;
        fn WritePrinter(
            h_printer: *mut std::ffi::c_void,
            p_buf: *const u8,
            cb_buf: u32,
            pc_written: *mut u32,
        ) -> i32;
        fn EndPagePrinter(h_printer: *mut std::ffi::c_void) -> i32;
        fn EndDocPrinter(h_printer: *mut std::ffi::c_void) -> i32;
        fn ClosePrinter(h_printer: *mut std::ffi::c_void) -> i32;
    }

    fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(Some(0)).collect()
    }

    let printer_w = to_wide(nombre_impresora.trim());
    let mut doc_name_w = to_wide("Recibo Nomina ESC/POS");
    let mut datatype_w = to_wide("RAW");

    let mut handle: *mut std::ffi::c_void = ptr::null_mut();
    unsafe {
        if OpenPrinterW(printer_w.as_ptr(), &mut handle, ptr::null()) == 0 || handle.is_null() {
            return Err(AppError::Io(std::io::Error::last_os_error()));
        }

        let doc_info = DocInfo1W {
            p_doc_name: doc_name_w.as_mut_ptr(),
            p_output_file: ptr::null_mut(),
            p_datatype: datatype_w.as_mut_ptr(),
        };

        let job = StartDocPrinterW(handle, 1, &doc_info);
        if job == 0 {
            let err = std::io::Error::last_os_error();
            ClosePrinter(handle);
            return Err(AppError::Io(err));
        }

        if StartPagePrinter(handle) == 0 {
            let err = std::io::Error::last_os_error();
            EndDocPrinter(handle);
            ClosePrinter(handle);
            return Err(AppError::Io(err));
        }

        let mut written: u32 = 0;
        let ok = WritePrinter(handle, bytes.as_ptr(), bytes.len() as u32, &mut written);
        let write_err = if ok == 0 {
            Some(std::io::Error::last_os_error())
        } else {
            None
        };

        EndPagePrinter(handle);
        EndDocPrinter(handle);
        ClosePrinter(handle);

        if let Some(err) = write_err {
            return Err(AppError::Io(err));
        }
        if written as usize != bytes.len() {
            return Err(AppError::Io(std::io::Error::new(
                std::io::ErrorKind::WriteZero,
                "Escritura incompleta hacia la impresora térmica",
            )));
        }
    }

    Ok(())
}

#[cfg(not(windows))]
pub fn enviar_raw_a_impresora_windows(_nombre_impresora: &str, _bytes: &[u8]) -> AppResult<()> {
    Err(AppError::Validacion(
        "La impresión RAW winspool sólo está disponible en Windows".into(),
    ))
}
