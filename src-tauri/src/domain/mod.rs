pub mod audit;
pub mod empleados;
pub mod recurrentes;
pub mod salarios;
pub mod sucursales;

use chrono::NaiveDate;

use crate::error::{AppError, AppResult};

/// Valida y parsea una fecha estricta `YYYY-MM-DD`.
pub fn parse_fecha_iso(raw: &str, campo: &str) -> AppResult<NaiveDate> {
    let trimmed = raw.trim();
    NaiveDate::parse_from_str(trimmed, "%Y-%m-%d").map_err(|_| {
        AppError::Validacion(format!(
            "El campo '{campo}' debe tener formato válido YYYY-MM-DD (recibido: '{trimmed}')"
        ))
    })
}

#[cfg(test)]
mod tests {
    use rusqlite::params;
    use tempfile::TempDir;

    use crate::db::DbManager;
    use crate::domain::empleados::{
        actualizar_empleado, crear_empleado, dar_baja_empleado, obtener_empleado_detalle,
        ActualizarEmpleadoInput, CrearEmpleadoInput, DarBajaEmpleadoInput,
    };
    use crate::domain::recurrentes::{crear_recurrente, CrearRecurrenteInput};
    use crate::domain::salarios::{
        calcular_sueldo_diario_centavos, cambiar_salario, listar_historial_salarios,
        salario_vigente_en_fecha, CambiarSalarioInput,
    };
    use crate::domain::sucursales::{
        actualizar_sucursal, crear_sucursal, listar_sucursales, ActualizarSucursalInput,
        CrearSucursalInput,
    };

    #[test]
    fn sucursales_crud_y_proteccion_empleados_activos() {
        let tmp = TempDir::new().unwrap();
        let (db, _) = DbManager::initialize_at(tmp.path()).unwrap();

        db.with_conn(|conn| {
            let suc = crear_sucursal(
                conn,
                CrearSucursalInput {
                    codigo: "suc-01".into(),
                    nombre: "Matriz Centro".into(),
                    direccion: "Av. Reforma 100".into(),
                },
            )?;
            assert_eq!(suc.codigo, "SUC-01");
            assert!(suc.activa);

            let emp = crear_empleado(
                conn,
                CrearEmpleadoInput {
                    numero_empleado: "e-100".into(),
                    nombre_completo: "Carlos Pérez".into(),
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc.id,
                    puesto: "Vendedor".into(),
                    fecha_ingreso: "2026-01-10".into(),
                    esquema_pago: "EFECTIVO".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    banco: "".into(),
                    clabe_o_cuenta: "".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 450_000,
                    sueldo_diario_centavos: None,
                    dias_periodo_referencia: Some(15),
                },
            )?;
            assert_eq!(emp.empleado.sueldo_diario_vigente_centavos, Some(30_000));

            // No debe permitir desactivar sucursal con empleados activos.
            let res_desactivar = actualizar_sucursal(
                conn,
                ActualizarSucursalInput {
                    id: suc.id,
                    codigo: suc.codigo.clone(),
                    nombre: suc.nombre.clone(),
                    direccion: suc.direccion.clone(),
                    activa: false,
                },
            );
            assert!(res_desactivar.is_err());

            let lista = listar_sucursales(conn)?;
            assert_eq!(lista.len(), 1);
            assert_eq!(lista[0].empleados_activos, 1);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn validacion_esquemas_pago_y_sueldo_diario_exacto() {
        assert_eq!(calcular_sueldo_diario_centavos(500_000, 15).unwrap(), 33_333);
        assert_eq!(calcular_sueldo_diario_centavos(450_000, 15).unwrap(), 30_000);

        let tmp = TempDir::new().unwrap();
        let (db, _) = DbManager::initialize_at(tmp.path()).unwrap();

        db.with_conn(|conn| {
            let suc = crear_sucursal(
                conn,
                CrearSucursalInput {
                    codigo: "S01".into(),
                    nombre: "Norte".into(),
                    direccion: "".into(),
                },
            )?;

            // MIXTO sin monto fijo de tarjeta > 0 debe fallar.
            let err_mixto = crear_empleado(
                conn,
                CrearEmpleadoInput {
                    numero_empleado: "001".into(),
                    nombre_completo: "Ana Ruiz".into(),
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc.id,
                    puesto: "Auxiliar".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "MIXTO".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    banco: "".into(),
                    clabe_o_cuenta: "".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 450_000,
                    sueldo_diario_centavos: Some(30_000),
                    dias_periodo_referencia: None,
                },
            );
            assert!(err_mixto.is_err());

            // TARJETA con monto fijo > 0 debe fallar.
            let err_tarjeta = crear_empleado(
                conn,
                CrearEmpleadoInput {
                    numero_empleado: "002".into(),
                    nombre_completo: "Luis Gómez".into(),
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc.id,
                    puesto: "Auxiliar".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "TARJETA".into(),
                    monto_tarjeta_fijo_centavos: 100_000,
                    banco: "BBVA".into(),
                    clabe_o_cuenta: "012345".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 450_000,
                    sueldo_diario_centavos: Some(30_000),
                    dias_periodo_referencia: None,
                },
            );
            assert!(err_tarjeta.is_err());

            // Alta válida en MIXTO y cambio posterior a TARJETA.
            let det = crear_empleado(
                conn,
                CrearEmpleadoInput {
                    numero_empleado: "003".into(),
                    nombre_completo: "Sofía Vega".into(),
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc.id,
                    puesto: "Cajera".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "MIXTO".into(),
                    monto_tarjeta_fijo_centavos: 200_000,
                    banco: "Santander".into(),
                    clabe_o_cuenta: "998877".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 450_000,
                    sueldo_diario_centavos: None,
                    dias_periodo_referencia: Some(15),
                },
            )?;
            assert_eq!(det.empleado.esquema_pago, "MIXTO");
            assert_eq!(det.empleado.monto_tarjeta_fijo_centavos, 200_000);

            let actualizado = actualizar_empleado(
                conn,
                ActualizarEmpleadoInput {
                    id: det.empleado.id,
                    numero_empleado: det.empleado.numero_empleado,
                    nombre_completo: det.empleado.nombre_completo,
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc.id,
                    puesto: "Encargada".into(),
                    esquema_pago: "TARJETA".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    banco: "Santander".into(),
                    clabe_o_cuenta: "998877".into(),
                    notas: "Promoción".into(),
                },
            )?;
            assert_eq!(actualizado.empleado.esquema_pago, "TARJETA");
            assert_eq!(actualizado.empleado.monto_tarjeta_fijo_centavos, 0);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn historial_salarial_no_altera_periodos_pasados_cerrados() {
        let tmp = TempDir::new().unwrap();
        let (db, _) = DbManager::initialize_at(tmp.path()).unwrap();

        db.with_conn(|conn| {
            let suc = crear_sucursal(
                conn,
                CrearSucursalInput {
                    codigo: "S01".into(),
                    nombre: "Matriz".into(),
                    direccion: "".into(),
                },
            )?;
            let det = crear_empleado(
                conn,
                CrearEmpleadoInput {
                    numero_empleado: "EMP-10".into(),
                    nombre_completo: "Elena Torres".into(),
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc.id,
                    puesto: "Contadora".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "TARJETA".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    banco: "BBVA".into(),
                    clabe_o_cuenta: "123".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 600_000,
                    sueldo_diario_centavos: Some(40_000),
                    dias_periodo_referencia: None,
                },
            )?;
            let emp_id = det.empleado.id;
            let sal_1_id = det.historial_salarios[0].id;

            // Simular un periodo CERRADO del 1 al 15 de enero con recibo congelado.
            conn.execute(
                "INSERT INTO periodos (
                    codigo, nombre, tipo_periodo, fecha_inicio, fecha_fin, fecha_pago,
                    dias_periodo, estado, cerrado_at, cerrado_por
                 ) VALUES ('2026-Q01', '1Q Ene', 'QUINCENAL', '2026-01-01', '2026-01-15', '2026-01-15', 15, 'CERRADO', '2026-01-15T18:00:00Z', 'ADMIN')",
                [],
            )?;
            let per_id = conn.last_insert_rowid();
            conn.execute(
                "INSERT INTO recibos (
                    periodo_id, empleado_id, sucursal_id, salario_historial_id,
                    sueldo_base_usado_centavos, sueldo_diario_usado_centavos, esquema_pago_usado,
                    total_percepciones_centavos, total_deducciones_centavos, neto_centavos,
                    pago_tarjeta_centavos, pago_efectivo_centavos, congelado
                 ) VALUES (?1, ?2, ?3, ?4, 600000, 40000, 'TARJETA', 600000, 0, 600000, 600000, 0, 1)",
                params![per_id, emp_id, suc.id, sal_1_id],
            )?;

            // Intentar retroactivo dentro del periodo cerrado debe fallar.
            let retroactivo = cambiar_salario(
                conn,
                CambiarSalarioInput {
                    empleado_id: emp_id,
                    sueldo_base_centavos: 750_000,
                    sueldo_diario_centavos: Some(50_000),
                    dias_periodo_referencia: None,
                    fecha_inicio: "2026-01-10".into(),
                    motivo_cambio: "Retroactivo inválido".into(),
                },
            );
            assert!(retroactivo.is_err());

            // Cambio salarial válido a partir del 16 de enero.
            let nuevo_sal = cambiar_salario(
                conn,
                CambiarSalarioInput {
                    empleado_id: emp_id,
                    sueldo_base_centavos: 750_000,
                    sueldo_diario_centavos: None,
                    dias_periodo_referencia: Some(15),
                    fecha_inicio: "2026-01-16".into(),
                    motivo_cambio: "Ajuste anual".into(),
                },
            )?;
            assert_eq!(nuevo_sal.sueldo_base_centavos, 750_000);
            assert_eq!(nuevo_sal.sueldo_diario_centavos, 50_000);

            let historial = listar_historial_salarios(conn, emp_id)?;
            assert_eq!(historial.len(), 2);
            assert_eq!(historial[1].fecha_fin.as_deref(), Some("2026-01-15"));
            assert_eq!(historial[0].fecha_fin, None);

            // Consultar salario en fecha pasada devuelve el anterior exacto.
            let en_ene10 = salario_vigente_en_fecha(conn, emp_id, "2026-01-10")?.unwrap();
            assert_eq!(en_ene10.sueldo_base_centavos, 600_000);

            let en_ene20 = salario_vigente_en_fecha(conn, emp_id, "2026-01-20")?.unwrap();
            assert_eq!(en_ene20.sueldo_base_centavos, 750_000);

            // El recibo del periodo CERRADO conserva intactos sus centavos originales.
            let neto_cerrado: i64 = conn.query_row(
                "SELECT neto_centavos FROM recibos WHERE periodo_id = ?1 AND empleado_id = ?2",
                params![per_id, emp_id],
                |row| row.get(0),
            )?;
            assert_eq!(neto_cerrado, 600_000);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn flujo_de_baja_propaga_cierre_salario_recurrentes_y_prestamos() {
        let tmp = TempDir::new().unwrap();
        let (db, _) = DbManager::initialize_at(tmp.path()).unwrap();

        db.with_conn(|conn| {
            let suc = crear_sucursal(
                conn,
                CrearSucursalInput {
                    codigo: "S01".into(),
                    nombre: "Matriz".into(),
                    direccion: "".into(),
                },
            )?;
            let det = crear_empleado(
                conn,
                CrearEmpleadoInput {
                    numero_empleado: "EMP-99".into(),
                    nombre_completo: "Mario Díaz".into(),
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc.id,
                    puesto: "Chofer".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "EFECTIVO".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    banco: "".into(),
                    clabe_o_cuenta: "".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 450_000,
                    sueldo_diario_centavos: Some(30_000),
                    dias_periodo_referencia: None,
                },
            )?;
            let emp_id = det.empleado.id;

            // Crear 2 conceptos recurrentes activos (programación futura).
            crear_recurrente(
                conn,
                CrearRecurrenteInput {
                    empleado_id: emp_id,
                    naturaleza: "PERCEPCION".into(),
                    concepto: "Bono puntualidad".into(),
                    monto_centavos: 50_000,
                    fecha_inicio: "2026-01-01".into(),
                    fecha_fin: None,
                },
            )?;
            crear_recurrente(
                conn,
                CrearRecurrenteInput {
                    empleado_id: emp_id,
                    naturaleza: "DEDUCCION".into(),
                    concepto: "Fondo ahorro".into(),
                    monto_centavos: 25_000,
                    fecha_inicio: "2026-03-01".into(),
                    fecha_fin: None,
                },
            )?;

            // Insertar 2 préstamos: uno ACTIVO ($3,000) y uno PAUSADO ($1,250.50).
            conn.execute(
                "INSERT INTO prestamos (
                    empleado_id, folio, tipo, monto_total_centavos,
                    abono_periodico_centavos, saldo_pendiente_centavos,
                    fecha_otorgamiento, estado
                 ) VALUES (?1, 'PR-01', 'PRESTAMO', 500000, 50000, 300000, '2026-01-05', 'ACTIVO')",
                params![emp_id],
            )?;
            conn.execute(
                "INSERT INTO prestamos (
                    empleado_id, folio, tipo, monto_total_centavos,
                    abono_periodico_centavos, saldo_pendiente_centavos,
                    fecha_otorgamiento, estado
                 ) VALUES (?1, 'PR-02', 'VALE', 150000, 25000, 125050, '2026-01-20', 'PAUSADO')",
                params![emp_id],
            )?;

            let res = dar_baja_empleado(
                conn,
                DarBajaEmpleadoInput {
                    empleado_id: emp_id,
                    fecha_baja: "2026-02-15".into(),
                    motivo_baja: "Renuncia voluntaria".into(),
                },
            )?;

            assert_eq!(res.salarios_cerrados, 1);
            assert_eq!(res.recurrentes_cerrados, 2);
            assert_eq!(res.prestamos_congelados, 2);
            assert_eq!(res.saldo_prestamos_congelado_centavos, 425_050);

            let detalle = obtener_empleado_detalle(conn, emp_id)?;
            assert_eq!(detalle.empleado.estado, "BAJA");
            assert_eq!(detalle.empleado.fecha_baja.as_deref(), Some("2026-02-15"));
            assert!(detalle.historial_salarios.iter().all(|s| s.fecha_fin.is_some()));
            assert!(detalle.conceptos_recurrentes.iter().all(|r| !r.activo));

            let congelados: i64 = conn.query_row(
                "SELECT COUNT(*) FROM prestamos WHERE empleado_id = ?1 AND estado = 'CONGELADO_BAJA'",
                params![emp_id],
                |row| row.get(0),
            )?;
            assert_eq!(congelados, 2);

            // Verificar que no se puede editar ni volver a dar de baja.
            assert!(dar_baja_empleado(
                conn,
                DarBajaEmpleadoInput {
                    empleado_id: emp_id,
                    fecha_baja: "2026-02-20".into(),
                    motivo_baja: "Duplicada".into(),
                },
            )
            .is_err());

            // Verificar registro en audit_log.
            let logs_baja: i64 = conn.query_row(
                "SELECT COUNT(*) FROM audit_log WHERE tabla = 'empleados' AND registro_id = ?1 AND accion = 'BAJA_EMPLEADO'",
                params![emp_id],
                |row| row.get(0),
            )?;
            assert_eq!(logs_baja, 1);
            Ok(())
        })
        .unwrap();
    }
}
