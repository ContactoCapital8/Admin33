pub mod commands;
pub mod db;
pub mod domain;
pub mod error;
pub mod money;
pub mod updater;

use serde::Serialize;
use tauri::{Manager, State};

use crate::db::{DbHealthSnapshot, DbManager};
use crate::domain::seguridad::SessionState;
use crate::error::AppResult;

#[derive(Debug, Serialize)]
pub struct SystemHealth {
    pub app_version: String,
    pub db_path: String,
    pub backups_dir: String,
    pub journal_mode: String,
    pub foreign_keys_enabled: bool,
    pub integrity_ok: bool,
    pub integrity_message: String,
    pub schema_version: i64,
    pub applied_migrations: usize,
    pub last_backup_path: Option<String>,
    pub total_backups: usize,
    pub offline_mode: bool,
}

impl SystemHealth {
    fn from_snapshot(snap: DbHealthSnapshot, app_version: String) -> Self {
        Self {
            app_version,
            db_path: snap.db_path,
            backups_dir: snap.backups_dir,
            journal_mode: snap.journal_mode,
            foreign_keys_enabled: snap.foreign_keys_enabled,
            integrity_ok: snap.integrity_ok,
            integrity_message: snap.integrity_message,
            schema_version: snap.schema_version,
            applied_migrations: snap.applied_migrations,
            last_backup_path: snap.last_backup_path,
            total_backups: snap.total_backups,
            offline_mode: true,
        }
    }
}

/// Verifica la conexión con el backend Rust, la integridad SQLite y el estado de respaldos.
#[tauri::command]
fn health_check(app: tauri::AppHandle, db: State<'_, DbManager>) -> AppResult<SystemHealth> {
    let snap = db.health_snapshot()?;
    let version = app.package_info().version.to_string();
    Ok(SystemHealth::from_snapshot(snap, version))
}

/// Genera un respaldo local rotativo bajo demanda en la subcarpeta `backups/`.
#[tauri::command]
fn create_manual_backup(db: State<'_, DbManager>) -> AppResult<String> {
    db.create_manual_backup()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let data_dir = app.path().app_local_data_dir()?;
            let (db_manager, _startup_snapshot) = DbManager::initialize_at(&data_dir)
                .map_err(|e| Box::new(e) as Box<dyn std::error::Error>)?;
            app.manage(db_manager);
            app.manage(SessionState::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            health_check,
            create_manual_backup,
            commands::listar_sucursales,
            commands::crear_sucursal,
            commands::actualizar_sucursal,
            commands::listar_empleados,
            commands::obtener_empleado_detalle,
            commands::crear_empleado,
            commands::actualizar_empleado,
            commands::dar_baja_empleado,
            commands::reingresar_empleado,
            commands::cambiar_salario,
            commands::crear_recurrente,
            commands::desactivar_recurrente,
            commands::listar_periodos,
            commands::crear_periodo,
            commands::listar_incidencias_periodo,
            commands::crear_incidencia,
            commands::eliminar_incidencia,
            commands::previsualizar_pegado_incidencias,
            commands::confirmar_pegado_incidencias,
            commands::listar_prestamos,
            commands::crear_prestamo,
            commands::pausar_prestamo,
            commands::reanudar_prestamo,
            commands::registrar_abono_directo,
            commands::obtener_estado_cuenta_prestamo,
            commands::calcular_prenomina_periodo,
            commands::obtener_resumen_nomina_periodo,
            commands::obtener_recibo_con_partidas,
            commands::resolver_alerta,
            commands::cerrar_periodo,
            commands::auditar_excel_texto,
            commands::auditar_excel_bytes,
            commands::listar_conciliaciones_periodo,
            commands::obtener_conciliacion,
            commands::agregar_ajuste_auditado_recibo,
            commands::eliminar_ajuste_auditado_recibo,
            commands::marcar_recibo_revisado,
            commands::obtener_resumen_efectivo_sucursales,
            commands::listar_impresoras_locales,
            commands::crear_lote_impresion,
            commands::listar_lotes_periodo,
            commands::obtener_lote_detalle,
            commands::generar_pdf_lote,
            commands::generar_pdf_resumen_efectivo,
            commands::imprimir_lote_escpos,
            commands::reportar_atasco_lote,
            commands::abrir_pdf_generado,
            commands::leer_pdf_generado_bytes,
            commands::exportar_nomina_xlsx,
            commands::obtener_tablero_analitica,
            commands::estado_sesion_actual,
            commands::iniciar_sesion_local,
            commands::cerrar_sesion_local,
            commands::listar_usuarios_locales,
            commands::crear_usuario_local,
            commands::cambiar_estado_usuario,
            commands::exportar_respaldo_cifrado,
            commands::verificar_respaldo_cifrado,
            commands::listar_dispersion_tarjeta_periodo,
            commands::guardar_dispersion_tarjeta,
            commands::generar_plantilla_contadora_xlsx,
            commands::previsualizar_plantilla_contadora,
            commands::confirmar_plantilla_contadora,
            commands::obtener_tablero_distribucion,
            commands::registrar_cobertura_sucursal,
            commands::cerrar_cobertura_sucursal,
            commands::mover_empleado_permanente,
            commands::obtener_expediente_empleado,
            commands::crear_acontecimiento_manual,
            commands::adjuntar_documento_acontecimiento,
            commands::leer_documento_acontecimiento,
            commands::eliminar_acontecimiento_manual,
            commands::obtener_agenda_rango,
            commands::guardar_evento_agenda,
            commands::actualizar_estado_o_fecha_agenda,
            commands::eliminar_evento_agenda,
            commands::ejecutar_movimiento_desde_agenda,
            commands::obtener_planificacion_vacaciones,
            commands::programar_vacaciones,
            commands::actualizar_estado_vacaciones,
            commands::reprogramar_vacaciones,
            commands::sincronizar_vacaciones_a_periodo,
            commands::listar_solicitudes_empleo,
            commands::obtener_solicitud_detalle,
            commands::guardar_solicitud_empleo,
            commands::cambiar_estatus_solicitud,
            commands::adjuntar_archivo_solicitud,
            commands::leer_archivo_solicitud,
            commands::eliminar_archivo_solicitud,
            commands::previsualizar_google_forms_archivo,
            commands::confirmar_importacion_google_forms,
            commands::vincular_empleado_a_solicitud,
            updater::obtener_config_actualizador,
            updater::guardar_config_actualizador,
            updater::verificar_actualizacion_github,
            updater::instalar_actualizacion_github
        ])
        .run(tauri::generate_context!())
        .expect("Error al ejecutar la aplicación Tauri v2");
}
