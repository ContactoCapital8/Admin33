import type { EstadoPeriodo } from "./etapa2";
import type { EsquemaPago, PatronEmpleado } from "./nucleo";

export interface PartidaRecibo {
  id: number;
  recibo_id: number;
  naturaleza: "PERCEPCION" | "DEDUCCION";
  categoria: string;
  concepto: string;
  monto_centavos: number;
  incidencia_id: number | null;
  prestamo_abono_id: number | null;
  es_ajuste_manual: boolean;
  motivo_ajuste: string | null;
}

export interface ReciboNomina {
  id: number;
  periodo_id: number;
  empleado_id: number;
  tipo_recibo: "ORDINARIO" | "HORAS_EXTRA";
  patron_usado: PatronEmpleado;
  numero_empleado: string;
  nombre_completo: string;
  sucursal_id: number;
  sucursal_nombre: string;
  salario_historial_id: number;
  sueldo_base_usado_centavos: number;
  sueldo_diario_usado_centavos: number;
  esquema_pago_usado: EsquemaPago;
  total_percepciones_centavos: number;
  total_deducciones_centavos: number;
  neto_centavos: number;
  pago_tarjeta_centavos: number;
  pago_efectivo_centavos: number;
  congelado: boolean;
  estado_calculo: string;
  calculado_at: string;
}

export interface ReciboConPartidas {
  recibo: ReciboNomina;
  partidas: PartidaRecibo[];
}

export interface AlertaNomina {
  id: number;
  periodo_id: number;
  empleado_id: number;
  numero_empleado: string;
  nombre_completo: string;
  recibo_id: number | null;
  severidad: "CRITICA" | "ADVERTENCIA" | "INFO";
  codigo: string;
  mensaje: string;
  resuelta: boolean;
  nota_resolucion: string;
  created_at: string;
}

export interface ResumenNominaPeriodo {
  periodo_id: number;
  estado_periodo: EstadoPeriodo;
  total_recibos: number;
  total_percepciones_centavos: number;
  total_deducciones_centavos: number;
  total_neto_centavos: number;
  total_tarjeta_centavos: number;
  total_efectivo_centavos: number;
  alertas_criticas_pendientes: number;
  alertas_advertencia_pendientes: number;
  recibos: ReciboNomina[];
  alertas: AlertaNomina[];
}

export interface ConciliacionResumen {
  id: number;
  periodo_id: number;
  nombre_archivo: string;
  origen: "ARCHIVO_XLSX" | "PEGADO_TABLA";
  total_filas: number;
  total_discrepancias: number;
  created_at: string;
}

export interface HallazgoConciliacion {
  id: number;
  conciliacion_id: number;
  empleado_id: number | null;
  numero_empleado_raw: string;
  nombre_raw: string;
  tipo_hallazgo:
    | "PAGO_DOBLE"
    | "CAMBIO_SUELDO_NO_AUTORIZADO"
    | "OMISION_PRESTAMO"
    | "DIFERENCIA_NETO"
    | "EMPLEADO_NO_ENCONTRADO"
    | "FALTANTE_EN_EXCEL"
    | "DISCREPANCIA_CALCULO_HORAS";
  monto_sistema_centavos: number;
  monto_excel_centavos: number;
  detalle: string;
  resuelto: boolean;
}

export interface ConciliacionResultado {
  conciliacion: ConciliacionResumen;
  hallazgos: HallazgoConciliacion[];
}
