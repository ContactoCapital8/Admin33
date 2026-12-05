import type { EsquemaPago, ModalidadSueldo, PatronEmpleado } from "./nucleo";

export interface DispersionTarjetaItem {
  empleado_id: number;
  numero_empleado: string;
  nombre_completo: string;
  sucursal_nombre: string;
  patron: PatronEmpleado;
  esquema_pago: EsquemaPago;
  tarjeta_centavos: number;
  fuente: "MANUAL" | "PLANTILLA_CONTADORA";
  notas: string;
  updated_at: string | null;
}

export interface GuardarDispersionTarjetaInput {
  periodo_id: number;
  empleado_id: number;
  tarjeta_centavos: number;
  notas?: string;
}

export interface PlantillaGeneradaInfo {
  ruta_archivo: string;
  periodo_codigo: string;
  total_empleados: number;
  total_cesar: number;
  total_rocio: number;
}

export interface PlantillaContadoraInput {
  periodo_id: number;
  ruta_xlsx?: string | null;
  archivo_bytes?: number[] | null;
  nombre_archivo?: string | null;
  texto_tabla?: string | null;
  hoja?: string | null;
}

export interface FilaPlantillaPreview {
  linea: number;
  hoja: string;
  numero_empleado: string;
  empleado_id: number | null;
  nombre_empleado: string | null;
  patron: PatronEmpleado | null;
  modalidad_sueldo: ModalidadSueldo | null;
  es_solo_horas_extra: boolean;
  horas_centesimas: number;
  sueldo_excel_centavos: number;
  sueldo_calculado_sistema_centavos: number;
  discrepancia_horas_centavos: number;
  tarjeta_centavos: number;
  prima_dominical_centavos: number;
  vacaciones_centavos: number;
  apoyo_centavos: number;
  desayuno_centavos: number;
  bonos_centavos: number;
  faltas_centavos: number;
  infonavit_centavos: number;
  fonacot_centavos: number;
  prestamo_excel_centavos: number;
  prestamo_sistema_centavos: number;
  tickets_centavos: number;
  faltantes_centavos: number;
  otros_descuentos_centavos: number;
  horas_extra_separadas_centavos: number;
  tickets_horas_extra_centavos: number;
  notas: string;
  es_duplicado: boolean;
  advertencias: string[];
  valida: boolean;
  error: string | null;
}

export interface PlantillaImportPreview {
  periodo_id: number;
  periodo_codigo: string;
  fuente_nombre: string;
  filas: FilaPlantillaPreview[];
  total_filas: number;
  total_validas: number;
  total_errores: number;
  duplicados_detectados: number;
  discrepancias_horas_detectadas: number;
  diferencias_prestamo_detectadas: number;
  total_tarjeta_centavos: number;
  total_vales_horas_extra: number;
}

export interface ResultadoImportPlantilla {
  periodo_id: number;
  dispersiones_actualizadas: number;
  incidencias_creadas: number;
  vales_horas_extra_creados: number;
  advertencias_totales: number;
}
