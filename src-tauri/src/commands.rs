use std::path::PathBuf;

use tauri::{Manager, State};

use crate::db::DbManager;
use crate::domain::agenda::{
    actualizar_estado_o_fecha_agenda as domain_actualizar_estado_o_fecha_agenda,
    ejecutar_movimiento_desde_agenda as domain_ejecutar_movimiento_desde_agenda,
    eliminar_evento_agenda as domain_eliminar_evento_agenda,
    guardar_evento_agenda as domain_guardar_evento_agenda,
    obtener_agenda_rango as domain_obtener_agenda_rango, AgendaEvento, AgendaResumenRango,
    GuardarEventoAgendaInput,
};
use crate::domain::analitica::{
    obtener_tablero_analitica as domain_obtener_tablero_analitica, TableroAnalitica,
};
use crate::domain::conciliacion::{
    auditar_excel_bytes as domain_auditar_excel_bytes,
    auditar_excel_texto as domain_auditar_excel_texto,
    listar_conciliaciones_periodo as domain_listar_conciliaciones_periodo,
    obtener_conciliacion as domain_obtener_conciliacion, ConciliacionResultado, ConciliacionResumen,
};
use crate::domain::empleados::{
    actualizar_empleado_con_usuario as domain_actualizar_empleado_con_usuario,
    crear_empleado_con_usuario as domain_crear_empleado_con_usuario,
    dar_baja_empleado_con_usuario as domain_dar_baja_empleado_con_usuario,
    listar_empleados_con_filtro as domain_listar_empleados_con_filtro,
    obtener_empleado_detalle as domain_obtener_empleado_detalle,
    reingresar_empleado as domain_reingresar_empleado, ActualizarEmpleadoInput, BajaResultado,
    CrearEmpleadoInput, DarBajaEmpleadoInput, EmpleadoDetalle, EmpleadoResumen,
    ReingresarEmpleadoInput,
};
use crate::domain::escpos::listar_impresoras_locales as domain_listar_impresoras_locales;
use crate::domain::expediente::{
    adjuntar_documento_acontecimiento as domain_adjuntar_documento_acontecimiento,
    crear_acontecimiento_manual as domain_crear_acontecimiento_manual,
    eliminar_acontecimiento_manual as domain_eliminar_acontecimiento_manual,
    leer_documento_acontecimiento as domain_leer_documento_acontecimiento,
    obtener_expediente_empleado_auditado as domain_obtener_expediente_empleado_auditado,
    AcontecimientoDetalle, CrearAcontecimientoManualInput, DocumentoAdjunto,
    DocumentoAdjuntoInput, DocumentoDescarga, ExpedienteEmpleado,
};
use crate::domain::impresion::{
    agregar_ajuste_auditado_recibo as domain_agregar_ajuste_auditado_recibo,
    crear_lote_impresion as domain_crear_lote_impresion,
    ejecutar_impresion_lote_escpos as domain_ejecutar_impresion_lote_escpos,
    eliminar_ajuste_auditado_recibo as domain_eliminar_ajuste_auditado_recibo,
    generar_pdf_lote_en_disco as domain_generar_pdf_lote_en_disco,
    generar_pdf_resumen_efectivo_en_disco as domain_generar_pdf_resumen_efectivo_en_disco,
    listar_lotes_periodo as domain_listar_lotes_periodo,
    marcar_recibo_revisado as domain_marcar_recibo_revisado,
    obtener_lote_detalle as domain_obtener_lote_detalle,
    obtener_resumen_efectivo_sucursales as domain_obtener_resumen_efectivo_sucursales,
    reportar_atasco_y_preparar_reanudacion as domain_reportar_atasco_lote,
    AgregarAjusteReciboInput, ImpresionLote, ImpresionLoteDetalle, PdfGeneradoInfo,
    ResumenEfectivoPeriodo,
};
use crate::domain::incidencias::{
    confirmar_pegado_incidencias as domain_confirmar_pegado_incidencias,
    crear_incidencia_con_usuario as domain_crear_incidencia_con_usuario,
    eliminar_incidencia as domain_eliminar_incidencia,
    listar_incidencias_periodo as domain_listar_incidencias_periodo,
    previsualizar_pegado_incidencias as domain_previsualizar_pegado_incidencias,
    CrearIncidenciaInput, IncidenciaDetalle, PegadoPreview,
};
use crate::domain::nomina::{
    calcular_prenomina_periodo as domain_calcular_prenomina_periodo,
    cerrar_periodo as domain_cerrar_periodo,
    obtener_recibo_con_partidas as domain_obtener_recibo_con_partidas,
    obtener_resumen_nomina_periodo as domain_obtener_resumen_nomina_periodo,
    resolver_alerta as domain_resolver_alerta, ReciboConPartidas, ResumenNominaPeriodo,
};
use crate::domain::periodos::{
    crear_periodo as domain_crear_periodo, listar_periodos as domain_listar_periodos,
    CrearPeriodoInput, Periodo,
};
use crate::domain::personal_tablero::{
    cerrar_cobertura_sucursal as domain_cerrar_cobertura_sucursal,
    mover_empleado_permanente as domain_mover_empleado_permanente,
    obtener_tablero_distribucion as domain_obtener_tablero_distribucion,
    registrar_cobertura_sucursal as domain_registrar_cobertura_sucursal, CoberturaItem,
    MoverEmpleadoPermanenteInput, MovimientoPersonalItem, RegistrarCoberturaInput,
    TableroDistribucion,
};
use crate::domain::plantilla_contadora::{
    confirmar_plantilla_contadora as domain_confirmar_plantilla_contadora,
    generar_plantilla_contadora_xlsx as domain_generar_plantilla_contadora_xlsx,
    guardar_dispersion_tarjeta as domain_guardar_dispersion_tarjeta,
    listar_dispersion_tarjeta_periodo as domain_listar_dispersion_tarjeta_periodo,
    previsualizar_plantilla_contadora as domain_previsualizar_plantilla_contadora,
    DispersionTarjetaItem, GuardarDispersionTarjetaInput, PlantillaContadoraInput,
    PlantillaGeneradaInfo, PlantillaImportPreview, ResultadoImportPlantilla,
};
use crate::domain::prestamos::{
    crear_prestamo as domain_crear_prestamo, listar_prestamos as domain_listar_prestamos,
    obtener_estado_cuenta_prestamo as domain_obtener_estado_cuenta_prestamo,
    pausar_prestamo as domain_pausar_prestamo, reanudar_prestamo as domain_reanudar_prestamo,
    registrar_abono_directo as domain_registrar_abono_directo, CrearPrestamoInput,
    EstadoCuentaPrestamo, PrestamoResumen, RegistrarAbonoInput,
};
use crate::domain::recurrentes::{
    crear_recurrente as domain_crear_recurrente,
    desactivar_recurrente as domain_desactivar_recurrente, ConceptoRecurrente,
    CrearRecurrenteInput,
};
use crate::domain::reportes::{
    exportar_nomina_xlsx_periodo as domain_exportar_nomina_xlsx_periodo, ExcelExportadoInfo,
};
use crate::domain::salarios::{
    cambiar_salario_con_usuario as domain_cambiar_salario_con_usuario, CambiarSalarioInput,
    SalarioHistorial,
};
use crate::domain::seguridad::{
    cambiar_estado_usuario as domain_cambiar_estado_usuario,
    crear_usuario_local as domain_crear_usuario_local, enmascarar_dato_sensible,
    estado_sesion_actual as domain_estado_sesion_actual, exigir_rol,
    exportar_respaldo_cifrado as domain_exportar_respaldo_cifrado,
    iniciar_sesion_local as domain_iniciar_sesion_local,
    listar_usuarios_locales as domain_listar_usuarios_locales,
    verificar_respaldo_cifrado as domain_verificar_respaldo_cifrado, CrearUsuarioInput,
    RespaldoCifradoInfo, SesionActual, SessionState, UsuarioLocal,
};
use crate::domain::solicitudes::{
    adjuntar_archivo_solicitud as domain_adjuntar_archivo_solicitud,
    cambiar_estatus_solicitud as domain_cambiar_estatus_solicitud,
    confirmar_importacion_google_forms as domain_confirmar_importacion_google_forms,
    eliminar_archivo_solicitud as domain_eliminar_archivo_solicitud,
    guardar_solicitud_empleo as domain_guardar_solicitud_empleo,
    leer_archivo_solicitud as domain_leer_archivo_solicitud,
    listar_solicitudes_empleo as domain_listar_solicitudes_empleo,
    obtener_solicitud_detalle as domain_obtener_solicitud_detalle,
    previsualizar_google_forms_archivo as domain_previsualizar_google_forms_archivo,
    vincular_empleado_a_solicitud as domain_vincular_empleado_a_solicitud,
    ArchivoSolicitudDescarga, ArchivoSolicitudInput, FilaConfirmarGoogleForms,
    GoogleFormsImportPreview, GuardarSolicitudInput, ResultadoImportGoogleForms,
    SolicitudArchivo, SolicitudDetalle, TableroSolicitudesResumen,
};
use crate::domain::sucursales::{
    actualizar_sucursal as domain_actualizar_sucursal, crear_sucursal as domain_crear_sucursal,
    listar_sucursales as domain_listar_sucursales, ActualizarSucursalInput, CrearSucursalInput,
    Sucursal,
};
use crate::domain::vacaciones::{
    actualizar_estado_vacaciones as domain_actualizar_estado_vacaciones,
    obtener_planificacion_vacaciones as domain_obtener_planificacion_vacaciones,
    programar_vacaciones as domain_programar_vacaciones,
    reprogramar_vacaciones as domain_reprogramar_vacaciones,
    sincronizar_vacaciones_a_periodo as domain_sincronizar_vacaciones_a_periodo,
    ProgramarVacacionesInput, ReprogramarVacacionesInput, TableroVacacionesResumen,
    VacacionPlanDetalle,
};
use crate::error::{AppError, AppResult};

fn exigir_lectura(conn: &rusqlite::Connection, sesion: &SessionState) -> AppResult<bool> {
    let _ = exigir_rol(conn, sesion, &["ADMIN", "NOMINA", "CONSULTA"])?;
    Ok(sesion.get().is_some_and(|u| u.rol == "CONSULTA"))
}

fn enmascarar_empleado_resumen(emp: &mut EmpleadoResumen) {
    emp.curp = emp.curp.as_deref().map(enmascarar_dato_sensible);
    emp.rfc = emp.rfc.as_deref().map(enmascarar_dato_sensible);
    emp.nss = emp.nss.as_deref().map(enmascarar_dato_sensible);
    emp.clabe_o_cuenta = enmascarar_dato_sensible(&emp.clabe_o_cuenta);
}

#[tauri::command]
pub fn listar_sucursales(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
) -> AppResult<Vec<Sucursal>> {
    db.with_conn(|conn| {
        let _ = exigir_lectura(conn, &sesion)?;
        domain_listar_sucursales(conn)
    })
}

#[tauri::command]
pub fn crear_sucursal(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    input: CrearSucursalInput,
) -> AppResult<Sucursal> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_crear_sucursal(conn, input)
    })
}

#[tauri::command]
pub fn actualizar_sucursal(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    input: ActualizarSucursalInput,
) -> AppResult<Sucursal> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_actualizar_sucursal(conn, input)
    })
}

#[tauri::command]
pub fn listar_empleados(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    sucursal_id: Option<i64>,
    solo_activos: Option<bool>,
    patron: Option<String>,
) -> AppResult<Vec<EmpleadoResumen>> {
    db.with_conn(|conn| {
        let es_consulta = exigir_lectura(conn, &sesion)?;
        let mut list = domain_listar_empleados_con_filtro(
            conn,
            sucursal_id,
            solo_activos,
            patron.as_deref(),
        )?;
        if es_consulta {
            for e in &mut list {
                enmascarar_empleado_resumen(e);
            }
        }
        Ok(list)
    })
}

#[tauri::command]
pub fn obtener_empleado_detalle(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    empleado_id: i64,
) -> AppResult<EmpleadoDetalle> {
    db.with_conn(|conn| {
        let es_consulta = exigir_lectura(conn, &sesion)?;
        let mut det = domain_obtener_empleado_detalle(conn, empleado_id)?;
        if es_consulta {
            enmascarar_empleado_resumen(&mut det.empleado);
        }
        Ok(det)
    })
}

#[tauri::command]
pub fn crear_empleado(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    input: CrearEmpleadoInput,
) -> AppResult<EmpleadoDetalle> {
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_crear_empleado_con_usuario(conn, input, &actor)
    })
}

#[tauri::command]
pub fn actualizar_empleado(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    input: ActualizarEmpleadoInput,
) -> AppResult<EmpleadoDetalle> {
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_actualizar_empleado_con_usuario(conn, input, &actor)
    })
}

#[tauri::command]
pub fn dar_baja_empleado(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    input: DarBajaEmpleadoInput,
) -> AppResult<BajaResultado> {
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_dar_baja_empleado_con_usuario(conn, input, &actor)
    })
}

#[tauri::command]
pub fn reingresar_empleado(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    input: ReingresarEmpleadoInput,
) -> AppResult<EmpleadoDetalle> {
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_reingresar_empleado(conn, input, &actor)
    })
}

#[tauri::command]
pub fn cambiar_salario(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    input: CambiarSalarioInput,
) -> AppResult<SalarioHistorial> {
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_cambiar_salario_con_usuario(conn, input, &actor)
    })
}

#[tauri::command]
pub fn crear_recurrente(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    input: CrearRecurrenteInput,
) -> AppResult<ConceptoRecurrente> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_crear_recurrente(conn, input)
    })
}

#[tauri::command]
pub fn desactivar_recurrente(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    id: i64,
    fecha_fin: String,
    motivo: String,
) -> AppResult<ConceptoRecurrente> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_desactivar_recurrente(conn, id, &fecha_fin, &motivo)
    })
}

#[tauri::command]
pub fn listar_periodos(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
) -> AppResult<Vec<Periodo>> {
    db.with_conn(|conn| {
        let _ = exigir_lectura(conn, &sesion)?;
        domain_listar_periodos(conn)
    })
}

#[tauri::command]
pub fn crear_periodo(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    input: CrearPeriodoInput,
) -> AppResult<Periodo> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_crear_periodo(conn, input)
    })
}

#[tauri::command]
pub fn listar_incidencias_periodo(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    periodo_id: i64,
    sucursal_id: Option<i64>,
    empleado_id: Option<i64>,
) -> AppResult<Vec<IncidenciaDetalle>> {
    db.with_conn(|conn| {
        let _ = exigir_lectura(conn, &sesion)?;
        domain_listar_incidencias_periodo(conn, periodo_id, sucursal_id, empleado_id)
    })
}

#[tauri::command]
pub fn crear_incidencia(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    input: CrearIncidenciaInput,
) -> AppResult<IncidenciaDetalle> {
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_crear_incidencia_con_usuario(conn, input, &actor)
    })
}

#[tauri::command]
pub fn eliminar_incidencia(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    incidencia_id: i64,
    motivo: String,
) -> AppResult<()> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_eliminar_incidencia(conn, incidencia_id, &motivo)
    })
}

#[tauri::command]
pub fn previsualizar_pegado_incidencias(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    periodo_id: i64,
    texto_tabla: String,
) -> AppResult<PegadoPreview> {
    db.with_conn(|conn| {
        let _ = exigir_lectura(conn, &sesion)?;
        domain_previsualizar_pegado_incidencias(conn, periodo_id, &texto_tabla)
    })
}

#[tauri::command]
pub fn confirmar_pegado_incidencias(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    periodo_id: i64,
    texto_tabla: String,
) -> AppResult<usize> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_confirmar_pegado_incidencias(conn, periodo_id, &texto_tabla)
    })
}

#[tauri::command]
pub fn listar_prestamos(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    empleado_id: Option<i64>,
    estado: Option<String>,
) -> AppResult<Vec<PrestamoResumen>> {
    db.with_conn(|conn| {
        let _ = exigir_lectura(conn, &sesion)?;
        domain_listar_prestamos(conn, empleado_id, estado.as_deref())
    })
}

#[tauri::command]
pub fn crear_prestamo(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    input: CrearPrestamoInput,
) -> AppResult<PrestamoResumen> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_crear_prestamo(conn, input)
    })
}

#[tauri::command]
pub fn pausar_prestamo(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    prestamo_id: i64,
    motivo: String,
) -> AppResult<PrestamoResumen> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_pausar_prestamo(conn, prestamo_id, &motivo)
    })
}

#[tauri::command]
pub fn reanudar_prestamo(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    prestamo_id: i64,
    motivo: String,
) -> AppResult<PrestamoResumen> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_reanudar_prestamo(conn, prestamo_id, &motivo)
    })
}

#[tauri::command]
pub fn registrar_abono_directo(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    input: RegistrarAbonoInput,
) -> AppResult<EstadoCuentaPrestamo> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_registrar_abono_directo(conn, input)
    })
}

#[tauri::command]
pub fn obtener_estado_cuenta_prestamo(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    prestamo_id: i64,
) -> AppResult<EstadoCuentaPrestamo> {
    db.with_conn(|conn| {
        let _ = exigir_lectura(conn, &sesion)?;
        domain_obtener_estado_cuenta_prestamo(conn, prestamo_id)
    })
}

#[tauri::command]
pub fn calcular_prenomina_periodo(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    periodo_id: i64,
) -> AppResult<ResumenNominaPeriodo> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_calcular_prenomina_periodo(conn, periodo_id)
    })
}

#[tauri::command]
pub fn obtener_resumen_nomina_periodo(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    periodo_id: i64,
) -> AppResult<ResumenNominaPeriodo> {
    db.with_conn(|conn| {
        let _ = exigir_lectura(conn, &sesion)?;
        domain_obtener_resumen_nomina_periodo(conn, periodo_id)
    })
}

#[tauri::command]
pub fn obtener_recibo_con_partidas(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    recibo_id: i64,
) -> AppResult<ReciboConPartidas> {
    db.with_conn(|conn| {
        let _ = exigir_lectura(conn, &sesion)?;
        domain_obtener_recibo_con_partidas(conn, recibo_id)
    })
}

#[tauri::command]
pub fn resolver_alerta(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    alerta_id: i64,
    nota: String,
) -> AppResult<()> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_resolver_alerta(conn, alerta_id, &nota)
    })
}

#[tauri::command]
pub fn cerrar_periodo(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    periodo_id: i64,
    motivo_cierre: String,
) -> AppResult<ResumenNominaPeriodo> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_cerrar_periodo(conn, periodo_id, &motivo_cierre)
    })
}

#[tauri::command]
pub fn auditar_excel_texto(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    periodo_id: i64,
    nombre_origen: String,
    texto_tabla: String,
) -> AppResult<ConciliacionResultado> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_auditar_excel_texto(conn, periodo_id, &nombre_origen, &texto_tabla)
    })
}

#[tauri::command]
pub fn auditar_excel_bytes(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    periodo_id: i64,
    nombre_archivo: String,
    bytes: Vec<u8>,
) -> AppResult<ConciliacionResultado> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_auditar_excel_bytes(conn, periodo_id, &nombre_archivo, &bytes)
    })
}

#[tauri::command]
pub fn listar_conciliaciones_periodo(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    periodo_id: i64,
) -> AppResult<Vec<ConciliacionResumen>> {
    db.with_conn(|conn| {
        let _ = exigir_lectura(conn, &sesion)?;
        domain_listar_conciliaciones_periodo(conn, periodo_id)
    })
}

#[tauri::command]
pub fn obtener_conciliacion(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    conciliacion_id: i64,
) -> AppResult<ConciliacionResultado> {
    db.with_conn(|conn| {
        let _ = exigir_lectura(conn, &sesion)?;
        domain_obtener_conciliacion(conn, conciliacion_id)
    })
}

fn sub_output_dir(app: &tauri::AppHandle, sub: &str) -> AppResult<PathBuf> {
    let base = app
        .path()
        .app_local_data_dir()
        .map_err(|e| AppError::Tauri(e.to_string()))?;
    Ok(base.join(sub))
}

fn validar_ruta_en_appdata(app: &tauri::AppHandle, ruta_archivo: &str) -> AppResult<PathBuf> {
    let base = app
        .path()
        .app_local_data_dir()
        .map_err(|e| AppError::Tauri(e.to_string()))?;
    std::fs::create_dir_all(&base)?;
    let canon_base = std::fs::canonicalize(&base)?;
    let canon_file = std::fs::canonicalize(ruta_archivo)?;
    if !canon_file.starts_with(&canon_base) {
        return Err(AppError::Validacion(
            "Ruta de archivo fuera del directorio autorizado".into(),
        ));
    }
    Ok(canon_file)
}

#[tauri::command]
pub fn agregar_ajuste_auditado_recibo(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    input: AgregarAjusteReciboInput,
) -> AppResult<ReciboConPartidas> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_agregar_ajuste_auditado_recibo(conn, input)
    })
}

#[tauri::command]
pub fn eliminar_ajuste_auditado_recibo(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    partida_id: i64,
    motivo: String,
) -> AppResult<ReciboConPartidas> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_eliminar_ajuste_auditado_recibo(conn, partida_id, &motivo)
    })
}

#[tauri::command]
pub fn marcar_recibo_revisado(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    recibo_id: i64,
    revisado: bool,
) -> AppResult<ReciboConPartidas> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_marcar_recibo_revisado(conn, recibo_id, revisado)
    })
}

#[tauri::command]
pub fn obtener_resumen_efectivo_sucursales(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    periodo_id: i64,
) -> AppResult<ResumenEfectivoPeriodo> {
    db.with_conn(|conn| {
        let _ = exigir_lectura(conn, &sesion)?;
        domain_obtener_resumen_efectivo_sucursales(conn, periodo_id)
    })
}

#[tauri::command]
pub fn listar_impresoras_locales() -> AppResult<Vec<String>> {
    domain_listar_impresoras_locales()
}

#[tauri::command]
pub fn crear_lote_impresion(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    periodo_id: i64,
    formato: String,
    sucursal_id: Option<i64>,
    esquema_pago: Option<String>,
) -> AppResult<ImpresionLoteDetalle> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_crear_lote_impresion(
            conn,
            periodo_id,
            &formato,
            sucursal_id,
            esquema_pago.as_deref(),
        )
    })
}

#[tauri::command]
pub fn listar_lotes_periodo(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    periodo_id: i64,
) -> AppResult<Vec<ImpresionLote>> {
    db.with_conn(|conn| {
        let _ = exigir_lectura(conn, &sesion)?;
        domain_listar_lotes_periodo(conn, periodo_id)
    })
}

#[tauri::command]
pub fn obtener_lote_detalle(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    lote_id: i64,
) -> AppResult<ImpresionLoteDetalle> {
    db.with_conn(|conn| {
        let _ = exigir_lectura(conn, &sesion)?;
        domain_obtener_lote_detalle(conn, lote_id)
    })
}

#[tauri::command]
pub fn generar_pdf_lote(
    app: tauri::AppHandle,
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    lote_id: i64,
    desde_orden: usize,
) -> AppResult<PdfGeneradoInfo> {
    let dir = sub_output_dir(&app, "recibos_pdf")?;
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_generar_pdf_lote_en_disco(conn, lote_id, desde_orden, &dir)
    })
}

#[tauri::command]
pub fn generar_pdf_resumen_efectivo(
    app: tauri::AppHandle,
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    periodo_id: i64,
) -> AppResult<PdfGeneradoInfo> {
    let dir = sub_output_dir(&app, "recibos_pdf")?;
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_generar_pdf_resumen_efectivo_en_disco(conn, periodo_id, &dir)
    })
}

#[tauri::command]
pub fn imprimir_lote_escpos(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    lote_id: i64,
    nombre_impresora: String,
    desde_orden: Option<usize>,
) -> AppResult<ImpresionLoteDetalle> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_ejecutar_impresion_lote_escpos(conn, lote_id, &nombre_impresora, desde_orden)
    })
}

#[tauri::command]
pub fn reportar_atasco_lote(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    lote_id: i64,
    orden_atasco: usize,
) -> AppResult<ImpresionLoteDetalle> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_reportar_atasco_lote(conn, lote_id, orden_atasco)
    })
}

#[tauri::command]
pub fn abrir_pdf_generado(app: tauri::AppHandle, ruta_archivo: String) -> AppResult<()> {
    let canon = validar_ruta_en_appdata(&app, &ruta_archivo)?;
    #[cfg(windows)]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &canon.to_string_lossy()])
            .spawn()?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = canon;
        Err(AppError::Validacion(
            "Apertura directa disponible en Windows".into(),
        ))
    }
}

#[tauri::command]
pub fn leer_pdf_generado_bytes(app: tauri::AppHandle, ruta_archivo: String) -> AppResult<Vec<u8>> {
    let canon = validar_ruta_en_appdata(&app, &ruta_archivo)?;
    Ok(std::fs::read(canon)?)
}

#[tauri::command]
pub fn exportar_nomina_xlsx(
    app: tauri::AppHandle,
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    periodo_id: i64,
) -> AppResult<ExcelExportadoInfo> {
    let dir = sub_output_dir(&app, "exportaciones_excel")?;
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA", "CONSULTA"])?;
        domain_exportar_nomina_xlsx_periodo(conn, periodo_id, &dir)
    })
}

#[tauri::command]
pub fn obtener_tablero_analitica(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    periodo_id: Option<i64>,
) -> AppResult<TableroAnalitica> {
    db.with_conn(|conn| {
        let _ = exigir_lectura(conn, &sesion)?;
        domain_obtener_tablero_analitica(conn, periodo_id)
    })
}

#[tauri::command]
pub fn estado_sesion_actual(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
) -> AppResult<SesionActual> {
    db.with_conn(|conn| domain_estado_sesion_actual(conn, &sesion))
}

#[tauri::command]
pub fn iniciar_sesion_local(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    username: String,
    password: String,
) -> AppResult<SesionActual> {
    db.with_conn(|conn| domain_iniciar_sesion_local(conn, &sesion, &username, &password))
}

#[tauri::command]
pub fn cerrar_sesion_local(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
) -> AppResult<SesionActual> {
    sesion.set(None);
    db.with_conn(|conn| domain_estado_sesion_actual(conn, &sesion))
}

#[tauri::command]
pub fn listar_usuarios_locales(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
) -> AppResult<Vec<UsuarioLocal>> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN"])?;
        domain_listar_usuarios_locales(conn)
    })
}

#[tauri::command]
pub fn crear_usuario_local(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    input: CrearUsuarioInput,
) -> AppResult<UsuarioLocal> {
    db.with_conn(|conn| domain_crear_usuario_local(conn, &sesion, input))
}

#[tauri::command]
pub fn cambiar_estado_usuario(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    usuario_id: i64,
    activo: bool,
) -> AppResult<UsuarioLocal> {
    db.with_conn(|conn| domain_cambiar_estado_usuario(conn, &sesion, usuario_id, activo))
}

#[tauri::command]
pub fn exportar_respaldo_cifrado(
    app: tauri::AppHandle,
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    passphrase: String,
) -> AppResult<RespaldoCifradoInfo> {
    let dir = sub_output_dir(&app, "backups")?;
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN"])?;
        domain_exportar_respaldo_cifrado(conn, &dir, &passphrase)
    })
}

#[tauri::command]
pub fn verificar_respaldo_cifrado(
    app: tauri::AppHandle,
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    ruta_archivo: String,
    passphrase: String,
) -> AppResult<usize> {
    let canon = validar_ruta_en_appdata(&app, &ruta_archivo)?;
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN"])?;
        domain_verificar_respaldo_cifrado(&canon, &passphrase)
    })
}

// ============================================================================
// Etapa 6: Tarjeta Variable del Periodo y Plantilla Oficial Contadora (.xlsx)
// ============================================================================

#[tauri::command]
pub fn listar_dispersion_tarjeta_periodo(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    periodo_id: i64,
) -> AppResult<Vec<DispersionTarjetaItem>> {
    db.with_conn(|conn| {
        let _ = exigir_lectura(conn, &sesion)?;
        domain_listar_dispersion_tarjeta_periodo(conn, periodo_id)
    })
}

#[tauri::command]
pub fn guardar_dispersion_tarjeta(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    input: GuardarDispersionTarjetaInput,
) -> AppResult<()> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_guardar_dispersion_tarjeta(conn, input)
    })
}

#[tauri::command]
pub fn generar_plantilla_contadora_xlsx(
    app: tauri::AppHandle,
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    periodo_id: i64,
) -> AppResult<PlantillaGeneradaInfo> {
    let dir = sub_output_dir(&app, "exportaciones_excel")?;
    db.with_conn(|conn| {
        let _ = exigir_lectura(conn, &sesion)?;
        domain_generar_plantilla_contadora_xlsx(conn, periodo_id, &dir)
    })
}

#[tauri::command]
pub fn previsualizar_plantilla_contadora(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    input: PlantillaContadoraInput,
) -> AppResult<PlantillaImportPreview> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_previsualizar_plantilla_contadora(conn, &input)
    })
}

#[tauri::command]
pub fn confirmar_plantilla_contadora(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    input: PlantillaContadoraInput,
) -> AppResult<ResultadoImportPlantilla> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_confirmar_plantilla_contadora(conn, input)
    })
}

// ============================================================================
// Etapa 7: Tablero Visual de Personal (Coberturas / Movimientos) y Expediente
// ============================================================================

#[tauri::command]
pub fn obtener_tablero_distribucion(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    fecha_referencia: Option<String>,
) -> AppResult<TableroDistribucion> {
    db.with_conn(|conn| {
        let _ = exigir_lectura(conn, &sesion)?;
        domain_obtener_tablero_distribucion(conn, fecha_referencia.as_deref())
    })
}

#[tauri::command]
pub fn registrar_cobertura_sucursal(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    input: RegistrarCoberturaInput,
) -> AppResult<CoberturaItem> {
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_registrar_cobertura_sucursal(conn, input, &actor)
    })
}

#[tauri::command]
pub fn cerrar_cobertura_sucursal(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    cobertura_id: i64,
    nuevo_estado: String,
    motivo: String,
) -> AppResult<CoberturaItem> {
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_cerrar_cobertura_sucursal(conn, cobertura_id, &nuevo_estado, &motivo, &actor)
    })
}

#[tauri::command]
pub fn mover_empleado_permanente(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    input: MoverEmpleadoPermanenteInput,
) -> AppResult<MovimientoPersonalItem> {
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_mover_empleado_permanente(conn, input, &actor)
    })
}

#[tauri::command]
pub fn obtener_expediente_empleado(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    empleado_id: i64,
    orden_asc: Option<bool>,
) -> AppResult<ExpedienteEmpleado> {
    db.with_conn(|conn| {
        let es_consulta = exigir_lectura(conn, &sesion)?;
        let actor = sesion.actor_name();
        domain_obtener_expediente_empleado_auditado(
            conn,
            empleado_id,
            orden_asc.unwrap_or(false),
            !es_consulta,
            &actor,
        )
    })
}

#[tauri::command]
pub fn crear_acontecimiento_manual(
    app: tauri::AppHandle,
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    input: CrearAcontecimientoManualInput,
) -> AppResult<AcontecimientoDetalle> {
    let dir = sub_output_dir(&app, "expediente_docs")?;
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_crear_acontecimiento_manual(conn, Some(&dir), input, &actor)
    })
}

#[tauri::command]
pub fn adjuntar_documento_acontecimiento(
    app: tauri::AppHandle,
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    acontecimiento_id: i64,
    documento: DocumentoAdjuntoInput,
) -> AppResult<DocumentoAdjunto> {
    let dir = sub_output_dir(&app, "expediente_docs")?;
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_adjuntar_documento_acontecimiento(conn, &dir, acontecimiento_id, documento, &actor)
    })
}

#[tauri::command]
pub fn leer_documento_acontecimiento(
    app: tauri::AppHandle,
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    documento_id: i64,
) -> AppResult<DocumentoDescarga> {
    let dir = sub_output_dir(&app, "expediente_docs")?;
    db.with_conn(|conn| {
        let es_consulta = exigir_lectura(conn, &sesion)?;
        let actor = sesion.actor_name();
        domain_leer_documento_acontecimiento(conn, &dir, documento_id, !es_consulta, &actor)
    })
}

#[tauri::command]
pub fn eliminar_acontecimiento_manual(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    acontecimiento_id: i64,
    motivo: String,
) -> AppResult<()> {
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_eliminar_acontecimiento_manual(conn, acontecimiento_id, &motivo, &actor)
    })
}

// ============================================================================
// Etapa 8: Agenda Dinámica Operativa y Planificación de Vacaciones
// ============================================================================

#[tauri::command]
pub fn obtener_agenda_rango(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    fecha_desde: String,
    fecha_hasta: String,
    sucursal_id: Option<i64>,
    empleado_id: Option<i64>,
) -> AppResult<AgendaResumenRango> {
    db.with_conn(|conn| {
        exigir_lectura(conn, &sesion)?;
        domain_obtener_agenda_rango(conn, &fecha_desde, &fecha_hasta, sucursal_id, empleado_id)
    })
}

#[tauri::command]
pub fn guardar_evento_agenda(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    input: GuardarEventoAgendaInput,
) -> AppResult<AgendaEvento> {
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_guardar_evento_agenda(conn, input, &actor)
    })
}

#[tauri::command]
pub fn actualizar_estado_o_fecha_agenda(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    id: i64,
    fecha_inicio: Option<String>,
    fecha_fin: Option<String>,
    estado: Option<String>,
) -> AppResult<AgendaEvento> {
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_actualizar_estado_o_fecha_agenda(conn, id, fecha_inicio, fecha_fin, estado, &actor)
    })
}

#[tauri::command]
pub fn eliminar_evento_agenda(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    id: i64,
) -> AppResult<()> {
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_eliminar_evento_agenda(conn, id, &actor)
    })
}

#[tauri::command]
pub fn ejecutar_movimiento_desde_agenda(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    evento_id: i64,
) -> AppResult<AgendaEvento> {
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_ejecutar_movimiento_desde_agenda(conn, evento_id, &actor)
    })
}

#[tauri::command]
pub fn obtener_planificacion_vacaciones(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    anio: Option<i32>,
    sucursal_id: Option<i64>,
) -> AppResult<TableroVacacionesResumen> {
    db.with_conn(|conn| {
        exigir_lectura(conn, &sesion)?;
        domain_obtener_planificacion_vacaciones(conn, anio, sucursal_id)
    })
}

#[tauri::command]
pub fn programar_vacaciones(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    input: ProgramarVacacionesInput,
) -> AppResult<VacacionPlanDetalle> {
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_programar_vacaciones(conn, input, &actor)
    })
}

#[tauri::command]
pub fn actualizar_estado_vacaciones(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    id: i64,
    nuevo_estado: String,
    motivo: String,
) -> AppResult<VacacionPlanDetalle> {
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_actualizar_estado_vacaciones(conn, id, &nuevo_estado, &motivo, &actor)
    })
}

#[tauri::command]
pub fn reprogramar_vacaciones(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    input: ReprogramarVacacionesInput,
) -> AppResult<VacacionPlanDetalle> {
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_reprogramar_vacaciones(conn, input, &actor)
    })
}

#[tauri::command]
pub fn sincronizar_vacaciones_a_periodo(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    vacacion_id: i64,
    periodo_id: i64,
) -> AppResult<VacacionPlanDetalle> {
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_sincronizar_vacaciones_a_periodo(conn, vacacion_id, periodo_id, &actor)
    })
}

// ============================================================================
// Etapa 9: Solicitudes de Empleo y Preselección (Google Forms CSV / XLSX)
// ============================================================================

#[tauri::command]
pub fn listar_solicitudes_empleo(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    estatus: Option<String>,
    puesto: Option<String>,
    busqueda: Option<String>,
) -> AppResult<TableroSolicitudesResumen> {
    db.with_conn(|conn| {
        exigir_lectura(conn, &sesion)?;
        domain_listar_solicitudes_empleo(
            conn,
            estatus.as_deref(),
            puesto.as_deref(),
            busqueda.as_deref(),
        )
    })
}

#[tauri::command]
pub fn obtener_solicitud_detalle(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    id: i64,
) -> AppResult<SolicitudDetalle> {
    db.with_conn(|conn| {
        exigir_lectura(conn, &sesion)?;
        domain_obtener_solicitud_detalle(conn, id)
    })
}

#[tauri::command]
pub fn guardar_solicitud_empleo(
    app: tauri::AppHandle,
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    input: GuardarSolicitudInput,
) -> AppResult<SolicitudDetalle> {
    let dir = sub_output_dir(&app, "solicitudes_docs")?;
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_guardar_solicitud_empleo(conn, Some(&dir), input, &actor)
    })
}

#[tauri::command]
pub fn cambiar_estatus_solicitud(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    id: i64,
    estatus: String,
    notas_reclutador: Option<String>,
) -> AppResult<SolicitudDetalle> {
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_cambiar_estatus_solicitud(conn, id, &estatus, notas_reclutador.as_deref(), &actor)
    })
}

#[tauri::command]
pub fn adjuntar_archivo_solicitud(
    app: tauri::AppHandle,
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    solicitud_id: i64,
    archivo: ArchivoSolicitudInput,
) -> AppResult<SolicitudArchivo> {
    let dir = sub_output_dir(&app, "solicitudes_docs")?;
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_adjuntar_archivo_solicitud(conn, &dir, solicitud_id, archivo, &actor)
    })
}

#[tauri::command]
pub fn leer_archivo_solicitud(
    app: tauri::AppHandle,
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    archivo_id: i64,
) -> AppResult<ArchivoSolicitudDescarga> {
    let dir = sub_output_dir(&app, "solicitudes_docs")?;
    db.with_conn(|conn| {
        exigir_lectura(conn, &sesion)?;
        domain_leer_archivo_solicitud(conn, &dir, archivo_id)
    })
}

#[tauri::command]
pub fn eliminar_archivo_solicitud(
    app: tauri::AppHandle,
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    archivo_id: i64,
) -> AppResult<()> {
    let dir = sub_output_dir(&app, "solicitudes_docs")?;
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_eliminar_archivo_solicitud(conn, &dir, archivo_id, &actor)
    })
}

#[tauri::command]
pub fn previsualizar_google_forms_archivo(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    bytes: Vec<u8>,
    nombre_archivo: String,
) -> AppResult<GoogleFormsImportPreview> {
    db.with_conn(|conn| {
        let _ = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_previsualizar_google_forms_archivo(conn, &bytes, &nombre_archivo)
    })
}

#[tauri::command]
pub fn confirmar_importacion_google_forms(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    filas: Vec<FilaConfirmarGoogleForms>,
) -> AppResult<ResultadoImportGoogleForms> {
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_confirmar_importacion_google_forms(conn, filas, &actor)
    })
}

#[tauri::command]
pub fn vincular_empleado_a_solicitud(
    db: State<'_, DbManager>,
    sesion: State<'_, SessionState>,
    solicitud_id: i64,
    empleado_id: i64,
) -> AppResult<SolicitudDetalle> {
    db.with_conn(|conn| {
        let actor = exigir_rol(conn, &sesion, &["ADMIN", "NOMINA"])?;
        domain_vincular_empleado_a_solicitud(conn, solicitud_id, empleado_id, &actor)
    })
}
