use rusqlite::{params, Connection, OptionalExtension};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};

use crate::domain::audit::registrar_auditoria;
use crate::domain::parse_fecha_iso;
use crate::domain::periodos::obtener_periodo;
use crate::domain::prestamos::calcular_abono_automatico_centavos;
use crate::domain::salarios::salario_vigente_en_fecha;
use crate::error::{AppError, AppResult};
use crate::money::decimal_a_centavos;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PartidaRecibo {
    pub id: i64,
    pub recibo_id: i64,
    pub naturaleza: String,
    pub categoria: String,
    pub concepto: String,
    pub monto_centavos: i64,
    pub incidencia_id: Option<i64>,
    pub prestamo_abono_id: Option<i64>,
    pub es_ajuste_manual: bool,
    pub motivo_ajuste: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReciboNomina {
    pub id: i64,
    pub periodo_id: i64,
    pub empleado_id: i64,
    pub numero_empleado: String,
    pub nombre_completo: String,
    pub sucursal_id: i64,
    pub sucursal_nombre: String,
    pub salario_historial_id: i64,
    pub sueldo_base_usado_centavos: i64,
    pub sueldo_diario_usado_centavos: i64,
    pub esquema_pago_usado: String,
    pub total_percepciones_centavos: i64,
    pub total_deducciones_centavos: i64,
    pub neto_centavos: i64,
    pub pago_tarjeta_centavos: i64,
    pub pago_efectivo_centavos: i64,
    pub congelado: bool,
    pub estado_calculo: String,
    pub calculado_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReciboConPartidas {
    pub recibo: ReciboNomina,
    pub partidas: Vec<PartidaRecibo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AlertaNomina {
    pub id: i64,
    pub periodo_id: i64,
    pub empleado_id: i64,
    pub numero_empleado: String,
    pub nombre_completo: String,
    pub recibo_id: Option<i64>,
    pub severidad: String,
    pub codigo: String,
    pub mensaje: String,
    pub resuelta: bool,
    pub nota_resolucion: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ResumenNominaPeriodo {
    pub periodo_id: i64,
    pub estado_periodo: String,
    pub total_recibos: usize,
    pub total_percepciones_centavos: i64,
    pub total_deducciones_centavos: i64,
    pub total_neto_centavos: i64,
    pub total_tarjeta_centavos: i64,
    pub total_efectivo_centavos: i64,
    pub alertas_criticas_pendientes: usize,
    pub alertas_advertencia_pendientes: usize,
    pub recibos: Vec<ReciboNomina>,
    pub alertas: Vec<AlertaNomina>,
}

/// Separa de forma determinista el neto real en `pago_tarjeta_centavos` y `pago_efectivo_centavos`
/// garantizando `pago_tarjeta + pago_efectivo == neto` cuando `neto >= 0`.
pub fn separar_esquema_pago(
    neto_centavos: i64,
    esquema_pago: &str,
    monto_tarjeta_fijo_centavos: i64,
) -> AppResult<(i64, i64)> {
    if neto_centavos <= 0 {
        return Ok((0, 0));
    }
    match esquema_pago {
        "EFECTIVO" => Ok((0, neto_centavos)),
        "TARJETA" => Ok((neto_centavos, 0)),
        "MIXTO" => {
            if monto_tarjeta_fijo_centavos <= 0 {
                return Err(AppError::ReglaNegocio(
                    "Empleado MIXTO sin monto fijo de tarjeta configurado".into(),
                ));
            }
            let tarjeta = neto_centavos.min(monto_tarjeta_fijo_centavos);
            let efectivo = neto_centavos - tarjeta;
            Ok((tarjeta, efectivo))
        }
        other => Err(AppError::Validacion(format!(
            "Esquema de pago desconocido '{other}'"
        ))),
    }
}

/// Calcula monto entero en centavos con `Decimal`: `(base_centavos * num) / den` redondeado a centavos.
fn prorratear_centavos(monto_centavos: i64, numerador: i64, denominador: i64) -> AppResult<i64> {
    if denominador <= 0 {
        return Err(AppError::Validacion(
            "El denominador de prorrateo debe ser positivo".into(),
        ));
    }
    let val = (Decimal::new(monto_centavos, 2) * Decimal::new(numerador, 0))
        / Decimal::new(denominador, 0);
    decimal_a_centavos(val).ok_or_else(|| {
        AppError::Validacion("Desbordamiento numérico al prorratear centavos".into())
    })
}

/// Calcula o recalcula toda la pre-nómina de un periodo en `BORRADOR`.
/// Preserva partidas de ajuste manual (`es_ajuste_manual = 1`) previamente auditadas en ese borrador.
pub fn calcular_prenomina_periodo(
    conn: &mut Connection,
    periodo_id: i64,
) -> AppResult<ResumenNominaPeriodo> {
    let periodo = obtener_periodo(conn, periodo_id)?;
    if periodo.estado != "BORRADOR" {
        return Err(AppError::ReglaNegocio(format!(
            "El periodo {} está CERRADO y no puede recalcularse",
            periodo.codigo
        )));
    }

    let p_inicio = parse_fecha_iso(&periodo.fecha_inicio, "periodo.fecha_inicio")?;
    let p_fin = parse_fecha_iso(&periodo.fecha_fin, "periodo.fecha_fin")?;

    // Seleccionar empleados elegibles para este periodo: activos ingresados <= fin o bajas cuya baja >= inicio.
    let mut emp_stmt = conn.prepare(
        "SELECT id, numero_empleado, nombre_completo, sucursal_id, fecha_ingreso, fecha_baja,
                estado, esquema_pago, monto_tarjeta_fijo_centavos
         FROM empleados
         WHERE fecha_ingreso <= ?1
           AND (estado = 'ACTIVO' OR (estado = 'BAJA' AND fecha_baja >= ?2))
         ORDER BY sucursal_id ASC, nombre_completo ASC",
    )?;

    struct EmpRow {
        id: i64,
        numero_empleado: String,
        nombre_completo: String,
        sucursal_id: i64,
        fecha_ingreso: String,
        fecha_baja: Option<String>,
        esquema_pago: String,
        monto_tarjeta_fijo_centavos: i64,
    }

    let emp_rows = emp_stmt.query_map(params![periodo.fecha_fin, periodo.fecha_inicio], |r| {
        Ok(EmpRow {
            id: r.get(0)?,
            numero_empleado: r.get(1)?,
            nombre_completo: r.get(2)?,
            sucursal_id: r.get(3)?,
            fecha_ingreso: r.get(4)?,
            fecha_baja: r.get(5)?,
            esquema_pago: r.get(7)?,
            monto_tarjeta_fijo_centavos: r.get(8)?,
        })
    })?;

    let mut empleados = Vec::new();
    for r in emp_rows {
        empleados.push(r?);
    }
    drop(emp_stmt);

    // Conservar ajustes manuales auditados existentes por empleado antes de regenerar el borrador.
    struct AjusteManualGuardado {
        naturaleza: String,
        concepto: String,
        monto_centavos: i64,
        motivo_ajuste: String,
    }
    let mut ajustes_previos: std::collections::HashMap<i64, Vec<AjusteManualGuardado>> =
        std::collections::HashMap::new();
    {
        let mut aj_stmt = conn.prepare(
            "SELECT r.empleado_id, rp.naturaleza, rp.concepto, rp.monto_centavos, rp.motivo_ajuste
             FROM recibo_partidas rp
             JOIN recibos r ON r.id = rp.recibo_id
             WHERE r.periodo_id = ?1 AND rp.es_ajuste_manual = 1",
        )?;
        let aj_rows = aj_stmt.query_map(params![periodo_id], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                AjusteManualGuardado {
                    naturaleza: r.get(1)?,
                    concepto: r.get(2)?,
                    monto_centavos: r.get(3)?,
                    motivo_ajuste: r.get::<_, Option<String>>(4)?.unwrap_or_default(),
                },
            ))
        })?;
        for row in aj_rows {
            let (eid, aj) = row?;
            ajustes_previos.entry(eid).or_default().push(aj);
        }
    }

    struct NuevaPartida {
        naturaleza: String,
        categoria: String,
        concepto: String,
        monto_centavos: i64,
        incidencia_id: Option<i64>,
        es_ajuste_manual: bool,
        motivo_ajuste: Option<String>,
    }

    struct NuevaAlerta {
        empleado_id: i64,
        severidad: String,
        codigo: String,
        mensaje: String,
    }

    let tx = conn.transaction()?;

    // Limpiar alertas y recibos anteriores del borrador (CASCADE elimina partidas).
    tx.execute(
        "DELETE FROM alertas_nomina WHERE periodo_id = ?1",
        params![periodo_id],
    )?;
    tx.execute(
        "DELETE FROM recibos WHERE periodo_id = ?1 AND congelado = 0",
        params![periodo_id],
    )?;

    for emp in &empleados {
        let f_ing = parse_fecha_iso(&emp.fecha_ingreso, "empleado.fecha_ingreso")?;
        let f_baja = match emp.fecha_baja.as_deref() {
            Some(b) => Some(parse_fecha_iso(b, "empleado.fecha_baja")?),
            None => None,
        };
        let inicio_ef = p_inicio.max(f_ing);
        let fin_ef = match f_baja {
            Some(b) => p_fin.min(b),
            None => p_fin,
        };
        if fin_ef < inicio_ef {
            continue;
        }

        let fecha_corte_salario = fin_ef.format("%Y-%m-%d").to_string();
        let salario_opt = salario_vigente_en_fecha(&tx, emp.id, &fecha_corte_salario)?;
        let Some(salario) = salario_opt else {
            tx.execute(
                "INSERT INTO alertas_nomina (
                    periodo_id, empleado_id, recibo_id, severidad, codigo, mensaje
                 ) VALUES (?1, ?2, NULL, 'CRITICA', 'SALARIO_FALTANTE', ?3)",
                params![
                    periodo_id,
                    emp.id,
                    format!(
                        "Empleado {} ({}) no tiene salario vigente al {}",
                        emp.numero_empleado, emp.nombre_completo, fecha_corte_salario
                    )
                ],
            )?;
            continue;
        };

        let mut partidas: Vec<NuevaPartida> = Vec::new();
        let mut alertas: Vec<NuevaAlerta> = Vec::new();

        // 1. Sueldo base completo o proporcional si ingresó/egresó dentro del periodo.
        let dias_cubiertos = (fin_ef - inicio_ef).num_days() + 1;
        let dias_rango_periodo = (p_fin - p_inicio).num_days() + 1;
        let sueldo_periodo = if dias_cubiertos >= dias_rango_periodo {
            salario.sueldo_base_centavos
        } else {
            let prop = salario
                .sueldo_diario_centavos
                .saturating_mul(dias_cubiertos);
            prop.min(salario.sueldo_base_centavos)
        };

        partidas.push(NuevaPartida {
            naturaleza: "PERCEPCION".into(),
            categoria: "SUELDO_BASE".into(),
            concepto: if dias_cubiertos >= dias_rango_periodo {
                format!("Sueldo base ({})", periodo.nombre)
            } else {
                format!("Sueldo proporcional ({dias_cubiertos} días)")
            },
            monto_centavos: sueldo_periodo,
            incidencia_id: None,
            es_ajuste_manual: false,
            motivo_ajuste: None,
        });

        // 2. Conceptos recurrentes vigentes en el rango del periodo.
        {
            let mut rec_stmt = tx.prepare(
                "SELECT naturaleza, concepto, monto_centavos
                 FROM conceptos_recurrentes
                 WHERE empleado_id = ?1 AND activo = 1
                   AND fecha_inicio <= ?2
                   AND (fecha_fin IS NULL OR fecha_fin >= ?3)",
            )?;
            let rec_rows =
                rec_stmt.query_map(params![emp.id, periodo.fecha_fin, periodo.fecha_inicio], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, i64>(2)?,
                    ))
                })?;
            for row in rec_rows {
                let (nat, conc, monto) = row?;
                let cat = if nat == "PERCEPCION" {
                    "RECURRENTE_PERCEPCION"
                } else {
                    "RECURRENTE_DEDUCCION"
                };
                partidas.push(NuevaPartida {
                    naturaleza: nat,
                    categoria: cat.into(),
                    concepto: conc,
                    monto_centavos: monto,
                    incidencia_id: None,
                    es_ajuste_manual: false,
                    motivo_ajuste: None,
                });
            }
        }

        // 3. Incidencias del periodo.
        let mut dias_ausencia_centesimas: i64 = 0;
        {
            let mut inc_stmt = tx.prepare(
                "SELECT id, tipo, cantidad_centesimas, monto_centavos, descripcion
                 FROM incidencias
                 WHERE empleado_id = ?1 AND periodo_id = ?2
                 ORDER BY fecha ASC, id ASC",
            )?;
            let inc_rows = inc_stmt.query_map(params![emp.id, periodo_id], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, String>(4)?,
                ))
            })?;
            for row in inc_rows {
                let (inc_id, tipo, cant_cent, monto_exp, desc) = row?;
                let nota = if desc.is_empty() {
                    String::new()
                } else {
                    format!(" ({desc})")
                };
                match tipo.as_str() {
                    "FALTA" | "PERMISO_SIN_GOCE" => {
                        dias_ausencia_centesimas += cant_cent;
                        let monto = if monto_exp > 0 {
                            monto_exp
                        } else {
                            prorratear_centavos(salario.sueldo_diario_centavos, cant_cent, 100)?
                        };
                        let cat = if tipo == "FALTA" {
                            "FALTA"
                        } else {
                            "PERMISO_SIN_GOCE"
                        };
                        partidas.push(NuevaPartida {
                            naturaleza: "DEDUCCION".into(),
                            categoria: cat.into(),
                            concepto: format!("{tipo}{nota}"),
                            monto_centavos: monto,
                            incidencia_id: Some(inc_id),
                            es_ajuste_manual: false,
                            motivo_ajuste: None,
                        });
                    }
                    "INCAPACIDAD" => {
                        dias_ausencia_centesimas += cant_cent;
                        if monto_exp > 0 {
                            partidas.push(NuevaPartida {
                                naturaleza: "DEDUCCION".into(),
                                categoria: "DESCUENTO".into(),
                                concepto: format!("Incapacidad{nota}"),
                                monto_centavos: monto_exp,
                                incidencia_id: Some(inc_id),
                                es_ajuste_manual: false,
                                motivo_ajuste: None,
                            });
                        }
                    }
                    "RETARDO" => {
                        if monto_exp > 0 {
                            partidas.push(NuevaPartida {
                                naturaleza: "DEDUCCION".into(),
                                categoria: "RETARDO".into(),
                                concepto: format!("Retardo{nota}"),
                                monto_centavos: monto_exp,
                                incidencia_id: Some(inc_id),
                                es_ajuste_manual: false,
                                motivo_ajuste: None,
                            });
                        }
                    }
                    "HORA_EXTRA" => {
                        // Hora extra doble LFT = (sueldo_diario / 8) * 2 * horas = sueldo_diario * horas_centesimas / 400
                        let monto = if monto_exp > 0 {
                            monto_exp
                        } else {
                            prorratear_centavos(salario.sueldo_diario_centavos, cant_cent, 400)?
                        };
                        partidas.push(NuevaPartida {
                            naturaleza: "PERCEPCION".into(),
                            categoria: "HORA_EXTRA".into(),
                            concepto: format!("Horas extra{nota}"),
                            monto_centavos: monto,
                            incidencia_id: Some(inc_id),
                            es_ajuste_manual: false,
                            motivo_ajuste: None,
                        });
                    }
                    "BONO" => {
                        partidas.push(NuevaPartida {
                            naturaleza: "PERCEPCION".into(),
                            categoria: "BONO".into(),
                            concepto: if desc.is_empty() {
                                "Bono".into()
                            } else {
                                desc
                            },
                            monto_centavos: monto_exp,
                            incidencia_id: Some(inc_id),
                            es_ajuste_manual: false,
                            motivo_ajuste: None,
                        });
                    }
                    "DESCUENTO" => {
                        partidas.push(NuevaPartida {
                            naturaleza: "DEDUCCION".into(),
                            categoria: "DESCUENTO".into(),
                            concepto: if desc.is_empty() {
                                "Descuento".into()
                            } else {
                                desc
                            },
                            monto_centavos: monto_exp,
                            incidencia_id: Some(inc_id),
                            es_ajuste_manual: false,
                            motivo_ajuste: None,
                        });
                    }
                    _ => {}
                }
            }
        }

        // 4. Préstamos ACTIVOS: abono automático proyectado (se descuenta del saldo al CERRAR periodo).
        {
            let mut pr_stmt = tx.prepare(
                "SELECT folio, tipo, abono_periodico_centavos, saldo_pendiente_centavos, estado
                 FROM prestamos
                 WHERE empleado_id = ?1 AND estado = 'ACTIVO' AND saldo_pendiente_centavos > 0
                 ORDER BY id ASC",
            )?;
            let pr_rows = pr_stmt.query_map(params![emp.id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, String>(4)?,
                ))
            })?;
            for row in pr_rows {
                let (folio, tipo_pr, abono_per, saldo, estado_pr) = row?;
                let monto_abono = calcular_abono_automatico_centavos(&estado_pr, abono_per, saldo);
                if monto_abono > 0 {
                    partidas.push(NuevaPartida {
                        naturaleza: "DEDUCCION".into(),
                        categoria: "PRESTAMO_ABONO".into(),
                        concepto: format!("Abono {tipo_pr} {folio}"),
                        monto_centavos: monto_abono,
                        incidencia_id: None,
                        es_ajuste_manual: false,
                        motivo_ajuste: None,
                    });
                }
            }
        }

        // 5. Reinyectar ajustes manuales auditados previos del borrador si existían.
        if let Some(ajustes) = ajustes_previos.get(&emp.id) {
            for aj in ajustes {
                partidas.push(NuevaPartida {
                    naturaleza: aj.naturaleza.clone(),
                    categoria: "AJUSTE_AUDITADO".into(),
                    concepto: aj.concepto.clone(),
                    monto_centavos: aj.monto_centavos,
                    incidencia_id: None,
                    es_ajuste_manual: true,
                    motivo_ajuste: Some(aj.motivo_ajuste.clone()),
                });
            }
        }

        // Sumar totales exactos en centavos.
        let total_percepciones: i64 = partidas
            .iter()
            .filter(|p| p.naturaleza == "PERCEPCION")
            .map(|p| p.monto_centavos)
            .sum();
        let total_deducciones: i64 = partidas
            .iter()
            .filter(|p| p.naturaleza == "DEDUCCION")
            .map(|p| p.monto_centavos)
            .sum();
        let neto = total_percepciones - total_deducciones;

        let (pago_tarjeta, pago_efectivo) =
            separar_esquema_pago(neto, &emp.esquema_pago, emp.monto_tarjeta_fijo_centavos)?;

        // Evaluar alertas matemáticas automáticas.
        if dias_ausencia_centesimas >= periodo.dias_periodo * 100 {
            alertas.push(NuevaAlerta {
                empleado_id: emp.id,
                severidad: "ADVERTENCIA".into(),
                codigo: "CERO_ASISTENCIAS".into(),
                mensaje: format!(
                    "Cero asistencias registradas: {} día(s) de ausencia en periodo de {} días",
                    dias_ausencia_centesimas / 100,
                    periodo.dias_periodo
                ),
            });
        }
        if total_deducciones > total_percepciones || total_deducciones > sueldo_periodo {
            alertas.push(NuevaAlerta {
                empleado_id: emp.id,
                severidad: if neto < 0 {
                    "CRITICA".into()
                } else {
                    "ADVERTENCIA".into()
                },
                codigo: "DESCUENTO_EXCEDE_SALARIO".into(),
                mensaje: format!(
                    "Deducciones ({}) exceden sueldo/percepciones ({})",
                    total_deducciones, total_percepciones
                ),
            });
        }
        if neto < 0 {
            alertas.push(NuevaAlerta {
                empleado_id: emp.id,
                severidad: "CRITICA".into(),
                codigo: "NETO_NEGATIVO".into(),
                mensaje: format!("Neto negativo calculado: {neto} centavos"),
            });
        }

        // Comparar variación > 20% contra último recibo CERRADO anterior.
        let neto_anterior_opt: Option<i64> = tx
            .query_row(
                "SELECT r.neto_centavos
                 FROM recibos r
                 JOIN periodos p ON p.id = r.periodo_id
                 WHERE r.empleado_id = ?1 AND p.estado = 'CERRADO' AND p.fecha_fin < ?2
                 ORDER BY p.fecha_fin DESC, p.id DESC
                 LIMIT 1",
                params![emp.id, periodo.fecha_inicio],
                |r| r.get(0),
            )
            .optional()?;

        if let Some(neto_ant) = neto_anterior_opt {
            if neto_ant > 0 {
                let diff = (neto as i128 - neto_ant as i128).abs();
                if diff * 100 > (neto_ant as i128) * 20 {
                    let pct_ent = (diff * 100) / (neto_ant as i128);
                    alertas.push(NuevaAlerta {
                        empleado_id: emp.id,
                        severidad: "ADVERTENCIA".into(),
                        codigo: "VARIACION_MAYOR_20".into(),
                        mensaje: format!(
                            "Variación de {pct_ent}% respecto al periodo anterior cerrado ({neto_ant} -> {neto} centavos)"
                        ),
                    });
                }
            }
        }

        let estado_calculo = if alertas.is_empty() {
            "CALCULADO"
        } else {
            "CON_ALERTAS"
        };

        tx.execute(
            "INSERT INTO recibos (
                periodo_id, empleado_id, sucursal_id, salario_historial_id,
                sueldo_base_usado_centavos, sueldo_diario_usado_centavos, esquema_pago_usado,
                total_percepciones_centavos, total_deducciones_centavos, neto_centavos,
                pago_tarjeta_centavos, pago_efectivo_centavos, congelado, estado_calculo
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 0, ?13)",
            params![
                periodo_id,
                emp.id,
                emp.sucursal_id,
                salario.id,
                sueldo_periodo,
                salario.sueldo_diario_centavos,
                emp.esquema_pago,
                total_percepciones,
                total_deducciones,
                neto,
                pago_tarjeta,
                pago_efectivo,
                estado_calculo
            ],
        )?;
        let recibo_id = tx.last_insert_rowid();

        for p in &partidas {
            tx.execute(
                "INSERT INTO recibo_partidas (
                    recibo_id, naturaleza, categoria, concepto, monto_centavos,
                    incidencia_id, prestamo_abono_id, es_ajuste_manual, motivo_ajuste
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, ?7, ?8)",
                params![
                    recibo_id,
                    p.naturaleza,
                    p.categoria,
                    p.concepto,
                    p.monto_centavos,
                    p.incidencia_id,
                    if p.es_ajuste_manual { 1 } else { 0 },
                    p.motivo_ajuste
                ],
            )?;
        }

        for a in &alertas {
            tx.execute(
                "INSERT INTO alertas_nomina (
                    periodo_id, empleado_id, recibo_id, severidad, codigo, mensaje
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    periodo_id,
                    a.empleado_id,
                    recibo_id,
                    a.severidad,
                    a.codigo,
                    a.mensaje
                ],
            )?;
        }
    }

    registrar_auditoria(
        &tx,
        "periodos",
        Some(periodo_id),
        "CALCULO_PRENOMINA",
        "Cálculo determinista de pre-nómina en BORRADOR",
        None,
        Some(&serde_json::json!({"periodo_id": periodo_id}).to_string()),
        "SISTEMA_LOCAL",
    )?;
    tx.commit()?;

    obtener_resumen_nomina_periodo(conn, periodo_id)
}

/// Obtiene el resumen completo de recibos y alertas de un periodo.
pub fn obtener_resumen_nomina_periodo(
    conn: &Connection,
    periodo_id: i64,
) -> AppResult<ResumenNominaPeriodo> {
    let periodo = obtener_periodo(conn, periodo_id)?;

    let mut rec_stmt = conn.prepare(
        "SELECT r.id, r.periodo_id, r.empleado_id, e.numero_empleado, e.nombre_completo,
                r.sucursal_id, s.nombre, r.salario_historial_id,
                r.sueldo_base_usado_centavos, r.sueldo_diario_usado_centavos,
                r.esquema_pago_usado, r.total_percepciones_centavos, r.total_deducciones_centavos,
                r.neto_centavos, r.pago_tarjeta_centavos, r.pago_efectivo_centavos,
                r.congelado, r.estado_calculo, r.calculado_at
         FROM recibos r
         JOIN empleados e ON e.id = r.empleado_id
         JOIN sucursales s ON s.id = r.sucursal_id
         WHERE r.periodo_id = ?1
         ORDER BY s.nombre ASC, e.nombre_completo ASC",
    )?;
    let rec_rows = rec_stmt.query_map(params![periodo_id], |row| {
        Ok(ReciboNomina {
            id: row.get(0)?,
            periodo_id: row.get(1)?,
            empleado_id: row.get(2)?,
            numero_empleado: row.get(3)?,
            nombre_completo: row.get(4)?,
            sucursal_id: row.get(5)?,
            sucursal_nombre: row.get(6)?,
            salario_historial_id: row.get(7)?,
            sueldo_base_usado_centavos: row.get(8)?,
            sueldo_diario_usado_centavos: row.get(9)?,
            esquema_pago_usado: row.get(10)?,
            total_percepciones_centavos: row.get(11)?,
            total_deducciones_centavos: row.get(12)?,
            neto_centavos: row.get(13)?,
            pago_tarjeta_centavos: row.get(14)?,
            pago_efectivo_centavos: row.get(15)?,
            congelado: row.get::<_, i64>(16)? == 1,
            estado_calculo: row.get(17)?,
            calculado_at: row.get(18)?,
        })
    })?;

    let mut recibos = Vec::new();
    let mut total_percepciones = 0i64;
    let mut total_deducciones = 0i64;
    let mut total_neto = 0i64;
    let mut total_tarjeta = 0i64;
    let mut total_efectivo = 0i64;

    for r in rec_rows {
        let item = r?;
        total_percepciones += item.total_percepciones_centavos;
        total_deducciones += item.total_deducciones_centavos;
        total_neto += item.neto_centavos;
        total_tarjeta += item.pago_tarjeta_centavos;
        total_efectivo += item.pago_efectivo_centavos;
        recibos.push(item);
    }

    let mut al_stmt = conn.prepare(
        "SELECT a.id, a.periodo_id, a.empleado_id, e.numero_empleado, e.nombre_completo,
                a.recibo_id, a.severidad, a.codigo, a.mensaje, a.resuelta, a.nota_resolucion,
                a.created_at
         FROM alertas_nomina a
         JOIN empleados e ON e.id = a.empleado_id
         WHERE a.periodo_id = ?1
         ORDER BY a.resuelta ASC, (a.severidad = 'CRITICA') DESC, a.id ASC",
    )?;
    let al_rows = al_stmt.query_map(params![periodo_id], |row| {
        Ok(AlertaNomina {
            id: row.get(0)?,
            periodo_id: row.get(1)?,
            empleado_id: row.get(2)?,
            numero_empleado: row.get(3)?,
            nombre_completo: row.get(4)?,
            recibo_id: row.get(5)?,
            severidad: row.get(6)?,
            codigo: row.get(7)?,
            mensaje: row.get(8)?,
            resuelta: row.get::<_, i64>(9)? == 1,
            nota_resolucion: row.get(10)?,
            created_at: row.get(11)?,
        })
    })?;

    let mut alertas = Vec::new();
    let mut criticas = 0usize;
    let mut advertencias = 0usize;
    for r in al_rows {
        let a = r?;
        if !a.resuelta {
            if a.severidad == "CRITICA" {
                criticas += 1;
            } else if a.severidad == "ADVERTENCIA" {
                advertencias += 1;
            }
        }
        alertas.push(a);
    }

    Ok(ResumenNominaPeriodo {
        periodo_id,
        estado_periodo: periodo.estado,
        total_recibos: recibos.len(),
        total_percepciones_centavos: total_percepciones,
        total_deducciones_centavos: total_deducciones,
        total_neto_centavos: total_neto,
        total_tarjeta_centavos: total_tarjeta,
        total_efectivo_centavos: total_efectivo,
        alertas_criticas_pendientes: criticas,
        alertas_advertencia_pendientes: advertencias,
        recibos,
        alertas,
    })
}

/// Obtiene un recibo individual junto con todas sus partidas.
pub fn obtener_recibo_con_partidas(
    conn: &Connection,
    recibo_id: i64,
) -> AppResult<ReciboConPartidas> {
    let recibo = conn
        .query_row(
            "SELECT r.id, r.periodo_id, r.empleado_id, e.numero_empleado, e.nombre_completo,
                    r.sucursal_id, s.nombre, r.salario_historial_id,
                    r.sueldo_base_usado_centavos, r.sueldo_diario_usado_centavos,
                    r.esquema_pago_usado, r.total_percepciones_centavos, r.total_deducciones_centavos,
                    r.neto_centavos, r.pago_tarjeta_centavos, r.pago_efectivo_centavos,
                    r.congelado, r.estado_calculo, r.calculado_at
             FROM recibos r
             JOIN empleados e ON e.id = r.empleado_id
             JOIN sucursales s ON s.id = r.sucursal_id
             WHERE r.id = ?1",
            params![recibo_id],
            |row| {
                Ok(ReciboNomina {
                    id: row.get(0)?,
                    periodo_id: row.get(1)?,
                    empleado_id: row.get(2)?,
                    numero_empleado: row.get(3)?,
                    nombre_completo: row.get(4)?,
                    sucursal_id: row.get(5)?,
                    sucursal_nombre: row.get(6)?,
                    salario_historial_id: row.get(7)?,
                    sueldo_base_usado_centavos: row.get(8)?,
                    sueldo_diario_usado_centavos: row.get(9)?,
                    esquema_pago_usado: row.get(10)?,
                    total_percepciones_centavos: row.get(11)?,
                    total_deducciones_centavos: row.get(12)?,
                    neto_centavos: row.get(13)?,
                    pago_tarjeta_centavos: row.get(14)?,
                    pago_efectivo_centavos: row.get(15)?,
                    congelado: row.get::<_, i64>(16)? == 1,
                    estado_calculo: row.get(17)?,
                    calculado_at: row.get(18)?,
                })
            },
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => {
                AppError::NoEncontrado(format!("Recibo {recibo_id} no encontrado"))
            }
            other => AppError::Sqlite(other),
        })?;

    let mut stmt = conn.prepare(
        "SELECT id, recibo_id, naturaleza, categoria, concepto, monto_centavos,
                incidencia_id, prestamo_abono_id, es_ajuste_manual, motivo_ajuste
         FROM recibo_partidas
         WHERE recibo_id = ?1
         ORDER BY (naturaleza = 'PERCEPCION') DESC, id ASC",
    )?;
    let rows = stmt.query_map(params![recibo_id], |r| {
        Ok(PartidaRecibo {
            id: r.get(0)?,
            recibo_id: r.get(1)?,
            naturaleza: r.get(2)?,
            categoria: r.get(3)?,
            concepto: r.get(4)?,
            monto_centavos: r.get(5)?,
            incidencia_id: r.get(6)?,
            prestamo_abono_id: r.get(7)?,
            es_ajuste_manual: r.get::<_, i64>(8)? == 1,
            motivo_ajuste: r.get(9)?,
        })
    })?;
    let mut partidas = Vec::new();
    for r in rows {
        partidas.push(r?);
    }

    Ok(ReciboConPartidas { recibo, partidas })
}

/// Marca una alerta como resuelta con nota justificativa.
pub fn resolver_alerta(conn: &mut Connection, alerta_id: i64, nota: &str) -> AppResult<()> {
    let nota_trim = nota.trim();
    if nota_trim.is_empty() {
        return Err(AppError::Validacion(
            "La nota de resolución de alerta es obligatoria".into(),
        ));
    }
    let tx = conn.transaction()?;
    let updated = tx.execute(
        "UPDATE alertas_nomina SET resuelta = 1, nota_resolucion = ?1 WHERE id = ?2",
        params![nota_trim, alerta_id],
    )?;
    if updated == 0 {
        return Err(AppError::NoEncontrado(format!(
            "Alerta {alerta_id} no encontrada"
        )));
    }
    registrar_auditoria(
        &tx,
        "alertas_nomina",
        Some(alerta_id),
        "RESOLVER_ALERTA",
        nota_trim,
        None,
        None,
        "SISTEMA_LOCAL",
    )?;
    tx.commit()?;
    Ok(())
}

/// Cierra definitivamente un periodo `BORRADOR` -> `CERRADO` (Candado 5):
/// 1. Rechaza si existen alertas CRITICA sin resolver o 0 recibos.
/// 2. Descuenta definitivamente los abonos de préstamo en `prestamo_abonos` y `prestamos`.
/// 3. Congela todos los recibos (`congelado = 1`), activando los triggers inmutables SQLite.
/// 4. Marca el periodo como `CERRADO` y registra en `audit_log`.
pub fn cerrar_periodo(
    conn: &mut Connection,
    periodo_id: i64,
    motivo_cierre: &str,
) -> AppResult<ResumenNominaPeriodo> {
    let periodo = obtener_periodo(conn, periodo_id)?;
    if periodo.estado != "BORRADOR" {
        return Err(AppError::ReglaNegocio(format!(
            "El periodo {} ya está CERRADO",
            periodo.codigo
        )));
    }

    let recibos_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM recibos WHERE periodo_id = ?1",
        params![periodo_id],
        |r| r.get(0),
    )?;
    if recibos_count == 0 {
        return Err(AppError::ReglaNegocio(
            "No se puede cerrar un periodo sin recibos calculados".into(),
        ));
    }

    let criticas_pendientes: i64 = conn.query_row(
        "SELECT COUNT(*) FROM alertas_nomina WHERE periodo_id = ?1 AND severidad = 'CRITICA' AND resuelta = 0",
        params![periodo_id],
        |r| r.get(0),
    )?;
    if criticas_pendientes > 0 {
        return Err(AppError::ReglaNegocio(format!(
            "Existen {criticas_pendientes} alerta(s) CRÍTICA(s) sin resolver; corrige o resuelve antes de cerrar el periodo"
        )));
    }

    let tx = conn.transaction()?;

    // Aplicar abonos definitivos de préstamos por cada partida `PRESTAMO_ABONO` antes de congelar recibos.
    let mut part_stmt = tx.prepare(
        "SELECT rp.id, rp.recibo_id, r.empleado_id, rp.concepto, rp.monto_centavos
         FROM recibo_partidas rp
         JOIN recibos r ON r.id = rp.recibo_id
         WHERE r.periodo_id = ?1 AND rp.categoria = 'PRESTAMO_ABONO' AND rp.prestamo_abono_id IS NULL",
    )?;
    let part_rows = part_stmt.query_map(params![periodo_id], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            r.get::<_, i64>(1)?,
            r.get::<_, i64>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, i64>(4)?,
        ))
    })?;
    let mut partidas_prestamo = Vec::new();
    for r in part_rows {
        partidas_prestamo.push(r?);
    }
    drop(part_stmt);

    for (partida_id, recibo_id, emp_id, concepto, monto_abono) in partidas_prestamo {
        if monto_abono <= 0 {
            continue;
        }
        // Extraer folio del concepto `"Abono TIPO FOLIO"`.
        let folio = concepto.split_whitespace().last().unwrap_or("");
        let (prestamo_id, saldo_ant, estado_pr): (i64, i64, String) = tx
            .query_row(
                "SELECT id, saldo_pendiente_centavos, estado
                 FROM prestamos
                 WHERE empleado_id = ?1 AND folio = ?2",
                params![emp_id, folio],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .map_err(|_| {
                AppError::Integridad(format!(
                    "Préstamo folio '{folio}' no encontrado al cerrar periodo; recalcula la pre-nómina"
                ))
            })?;

        if estado_pr != "ACTIVO" || saldo_ant < monto_abono {
            return Err(AppError::ReglaNegocio(format!(
                "El préstamo {folio} cambió de estado o saldo ({saldo_ant}); recalcula el periodo antes de cerrar"
            )));
        }
        let saldo_nuevo = saldo_ant - monto_abono;
        let nuevo_estado = if saldo_nuevo == 0 { "LIQUIDADO" } else { "ACTIVO" };

        tx.execute(
            "INSERT INTO prestamo_abonos (
                prestamo_id, periodo_id, recibo_id, monto_centavos,
                saldo_anterior_centavos, saldo_nuevo_centavos,
                origen, fecha_abono, congelado, notas
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'NOMINA_AUTOMATICO', ?7, 1, ?8)",
            params![
                prestamo_id,
                periodo_id,
                recibo_id,
                monto_abono,
                saldo_ant,
                saldo_nuevo,
                periodo.fecha_pago,
                format!("Descuento nómina {}", periodo.codigo)
            ],
        )?;
        let abono_id = tx.last_insert_rowid();

        tx.execute(
            "UPDATE prestamos
             SET saldo_pendiente_centavos = ?1, estado = ?2,
                 motivo_estado = CASE WHEN ?1 = 0 THEN 'Liquidado en nómina' ELSE motivo_estado END,
                 updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             WHERE id = ?3",
            params![saldo_nuevo, nuevo_estado, prestamo_id],
        )?;

        tx.execute(
            "UPDATE recibo_partidas SET prestamo_abono_id = ?1 WHERE id = ?2",
            params![abono_id, partida_id],
        )?;
    }

    // Congelar recibos y cerrar periodo.
    tx.execute(
        "UPDATE recibos SET congelado = 1 WHERE periodo_id = ?1",
        params![periodo_id],
    )?;
    tx.execute(
        "UPDATE periodos
         SET estado = 'CERRADO',
             cerrado_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
             cerrado_por = 'SISTEMA_LOCAL'
         WHERE id = ?1",
        params![periodo_id],
    )?;

    registrar_auditoria(
        &tx,
        "periodos",
        Some(periodo_id),
        "CIERRE_PERIODO",
        if motivo_cierre.trim().is_empty() {
            "Cierre definitivo de periodo"
        } else {
            motivo_cierre.trim()
        },
        Some(&serde_json::json!({"estado": "BORRADOR"}).to_string()),
        Some(&serde_json::json!({"estado": "CERRADO", "recibos_congelados": recibos_count}).to_string()),
        "SISTEMA_LOCAL",
    )?;

    tx.commit()?;
    obtener_resumen_nomina_periodo(conn, periodo_id)
}
