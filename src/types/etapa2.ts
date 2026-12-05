export type TipoPeriodo = "SEMANAL" | "QUINCENAL" | "MENSUAL" | "ESPECIAL";
export type EstadoPeriodo = "BORRADOR" | "CERRADO";

export type ReciboDestino = "ORDINARIO" | "HORAS_EXTRA";

export type TipoIncidencia =
  | "FALTA"
  | "RETARDO"
  | "PERMISO_CON_GOCE"
  | "PERMISO_SIN_GOCE"
  | "HORA_EXTRA"
  | "HORA_EXTRA_SEPARADA"
  | "HORAS_TRABAJADAS"
  | "BONO"
  | "PRIMA_DOMINICAL"
  | "APOYO"
  | "DESAYUNO"
  | "DESCUENTO"
  | "FONACOT"
  | "INFONAVIT"
  | "TICKETS"
  | "FALTANTES"
  | "INCAPACIDAD"
  | "VACACIONES";

export type TipoPrestamo = "PRESTAMO" | "VALE" | "ANTICIPO";
export type EstadoPrestamo =
  | "ACTIVO"
  | "PAUSADO"
  | "LIQUIDADO"
  | "CONGELADO_BAJA"
  | "CANCELADO";

export interface Periodo {
  id: number;
  codigo: string;
  nombre: string;
  tipo_periodo: TipoPeriodo;
  fecha_inicio: string;
  fecha_fin: string;
  fecha_pago: string;
  dias_periodo: number;
  estado: EstadoPeriodo;
  cerrado_at: string | null;
  cerrado_por: string | null;
  created_at: string;
}

export interface CrearPeriodoInput {
  codigo: string;
  nombre: string;
  tipo_periodo: TipoPeriodo;
  fecha_inicio: string;
  fecha_fin: string;
  fecha_pago: string;
  dias_periodo: number;
}

export interface IncidenciaDetalle {
  id: number;
  empleado_id: number;
  numero_empleado: string;
  nombre_completo: string;
  sucursal_nombre: string;
  periodo_id: number;
  tipo: TipoIncidencia;
  recibo_destino: ReciboDestino;
  fecha: string;
  cantidad_centesimas: number;
  monto_centavos: number;
  descripcion: string;
  origen: "MANUAL" | "EXCEL_PEGADO" | "PLANTILLA_CONTADORA";
  created_at: string;
}

export interface CrearIncidenciaInput {
  empleado_id: number;
  periodo_id: number;
  tipo: string;
  recibo_destino?: ReciboDestino;
  fecha: string;
  cantidad_centesimas: number;
  monto_centavos: number;
  descripcion: string;
}

export interface FilaPegadaPreview {
  linea: number;
  numero_empleado: string;
  empleado_id: number | null;
  nombre_empleado: string | null;
  tipo: string;
  recibo_destino: ReciboDestino;
  fecha: string;
  cantidad_centesimas: number;
  monto_centavos: number;
  descripcion: string;
  valida: boolean;
  error: string | null;
}

export interface PegadoPreview {
  filas: FilaPegadaPreview[];
  total_validas: number;
  total_errores: number;
}

export interface PrestamoResumen {
  id: number;
  empleado_id: number;
  numero_empleado: string;
  nombre_completo: string;
  sucursal_nombre: string;
  folio: string;
  tipo: TipoPrestamo;
  monto_total_centavos: number;
  abono_periodico_centavos: number;
  saldo_pendiente_centavos: number;
  total_abonado_centavos: number;
  fecha_otorgamiento: string;
  estado: EstadoPrestamo;
  motivo_estado: string;
  notas: string;
  created_at: string;
  updated_at: string;
}

export interface PrestamoAbono {
  id: number;
  prestamo_id: number;
  periodo_id: number | null;
  recibo_id: number | null;
  monto_centavos: number;
  saldo_anterior_centavos: number;
  saldo_nuevo_centavos: number;
  origen: string;
  fecha_abono: string;
  congelado: boolean;
  notas: string;
  created_at: string;
}

export interface EstadoCuentaPrestamo {
  prestamo: PrestamoResumen;
  abonos: PrestamoAbono[];
}

export interface CrearPrestamoInput {
  empleado_id: number;
  folio: string | null;
  tipo: TipoPrestamo;
  monto_total_centavos: number;
  abono_periodico_centavos: number;
  fecha_otorgamiento: string;
  notas: string;
}

export interface RegistrarAbonoInput {
  prestamo_id: number;
  monto_centavos: number;
  origen: "PAGO_DIRECTO" | "LIQUIDACION_BAJA" | "AJUSTE";
  fecha_abono: string;
  notas: string;
}

/** Formatea centésimas enteras (ej. 150 -> "1.50", 100 -> "1") sin flotantes. */
export function formatCentesimas(centesimas: number): string {
  const abs = Math.abs(Math.trunc(centesimas));
  const enteros = Math.floor(abs / 100);
  const dec = abs % 100;
  if (dec === 0) return String(enteros);
  return `${enteros}.${String(dec).padStart(2, "0").replace(/0$/, "")}`;
}
