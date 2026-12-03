use tauri::State;

use crate::db::DbManager;
use crate::domain::empleados::{
    actualizar_empleado as domain_actualizar_empleado, crear_empleado as domain_crear_empleado,
    dar_baja_empleado as domain_dar_baja_empleado, listar_empleados as domain_listar_empleados,
    obtener_empleado_detalle as domain_obtener_empleado_detalle, ActualizarEmpleadoInput,
    BajaResultado, CrearEmpleadoInput, DarBajaEmpleadoInput, EmpleadoDetalle, EmpleadoResumen,
};
use crate::domain::recurrentes::{
    crear_recurrente as domain_crear_recurrente,
    desactivar_recurrente as domain_desactivar_recurrente, ConceptoRecurrente,
    CrearRecurrenteInput,
};
use crate::domain::salarios::{
    cambiar_salario as domain_cambiar_salario, CambiarSalarioInput, SalarioHistorial,
};
use crate::domain::sucursales::{
    actualizar_sucursal as domain_actualizar_sucursal, crear_sucursal as domain_crear_sucursal,
    listar_sucursales as domain_listar_sucursales, ActualizarSucursalInput, CrearSucursalInput,
    Sucursal,
};
use crate::error::AppResult;

#[tauri::command]
pub fn listar_sucursales(db: State<'_, DbManager>) -> AppResult<Vec<Sucursal>> {
    db.with_conn(|conn| domain_listar_sucursales(conn))
}

#[tauri::command]
pub fn crear_sucursal(db: State<'_, DbManager>, input: CrearSucursalInput) -> AppResult<Sucursal> {
    db.with_conn(|conn| domain_crear_sucursal(conn, input))
}

#[tauri::command]
pub fn actualizar_sucursal(
    db: State<'_, DbManager>,
    input: ActualizarSucursalInput,
) -> AppResult<Sucursal> {
    db.with_conn(|conn| domain_actualizar_sucursal(conn, input))
}

#[tauri::command]
pub fn listar_empleados(
    db: State<'_, DbManager>,
    sucursal_id: Option<i64>,
    solo_activos: Option<bool>,
) -> AppResult<Vec<EmpleadoResumen>> {
    db.with_conn(|conn| domain_listar_empleados(conn, sucursal_id, solo_activos))
}

#[tauri::command]
pub fn obtener_empleado_detalle(
    db: State<'_, DbManager>,
    empleado_id: i64,
) -> AppResult<EmpleadoDetalle> {
    db.with_conn(|conn| domain_obtener_empleado_detalle(conn, empleado_id))
}

#[tauri::command]
pub fn crear_empleado(
    db: State<'_, DbManager>,
    input: CrearEmpleadoInput,
) -> AppResult<EmpleadoDetalle> {
    db.with_conn(|conn| domain_crear_empleado(conn, input))
}

#[tauri::command]
pub fn actualizar_empleado(
    db: State<'_, DbManager>,
    input: ActualizarEmpleadoInput,
) -> AppResult<EmpleadoDetalle> {
    db.with_conn(|conn| domain_actualizar_empleado(conn, input))
}

#[tauri::command]
pub fn dar_baja_empleado(
    db: State<'_, DbManager>,
    input: DarBajaEmpleadoInput,
) -> AppResult<BajaResultado> {
    db.with_conn(|conn| domain_dar_baja_empleado(conn, input))
}

#[tauri::command]
pub fn cambiar_salario(
    db: State<'_, DbManager>,
    input: CambiarSalarioInput,
) -> AppResult<SalarioHistorial> {
    db.with_conn(|conn| domain_cambiar_salario(conn, input))
}

#[tauri::command]
pub fn crear_recurrente(
    db: State<'_, DbManager>,
    input: CrearRecurrenteInput,
) -> AppResult<ConceptoRecurrente> {
    db.with_conn(|conn| domain_crear_recurrente(conn, input))
}

#[tauri::command]
pub fn desactivar_recurrente(
    db: State<'_, DbManager>,
    id: i64,
    fecha_fin: String,
    motivo: String,
) -> AppResult<ConceptoRecurrente> {
    db.with_conn(|conn| domain_desactivar_recurrente(conn, id, &fecha_fin, &motivo))
}
