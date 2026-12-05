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
    pub tipo_recibo: String,
    pub patron_usado: String,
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
    monto_tarjeta_referencia_centavos: i64,
) -> AppResult<(i64, i64)> {
    if neto_centavos <= 0 {
        return Ok((0, 0));
    }
    match esquema_pago {
        "EFECTIVO" => Ok((0, neto_centavos)),
        "TARJETA" => Ok((neto_centavos, 0)),
        "MIXTO" => {
            if monto_tarjeta_referencia_centavos <= 0 {
                return Err(AppError::ReglaNegocio(
                    "Empleado MIXTO sin monto fijo de tarjeta configurado".into(),
                ));
            }
            let tarjeta = neto_centavos.min(monto_tarjeta_referencia_centavos);
            let efectivo = neto_centavos - tarjeta;
            Ok((tarjeta, efectivo))
        }
        "MIXTO_VARIABLE" => {
            let tarjeta_req = monto_tarjeta_referencia_centavos.max(0);
            let tarjeta = neto_centavos.min(tarjeta_req);
            let efectivo = neto_centavos - tarjeta;
            Ok((tarjeta, efectivo))
        }
        other => Err(AppError::Validacion(format!(
            "Esquema de pago desconocido '{other}'"
        ))),
    }
}

/// Convierte incidencia individual en partida de recibo (compartido por recibo ORDINARIO y HORAS_EXTRA).
fn construir_partida_incidencia(
    inc_id: i64,
    tipo: &str,
    cant_cent: i64,
    monto_exp: i64,
    desc: &str,
    sueldo_diario_centavos: i64,
    tarifa_hora_centavos: i64,
    dias_ausencia_centesimas: &mut i64,
) -> AppResult<Option<(String, String, String, i64, Option<i64>)>> {
    let nota = if desc.is_empty() {
        String::new()
    } else {
        format!(" ({desc})")
    };
    let res = match tipo {
        "FALTA" | "PERMISO_SIN_GOCE" => {
            *dias_ausencia_centesimas += cant_cent;
            let monto = if monto_exp > 0 {
                monto_exp
            } else {
                prorratear_centavos(sueldo_diario_centavos, cant_cent, 100)?
            };
            let cat = if tipo == "FALTA" {
                "FALTA"
            } else {
                "PERMISO_SIN_GOCE"
            };
            Some((
                "DEDUCCION".into(),
                cat.into(),
                format!("{tipo}{nota}"),
                monto,
                Some(inc_id),
            ))
        }
        "INCAPACIDAD" => {
            *dias_ausencia_centesimas += cant_cent;
            if monto_exp > 0 {
                Some((
                    "DEDUCCION".into(),
                    "DESCUENTO".into(),
                    format!("Incapacidad{nota}"),
                    monto_exp,
                    Some(inc_id),
                ))
            } else {
                None
            }
        }
        "RETARDO" => (monto_exp > 0).then(|| {
            (
                "DEDUCCION".into(),
                "RETARDO".into(),
                format!("Retardo{nota}"),
                monto_exp,
                Some(inc_id),
            )
        }),
        "HORA_EXTRA" => {
            let monto = if monto_exp > 0 {
                monto_exp
            } else {
                prorratear_centavos(sueldo_diario_centavos, cant_cent, 400)?
            };
            Some((
                "PERCEPCION".into(),
                "HORA_EXTRA".into(),
                format!("Horas extra{nota}"),
                monto,
                Some(inc_id),
            ))
        }
        "HORA_EXTRA_SEPARADA" => {
            let monto = if monto_exp > 0 {
                monto_exp
            } else if tarifa_hora_centavos > 0 {
                prorratear_centavos(tarifa_hora_centavos, cant_cent, 100)?
            } else {
                prorratear_centavos(sueldo_diario_centavos, cant_cent, 400)?
            };
            Some((
                "PERCEPCION".into(),
                "HORA_EXTRA_SEPARADA".into(),
                if desc.is_empty() {
                    "Horas extra (vale separado)".into()
                } else {
                    desc.to_string()
                },
                monto,
                Some(inc_id),
            ))
        }
        "PRIMA_DOMINICAL" => Some((
            "PERCEPCION".into(),
            "PRIMA_DOMINICAL".into(),
            if desc.is_empty() {
                "Prima dominical".into()
            } else {
                desc.to_string()
            },
            monto_exp,
            Some(inc_id),
        )),
        "APOYO" => Some((
            "PERCEPCION".into(),
            "APOYO".into(),
            if desc.is_empty() {
                "Apoyo".into()
            } else {
                desc.to_string()
            },
            monto_exp,
            Some(inc_id),
        )),
        "DESAYUNO" => Some((
            "PERCEPCION".into(),
            "DESAYUNO".into(),
            if desc.is_empty() {
                "Desayuno".into()
            } else {
                desc.to_string()
            },
            monto_exp,
            Some(inc_id),
        )),
        "VACACIONES" => {
            let monto = if monto_exp > 0 {
                monto_exp
            } else {
                prorratear_centavos(sueldo_diario_centavos, cant_cent, 100)?
            };
            Some((
                "PERCEPCION".into(),
                "VACACIONES".into(),
                format!("Vacaciones{nota}"),
                monto,
                Some(inc_id),
            ))
        }
        "BONO" => Some((
            "PERCEPCION".into(),
            "BONO".into(),
            if desc.is_empty() {
                "Bono".into()
            } else {
                desc.to_string()
            },
            monto_exp,
            Some(inc_id),
        )),
        "FONACOT" => Some((
            "DEDUCCION".into(),
            "FONACOT".into(),
            if desc.is_empty() {
                "FONACOT".into()
            } else {
                desc.to_string()
            },
            monto_exp,
            Some(inc_id),
        )),
        "INFONAVIT" => Some((
            "DEDUCCION".into(),
            "INFONAVIT".into(),
            if desc.is_empty() {
                "INFONAVIT".into()
            } else {
                desc.to_string()
            },
            monto_exp,
            Some(inc_id),
        )),
        "TICKETS" => Some((
            "DEDUCCION".into(),
            "TICKETS".into(),
            if desc.is_empty() {
                "Tickets (crédito personal)".into()
            } else {
                desc.to_string()
            },
            monto_exp,
            Some(inc_id),
        )),
        "FALTANTES" => Some((
            "DEDUCCION".into(),
            "FALTANTES".into(),
            if desc.is_empty() {
                "Faltantes de caja".into()
            } else {
                desc.to_string()
            },
            monto_exp,
            Some(inc_id),
        )),
        "DESCUENTO" => Some((
            "DEDUCCION".into(),
            "DESCUENTO".into(),
            if desc.is_empty() {
                "Descuento".into()
            } else {
                desc.to_string()
            },
            monto_exp,
            Some(inc_id),
        )),
        _ => None,
    };
    Ok(res)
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
        "SELECT id, numero_empleado, nombre_completo, sucursal_id, patron, fecha_ingreso, fecha_baja,
                estado, esquema_pago, monto_tarjeta_fijo_centavos, modalidad_sueldo, tarifa_hora_centavos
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
        patron: String,
        fecha_ingreso: String,
        fecha_baja: Option<String>,
        esquema_pago: String,
        monto_tarjeta_fijo_centavos: i64,
        modalidad_sueldo: String,
        tarifa_hora_centavos: i64,
    }

    let emp_rows = emp_stmt.query_map(params![periodo.fecha_fin, periodo.fecha_inicio], |r| {
        Ok(EmpRow {
            id: r.get(0)?,
            numero_empleado: r.get(1)?,
            nombre_completo: r.get(2)?,
            sucursal_id: r.get(3)?,
            patron: r.get(4)?,
            fecha_ingreso: r.get(5)?,
            fecha_baja: r.get(6)?,
            esquema_pago: r.get(8)?,
            monto_tarjeta_fijo_centavos: r.get(9)?,
            modalidad_sueldo: r.get(10)?,
            tarifa_hora_centavos: r.get(11)?,
        })
    })?;

    let mut empleados = Vec::new();
    for r in emp_rows {
        empleados.push(r?);
    }
    drop(emp_stmt);

    // Cargar dispersiones variables de tarjeta capturadas para este periodo.
    let mut dispersiones_tarjeta: std::collections::HashMap<i64, i64> =
        std::collections::HashMap::new();
    {
        let mut disp_stmt = conn.prepare(
            "SELECT empleado_id, tarjeta_centavos
             FROM dispersion_tarjeta_periodo
             WHERE periodo_id = ?1",
        )?;
        let disp_rows = disp_stmt.query_map(params![periodo_id], |r| {
            Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?))
        })?;
        for row in disp_rows {
            let (eid, tarjeta) = row?;
            dispersiones_tarjeta.insert(eid, tarjeta);
        }
    }

    // Conservar ajustes manuales auditados existentes por (empleado, tipo_recibo) antes de regenerar el borrador.
    #[derive(Clone)]
    struct AjusteManualGuardado {
        naturaleza: String,
        concepto: String,
        monto_centavos: i64,
        motivo_ajuste: String,
    }
    let mut ajustes_previos: std::collections::HashMap<(i64, String), Vec<AjusteManualGuardado>> =
        std::collections::HashMap::new();
    {
        let mut aj_stmt = conn.prepare(
            "SELECT r.empleado_id, r.tipo_recibo, rp.naturaleza, rp.concepto, rp.monto_centavos, rp.motivo_ajuste
             FROM recibo_partidas rp
             JOIN recibos r ON r.id = rp.recibo_id
             WHERE r.periodo_id = ?1 AND rp.es_ajuste_manual = 1",
        )?;
        let aj_rows = aj_stmt.query_map(params![periodo_id], |r| {
            Ok((
                (r.get::<_, i64>(0)?, r.get::<_, String>(1)?),
                AjusteManualGuardado {
                    naturaleza: r.get(2)?,
                    concepto: r.get(3)?,
                    monto_centavos: r.get(4)?,
                    motivo_ajuste: r.get::<_, Option<String>>(5)?.unwrap_or_default(),
                },
            ))
        })?;
        for row in aj_rows {
            let (clave, aj) = row?;
            ajustes_previos.entry(clave).or_default().push(aj);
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

        // Leer incidencias del empleado y separar ORDINARIO vs vale separado HORAS_EXTRA.
        struct IncidenciaRow {
            id: i64,
            tipo: String,
            recibo_destino: String,
            cantidad_centesimas: i64,
            monto_centavos: i64,
            descripcion: String,
        }
        let mut incidencias_ord = Vec::new();
        let mut incidencias_he = Vec::new();
        {
            let mut inc_stmt = tx.prepare(
                "SELECT id, tipo, recibo_destino, cantidad_centesimas, monto_centavos, descripcion
                 FROM incidencias
                 WHERE empleado_id = ?1 AND periodo_id = ?2
                 ORDER BY fecha ASC, id ASC",
            )?;
            let inc_rows = inc_stmt.query_map(params![emp.id, periodo_id], |r| {
                Ok(IncidenciaRow {
                    id: r.get(0)?,
                    tipo: r.get(1)?,
                    recibo_destino: r.get(2)?,
                    cantidad_centesimas: r.get(3)?,
                    monto_centavos: r.get(4)?,
                    descripcion: r.get(5)?,
                })
            })?;
            for row in inc_rows {
                let item = row?;
                if item.recibo_destino == "HORAS_EXTRA" || item.tipo == "HORA_EXTRA_SEPARADA" {
                    incidencias_he.push(item);
                } else {
                    incidencias_ord.push(item);
                }
            }
        }

        // 1. Sueldo base ordinario: automático por Horas × Tarifa (POR_HORA) o fijo/proporcional (FIJO_PERIODO).
        let dias_cubiertos = (fin_ef - inicio_ef).num_days() + 1;
        let dias_rango_periodo = (p_fin - p_inicio).num_days() + 1;
        let sueldo_periodo = if emp.modalidad_sueldo == "POR_HORA" {
            let mut horas_tot_cent = 0i64;
            let mut primera_inc_horas: Option<i64> = None;
            for item in incidencias_ord.iter().filter(|i| i.tipo == "HORAS_TRABAJADAS") {
                horas_tot_cent += item.cantidad_centesimas;
                if primera_inc_horas.is_none() {
                    primera_inc_horas = Some(item.id);
                }
            }
            if horas_tot_cent > 0 {
                let prod = (horas_tot_cent as i128) * (emp.tarifa_hora_centavos as i128);
                let monto_horas = ((prod + 50) / 100) as i64;
                let hrs_entero = horas_tot_cent / 100;
                let hrs_dec = horas_tot_cent % 100;
                let tarifa_ent = emp.tarifa_hora_centavos / 100;
                let tarifa_dec = emp.tarifa_hora_centavos % 100;
                partidas.push(NuevaPartida {
                    naturaleza: "PERCEPCION".into(),
                    categoria: "HORAS_TRABAJADAS".into(),
                    concepto: format!(
                        "Horas trabajadas ({hrs_entero}.{hrs_dec:02} hrs x ${tarifa_ent}.{tarifa_dec:02})"
                    ),
                    monto_centavos: monto_horas,
                    incidencia_id: primera_inc_horas,
                    es_ajuste_manual: false,
                    motivo_ajuste: None,
                });
                monto_horas
            } else {
                alertas.push(NuevaAlerta {
                    empleado_id: emp.id,
                    severidad: "ADVERTENCIA".into(),
                    codigo: "HORAS_NO_CAPTURADAS".into(),
                    mensaje: format!(
                        "Empleado {} ({}) es POR_HORA pero no tiene horas trabajadas capturadas en el periodo",
                        emp.numero_empleado, emp.nombre_completo
                    ),
                });
                partidas.push(NuevaPartida {
                    naturaleza: "PERCEPCION".into(),
                    categoria: "HORAS_TRABAJADAS".into(),
                    concepto: "Horas trabajadas (0.00 hrs pendientes)".into(),
                    monto_centavos: 0,
                    incidencia_id: None,
                    es_ajuste_manual: false,
                    motivo_ajuste: None,
                });
                0
            }
        } else {
            let sueldo_fijo = if dias_cubiertos >= dias_rango_periodo {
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
                monto_centavos: sueldo_fijo,
                incidencia_id: None,
                es_ajuste_manual: false,
                motivo_ajuste: None,
            });
            sueldo_fijo
        };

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

        // 3. Incidencias ordinarias del periodo.
        let mut dias_ausencia_centesimas: i64 = 0;
        for item in &incidencias_ord {
            if item.tipo == "HORAS_TRABAJADAS" {
                if emp.modalidad_sueldo != "POR_HORA" {
                    let monto = if item.monto_centavos > 0 {
                        item.monto_centavos
                    } else if emp.tarifa_hora_centavos > 0 {
                        ((item.cantidad_centesimas as i128 * emp.tarifa_hora_centavos as i128 + 50)
                            / 100) as i64
                    } else {
                        0
                    };
                    if monto > 0 {
                        partidas.push(NuevaPartida {
                            naturaleza: "PERCEPCION".into(),
                            categoria: "HORAS_TRABAJADAS".into(),
                            concepto: if item.descripcion.is_empty() {
                                "Horas adicionales".into()
                            } else {
                                item.descripcion.clone()
                            },
                            monto_centavos: monto,
                            incidencia_id: Some(item.id),
                            es_ajuste_manual: false,
                            motivo_ajuste: None,
                        });
                    }
                }
                continue;
            }

            if let Some((nat, cat, conc, monto, inc_opt)) = construir_partida_incidencia(
                item.id,
                &item.tipo,
                item.cantidad_centesimas,
                item.monto_centavos,
                &item.descripcion,
                salario.sueldo_diario_centavos,
                emp.tarifa_hora_centavos,
                &mut dias_ausencia_centesimas,
            )? {
                partidas.push(NuevaPartida {
                    naturaleza: nat,
                    categoria: cat,
                    concepto: conc,
                    monto_centavos: monto,
                    incidencia_id: inc_opt,
                    es_ajuste_manual: false,
                    motivo_ajuste: None,
                });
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

        // 5. Reinyectar ajustes manuales auditados previos del borrador ordinario si existían.
        if let Some(ajustes) = ajustes_previos.get(&(emp.id, "ORDINARIO".to_string())) {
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

        let tarjeta_variable_ref = dispersiones_tarjeta.get(&emp.id).copied().unwrap_or(0);
        let tarjeta_ref = if emp.esquema_pago == "MIXTO_VARIABLE" {
            tarjeta_variable_ref
        } else {
            emp.monto_tarjeta_fijo_centavos
        };
        let (pago_tarjeta, pago_efectivo) =
            separar_esquema_pago(neto, &emp.esquema_pago, tarjeta_ref)?;

        if emp.esquema_pago == "MIXTO_VARIABLE" && tarjeta_variable_ref > 0 {
            if neto < 0 {
                alertas.push(NuevaAlerta {
                    empleado_id: emp.id,
                    severidad: "CRITICA".into(),
                    codigo: "TARJETA_EXCEDE_SUELDO".into(),
                    mensaje: format!(
                        "Neto negativo ({neto} cts) impide cubrir tarjeta asignada ({tarjeta_variable_ref} cts)"
                    ),
                });
            } else if tarjeta_variable_ref > neto {
                alertas.push(NuevaAlerta {
                    empleado_id: emp.id,
                    severidad: "ADVERTENCIA".into(),
                    codigo: "TARJETA_EXCEDE_SUELDO".into(),
                    mensaje: format!(
                        "Tarjeta capturada ({tarjeta_variable_ref} cts) excede el neto ordinario ({neto} cts); ajustada a {pago_tarjeta} cts"
                    ),
                });
            }
        }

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
        if total_deducciones > total_percepciones || (sueldo_periodo > 0 && total_deducciones > sueldo_periodo) {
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

        // Comparar variación > 20% contra último recibo ORDINARIO CERRADO anterior.
        let neto_anterior_opt: Option<i64> = tx
            .query_row(
                "SELECT r.neto_centavos
                 FROM recibos r
                 JOIN periodos p ON p.id = r.periodo_id
                 WHERE r.empleado_id = ?1 AND r.tipo_recibo = 'ORDINARIO'
                   AND p.estado = 'CERRADO' AND p.fecha_fin < ?2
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
                periodo_id, empleado_id, tipo_recibo, patron_usado, sucursal_id, salario_historial_id,
                sueldo_base_usado_centavos, sueldo_diario_usado_centavos, esquema_pago_usado,
                total_percepciones_centavos, total_deducciones_centavos, neto_centavos,
                pago_tarjeta_centavos, pago_efectivo_centavos, congelado, estado_calculo
             ) VALUES (?1, ?2, 'ORDINARIO', ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 0, ?14)",
            params![
                periodo_id,
                emp.id,
                emp.patron,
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

        // 6. Recibo separado de HORAS_EXTRA (en EFECTIVO), si existen incidencias o ajustes dirigidos a HORAS_EXTRA.
        let ajustes_he = ajustes_previos
            .get(&(emp.id, "HORAS_EXTRA".to_string()))
            .cloned()
            .unwrap_or_default();
        if !incidencias_he.is_empty() || !ajustes_he.is_empty() {
            let mut partidas_he: Vec<NuevaPartida> = Vec::new();
            let mut alertas_he: Vec<NuevaAlerta> = Vec::new();
            let mut dummy_ausencia = 0i64;
            for item in &incidencias_he {
                if let Some((nat, cat, conc, monto, inc_opt)) = construir_partida_incidencia(
                    item.id,
                    &item.tipo,
                    item.cantidad_centesimas,
                    item.monto_centavos,
                    &item.descripcion,
                    salario.sueldo_diario_centavos,
                    emp.tarifa_hora_centavos,
                    &mut dummy_ausencia,
                )? {
                    partidas_he.push(NuevaPartida {
                        naturaleza: nat,
                        categoria: cat,
                        concepto: conc,
                        monto_centavos: monto,
                        incidencia_id: inc_opt,
                        es_ajuste_manual: false,
                        motivo_ajuste: None,
                    });
                }
            }
            for aj in ajustes_he {
                partidas_he.push(NuevaPartida {
                    naturaleza: aj.naturaleza,
                    categoria: "AJUSTE_AUDITADO".into(),
                    concepto: aj.concepto,
                    monto_centavos: aj.monto_centavos,
                    incidencia_id: None,
                    es_ajuste_manual: true,
                    motivo_ajuste: Some(aj.motivo_ajuste),
                });
            }

            if !partidas_he.is_empty() {
                let perc_he: i64 = partidas_he
                    .iter()
                    .filter(|p| p.naturaleza == "PERCEPCION")
                    .map(|p| p.monto_centavos)
                    .sum();
                let ded_he: i64 = partidas_he
                    .iter()
                    .filter(|p| p.naturaleza == "DEDUCCION")
                    .map(|p| p.monto_centavos)
                    .sum();
                let neto_he = perc_he - ded_he;
                let efectivo_he = neto_he.max(0);

                if neto_he < 0 {
                    alertas_he.push(NuevaAlerta {
                        empleado_id: emp.id,
                        severidad: "CRITICA".into(),
                        codigo: "NETO_NEGATIVO".into(),
                        mensaje: format!(
                            "Vale separado de Horas Extra con neto negativo: {neto_he} centavos"
                        ),
                    });
                }

                let estado_he = if alertas_he.is_empty() {
                    "CALCULADO"
                } else {
                    "CON_ALERTAS"
                };

                tx.execute(
                    "INSERT INTO recibos (
                        periodo_id, empleado_id, tipo_recibo, patron_usado, sucursal_id, salario_historial_id,
                        sueldo_base_usado_centavos, sueldo_diario_usado_centavos, esquema_pago_usado,
                        total_percepciones_centavos, total_deducciones_centavos, neto_centavos,
                        pago_tarjeta_centavos, pago_efectivo_centavos, congelado, estado_calculo
                     ) VALUES (?1, ?2, 'HORAS_EXTRA', ?3, ?4, ?5, 0, ?6, 'EFECTIVO', ?7, ?8, ?9, 0, ?10, 0, ?11)",
                    params![
                        periodo_id,
                        emp.id,
                        emp.patron,
                        emp.sucursal_id,
                        salario.id,
                        salario.sueldo_diario_centavos,
                        perc_he,
                        ded_he,
                        neto_he,
                        efectivo_he,
                        estado_he
                    ],
                )?;
                let recibo_he_id = tx.last_insert_rowid();

                for p in &partidas_he {
                    tx.execute(
                        "INSERT INTO recibo_partidas (
                            recibo_id, naturaleza, categoria, concepto, monto_centavos,
                            incidencia_id, prestamo_abono_id, es_ajuste_manual, motivo_ajuste
                         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, ?7, ?8)",
                        params![
                            recibo_he_id,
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

                for a in &alertas_he {
                    tx.execute(
                        "INSERT INTO alertas_nomina (
                            periodo_id, empleado_id, recibo_id, severidad, codigo, mensaje
                         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                        params![
                            periodo_id,
                            a.empleado_id,
                            recibo_he_id,
                            a.severidad,
                            a.codigo,
                            a.mensaje
                        ],
                    )?;
                }
            }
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
        "SELECT r.id, r.periodo_id, r.empleado_id, r.tipo_recibo, r.patron_usado,
                e.numero_empleado, e.nombre_completo,
                r.sucursal_id, s.nombre, r.salario_historial_id,
                r.sueldo_base_usado_centavos, r.sueldo_diario_usado_centavos,
                r.esquema_pago_usado, r.total_percepciones_centavos, r.total_deducciones_centavos,
                r.neto_centavos, r.pago_tarjeta_centavos, r.pago_efectivo_centavos,
                r.congelado, r.estado_calculo, r.calculado_at
         FROM recibos r
         JOIN empleados e ON e.id = r.empleado_id
         JOIN sucursales s ON s.id = r.sucursal_id
         WHERE r.periodo_id = ?1
         ORDER BY r.patron_usado ASC, s.nombre ASC, e.nombre_completo ASC, (r.tipo_recibo = 'ORDINARIO') DESC",
    )?;
    let rec_rows = rec_stmt.query_map(params![periodo_id], |row| {
        Ok(ReciboNomina {
            id: row.get(0)?,
            periodo_id: row.get(1)?,
            empleado_id: row.get(2)?,
            tipo_recibo: row.get(3)?,
            patron_usado: row.get(4)?,
            numero_empleado: row.get(5)?,
            nombre_completo: row.get(6)?,
            sucursal_id: row.get(7)?,
            sucursal_nombre: row.get(8)?,
            salario_historial_id: row.get(9)?,
            sueldo_base_usado_centavos: row.get(10)?,
            sueldo_diario_usado_centavos: row.get(11)?,
            esquema_pago_usado: row.get(12)?,
            total_percepciones_centavos: row.get(13)?,
            total_deducciones_centavos: row.get(14)?,
            neto_centavos: row.get(15)?,
            pago_tarjeta_centavos: row.get(16)?,
            pago_efectivo_centavos: row.get(17)?,
            congelado: row.get::<_, i64>(18)? == 1,
            estado_calculo: row.get(19)?,
            calculado_at: row.get(20)?,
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
            "SELECT r.id, r.periodo_id, r.empleado_id, r.tipo_recibo, r.patron_usado,
                    e.numero_empleado, e.nombre_completo,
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
                    tipo_recibo: row.get(3)?,
                    patron_usado: row.get(4)?,
                    numero_empleado: row.get(5)?,
                    nombre_completo: row.get(6)?,
                    sucursal_id: row.get(7)?,
                    sucursal_nombre: row.get(8)?,
                    salario_historial_id: row.get(9)?,
                    sueldo_base_usado_centavos: row.get(10)?,
                    sueldo_diario_usado_centavos: row.get(11)?,
                    esquema_pago_usado: row.get(12)?,
                    total_percepciones_centavos: row.get(13)?,
                    total_deducciones_centavos: row.get(14)?,
                    neto_centavos: row.get(15)?,
                    pago_tarjeta_centavos: row.get(16)?,
                    pago_efectivo_centavos: row.get(17)?,
                    congelado: row.get::<_, i64>(18)? == 1,
                    estado_calculo: row.get(19)?,
                    calculado_at: row.get(20)?,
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
