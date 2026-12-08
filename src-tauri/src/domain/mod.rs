pub mod agenda;
pub mod analitica;
pub mod audit;
pub mod conciliacion;
pub mod empleados;
pub mod escpos;
pub mod expediente;
pub mod impresion;
pub mod incidencias;
pub mod nomina;
pub mod pdf_recibos;
pub mod periodos;
pub mod personal_tablero;
pub mod plantilla_contadora;
pub mod prestamos;
pub mod recurrentes;
pub mod reportes;
pub mod salarios;
pub mod seguridad;
pub mod solicitudes;
pub mod sucursales;
pub mod vacaciones;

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
                    patron: "CESAR".into(),
                    puesto: "Vendedor".into(),
                    fecha_ingreso: "2026-01-10".into(),
                    esquema_pago: "EFECTIVO".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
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
                    patron: "CESAR".into(),
                    puesto: "Auxiliar".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "MIXTO".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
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
                    patron: "CESAR".into(),
                    puesto: "Auxiliar".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "TARJETA".into(),
                    monto_tarjeta_fijo_centavos: 100_000,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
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
                    patron: "CESAR".into(),
                    puesto: "Cajera".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "MIXTO".into(),
                    monto_tarjeta_fijo_centavos: 200_000,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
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
                    patron: "CESAR".into(),
                    puesto: "Encargada".into(),
                    esquema_pago: "TARJETA".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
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
                    patron: "CESAR".into(),
                    puesto: "Contadora".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "TARJETA".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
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
                    patron: "CESAR".into(),
                    puesto: "Chofer".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "EFECTIVO".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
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

    #[test]
    fn incidencias_pegado_excel_y_proteccion_periodo_cerrado() {
        use crate::domain::incidencias::{
            confirmar_pegado_incidencias, crear_incidencia, eliminar_incidencia,
            listar_incidencias_periodo, previsualizar_pegado_incidencias, CrearIncidenciaInput,
        };
        use crate::domain::periodos::{crear_periodo, CrearPeriodoInput};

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
            let emp1 = crear_empleado(
                conn,
                CrearEmpleadoInput {
                    numero_empleado: "E-01".into(),
                    nombre_completo: "Laura Méndez".into(),
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc.id,
                    patron: "CESAR".into(),
                    puesto: "Operadora".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "EFECTIVO".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
                    banco: "".into(),
                    clabe_o_cuenta: "".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 450_000,
                    sueldo_diario_centavos: Some(30_000),
                    dias_periodo_referencia: None,
                },
            )?;
            let emp2 = crear_empleado(
                conn,
                CrearEmpleadoInput {
                    numero_empleado: "E-02".into(),
                    nombre_completo: "Pedro Salas".into(),
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc.id,
                    patron: "CESAR".into(),
                    puesto: "Almacén".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "TARJETA".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
                    banco: "BBVA".into(),
                    clabe_o_cuenta: "123".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 450_000,
                    sueldo_diario_centavos: Some(30_000),
                    dias_periodo_referencia: None,
                },
            )?;

            let per = crear_periodo(
                conn,
                CrearPeriodoInput {
                    codigo: "2026-Q03".into(),
                    nombre: "1ra Quincena Feb".into(),
                    tipo_periodo: "QUINCENAL".into(),
                    fecha_inicio: "2026-02-01".into(),
                    fecha_fin: "2026-02-15".into(),
                    fecha_pago: "2026-02-15".into(),
                    dias_periodo: 15,
                },
            )?;

            // Incidencia manual y eliminación con motivo.
            let inc = crear_incidencia(
                conn,
                CrearIncidenciaInput {
                    empleado_id: emp1.empleado.id,
                    periodo_id: per.id,
                    tipo: "RETARDO".into(),
                    recibo_destino: None,
                    fecha: "2026-02-03".into(),
                    cantidad_centesimas: 100,
                    monto_centavos: 0,
                    descripcion: "Llegada tarde".into(),
                },
            )?;
            eliminar_incidencia(conn, inc.id, "Capturada por error")?;

            // Tabla TSV con fila inválida no debe permitir confirmar.
            let tsv_con_error = "NUMERO\tTIPO\tFECHA\tCANTIDAD\tMONTO\tDESCRIPCION\n\
                                 E-01\tHE\t04/02/2026\t2.5\t0\tInventario\n\
                                 E-999\tFALTA\t2026-02-05\t1\t0\tNo existe";
            let prev_err = previsualizar_pegado_incidencias(conn, per.id, tsv_con_error)?;
            assert_eq!(prev_err.total_validas, 1);
            assert_eq!(prev_err.total_errores, 1);
            assert!(confirmar_pegado_incidencias(conn, per.id, tsv_con_error).is_err());

            // Tabla TSV válida: horas extra decimales + falta + bono con formato moneda.
            let tsv_ok = "NUMERO\tTIPO\tFECHA\tCANTIDAD\tMONTO\tDESCRIPCION\n\
                          E-01\tHE\t04/02/2026\t1.5\t0\tCierre inventario\n\
                          E-02\tF\t2026-02-06\t1\t0\tFalta injustificada\n\
                          E-02\tBONO\t\t\t$1,250.50\tBono productividad";
            let prev_ok = previsualizar_pegado_incidencias(conn, per.id, tsv_ok)?;
            assert_eq!(prev_ok.total_validas, 3);
            assert_eq!(prev_ok.total_errores, 0);
            assert_eq!(prev_ok.filas[0].cantidad_centesimas, 150);
            assert_eq!(prev_ok.filas[0].fecha, "2026-02-04");
            assert_eq!(prev_ok.filas[2].fecha, "2026-02-01");
            assert_eq!(prev_ok.filas[2].monto_centavos, 125_050);

            let importadas = confirmar_pegado_incidencias(conn, per.id, tsv_ok)?;
            assert_eq!(importadas, 3);

            let lista = listar_incidencias_periodo(conn, per.id, None, None)?;
            assert_eq!(lista.len(), 3);
            assert!(lista.iter().all(|i| i.origen == "EXCEL_PEGADO"));

            // Cerrar periodo bloquea nuevas incidencias y eliminaciones.
            conn.execute(
                "UPDATE periodos SET estado = 'CERRADO', cerrado_at = '2026-02-15T18:00:00Z' WHERE id = ?1",
                params![per.id],
            )?;
            assert!(crear_incidencia(
                conn,
                CrearIncidenciaInput {
                    empleado_id: emp2.empleado.id,
                    periodo_id: per.id,
                    tipo: "FALTA".into(),
                    recibo_destino: None,
                    fecha: "2026-02-10".into(),
                    cantidad_centesimas: 100,
                    monto_centavos: 0,
                    descripcion: "Tardía".into(),
                },
            )
            .is_err());
            assert!(eliminar_incidencia(conn, lista[0].id, "Intento en cerrado").is_err());
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn prestamos_abono_automatico_pausa_y_estado_de_cuenta() {
        use crate::domain::prestamos::{
            calcular_abono_automatico_centavos, crear_prestamo, obtener_estado_cuenta_prestamo,
            pausar_prestamo, reanudar_prestamo, registrar_abono_directo, CrearPrestamoInput,
            RegistrarAbonoInput,
        };

        // Cálculo determinista en centavos exactos.
        assert_eq!(calcular_abono_automatico_centavos("ACTIVO", 50_000, 120_000), 50_000);
        assert_eq!(calcular_abono_automatico_centavos("ACTIVO", 50_000, 32_500), 32_500);
        assert_eq!(calcular_abono_automatico_centavos("PAUSADO", 50_000, 120_000), 0);
        assert_eq!(calcular_abono_automatico_centavos("CONGELADO_BAJA", 50_000, 120_000), 0);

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
                    numero_empleado: "EMP-55".into(),
                    nombre_completo: "Jorge Castro".into(),
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc.id,
                    patron: "CESAR".into(),
                    puesto: "Técnico".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "MIXTO".into(),
                    monto_tarjeta_fijo_centavos: 150_000,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
                    banco: "Banorte".into(),
                    clabe_o_cuenta: "555".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 450_000,
                    sueldo_diario_centavos: Some(30_000),
                    dias_periodo_referencia: None,
                },
            )?;

            let prestamo = crear_prestamo(
                conn,
                CrearPrestamoInput {
                    empleado_id: det.empleado.id,
                    folio: None,
                    tipo: "PRESTAMO".into(),
                    monto_total_centavos: 100_000, // $1,000.00
                    abono_periodico_centavos: 40_000, // $400.00
                    fecha_otorgamiento: "2026-02-01".into(),
                    notas: "Emergencia médica".into(),
                },
            )?;
            assert!(prestamo.folio.starts_with("PR-20260201-"));
            assert_eq!(prestamo.saldo_pendiente_centavos, 100_000);

            // Pausar y reanudar con motivo obligatorio.
            assert!(pausar_prestamo(conn, prestamo.id, "   ").is_err());
            let pausado = pausar_prestamo(conn, prestamo.id, "Incapacidad temporal")?;
            assert_eq!(pausado.estado, "PAUSADO");
            assert_eq!(
                calcular_abono_automatico_centavos(
                    &pausado.estado,
                    pausado.abono_periodico_centavos,
                    pausado.saldo_pendiente_centavos
                ),
                0
            );

            let reanudado = reanudar_prestamo(conn, prestamo.id, "Regreso a labores")?;
            assert_eq!(reanudado.estado, "ACTIVO");

            // Sobre-abono rechazado.
            assert!(registrar_abono_directo(
                conn,
                RegistrarAbonoInput {
                    prestamo_id: prestamo.id,
                    monto_centavos: 100_001,
                    origen: "PAGO_DIRECTO".into(),
                    fecha_abono: "2026-02-10".into(),
                    notas: "Exceso".into(),
                },
            )
            .is_err());

            // Abono parcial $600.00 -> saldo $400.00.
            let edo1 = registrar_abono_directo(
                conn,
                RegistrarAbonoInput {
                    prestamo_id: prestamo.id,
                    monto_centavos: 60_000,
                    origen: "PAGO_DIRECTO".into(),
                    fecha_abono: "2026-02-10".into(),
                    notas: "Abono en caja".into(),
                },
            )?;
            assert_eq!(edo1.prestamo.saldo_pendiente_centavos, 40_000);
            assert_eq!(edo1.prestamo.total_abonado_centavos, 60_000);
            assert_eq!(edo1.prestamo.estado, "ACTIVO");
            assert_eq!(edo1.abonos.len(), 1);

            // Abono final $400.00 -> LIQUIDADO automático.
            let edo2 = registrar_abono_directo(
                conn,
                RegistrarAbonoInput {
                    prestamo_id: prestamo.id,
                    monto_centavos: 40_000,
                    origen: "PAGO_DIRECTO".into(),
                    fecha_abono: "2026-02-15".into(),
                    notas: "Liquidación".into(),
                },
            )?;
            assert_eq!(edo2.prestamo.saldo_pendiente_centavos, 0);
            assert_eq!(edo2.prestamo.estado, "LIQUIDADO");
            assert_eq!(edo2.abonos.len(), 2);

            // Ya liquidado no admite más abonos.
            assert!(registrar_abono_directo(
                conn,
                RegistrarAbonoInput {
                    prestamo_id: prestamo.id,
                    monto_centavos: 100,
                    origen: "PAGO_DIRECTO".into(),
                    fecha_abono: "2026-02-16".into(),
                    notas: "Extra".into(),
                },
            )
            .is_err());

            let edo_final = obtener_estado_cuenta_prestamo(conn, prestamo.id)?;
            assert_eq!(edo_final.abonos[0].saldo_nuevo_centavos, 0);
            assert_eq!(edo_final.abonos[1].saldo_nuevo_centavos, 40_000);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn motor_prenomina_calcula_efectivo_tarjeta_mixto_faltas_prestamos_y_cierra() {
        use crate::domain::incidencias::{crear_incidencia, CrearIncidenciaInput};
        use crate::domain::nomina::{
            calcular_prenomina_periodo, cerrar_periodo, obtener_recibo_con_partidas,
            separar_esquema_pago,
        };
        use crate::domain::periodos::{crear_periodo, CrearPeriodoInput};
        use crate::domain::prestamos::{
            crear_prestamo, obtener_estado_cuenta_prestamo, CrearPrestamoInput,
        };

        // Pruebas directas de separación por esquema.
        assert_eq!(separar_esquema_pago(380_000, "EFECTIVO", 0).unwrap(), (0, 380_000));
        assert_eq!(separar_esquema_pago(380_000, "TARJETA", 0).unwrap(), (380_000, 0));
        assert_eq!(separar_esquema_pago(380_000, "MIXTO", 200_000).unwrap(), (200_000, 180_000));
        assert_eq!(separar_esquema_pago(150_000, "MIXTO", 200_000).unwrap(), (150_000, 0));
        assert_eq!(separar_esquema_pago(-5_000, "MIXTO", 200_000).unwrap(), (0, 0));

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

            // Empleado 1: MIXTO ($2,000 tarjeta), sueldo $4,500 ($300/día), 1 falta, 1 préstamo ($400/periodo).
            let emp1 = crear_empleado(
                conn,
                CrearEmpleadoInput {
                    numero_empleado: "EMP-01".into(),
                    nombre_completo: "Ana Mixta".into(),
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc.id,
                    patron: "CESAR".into(),
                    puesto: "Cajera".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "MIXTO".into(),
                    monto_tarjeta_fijo_centavos: 200_000,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
                    banco: "BBVA".into(),
                    clabe_o_cuenta: "111".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 450_000,
                    sueldo_diario_centavos: Some(30_000),
                    dias_periodo_referencia: None,
                },
            )?;

            // Empleado 2: EFECTIVO, sueldo $4,500 ($300/día), 2 horas extra ($150) + bono $500.
            let emp2 = crear_empleado(
                conn,
                CrearEmpleadoInput {
                    numero_empleado: "EMP-02".into(),
                    nombre_completo: "Beto Efectivo".into(),
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc.id,
                    patron: "CESAR".into(),
                    puesto: "Almacén".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "EFECTIVO".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
                    banco: "".into(),
                    clabe_o_cuenta: "".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 450_000,
                    sueldo_diario_centavos: Some(30_000),
                    dias_periodo_referencia: None,
                },
            )?;

            let per = crear_periodo(
                conn,
                CrearPeriodoInput {
                    codigo: "2026-Q05".into(),
                    nombre: "1ra Quincena Mar".into(),
                    tipo_periodo: "QUINCENAL".into(),
                    fecha_inicio: "2026-03-01".into(),
                    fecha_fin: "2026-03-15".into(),
                    fecha_pago: "2026-03-15".into(),
                    dias_periodo: 15,
                },
            )?;

            let pr = crear_prestamo(
                conn,
                CrearPrestamoInput {
                    empleado_id: emp1.empleado.id,
                    folio: Some("PR-100".into()),
                    tipo: "PRESTAMO".into(),
                    monto_total_centavos: 100_000,
                    abono_periodico_centavos: 40_000,
                    fecha_otorgamiento: "2026-02-20".into(),
                    notas: "".into(),
                },
            )?;

            crear_incidencia(
                conn,
                CrearIncidenciaInput {
                    empleado_id: emp1.empleado.id,
                    periodo_id: per.id,
                    tipo: "FALTA".into(),
                    recibo_destino: None,
                    fecha: "2026-03-04".into(),
                    cantidad_centesimas: 100,
                    monto_centavos: 0,
                    descripcion: "Falta".into(),
                },
            )?;
            crear_incidencia(
                conn,
                CrearIncidenciaInput {
                    empleado_id: emp2.empleado.id,
                    periodo_id: per.id,
                    tipo: "HORA_EXTRA".into(),
                    recibo_destino: None,
                    fecha: "2026-03-05".into(),
                    cantidad_centesimas: 200, // 2.00 horas dobles -> (30_000 * 200) / 400 = 15_000 ($150)
                    monto_centavos: 0,
                    descripcion: "Inventario".into(),
                },
            )?;
            crear_incidencia(
                conn,
                CrearIncidenciaInput {
                    empleado_id: emp2.empleado.id,
                    periodo_id: per.id,
                    tipo: "BONO".into(),
                    recibo_destino: None,
                    fecha: "2026-03-06".into(),
                    cantidad_centesimas: 0,
                    monto_centavos: 50_000,
                    descripcion: "Meta".into(),
                },
            )?;

            // Primer cálculo y recálculo en BORRADOR no deben descontar aún el saldo del préstamo.
            let _ = calcular_prenomina_periodo(conn, per.id)?;
            let res_borrador = calcular_prenomina_periodo(conn, per.id)?;
            assert_eq!(res_borrador.total_recibos, 2);

            let r1 = res_borrador
                .recibos
                .iter()
                .find(|r| r.empleado_id == emp1.empleado.id)
                .unwrap();
            assert_eq!(r1.total_percepciones_centavos, 450_000);
            assert_eq!(r1.total_deducciones_centavos, 70_000); // 30_000 falta + 40_000 préstamo
            assert_eq!(r1.neto_centavos, 380_000);
            assert_eq!(r1.pago_tarjeta_centavos, 200_000);
            assert_eq!(r1.pago_efectivo_centavos, 180_000);

            let r2 = res_borrador
                .recibos
                .iter()
                .find(|r| r.empleado_id == emp2.empleado.id)
                .unwrap();
            assert_eq!(r2.total_percepciones_centavos, 515_000);
            assert_eq!(r2.total_deducciones_centavos, 0);
            assert_eq!(r2.neto_centavos, 515_000);
            assert_eq!(r2.pago_tarjeta_centavos, 0);
            assert_eq!(r2.pago_efectivo_centavos, 515_000);

            // En BORRADOR el saldo pendiente sigue intacto en 100_000.
            let edo_antes = obtener_estado_cuenta_prestamo(conn, pr.id)?;
            assert_eq!(edo_antes.prestamo.saldo_pendiente_centavos, 100_000);

            // Cerrar periodo aplica el abono definitivo y congela los recibos.
            let res_cerrado = cerrar_periodo(conn, per.id, "Cierre quincena")?;
            assert_eq!(res_cerrado.estado_periodo, "CERRADO");
            assert!(res_cerrado.recibos.iter().all(|r| r.congelado));

            let edo_despues = obtener_estado_cuenta_prestamo(conn, pr.id)?;
            assert_eq!(edo_despues.prestamo.saldo_pendiente_centavos, 60_000);
            assert_eq!(edo_despues.abonos.len(), 1);
            assert_eq!(edo_despues.abonos[0].origen, "NOMINA_AUTOMATICO");

            let r1_det = obtener_recibo_con_partidas(conn, r1.id)?;
            assert!(r1_det
                .partidas
                .iter()
                .any(|p| p.categoria == "PRESTAMO_ABONO" && p.prestamo_abono_id.is_some()));

            // Periodo cerrado no puede recalcularse ni volver a cerrarse.
            assert!(calcular_prenomina_periodo(conn, per.id).is_err());
            assert!(cerrar_periodo(conn, per.id, "Doble cierre").is_err());
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn alertas_matematicas_y_auditor_excel_contadora() {
        use crate::domain::conciliacion::{auditar_excel_bytes, auditar_excel_texto};
        use crate::domain::incidencias::{crear_incidencia, CrearIncidenciaInput};
        use crate::domain::nomina::{calcular_prenomina_periodo, cerrar_periodo, resolver_alerta};
        use crate::domain::periodos::{crear_periodo, CrearPeriodoInput};
        use crate::domain::prestamos::{crear_prestamo, CrearPrestamoInput};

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
            let emp1 = crear_empleado(
                conn,
                CrearEmpleadoInput {
                    numero_empleado: "E-10".into(),
                    nombre_completo: "Rosa Díaz".into(),
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc.id,
                    patron: "CESAR".into(),
                    puesto: "Ventas".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "TARJETA".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
                    banco: "BBVA".into(),
                    clabe_o_cuenta: "123".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 300_000,
                    sueldo_diario_centavos: Some(20_000),
                    dias_periodo_referencia: None,
                },
            )?;
            let emp2 = crear_empleado(
                conn,
                CrearEmpleadoInput {
                    numero_empleado: "E-20".into(),
                    nombre_completo: "Hugo Luna".into(),
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc.id,
                    patron: "CESAR".into(),
                    puesto: "Soporte".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "EFECTIVO".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
                    banco: "".into(),
                    clabe_o_cuenta: "".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 300_000,
                    sueldo_diario_centavos: Some(20_000),
                    dias_periodo_referencia: None,
                },
            )?;

            // Periodo 1 cerrado para probar alerta de variación > 20%.
            let per1 = crear_periodo(
                conn,
                CrearPeriodoInput {
                    codigo: "2026-Q01".into(),
                    nombre: "1Q Ene".into(),
                    tipo_periodo: "QUINCENAL".into(),
                    fecha_inicio: "2026-01-01".into(),
                    fecha_fin: "2026-01-15".into(),
                    fecha_pago: "2026-01-15".into(),
                    dias_periodo: 15,
                },
            )?;
            let _ = calcular_prenomina_periodo(conn, per1.id)?;
            let _ = cerrar_periodo(conn, per1.id, "Cierre base")?;

            // Periodo 2: emp1 tiene 15 faltas + descuento (CERO_ASISTENCIAS + DESCUENTO_EXCEDE_SALARIO + NETO_NEGATIVO + VARIACION_MAYOR_20)
            // emp2 tiene préstamo de $500 pero contadora lo omite y además aparece doble en Excel.
            let per2 = crear_periodo(
                conn,
                CrearPeriodoInput {
                    codigo: "2026-Q02".into(),
                    nombre: "2Q Ene".into(),
                    tipo_periodo: "QUINCENAL".into(),
                    fecha_inicio: "2026-01-16".into(),
                    fecha_fin: "2026-01-31".into(),
                    fecha_pago: "2026-01-31".into(),
                    dias_periodo: 15,
                },
            )?;

            crear_prestamo(
                conn,
                CrearPrestamoInput {
                    empleado_id: emp2.empleado.id,
                    folio: Some("PR-200".into()),
                    tipo: "PRESTAMO".into(),
                    monto_total_centavos: 150_000,
                    abono_periodico_centavos: 50_000,
                    fecha_otorgamiento: "2026-01-16".into(),
                    notas: "".into(),
                },
            )?;

            crear_incidencia(
                conn,
                CrearIncidenciaInput {
                    empleado_id: emp1.empleado.id,
                    periodo_id: per2.id,
                    tipo: "FALTA".into(),
                    recibo_destino: None,
                    fecha: "2026-01-20".into(),
                    cantidad_centesimas: 1500, // 15 días
                    monto_centavos: 0,
                    descripcion: "Ausencia total".into(),
                },
            )?;
            crear_incidencia(
                conn,
                CrearIncidenciaInput {
                    empleado_id: emp1.empleado.id,
                    periodo_id: per2.id,
                    tipo: "DESCUENTO".into(),
                    recibo_destino: None,
                    fecha: "2026-01-21".into(),
                    cantidad_centesimas: 0,
                    monto_centavos: 20_000,
                    descripcion: "Daño equipo".into(),
                },
            )?;

            let res2 = calcular_prenomina_periodo(conn, per2.id)?;
            assert!(res2.alertas.iter().any(|a| a.codigo == "CERO_ASISTENCIAS"));
            assert!(res2.alertas.iter().any(|a| a.codigo == "DESCUENTO_EXCEDE_SALARIO"));
            assert!(res2.alertas.iter().any(|a| a.codigo == "NETO_NEGATIVO"));
            assert!(res2.alertas.iter().any(|a| a.codigo == "VARIACION_MAYOR_20"));
            assert!(res2.alertas_criticas_pendientes > 0);

            // Cierre bloqueado mientras haya alertas críticas pendientes.
            assert!(cerrar_periodo(conn, per2.id, "Intentar cierre").is_err());

            // Resolver alertas críticas permite verificar el flujo.
            for al in res2.alertas.iter().filter(|a| a.severidad == "CRITICA") {
                resolver_alerta(conn, al.id, "Validado por RH")?;
            }

            // Auditor de Excel de Contadora (Ctrl+V) detecta pago doble, cambio de sueldo y omisión de préstamo.
            // Sistema para E-20: sueldo 300_000, préstamo 50_000, neto 250_000.
            // Excel contadora:
            //   - E-20 aparece 2 veces (PAGO_DOBLE)
            //   - Sueldo $3,500 (CAMBIO_SUELDO_NO_AUTORIZADO)
            //   - Préstamo $0 (OMISION_PRESTAMO)
            //   - Neto $3,500 (DIFERENCIA_NETO)
            //   - E-999 (EMPLEADO_NO_ENCONTRADO)
            //   - E-10 omitido del Excel (FALTANTE_EN_EXCEL)
            let excel_contadora = "NUMERO\tNOMBRE\tSUELDO\tPRESTAMO\tNETO\n\
                                   E-20\tHugo Luna\t3500.00\t0\t3500.00\n\
                                   E-20\tHugo Luna\t3500.00\t0\t3500.00\n\
                                   E-999\tFantasma\t2000.00\t0\t2000.00";

            let conc = auditar_excel_texto(conn, per2.id, "contadora_q02.tsv", excel_contadora)?;
            let tipos: Vec<&str> = conc
                .hallazgos
                .iter()
                .map(|h| h.tipo_hallazgo.as_str())
                .collect();

            assert!(tipos.contains(&"PAGO_DOBLE"));
            assert!(tipos.contains(&"CAMBIO_SUELDO_NO_AUTORIZADO"));
            assert!(tipos.contains(&"OMISION_PRESTAMO"));
            assert!(tipos.contains(&"DIFERENCIA_NETO"));
            assert!(tipos.contains(&"EMPLEADO_NO_ENCONTRADO"));
            assert!(tipos.contains(&"FALTANTE_EN_EXCEL"));

            // Archivo binario corrupto debe devolver error de validación limpio.
            assert!(auditar_excel_bytes(conn, per2.id, "malo.xlsx", b"no-es-xlsx").is_err());
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn ajustes_auditados_billetes_pdf_media_carta_escpos_y_recuperacion_atasco() {
        use std::path::Path;

        use crate::domain::escpos::generar_ticket_escpos;
        use crate::domain::impresion::{
            agregar_ajuste_auditado_recibo, crear_lote_impresion, desglosar_efectivo_centavos,
            eliminar_ajuste_auditado_recibo, generar_pdf_lote_en_disco,
            generar_pdf_resumen_efectivo_en_disco, marcar_recibo_revisado,
            obtener_resumen_efectivo_sucursales, reportar_atasco_y_preparar_reanudacion,
            AgregarAjusteReciboInput, ReciboParaImprimir,
        };
        use crate::domain::nomina::{calcular_prenomina_periodo, cerrar_periodo};
        use crate::domain::periodos::{crear_periodo, obtener_periodo, CrearPeriodoInput};

        // 1. Desglose de billetes y monedas exacto al centavo.
        let d = desglosar_efectivo_centavos(178_550); // $1,785.50
        let suma: i64 = d.iter().map(|x| x.subtotal_centavos).sum();
        assert_eq!(suma, 178_550);
        assert_eq!(d.iter().find(|x| x.valor_centavos == 100_000).unwrap().cantidad, 1);
        assert_eq!(d.iter().find(|x| x.valor_centavos == 50_000).unwrap().cantidad, 1);
        assert_eq!(d.iter().find(|x| x.valor_centavos == 20_000).unwrap().cantidad, 1);
        assert_eq!(d.iter().find(|x| x.valor_centavos == 5_000).unwrap().cantidad, 1);
        assert_eq!(d.iter().find(|x| x.valor_centavos == 2_000).unwrap().cantidad, 1);
        assert_eq!(d.iter().find(|x| x.valor_centavos == 1_000).unwrap().cantidad, 1);
        assert_eq!(d.iter().find(|x| x.valor_centavos == 500).unwrap().cantidad, 1);
        assert_eq!(d.iter().find(|x| x.valor_centavos == 50).unwrap().cantidad, 1);

        let tmp = TempDir::new().unwrap();
        let (db, _) = DbManager::initialize_at(tmp.path()).unwrap();

        db.with_conn(|conn| {
            let suc1 = crear_sucursal(
                conn,
                CrearSucursalInput {
                    codigo: "S01".into(),
                    nombre: "Centro".into(),
                    direccion: "".into(),
                },
            )?;
            let suc2 = crear_sucursal(
                conn,
                CrearSucursalInput {
                    codigo: "S02".into(),
                    nombre: "Sur".into(),
                    direccion: "".into(),
                },
            )?;

            let e1 = crear_empleado(
                conn,
                CrearEmpleadoInput {
                    numero_empleado: "E-01".into(),
                    nombre_completo: "María Pérez".into(),
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc1.id,
                    patron: "CESAR".into(),
                    puesto: "Cajera".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "MIXTO".into(),
                    monto_tarjeta_fijo_centavos: 200_000,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
                    banco: "BBVA".into(),
                    clabe_o_cuenta: "111".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 350_000,
                    sueldo_diario_centavos: Some(23_333),
                    dias_periodo_referencia: None,
                },
            )?;
            let e2 = crear_empleado(
                conn,
                CrearEmpleadoInput {
                    numero_empleado: "E-02".into(),
                    nombre_completo: "José García".into(),
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc1.id,
                    patron: "CESAR".into(),
                    puesto: "Chofer".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "EFECTIVO".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
                    banco: "".into(),
                    clabe_o_cuenta: "".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 250_000,
                    sueldo_diario_centavos: Some(16_667),
                    dias_periodo_referencia: None,
                },
            )?;
            let e3 = crear_empleado(
                conn,
                CrearEmpleadoInput {
                    numero_empleado: "E-03".into(),
                    nombre_completo: "Luisa Mora".into(),
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc2.id,
                    patron: "CESAR".into(),
                    puesto: "Vendedora".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "EFECTIVO".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
                    banco: "".into(),
                    clabe_o_cuenta: "".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 185_000,
                    sueldo_diario_centavos: Some(12_333),
                    dias_periodo_referencia: None,
                },
            )?;

            let per = crear_periodo(
                conn,
                CrearPeriodoInput {
                    codigo: "2026-Q07".into(),
                    nombre: "1ra Quincena Abr".into(),
                    tipo_periodo: "QUINCENAL".into(),
                    fecha_inicio: "2026-04-01".into(),
                    fecha_fin: "2026-04-15".into(),
                    fecha_pago: "2026-04-15".into(),
                    dias_periodo: 15,
                },
            )?;

            let res = calcular_prenomina_periodo(conn, per.id)?;
            assert_eq!(res.total_recibos, 3);
            let r1_id = res
                .recibos
                .iter()
                .find(|r| r.empleado_id == e1.empleado.id)
                .unwrap()
                .id;
            let _ = (&e2, &e3);

            // 2. Ajuste auditado con motivo obligatorio (Candado 4).
            assert!(agregar_ajuste_auditado_recibo(
                conn,
                AgregarAjusteReciboInput {
                    recibo_id: r1_id,
                    naturaleza: "PERCEPCION".into(),
                    concepto: "Compensación".into(),
                    monto_centavos: 50_000,
                    motivo: "   ".into(),
                },
            )
            .is_err());

            let det_aj = agregar_ajuste_auditado_recibo(
                conn,
                AgregarAjusteReciboInput {
                    recibo_id: r1_id,
                    naturaleza: "PERCEPCION".into(),
                    concepto: "Compensación guardia".into(),
                    monto_centavos: 50_000,
                    motivo: "Cubrió turno dominical".into(),
                },
            )?;
            assert_eq!(det_aj.recibo.neto_centavos, 400_000);
            assert_eq!(det_aj.recibo.pago_tarjeta_centavos, 200_000);
            assert_eq!(det_aj.recibo.pago_efectivo_centavos, 200_000);

            let partida_manual = det_aj.partidas.iter().find(|p| p.es_ajuste_manual).unwrap();
            let det_rev = marcar_recibo_revisado(conn, r1_id, true)?;
            assert_eq!(det_rev.recibo.estado_calculo, "REVISADO");

            // Eliminar ajuste manual y volver a comprobar neto.
            let det_sin_aj = eliminar_ajuste_auditado_recibo(
                conn,
                partida_manual.id,
                "Se pagará aparte",
            )?;
            assert_eq!(det_sin_aj.recibo.neto_centavos, 350_000);
            assert_eq!(det_sin_aj.recibo.pago_efectivo_centavos, 150_000);

            // 3. Resumen de efectivo por sucursal sumando piezas por cada sobre.
            // Sucursal Centro: e1 ($1,500 efectivo) + e2 ($2,500 efectivo) = $4,000, 2 sobres.
            // Sucursal Sur: e3 ($1,850 efectivo) = $1,850, 1 sobre.
            let res_efe = obtener_resumen_efectivo_sucursales(conn, per.id)?;
            assert_eq!(res_efe.total_sobres, 3);
            assert_eq!(res_efe.total_efectivo_centavos, 585_000);
            assert_eq!(res_efe.total_tarjeta_centavos, 200_000);
            let suma_global_piezas: i64 = res_efe
                .desglose_global
                .iter()
                .map(|x| x.subtotal_centavos)
                .sum();
            assert_eq!(suma_global_piezas, 585_000);

            // 4. Ticket ESC/POS 80 mm (Epson TM-T200).
            let periodo_obj = obtener_periodo(conn, per.id)?;
            let escpos = generar_ticket_escpos(
                &ReciboParaImprimir {
                    recibo: det_sin_aj.recibo.clone(),
                    puesto: "Cajera".into(),
                    partidas: det_sin_aj.partidas.clone(),
                },
                &periodo_obj,
            );
            assert!(escpos.starts_with(&[0x1B, 0x40, 0x1B, 0x74, 0x10]));
            assert!(escpos.ends_with(&[0x1D, 0x56, 0x42, 0x03]));

            // 5. Lote PDF media carta (3 recibos = 2 hojas Carta) y recuperación ante atasco.
            let pdf_dir = tmp.path().join("pdfs");
            let lote = crear_lote_impresion(conn, per.id, "MEDIA_CARTA_PDF", None, None)?;
            assert_eq!(lote.lote.total_recibos, 3);

            let pdf_info = generar_pdf_lote_en_disco(conn, lote.lote.id, 1, &pdf_dir)?;
            assert_eq!(pdf_info.total_recibos, 3);
            assert_eq!(pdf_info.total_paginas, 2);
            let pdf_bytes = std::fs::read(Path::new(&pdf_info.ruta_archivo))?;
            assert!(pdf_bytes.starts_with(b"%PDF-1.4"));
            assert!(pdf_bytes.ends_with(b"%%EOF\n"));

            // Simular atasco en recibo #2 -> reanudar desde #2 genera 2 recibos (1 hoja).
            let lote_int = reportar_atasco_y_preparar_reanudacion(conn, lote.lote.id, 2)?;
            assert_eq!(lote_int.lote.estado, "INTERRUMPIDO");
            assert_eq!(lote_int.lote.ultimo_indice_impreso, 1);
            assert_eq!(lote_int.items[0].estado, "IMPRESO");
            assert_eq!(lote_int.items[1].estado, "PENDIENTE");
            assert_eq!(lote_int.items[2].estado, "PENDIENTE");

            let pdf_recup = generar_pdf_lote_en_disco(conn, lote.lote.id, 2, &pdf_dir)?;
            assert_eq!(pdf_recup.total_recibos, 2);
            assert_eq!(pdf_recup.total_paginas, 1);

            let pdf_efe = generar_pdf_resumen_efectivo_en_disco(conn, per.id, &pdf_dir)?;
            assert!(Path::new(&pdf_efe.ruta_archivo).exists());

            // 6. Al cerrar el periodo, nuevos ajustes manuales quedan bloqueados.
            let _ = cerrar_periodo(conn, per.id, "Cierre oficial")?;
            assert!(agregar_ajuste_auditado_recibo(
                conn,
                AgregarAjusteReciboInput {
                    recibo_id: r1_id,
                    naturaleza: "PERCEPCION".into(),
                    concepto: "Tardío".into(),
                    monto_centavos: 1_000,
                    motivo: "Intento post cierre".into(),
                },
            )
            .is_err());
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn reportes_xlsx_con_formulas_analitica_y_seguridad_cifrada() {
        use std::path::Path;

        use calamine::{open_workbook_auto, Reader};

        use crate::domain::analitica::obtener_tablero_analitica;
        use crate::domain::incidencias::{crear_incidencia, CrearIncidenciaInput};
        use crate::domain::nomina::{calcular_prenomina_periodo, cerrar_periodo};
        use crate::domain::periodos::{crear_periodo, CrearPeriodoInput};
        use crate::domain::prestamos::{crear_prestamo, CrearPrestamoInput};
        use crate::domain::reportes::exportar_nomina_xlsx_periodo;
        use crate::domain::seguridad::{
            cambiar_estado_usuario, crear_usuario_local, enmascarar_dato_sensible,
            exigir_rol, exportar_respaldo_cifrado, hash_password, iniciar_sesion_local,
            verificar_respaldo_cifrado, verify_password, CrearUsuarioInput, SessionState,
        };

        // 1. Hashing de contraseñas y enmascaramiento.
        let hash = hash_password("ClaveSegura123").unwrap();
        assert!(verify_password("ClaveSegura123", &hash));
        assert!(!verify_password("OtraClave", &hash));
        assert_eq!(enmascarar_dato_sensible("ABCD123456HDF"), "*********6HDF");

        let tmp = TempDir::new().unwrap();
        let (db, _) = DbManager::initialize_at(tmp.path()).unwrap();

        db.with_conn(|conn| {
            let suc1 = crear_sucursal(
                conn,
                CrearSucursalInput {
                    codigo: "S01".into(),
                    nombre: "Norte".into(),
                    direccion: "".into(),
                },
            )?;
            let suc2 = crear_sucursal(
                conn,
                CrearSucursalInput {
                    codigo: "S02".into(),
                    nombre: "Sur".into(),
                    direccion: "".into(),
                },
            )?;

            let e1 = crear_empleado(
                conn,
                CrearEmpleadoInput {
                    numero_empleado: "E-01".into(),
                    nombre_completo: "Ana Norte".into(),
                    curp: Some("CURP123456".into()),
                    rfc: None,
                    nss: None,
                    sucursal_id: suc1.id,
                    patron: "CESAR".into(),
                    puesto: "Cajera".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "EFECTIVO".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
                    banco: "".into(),
                    clabe_o_cuenta: "".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 450_000,
                    sueldo_diario_centavos: Some(30_000),
                    dias_periodo_referencia: None,
                },
            )?;
            let e2 = crear_empleado(
                conn,
                CrearEmpleadoInput {
                    numero_empleado: "E-02".into(),
                    nombre_completo: "Luis Sur".into(),
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc2.id,
                    patron: "CESAR".into(),
                    puesto: "Chofer".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "TARJETA".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
                    banco: "BBVA".into(),
                    clabe_o_cuenta: "123".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 300_000,
                    sueldo_diario_centavos: Some(20_000),
                    dias_periodo_referencia: None,
                },
            )?;

            let per = crear_periodo(
                conn,
                CrearPeriodoInput {
                    codigo: "2026-Q09".into(),
                    nombre: "1ra Quincena May".into(),
                    tipo_periodo: "QUINCENAL".into(),
                    fecha_inicio: "2026-05-01".into(),
                    fecha_fin: "2026-05-15".into(),
                    fecha_pago: "2026-05-15".into(),
                    dias_periodo: 15,
                },
            )?;

            crear_incidencia(
                conn,
                CrearIncidenciaInput {
                    empleado_id: e1.empleado.id,
                    periodo_id: per.id,
                    tipo: "FALTA".into(),
                    recibo_destino: None,
                    fecha: "2026-05-05".into(),
                    cantidad_centesimas: 100,
                    monto_centavos: 0,
                    descripcion: "Falta".into(),
                },
            )?;
            crear_prestamo(
                conn,
                CrearPrestamoInput {
                    empleado_id: e2.empleado.id,
                    folio: Some("PR-500".into()),
                    tipo: "PRESTAMO".into(),
                    monto_total_centavos: 100_000,
                    abono_periodico_centavos: 25_000,
                    fecha_otorgamiento: "2026-05-01".into(),
                    notas: "".into(),
                },
            )?;

            let _ = calcular_prenomina_periodo(conn, per.id)?;
            let _ = cerrar_periodo(conn, per.id, "Cierre Mayo")?;

            // 2. Exportación Excel con fórmulas y lectura verificada con calamine.
            let exp_dir = tmp.path().join("exports");
            let info_xlsx = exportar_nomina_xlsx_periodo(conn, per.id, &exp_dir)?;
            assert_eq!(info_xlsx.total_recibos, 2);
            assert!(Path::new(&info_xlsx.ruta_archivo).exists());

            let wb = open_workbook_auto(&info_xlsx.ruta_archivo).unwrap();
            let hojas = wb.sheet_names();
            assert_eq!(
                hojas,
                &["Nomina_Detalle", "Resumen_Sucursales", "Bitacora_Audit"]
            );

            // 3. Analítica local exacta en enteros.
            let tab = obtener_tablero_analitica(conn, Some(per.id))?;
            assert_eq!(tab.costo_por_sucursal.len(), 2);
            assert_eq!(tab.ausentismo_por_sucursal.len(), 1);
            assert_eq!(tab.ausentismo_por_sucursal[0].faltas_centesimas, 100);
            assert_eq!(tab.rotacion.activos_actuales, 2);
            assert_eq!(tab.cartera_prestamos.total_otorgado_centavos, 100_000);
            assert_eq!(tab.cartera_prestamos.total_recuperado_centavos, 25_000);
            assert_eq!(tab.cartera_prestamos.saldo_activo_centavos, 75_000);
            assert_eq!(tab.evolucion_periodos.len(), 1);

            // 4. Control de acceso local con roles y respaldo cifrado AES-256-GCM.
            let session = SessionState::default();
            // Primer usuario no puede ser CONSULTA.
            assert!(crear_usuario_local(
                conn,
                &session,
                CrearUsuarioInput {
                    username: "consulta1".into(),
                    nombre_completo: "Invitado".into(),
                    rol: "CONSULTA".into(),
                    password: "Password123".into(),
                },
            )
            .is_err());

            let admin = crear_usuario_local(
                conn,
                &session,
                CrearUsuarioInput {
                    username: "admin".into(),
                    nombre_completo: "Administrador".into(),
                    rol: "ADMIN".into(),
                    password: "AdminPass123".into(),
                },
            )?;
            assert_eq!(admin.rol, "ADMIN");

            // Sin login, exigir_rol rechaza.
            assert!(exigir_rol(conn, &session, &["ADMIN"]).is_err());

            let ses = iniciar_sesion_local(conn, &session, "admin", "AdminPass123")?;
            assert!(ses.autenticado);
            assert!(exigir_rol(conn, &session, &["ADMIN"]).is_ok());

            // Admin crea usuario CONSULTA y no se puede desactivar el último admin.
            let cons = crear_usuario_local(
                conn,
                &session,
                CrearUsuarioInput {
                    username: "auditor".into(),
                    nombre_completo: "Auditor Consulta".into(),
                    rol: "CONSULTA".into(),
                    password: "AuditPass123".into(),
                },
            )?;
            assert!(cambiar_estado_usuario(conn, &session, admin.id, false).is_err());

            // Iniciar sesión como CONSULTA bloquea permisos ADMIN/NOMINA.
            let _ = iniciar_sesion_local(conn, &session, &cons.username, "AuditPass123")?;
            assert!(exigir_rol(conn, &session, &["ADMIN", "NOMINA"]).is_err());
            assert!(exigir_rol(conn, &session, &["CONSULTA", "ADMIN"]).is_ok());

            // Respaldo cifrado AES-256-GCM (.rhbak).
            let bak_dir = tmp.path().join("cifrados");
            let bak = exportar_respaldo_cifrado(conn, &bak_dir, "LlaveMaestra#2026")?;
            assert!(Path::new(&bak.ruta_archivo).exists());
            assert!(verificar_respaldo_cifrado(Path::new(&bak.ruta_archivo), "ClaveMala").is_err());
            let plain_len =
                verificar_respaldo_cifrado(Path::new(&bak.ruta_archivo), "LlaveMaestra#2026")?;
            assert!(plain_len > 4096);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn etapa_6_patrones_horas_tarjeta_variable_vale_extra_y_plantilla_contadora() {
        use crate::domain::empleados::listar_empleados_con_filtro;
        use crate::domain::nomina::{
            calcular_prenomina_periodo, cerrar_periodo, obtener_recibo_con_partidas, resolver_alerta,
        };
        use crate::domain::periodos::{crear_periodo, CrearPeriodoInput};
        use crate::domain::plantilla_contadora::{
            confirmar_plantilla_contadora, generar_plantilla_contadora_xlsx,
            guardar_dispersion_tarjeta, previsualizar_plantilla_contadora,
            GuardarDispersionTarjetaInput, PlantillaContadoraInput,
        };
        use calamine::{open_workbook_auto, Reader};
        use std::path::Path;
        use tempfile::TempDir;

        let tmp = TempDir::new().unwrap();
        let (db, _) = DbManager::initialize_at(tmp.path()).unwrap();

        db.with_conn(|conn| {
            let suc = crear_sucursal(
                conn,
                CrearSucursalInput {
                    codigo: "SUC-SOL".into(),
                    nombre: "Solares".into(),
                    direccion: "Av. Central".into(),
                },
            )?;

            // Patrón obligatorio (solo CESAR o ROCIO).
            assert!(crear_empleado(
                conn,
                CrearEmpleadoInput {
                    numero_empleado: "999".into(),
                    nombre_completo: "Sin Patrón".into(),
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc.id,
                    patron: "NINGUNO".into(),
                    puesto: "Cajero".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "EFECTIVO".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
                    banco: "".into(),
                    clabe_o_cuenta: "".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 220_000,
                    sueldo_diario_centavos: None,
                    dias_periodo_referencia: Some(7),
                },
            )
            .is_err());

            // Empleado 049 (CESAR, MIXTO_VARIABLE, sueldo fijo $2,200.00).
            let emp_fijo = crear_empleado(
                conn,
                CrearEmpleadoInput {
                    numero_empleado: "049".into(),
                    nombre_completo: "Romero Pedro".into(),
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc.id,
                    patron: "CESAR".into(),
                    puesto: "Almacén".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "MIXTO_VARIABLE".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
                    banco: "BBVA".into(),
                    clabe_o_cuenta: "012".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 220_000,
                    sueldo_diario_centavos: None,
                    dias_periodo_referencia: Some(7),
                },
            )?;

            // Empleado 056 (ROCIO, POR_HORA $50.00/hr, MIXTO_VARIABLE).
            let emp_hora = crear_empleado(
                conn,
                CrearEmpleadoInput {
                    numero_empleado: "056".into(),
                    nombre_completo: "Ramos Jacobo".into(),
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc.id,
                    patron: "ROCIO".into(),
                    puesto: "Piso".into(),
                    fecha_ingreso: "2026-01-01".into(),
                    esquema_pago: "MIXTO_VARIABLE".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    modalidad_sueldo: "POR_HORA".into(),
                    tarifa_hora_centavos: 5_000,
                    banco: "".into(),
                    clabe_o_cuenta: "".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 0,
                    sueldo_diario_centavos: None,
                    dias_periodo_referencia: Some(7),
                },
            )?;

            // Filtro por patrón.
            assert_eq!(
                listar_empleados_con_filtro(conn, None, Some(true), Some("CESAR"))?.len(),
                1
            );
            assert_eq!(
                listar_empleados_con_filtro(conn, None, Some(true), Some("ROCIO"))?.len(),
                1
            );

            let per = crear_periodo(
                conn,
                CrearPeriodoInput {
                    codigo: "SEM-42-2026".into(),
                    nombre: "Semana 42".into(),
                    tipo_periodo: "SEMANAL".into(),
                    fecha_inicio: "2026-10-12".into(),
                    fecha_fin: "2026-10-18".into(),
                    fecha_pago: "2026-10-19".into(),
                    dias_periodo: 7,
                },
            )?;

            // 1. Descargar Plantilla Oficial Excel y validar hojas CESAR / ROCIO / RESUMEN.
            let plantilla = generar_plantilla_contadora_xlsx(conn, per.id, tmp.path())?;
            assert_eq!(plantilla.total_cesar, 1);
            assert_eq!(plantilla.total_rocio, 1);
            assert!(Path::new(&plantilla.ruta_archivo).exists());
            let wb = open_workbook_auto(&plantilla.ruta_archivo).unwrap();
            assert_eq!(wb.sheet_names(), &["CESAR", "ROCIO", "RESUMEN"]);

            // 2. Importar tabla con duplicado ordinario (#056 dos veces) -> debe bloquearse en preview y confirm.
            let tabla_duplicada = "No. Emp\tHoras\tSueldo\tTarjeta\n056\t40\t2000\t1000\n056\t8\t400\t0";
            let prev_dup = previsualizar_plantilla_contadora(
                conn,
                &PlantillaContadoraInput {
                    periodo_id: per.id,
                    ruta_xlsx: None,
                    archivo_bytes: None,
                    nombre_archivo: None,
                    texto_tabla: Some(tabla_duplicada.into()),
                    hoja: None,
                },
            )?;
            assert_eq!(prev_dup.duplicados_detectados, 1);
            assert!(confirmar_plantilla_contadora(
                conn,
                PlantillaContadoraInput {
                    periodo_id: per.id,
                    ruta_xlsx: None,
                    archivo_bytes: None,
                    nombre_archivo: None,
                    texto_tabla: Some(tabla_duplicada.into()),
                    hoja: None,
                },
            )
            .is_err());

            // 3. Importar plantilla correcta con:
            // - #049: Tarjeta $1,600, P.Dom $80, INFONAVIT $420, Tickets $117, Faltantes $50
            //   y además Vale Horas Extra separado $650 menos Tickets $217.71 -> neto vale $432.29!
            // - #056: 48.50 hrs ($2,425.00 sistema vs $2,300.00 escrito por contadora -> alerta discrepancia),
            //   Tarjeta $2,500 (excede $2,425 -> se topa a $2,425 y emite alerta TARJETA_EXCEDE_SUELDO).
            let tabla_ok = concat!(
                "No. Emp\tHoras\tSueldo\tTarjeta\tP. Dom\tINFONAVIT\tTickets\tFaltantes\tHrs Extra Separadas\tTickets en Hrs Extra\n",
                "049\t0\t2200\t1600\t80\t420\t117\t50\t650\t217.71\n",
                "056\t48.5\t2300\t2500\t0\t0\t0\t0\t0\t0"
            );
            let prev_ok = previsualizar_plantilla_contadora(
                conn,
                &PlantillaContadoraInput {
                    periodo_id: per.id,
                    ruta_xlsx: None,
                    archivo_bytes: None,
                    nombre_archivo: None,
                    texto_tabla: Some(tabla_ok.into()),
                    hoja: None,
                },
            )?;
            assert_eq!(prev_ok.total_errores, 0);
            assert_eq!(prev_ok.discrepancias_horas_detectadas, 1);
            assert_eq!(prev_ok.filas[1].sueldo_calculado_sistema_centavos, 242_500);

            let res_imp = confirmar_plantilla_contadora(
                conn,
                PlantillaContadoraInput {
                    periodo_id: per.id,
                    ruta_xlsx: None,
                    archivo_bytes: None,
                    nombre_archivo: None,
                    texto_tabla: Some(tabla_ok.into()),
                    hoja: None,
                },
            )?;
            assert_eq!(res_imp.dispersiones_actualizadas, 2);
            assert_eq!(res_imp.vales_horas_extra_creados, 1);

            // Actualizar manualmente tarjeta de 056 a $1,000 para verificar edición puntual antes de calcular.
            guardar_dispersion_tarjeta(
                conn,
                GuardarDispersionTarjetaInput {
                    periodo_id: per.id,
                    empleado_id: emp_hora.empleado.id,
                    tarjeta_centavos: 100_000,
                    notas: "Ajuste tarjeta 056".into(),
                },
            )?;

            let nom = calcular_prenomina_periodo(conn, per.id)?;
            // 2 recibos ORDINARIO + 1 vale HORAS_EXTRA de 049 = 3 recibos.
            assert_eq!(nom.total_recibos, 3);

            let rec_049_ord = nom
                .recibos
                .iter()
                .find(|r| r.empleado_id == emp_fijo.empleado.id && r.tipo_recibo == "ORDINARIO")
                .unwrap();
            // Base 2200 + PDom 80 - INFONAVIT 420 - Tickets 117 - Faltantes 50 = 1693.00 -> Tarjeta 1600, Efectivo 93.00!
            assert_eq!(rec_049_ord.neto_centavos, 169_300);
            assert_eq!(rec_049_ord.pago_tarjeta_centavos, 160_000);
            assert_eq!(rec_049_ord.pago_efectivo_centavos, 9_300);
            assert_eq!(rec_049_ord.patron_usado, "CESAR");

            let rec_049_he = nom
                .recibos
                .iter()
                .find(|r| r.empleado_id == emp_fijo.empleado.id && r.tipo_recibo == "HORAS_EXTRA")
                .unwrap();
            assert_eq!(rec_049_he.neto_centavos, 43_229); // $650.00 - $217.71
            assert_eq!(rec_049_he.pago_tarjeta_centavos, 0);
            assert_eq!(rec_049_he.pago_efectivo_centavos, 43_229);

            let rec_056 = nom
                .recibos
                .iter()
                .find(|r| r.empleado_id == emp_hora.empleado.id && r.tipo_recibo == "ORDINARIO")
                .unwrap();
            assert_eq!(rec_056.sueldo_base_usado_centavos, 242_500);
            assert_eq!(rec_056.pago_tarjeta_centavos, 100_000);
            assert_eq!(rec_056.pago_efectivo_centavos, 142_500);
            assert_eq!(rec_056.patron_usado, "ROCIO");

            let det_056 = obtener_recibo_con_partidas(conn, rec_056.id)?;
            assert!(det_056
                .partidas
                .iter()
                .any(|p| p.categoria == "HORAS_TRABAJADAS" && p.monto_centavos == 242_500));

            for al in &nom.alertas {
                if al.severidad == "CRITICA" && !al.resuelta {
                    resolver_alerta(conn, al.id, "Validado en test Etapa 6")?;
                }
            }
            let cerrado = cerrar_periodo(conn, per.id, "Cierre Etapa 6")?;
            assert_eq!(cerrado.estado_periodo, "CERRADO");
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn etapa_7_tablero_coberturas_movimientos_expediente_y_rbac() {
        use crate::domain::empleados::{
            dar_baja_empleado_con_usuario, reingresar_empleado, ReingresarEmpleadoInput,
        };
        use crate::domain::expediente::{
            crear_acontecimiento_manual, leer_documento_acontecimiento,
            obtener_expediente_empleado, CrearAcontecimientoManualInput, DocumentoAdjuntoInput,
        };
        use crate::domain::incidencias::{crear_incidencia, CrearIncidenciaInput};
        use crate::domain::nomina::{calcular_prenomina_periodo, cerrar_periodo};
        use crate::domain::periodos::{crear_periodo, CrearPeriodoInput};
        use crate::domain::personal_tablero::{
            cerrar_cobertura_sucursal, mover_empleado_permanente, obtener_tablero_distribucion,
            registrar_cobertura_sucursal, MoverEmpleadoPermanenteInput, RegistrarCoberturaInput,
        };
        use crate::domain::salarios::listar_historial_salarios;
        use crate::domain::seguridad::{
            crear_usuario_local, exigir_rol, iniciar_sesion_local, CrearUsuarioInput, SessionState,
        };

        let tmp = TempDir::new().unwrap();
        let (db, _) = DbManager::initialize_at(tmp.path()).unwrap();
        let docs_dir = tmp.path().join("expediente_docs");

        db.with_conn(|conn| {
            let suc_centro = crear_sucursal(
                conn,
                CrearSucursalInput {
                    codigo: "CEN".into(),
                    nombre: "Centro".into(),
                    direccion: "Av. Hidalgo".into(),
                },
            )?;
            let suc_norte = crear_sucursal(
                conn,
                CrearSucursalInput {
                    codigo: "NOR".into(),
                    nombre: "Norte".into(),
                    direccion: "Blvd Norte".into(),
                },
            )?;

            // 1. Alta automática -> genera movimiento ALTA y evento en expediente.
            let juan = crear_empleado(
                conn,
                CrearEmpleadoInput {
                    numero_empleado: "E-701".into(),
                    nombre_completo: "Juan Pérez".into(),
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc_centro.id,
                    patron: "CESAR".into(),
                    puesto: "Cajero".into(),
                    fecha_ingreso: "2026-01-05".into(),
                    esquema_pago: "EFECTIVO".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
                    banco: "".into(),
                    clabe_o_cuenta: "".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 250_000,
                    sueldo_diario_centavos: None,
                    dias_periodo_referencia: Some(7),
                },
            )?;

            // 2. Cobertura temporal a Norte (2026-02-10 al 2026-02-12): NO modifica empleados.sucursal_id.
            let cob = registrar_cobertura_sucursal(
                conn,
                RegistrarCoberturaInput {
                    empleado_id: juan.empleado.id,
                    sucursal_destino_id: suc_norte.id,
                    fecha_inicio: "2026-02-10".into(),
                    fecha_fin: "2026-02-12".into(),
                    motivo: "Cubrir incapacidad temporal en Norte".into(),
                    observaciones: "Solo 3 días".into(),
                },
                "admin_rh (ADMIN)",
            )?;
            assert_eq!(cob.sucursal_origen_id, suc_centro.id);
            assert_eq!(cob.sucursal_destino_id, suc_norte.id);

            let juan_check = obtener_empleado_detalle(conn, juan.empleado.id)?;
            assert_eq!(juan_check.empleado.sucursal_id, suc_centro.id);

            // Tablero evaluado al 2026-02-11 debe mostrar a Juan físicamente en Norte con adscripción Centro.
            let tablero = obtener_tablero_distribucion(conn, Some("2026-02-11"))?;
            let col_norte = tablero
                .sucursales
                .iter()
                .find(|s| s.id == suc_norte.id)
                .unwrap();
            let card_juan = col_norte
                .tarjetas
                .iter()
                .find(|t| t.id == juan.empleado.id)
                .unwrap();
            assert!(card_juan.es_cobertura_externa);
            assert_eq!(card_juan.sucursal_adscripcion_id, suc_centro.id);
            assert_eq!(card_juan.sucursal_operativa_id, suc_norte.id);

            // No debe permitir movimiento permanente mientras haya cobertura activa sin cerrar.
            assert!(mover_empleado_permanente(
                conn,
                MoverEmpleadoPermanenteInput {
                    empleado_id: juan.empleado.id,
                    sucursal_destino_id: suc_norte.id,
                    puesto_nuevo: Some("Encargado".into()),
                    patron_nuevo: None,
                    fecha_movimiento: "2026-02-13".into(),
                    motivo: "Ascenso".into(),
                    observaciones: "".into(),
                },
                "admin_rh (ADMIN)",
            )
            .is_err());

            cerrar_cobertura_sucursal(
                conn,
                cob.id,
                "FINALIZADA",
                "Concluyó cobertura de 3 días",
                "admin_rh (ADMIN)",
            )?;

            // 3. Movimiento permanente a Norte + cambio de puesto conserva trayectoria previa.
            let mov_perm = mover_empleado_permanente(
                conn,
                MoverEmpleadoPermanenteInput {
                    empleado_id: juan.empleado.id,
                    sucursal_destino_id: suc_norte.id,
                    puesto_nuevo: Some("Encargado de Turno".into()),
                    patron_nuevo: None,
                    fecha_movimiento: "2026-02-13".into(),
                    motivo: "Promoción a Norte".into(),
                    observaciones: "Transferencia definitiva".into(),
                },
                "admin_rh (ADMIN)",
            )?;
            assert_eq!(mov_perm.sucursal_origen_id, Some(suc_centro.id));
            assert_eq!(mov_perm.sucursal_destino_id, Some(suc_norte.id));
            let juan_moved = obtener_empleado_detalle(conn, juan.empleado.id)?;
            assert_eq!(juan_moved.empleado.sucursal_id, suc_norte.id);
            assert_eq!(juan_moved.empleado.puesto, "Encargado de Turno");

            // 4. Cambio salarial -> aparece en expediente SIN duplicar salarios_historial.
            let _sal2 = cambiar_salario(
                conn,
                CambiarSalarioInput {
                    empleado_id: juan.empleado.id,
                    sueldo_base_centavos: 300_000,
                    sueldo_diario_centavos: None,
                    dias_periodo_referencia: Some(7),
                    fecha_inicio: "2026-02-15".into(),
                    motivo_cambio: "Aumento por promoción".into(),
                },
            )?;
            assert_eq!(listar_historial_salarios(conn, juan.empleado.id)?.len(), 2);

            // 5. Incidencias (Incapacidad sensible + Falta) y cierre de periodo inmutable.
            let per = crear_periodo(
                conn,
                CrearPeriodoInput {
                    codigo: "SEM-07-2026".into(),
                    nombre: "Semana 7".into(),
                    tipo_periodo: "SEMANAL".into(),
                    fecha_inicio: "2026-02-16".into(),
                    fecha_fin: "2026-02-22".into(),
                    fecha_pago: "2026-02-23".into(),
                    dias_periodo: 7,
                },
            )?;
            let _inc_med = crear_incidencia(
                conn,
                CrearIncidenciaInput {
                    empleado_id: juan.empleado.id,
                    periodo_id: per.id,
                    tipo: "INCAPACIDAD".into(),
                    recibo_destino: None,
                    fecha: "2026-02-17".into(),
                    cantidad_centesimas: 100,
                    monto_centavos: 0,
                    descripcion: "Esguince lumbar diagnóstico IMSS".into(),
                },
            )?;

            // El tablero general al 2026-02-17 NO debe filtrar el diagnóstico médico sensible.
            let tab_inc = obtener_tablero_distribucion(conn, Some("2026-02-17"))?;
            let col_n = tab_inc.sucursales.iter().find(|s| s.id == suc_norte.id).unwrap();
            let card_j = col_n.tarjetas.iter().find(|t| t.id == juan.empleado.id).unwrap();
            assert_eq!(card_j.situacion_operativa, "NO_DISPONIBLE");
            assert!(!card_j.motivo_situacion_corto.contains("Esguince"));

            let _ = calcular_prenomina_periodo(conn, per.id)?;
            let cerrado = cerrar_periodo(conn, per.id, "Cierre semanal normal")?;
            assert_eq!(cerrado.estado_periodo, "CERRADO");

            // 6. Acontecimiento manual con documento adjunto + control de privacidad RBAC.
            let ev_manual = crear_acontecimiento_manual(
                conn,
                Some(&docs_dir),
                CrearAcontecimientoManualInput {
                    empleado_id: juan.empleado.id,
                    fecha_acontecimiento: "2026-02-20".into(),
                    categoria: "SITUACION_ADMINISTRATIVA".into(),
                    subtipo: "CONFLICTO_CLIENTE".into(),
                    titulo: "Aclaración con cliente en caja 2".into(),
                    descripcion: "Detalle confidencial del incidente".into(),
                    motivo: "Reporte gerencial".into(),
                    observaciones: "Se realizó seguimiento".into(),
                    es_sensible: false, // debe marcarse sensible automáticamente por subtipo
                    documento: Some(DocumentoAdjuntoInput {
                        nombre_archivo: "acta_aclaracion.txt".into(),
                        bytes: b"Acta administrativa interna".to_vec(),
                        mime_type: Some("text/plain".into()),
                    }),
                },
                "supervisor (NOMINA)",
            )?;
            assert_eq!(ev_manual.origen, "MANUAL");
            assert!(ev_manual.es_sensible);
            assert_eq!(ev_manual.documentos.len(), 1);
            let doc_id = ev_manual.documentos[0].id;

            // Baja conserva historial y Reingreso conserva trayectoria previa sin tocar periodos cerrados.
            dar_baja_empleado_con_usuario(
                conn,
                DarBajaEmpleadoInput {
                    empleado_id: juan.empleado.id,
                    fecha_baja: "2026-02-25".into(),
                    motivo_baja: "Renuncia voluntaria".into(),
                },
                "admin_rh (ADMIN)",
            )?;
            let exp_baja = obtener_expediente_empleado(conn, juan.empleado.id, false, true)?;
            assert_eq!(exp_baja.estado, "BAJA");
            assert!(exp_baja.acontecimientos.len() >= 6);

            let reing = reingresar_empleado(
                conn,
                ReingresarEmpleadoInput {
                    empleado_id: juan.empleado.id,
                    fecha_reingreso: "2026-03-01".into(),
                    sucursal_id: suc_centro.id,
                    patron: "CESAR".into(),
                    puesto: "Cajero Senior".into(),
                    esquema_pago: "EFECTIVO".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
                    sueldo_base_centavos: 320_000,
                    dias_periodo_referencia: Some(7),
                    motivo: "Reincorporación acordada".into(),
                    observaciones: "Regresa a sucursal Centro".into(),
                },
                "admin_rh (ADMIN)",
            )?;
            assert_eq!(reing.empleado.estado, "ACTIVO");
            assert_eq!(reing.empleado.sucursal_id, suc_centro.id);
            assert_eq!(listar_historial_salarios(conn, juan.empleado.id)?.len(), 3);

            // RBAC: usuario CONSULTA NO puede modificar ni leer contenido/documentos sensibles.
            let session = SessionState::default();
            let _adm = crear_usuario_local(
                conn,
                &session,
                CrearUsuarioInput {
                    username: "adm".into(),
                    nombre_completo: "Admin".into(),
                    rol: "ADMIN".into(),
                    password: "Password123".into(),
                },
            )?;
            let _ = iniciar_sesion_local(conn, &session, "adm", "Password123")?;
            let _cons = crear_usuario_local(
                conn,
                &session,
                CrearUsuarioInput {
                    username: "cons".into(),
                    nombre_completo: "Consulta".into(),
                    rol: "CONSULTA".into(),
                    password: "Password123".into(),
                },
            )?;
            let _ = iniciar_sesion_local(conn, &session, "cons", "Password123")?;
            assert!(exigir_rol(conn, &session, &["ADMIN", "NOMINA"]).is_err());

            let exp_consulta = obtener_expediente_empleado(conn, juan.empleado.id, false, false)?;
            assert!(exp_consulta.total_sensibles_ocultos >= 2);
            assert!(exp_consulta
                .acontecimientos
                .iter()
                .any(|a| a.es_sensible && a.protegido_sensible && a.documentos.is_empty()));
            assert!(
                leer_documento_acontecimiento(conn, &docs_dir, doc_id, false, "cons (CONSULTA)")
                    .is_err()
            );

            // Admin sí puede descargar el documento y ver el expediente completo sin duplicados.
            let _ = iniciar_sesion_local(conn, &session, "adm", "Password123")?;
            let dl = leer_documento_acontecimiento(conn, &docs_dir, doc_id, true, "adm (ADMIN)")?;
            assert_eq!(dl.bytes, b"Acta administrativa interna");

            let exp_full = obtener_expediente_empleado(conn, juan.empleado.id, true, true)?;
            assert_eq!(exp_full.total_sensibles_ocultos, 0);
            let mut claves = std::collections::HashSet::new();
            for mov in &exp_full.movimientos {
                assert!(claves.insert(mov.id));
            }
            assert!(exp_full
                .movimientos
                .iter()
                .any(|m| m.tipo_movimiento == "REINGRESO"));
            assert!(exp_full
                .acontecimientos
                .iter()
                .any(|a| a.subtipo == "CAMBIO_SALARIAL"));
            assert!(exp_full
                .acontecimientos
                .iter()
                .any(|a| a.subtipo == "COBERTURA_TEMPORAL"));

            // El recibo histórico del periodo CERRADO sigue intacto y congelado.
            let rec_cerrado: (i64, i64) = conn.query_row(
                "SELECT sucursal_id, congelado FROM recibos WHERE periodo_id = ?1 AND empleado_id = ?2 AND tipo_recibo = 'ORDINARIO'",
                params![per.id, juan.empleado.id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )?;
            assert_eq!(rec_cerrado, (suc_norte.id, 1));
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn etapa_8_agenda_dinamica_y_planificacion_vacaciones() {
        use crate::domain::agenda::{
            actualizar_estado_o_fecha_agenda, ejecutar_movimiento_desde_agenda,
            guardar_evento_agenda, obtener_agenda_rango, GuardarEventoAgendaInput,
        };
        use crate::domain::periodos::{crear_periodo, CrearPeriodoInput};
        use crate::domain::personal_tablero::obtener_tablero_distribucion;
        use crate::domain::vacaciones::{
            actualizar_estado_vacaciones, dias_lft_por_antiguedad,
            obtener_planificacion_vacaciones, programar_vacaciones, reprogramar_vacaciones,
            sincronizar_vacaciones_a_periodo, ProgramarVacacionesInput,
            ReprogramarVacacionesInput,
        };

        assert_eq!(dias_lft_por_antiguedad(1), 12);
        assert_eq!(dias_lft_por_antiguedad(2), 14);
        assert_eq!(dias_lft_por_antiguedad(5), 20);
        assert_eq!(dias_lft_por_antiguedad(6), 22);
        assert_eq!(dias_lft_por_antiguedad(11), 24);

        let tmp = TempDir::new().unwrap();
        let (db, _) = DbManager::initialize_at(tmp.path()).unwrap();

        db.with_conn(|conn| {
            let suc_a = crear_sucursal(
                conn,
                CrearSucursalInput {
                    codigo: "SUC-A".into(),
                    nombre: "Sucursal Centro".into(),
                    direccion: "Av 1".into(),
                },
            )?;
            let suc_b = crear_sucursal(
                conn,
                CrearSucursalInput {
                    codigo: "SUC-B".into(),
                    nombre: "Sucursal Sur".into(),
                    direccion: "Av 2".into(),
                },
            )?;

            let emp1 = crear_empleado(
                conn,
                CrearEmpleadoInput {
                    numero_empleado: "E-801".into(),
                    nombre_completo: "Ana Mendoza".into(),
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc_a.id,
                    patron: "CESAR".into(),
                    puesto: "Cajera".into(),
                    fecha_ingreso: "2024-06-15".into(),
                    esquema_pago: "EFECTIVO".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
                    banco: "".into(),
                    clabe_o_cuenta: "".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 250_000,
                    sueldo_diario_centavos: None,
                    dias_periodo_referencia: Some(7),
                },
            )?;

            let emp2 = crear_empleado(
                conn,
                CrearEmpleadoInput {
                    numero_empleado: "E-802".into(),
                    nombre_completo: "Luis Ramírez".into(),
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc_a.id,
                    patron: "ROCIO".into(),
                    puesto: "Almacenista".into(),
                    fecha_ingreso: "2021-01-10".into(),
                    esquema_pago: "EFECTIVO".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
                    banco: "".into(),
                    clabe_o_cuenta: "".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 260_000,
                    sueldo_diario_centavos: None,
                    dias_periodo_referencia: Some(7),
                },
            )?;

            // 1. Planificar un movimiento temporal en Agenda y reprogramar por Drag & Drop
            let ev_mov = guardar_evento_agenda(
                conn,
                GuardarEventoAgendaInput {
                    id: None,
                    titulo: "Apoyo inventario Sucursal Sur".into(),
                    descripcion: "Cubrir cierre de mes".into(),
                    categoria: "MOVIMIENTO".into(),
                    prioridad: "ALTA".into(),
                    fecha_inicio: "2026-06-10".into(),
                    fecha_fin: Some("2026-06-12".into()),
                    hora_inicio: None,
                    hora_fin: None,
                    todo_el_dia: true,
                    estado: "PENDIENTE".into(),
                    empleado_id: Some(emp1.empleado.id),
                    sucursal_id: Some(suc_a.id),
                    sucursal_destino_id: Some(suc_b.id),
                    tipo_movimiento_plan: Some("COBERTURA_TEMPORAL".into()),
                    color: "amber".into(),
                    notas: "Confirmar viáticos".into(),
                },
                "admin",
            )?;

            // Reprogramar fecha de inicio conservando duración (2 días -> 14 al 16)
            let ev_reprog = actualizar_estado_o_fecha_agenda(
                conn,
                ev_mov.id,
                Some("2026-06-14".into()),
                None,
                Some("EN_PROGRESO".into()),
                "admin",
            )?;
            assert_eq!(ev_reprog.fecha_inicio, "2026-06-14");
            assert_eq!(ev_reprog.fecha_fin, "2026-06-16");
            assert_eq!(ev_reprog.estado, "EN_PROGRESO");

            // Aplicar movimiento planificado desde la Agenda hacia el Tablero Personal
            let ev_ejec = ejecutar_movimiento_desde_agenda(conn, ev_mov.id, "admin")?;
            assert_eq!(ev_ejec.estado, "COMPLETADA");
            assert_eq!(
                ev_ejec.movimiento_ejecutado_tabla.as_deref(),
                Some("coberturas_sucursal")
            );

            // El empleado mantiene adscripción en Sucursal Centro pero aparece cubriendo en Sur el 2026-06-15
            let tab_cov = obtener_tablero_distribucion(conn, Some("2026-06-15"))?;
            let col_sur = tab_cov
                .sucursales
                .iter()
                .find(|s| s.id == suc_b.id)
                .unwrap();
            assert!(col_sur
                .tarjetas
                .iter()
                .any(|t| t.id == emp1.empleado.id && t.es_cobertura_externa));

            // 2. Planificar vacaciones + detección de traslapes en sucursal + sincronización nómina
            let vac1 = programar_vacaciones(
                conn,
                ProgramarVacacionesInput {
                    empleado_id: emp1.empleado.id,
                    fecha_inicio: "2026-07-01".into(),
                    fecha_fin: "2026-07-06".into(),
                    dias_solicitados: 5,
                    prima_vacacional_incluida: true,
                    aprobar_inmediato: true,
                    cubierto_por_empleado_id: Some(emp2.empleado.id),
                    motivo: "Vacaciones de verano".into(),
                    observaciones: "".into(),
                },
                "admin",
            )?;
            assert_eq!(vac1.estado, "APROBADA");

            // Empalmar mismo empleado debe fallar
            assert!(programar_vacaciones(
                conn,
                ProgramarVacacionesInput {
                    empleado_id: emp1.empleado.id,
                    fecha_inicio: "2026-07-04".into(),
                    fecha_fin: "2026-07-08".into(),
                    dias_solicitados: 4,
                    prima_vacacional_incluida: false,
                    aprobar_inmediato: false,
                    cubierto_por_empleado_id: None,
                    motivo: "Choque".into(),
                    observaciones: "".into(),
                },
                "admin",
            )
            .is_err());

            // Otro empleado de la misma sucursal en las mismas fechas sí se registra, pero marca traslape
            let vac2 = programar_vacaciones(
                conn,
                ProgramarVacacionesInput {
                    empleado_id: emp2.empleado.id,
                    fecha_inicio: "2026-07-03".into(),
                    fecha_fin: "2026-07-07".into(),
                    dias_solicitados: 4,
                    prima_vacacional_incluida: false,
                    aprobar_inmediato: false,
                    cubierto_por_empleado_id: None,
                    motivo: "Descanso".into(),
                    observaciones: "".into(),
                },
                "admin",
            )?;

            let vac2_reprog = reprogramar_vacaciones(
                conn,
                ReprogramarVacacionesInput {
                    id: vac2.id,
                    fecha_inicio: "2026-07-05".into(),
                    fecha_fin: "2026-07-09".into(),
                    dias_solicitados: 4,
                    cubierto_por_empleado_id: None,
                    observaciones: "Ajuste de fechas".into(),
                },
                "admin",
            )?;
            assert_eq!(vac2_reprog.fecha_inicio, "2026-07-05");

            let plan_2026 = obtener_planificacion_vacaciones(conn, Some(2026), Some(suc_a.id))?;
            assert_eq!(plan_2026.traslapes_sucursal_count, 2);
            let saldo_ana = plan_2026
                .saldos
                .iter()
                .find(|s| s.empleado_id == emp1.empleado.id)
                .unwrap();
            assert_eq!(saldo_ana.anios_antiguedad, 2);
            assert_eq!(saldo_ana.dias_derecho_lft, 14);
            assert_eq!(saldo_ana.dias_programados, 5);
            assert_eq!(saldo_ana.dias_disponibles, 9);

            // Tablero Personal refleja vacaciones planificadas el 2026-07-02
            let tab_vac = obtener_tablero_distribucion(conn, Some("2026-07-02"))?;
            let col_centro = tab_vac
                .sucursales
                .iter()
                .find(|s| s.id == suc_a.id)
                .unwrap();
            let tarjeta_ana = col_centro
                .tarjetas
                .iter()
                .find(|t| t.id == emp1.empleado.id)
                .unwrap();
            assert!(tarjeta_ana.tiene_restriccion);
            assert_eq!(tarjeta_ana.situacion_operativa, "NO_DISPONIBLE");
            assert_eq!(tarjeta_ana.motivo_situacion_corto, "Vacaciones programadas");

            // Sincronizar vacación aprobada hacia Pre-nómina
            let periodo = crear_periodo(
                conn,
                CrearPeriodoInput {
                    codigo: "2026-S27".into(),
                    nombre: "Semana 27 Jul".into(),
                    tipo_periodo: "SEMANAL".into(),
                    fecha_inicio: "2026-07-01".into(),
                    fecha_fin: "2026-07-07".into(),
                    fecha_pago: "2026-07-08".into(),
                    dias_periodo: 7,
                },
            )?;
            let vac1_sync = sincronizar_vacaciones_a_periodo(conn, vac1.id, periodo.id, "admin")?;
            assert!(vac1_sync.incidencia_sincronizada_id.is_some());

            // Agenda unificada de junio 2026 incluye movimiento ejecutado + cobertura + aniversario de Ana (2024-06-15 -> 2 años en 2026-06-15)
            let agenda_jun = obtener_agenda_rango(conn, "2026-06-01", "2026-06-30", None, None)?;
            assert!(agenda_jun.items.iter().any(|i| i.fuente == "AGENDA_MANUAL"));
            assert!(agenda_jun.items.iter().any(|i| i.fuente == "COBERTURA"));
            assert!(agenda_jun.items.iter().any(|i| i.fuente == "ANIVERSARIO"));

            // Cancelar vac2 requiere motivo y limpia evento automático
            let vac2_canc = actualizar_estado_vacaciones(
                conn,
                vac2.id,
                "CANCELADA",
                "Cambio operativo",
                "admin",
            )?;
            assert_eq!(vac2_canc.estado, "CANCELADA");

            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn etapa_9_solicitudes_empleo_y_google_forms() {
        use crate::domain::solicitudes::{
            adjuntar_archivo_solicitud, cambiar_estatus_solicitud,
            confirmar_importacion_google_forms, eliminar_archivo_solicitud,
            guardar_solicitud_empleo, leer_archivo_solicitud, listar_solicitudes_empleo,
            obtener_solicitud_detalle, previsualizar_google_forms_archivo,
            vincular_empleado_a_solicitud, ArchivoSolicitudInput, FilaConfirmarGoogleForms,
            GuardarSolicitudInput,
        };

        let tmp = TempDir::new().unwrap();
        let docs_dir = tmp.path().join("solicitudes_docs");
        let (db, _) = DbManager::initialize_at(tmp.path()).unwrap();

        db.with_conn(|conn| {
            let suc = crear_sucursal(
                conn,
                CrearSucursalInput {
                    codigo: "SUC-N".into(),
                    nombre: "Sucursal Norte".into(),
                    direccion: "Av Norte 10".into(),
                },
            )?;

            // 1. Captura manual (solicitud física) + archivo adjunto
            let manual = guardar_solicitud_empleo(
                conn,
                Some(&docs_dir),
                GuardarSolicitudInput {
                    id: None,
                    fecha_recepcion: "2026-12-01".into(),
                    nombre_completo: "Carlos Vega López".into(),
                    telefono: "667-111-2233".into(),
                    correo: "carlos@ejemplo.com".into(),
                    puesto_aplica: "Cajero".into(),
                    sucursal_interes_id: Some(suc.id),
                    fuente: "SOLICITUD_FISICA".into(),
                    estatus: "NUEVO".into(),
                    notas_reclutador: "Entregó solicitud en tienda".into(),
                    archivo_inicial: Some(ArchivoSolicitudInput {
                        nombre_archivo: "solicitud_carlos.pdf".into(),
                        bytes: b"%PDF-1.4 fake".to_vec(),
                        mime_type: Some("application/pdf".into()),
                        tipo_documento: "SOLICITUD".into(),
                    }),
                },
                "admin",
            )?;
            assert_eq!(manual.archivos.len(), 1);
            assert!(!manual.solicitud.tiene_encuesta);

            // Adjuntar CV adicional, leerlo y eliminarlo
            let cv = adjuntar_archivo_solicitud(
                conn,
                &docs_dir,
                manual.solicitud.id,
                ArchivoSolicitudInput {
                    nombre_archivo: "cv_carlos.pdf".into(),
                    bytes: b"CV bytes".to_vec(),
                    mime_type: Some("application/pdf".into()),
                    tipo_documento: "CV".into(),
                },
                "admin",
            )?;
            let leido = leer_archivo_solicitud(conn, &docs_dir, cv.id)?;
            assert_eq!(leido.bytes, b"CV bytes");
            eliminar_archivo_solicitud(conn, &docs_dir, cv.id, "admin")?;

            // 2. Importar CSV exportado de Google Forms:
            // - Fila 1: Carlos Vega (mismo teléfono -> COINCIDE_MANUAL para vincular encuesta)
            // - Fila 2: María Torres (NUEVO)
            // - Fila 3: María Torres repetida dentro del mismo archivo (DUPLICADO)
            let csv_gf = concat!(
                "Marca temporal,Nombre completo,Teléfono / WhatsApp,Correo electrónico,Puesto al que aplica,Sucursal de interés,¿Tiene experiencia en caja?,Disponibilidad de horario\n",
                "02/12/2026 10:15:00,Carlos Vega López,+52 6671112233,carlos@ejemplo.com,Cajero,Sucursal Norte,Sí 2 años,Tiempo completo\n",
                "03/12/2026 14:20:00,María Torres Pérez,6679998877,maria@ejemplo.com,Vendedora,Sucursal Norte,No pero aprende rápido,\"Lunes a Sábado, turno vespertino\"\n",
                "03/12/2026 14:25:00,María Torres Pérez,6679998877,maria@ejemplo.com,Vendedora,Sucursal Norte,No,Vespertino\n"
            );

            let preview = previsualizar_google_forms_archivo(
                conn,
                csv_gf.as_bytes(),
                "respuestas_preseleccion.csv",
            )?;
            assert_eq!(preview.total_filas, 3);
            assert_eq!(preview.coincidencias_manuales_count, 1);
            assert_eq!(preview.nuevas_count, 1);
            assert_eq!(preview.duplicadas_count, 1);
            assert_eq!(preview.filas[0].accion_sugerida, "VINCULAR_ENCUESTA");
            assert_eq!(
                preview.filas[0].solicitud_coincidente_id,
                Some(manual.solicitud.id)
            );
            assert_eq!(preview.filas[1].accion_sugerida, "CREAR_NUEVO");
            assert_eq!(preview.filas[1].sucursal_sugerida_id, Some(suc.id));
            assert_eq!(preview.filas[1].encuesta.len(), 2);
            assert_eq!(preview.filas[2].accion_sugerida, "OMITIR");

            let confirm_rows: Vec<FilaConfirmarGoogleForms> = preview
                .filas
                .into_iter()
                .map(|f| FilaConfirmarGoogleForms {
                    fecha_recepcion: f.fecha_recepcion,
                    marca_temporal_raw: f.marca_temporal_raw,
                    nombre_completo: f.nombre_completo,
                    telefono: f.telefono,
                    correo: f.correo,
                    puesto_aplica: f.puesto_aplica,
                    sucursal_interes_id: f.sucursal_sugerida_id,
                    accion: f.accion_sugerida,
                    solicitud_destino_id: f.solicitud_coincidente_id,
                    encuesta: f.encuesta,
                })
                .collect();

            let res_imp = confirmar_importacion_google_forms(conn, confirm_rows, "admin")?;
            assert_eq!(res_imp.vinculadas, 1);
            assert_eq!(res_imp.creadas, 1);
            assert_eq!(res_imp.omitidas, 1);

            let manual_vinculado = obtener_solicitud_detalle(conn, manual.solicitud.id)?;
            assert!(manual_vinculado.solicitud.tiene_encuesta);
            assert_eq!(manual_vinculado.encuesta.len(), 2);
            assert_eq!(manual_vinculado.encuesta[0].respuesta, "Sí 2 años");

            // Cambiar estatus y contratar pasando a empleados
            let ent = cambiar_estatus_solicitud(
                conn,
                manual.solicitud.id,
                "ENTREVISTA",
                Some("Excelente actitud"),
                "admin",
            )?;
            assert_eq!(ent.solicitud.estatus, "ENTREVISTA");

            let emp_creado = crear_empleado(
                conn,
                CrearEmpleadoInput {
                    numero_empleado: "E-901".into(),
                    nombre_completo: manual_vinculado.solicitud.nombre_completo.clone(),
                    curp: None,
                    rfc: None,
                    nss: None,
                    sucursal_id: suc.id,
                    patron: "CESAR".into(),
                    puesto: manual_vinculado.solicitud.puesto_aplica.clone(),
                    fecha_ingreso: "2026-12-07".into(),
                    esquema_pago: "EFECTIVO".into(),
                    monto_tarjeta_fijo_centavos: 0,
                    modalidad_sueldo: "FIJO_PERIODO".into(),
                    tarifa_hora_centavos: 0,
                    banco: "".into(),
                    clabe_o_cuenta: "".into(),
                    notas: "".into(),
                    sueldo_base_centavos: 240_000,
                    sueldo_diario_centavos: None,
                    dias_periodo_referencia: Some(7),
                },
            )?;
            let contratado = vincular_empleado_a_solicitud(
                conn,
                manual.solicitud.id,
                emp_creado.empleado.id,
                "admin",
            )?;
            assert_eq!(contratado.solicitud.estatus, "APROBADO");
            assert_eq!(
                contratado.solicitud.empleado_contratado_id,
                Some(emp_creado.empleado.id)
            );

            let lista = listar_solicitudes_empleo(conn, None, None, None)?;
            assert_eq!(lista.total, 2);
            assert_eq!(lista.aprobados, 1);
            assert_eq!(lista.nuevos, 1);

            Ok(())
        })
        .unwrap();
    }
}
