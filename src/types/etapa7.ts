import type { EsquemaPago, ModalidadSueldo, PatronEmpleado } from "./nucleo";

export type SituacionOperativa =
  | "DISPONIBLE"
  | "CUBRIENDO_SUCURSAL"
  | "NO_DISPONIBLE"
  | "BAJA";

export type EstadoCobertura = "PROGRAMADA" | "ACTIVA" | "FINALIZADA" | "CANCELADA";

export interface CoberturaItem {
  id: number;
  empleado_id: number;
  numero_empleado: string;
  nombre_completo: string;
  patron: PatronEmpleado;
  sucursal_origen_id: number;
  sucursal_origen_nombre: string;
  sucursal_destino_id: number;
  sucursal_destino_nombre: string;
  fecha_inicio: string;
  fecha_fin: string;
  motivo: string;
  observaciones: string;
  estado: EstadoCobertura;
  usuario_responsable: string;
  created_at: string;
}

export interface MovimientoPersonalItem {
  id: number;
  empleado_id: number;
  numero_empleado: string;
  nombre_completo: string;
  tipo_movimiento:
    | "ALTA"
    | "BAJA"
    | "REINGRESO"
    | "CAMBIO_SUCURSAL"
    | "CAMBIO_PUESTO"
    | "CAMBIO_PATRON";
  sucursal_origen_id: number | null;
  sucursal_origen_nombre: string | null;
  sucursal_destino_id: number | null;
  sucursal_destino_nombre: string | null;
  puesto_anterior: string | null;
  puesto_nuevo: string | null;
  patron_anterior: string | null;
  patron_nuevo: string | null;
  fecha_movimiento: string;
  motivo: string;
  observaciones: string;
  usuario_responsable: string;
  created_at: string;
}

export interface EmpleadoTarjetaTablero {
  id: number;
  numero_empleado: string;
  nombre_completo: string;
  puesto: string;
  patron: PatronEmpleado;
  sucursal_adscripcion_id: number;
  sucursal_adscripcion_nombre: string;
  sucursal_operativa_id: number;
  sucursal_operativa_nombre: string;
  estado_empleado: "ACTIVO" | "BAJA";
  es_cobertura_externa: boolean;
  cubriendo_en_otra: boolean;
  cobertura_activa: CoberturaItem | null;
  situacion_operativa: SituacionOperativa;
  motivo_situacion_corto: string;
  tiene_restriccion: boolean;
}

export interface SucursalColumnaTablero {
  id: number;
  codigo: string;
  nombre: string;
  direccion: string;
  activa: boolean;
  adscritos_count: number;
  cubriendo_aqui_count: number;
  cubriendo_afuera_count: number;
  disponibles_count: number;
  no_disponibles_count: number;
  tarjetas: EmpleadoTarjetaTablero[];
  personal_prestado_afuera: EmpleadoTarjetaTablero[];
}

export interface TableroDistribucion {
  fecha_referencia: string;
  total_empleados_activos: number;
  total_en_cobertura: number;
  total_no_disponibles: number;
  sucursales: SucursalColumnaTablero[];
  coberturas_activas_y_programadas: CoberturaItem[];
}

export interface RegistrarCoberturaInput {
  empleado_id: number;
  sucursal_destino_id: number;
  fecha_inicio: string;
  fecha_fin: string;
  motivo: string;
  observaciones: string;
}

export interface MoverEmpleadoPermanenteInput {
  empleado_id: number;
  sucursal_destino_id: number;
  puesto_nuevo?: string | null;
  patron_nuevo?: PatronEmpleado | null;
  fecha_movimiento: string;
  motivo: string;
  observaciones: string;
}

export interface ReingresarEmpleadoInput {
  empleado_id: number;
  fecha_reingreso: string;
  sucursal_id: number;
  patron: PatronEmpleado;
  puesto: string;
  esquema_pago: EsquemaPago;
  monto_tarjeta_fijo_centavos: number;
  modalidad_sueldo: ModalidadSueldo;
  tarifa_hora_centavos: number;
  sueldo_base_centavos: number;
  dias_periodo_referencia: number | null;
  motivo: string;
  observaciones: string;
}

export type CategoriaAcontecimiento =
  | "MOVIMIENTO_LABORAL"
  | "INCIDENCIA_LABORAL"
  | "SITUACION_ADMINISTRATIVA"
  | "INFORMACION_ECONOMICA"
  | "OTRO";

export interface DocumentoAdjunto {
  id: number;
  acontecimiento_id: number;
  nombre_archivo: string;
  mime_type: string;
  tamano_bytes: number;
  subido_por: string;
  created_at: string;
}

export interface AcontecimientoDetalle {
  id: number;
  empleado_id: number;
  fecha_acontecimiento: string;
  categoria: CategoriaAcontecimiento;
  subtipo: string;
  titulo: string;
  descripcion: string;
  motivo: string;
  observaciones: string;
  origen: "AUTOMATICO" | "MANUAL";
  es_sensible: boolean;
  protegido_sensible: boolean;
  usuario_responsable: string;
  fuente_tabla: string | null;
  fuente_id: number | null;
  created_at: string;
  documentos: DocumentoAdjunto[];
}

export interface ExpedienteEmpleado {
  empleado_id: number;
  numero_empleado: string;
  nombre_completo: string;
  sucursal_nombre: string;
  puesto: string;
  patron: PatronEmpleado;
  estado: "ACTIVO" | "BAJA";
  cobertura_activa: CoberturaItem | null;
  movimientos: MovimientoPersonalItem[];
  acontecimientos: AcontecimientoDetalle[];
  total_automaticos: number;
  total_manuales: number;
  total_sensibles_ocultos: number;
}

export interface DocumentoAdjuntoInput {
  nombre_archivo: string;
  bytes: number[];
  mime_type?: string | null;
}

export interface CrearAcontecimientoManualInput {
  empleado_id: number;
  fecha_acontecimiento: string;
  categoria: CategoriaAcontecimiento;
  subtipo: string;
  titulo: string;
  descripcion: string;
  motivo: string;
  observaciones: string;
  es_sensible: boolean;
  documento?: DocumentoAdjuntoInput | null;
}

export interface DocumentoDescarga {
  nombre_archivo: string;
  mime_type: string;
  bytes: number[];
}
