export type CategoriaAgenda =
  | "MOVIMIENTO"
  | "VACACIONES"
  | "RECORDATORIO"
  | "TAREA_RH"
  | "REUNION"
  | "CONTRATO"
  | "OTRO";

export type PrioridadAgenda = "BAJA" | "MEDIA" | "ALTA" | "URGENTE";
export type EstadoAgenda = "PENDIENTE" | "EN_PROGRESO" | "COMPLETADA" | "CANCELADA";
export type ColorAgenda = "emerald" | "indigo" | "amber" | "sky" | "rose" | "violet";

export interface AgendaEvento {
  id: number;
  titulo: string;
  descripcion: string;
  categoria: CategoriaAgenda | string;
  prioridad: PrioridadAgenda | string;
  fecha_inicio: string;
  fecha_fin: string;
  hora_inicio: string | null;
  hora_fin: string | null;
  todo_el_dia: boolean;
  estado: EstadoAgenda | string;
  empleado_id: number | null;
  empleado_nombre: string | null;
  numero_empleado: string | null;
  sucursal_id: number | null;
  sucursal_nombre: string | null;
  sucursal_destino_id: number | null;
  sucursal_destino_nombre: string | null;
  tipo_movimiento_plan: "COBERTURA_TEMPORAL" | "TRANSFERENCIA_PERMANENTE" | string | null;
  movimiento_ejecutado_tabla: string | null;
  movimiento_ejecutado_id: number | null;
  color: ColorAgenda | string;
  notas: string;
  usuario_responsable: string;
  created_at: string;
  updated_at: string;
}

export interface AgendaItemUnificado {
  clave: string;
  fuente:
    | "AGENDA_MANUAL"
    | "COBERTURA"
    | "VACACIONES"
    | "MOVIMIENTO_HISTORIAL"
    | "ANIVERSARIO"
    | string;
  fuente_id: number | null;
  editable: boolean;
  titulo: string;
  descripcion: string;
  categoria: CategoriaAgenda | string;
  prioridad: PrioridadAgenda | string;
  fecha_inicio: string;
  fecha_fin: string;
  hora_inicio: string | null;
  hora_fin: string | null;
  todo_el_dia: boolean;
  estado: string;
  empleado_id: number | null;
  empleado_nombre: string | null;
  numero_empleado: string | null;
  sucursal_id: number | null;
  sucursal_nombre: string | null;
  sucursal_destino_id: number | null;
  sucursal_destino_nombre: string | null;
  tipo_movimiento_plan: "COBERTURA_TEMPORAL" | "TRANSFERENCIA_PERMANENTE" | string | null;
  movimiento_ejecutado_id: number | null;
  color: ColorAgenda | string;
  notas: string;
  usuario_responsable: string;
}

export interface AgendaResumenRango {
  fecha_desde: string;
  fecha_hasta: string;
  total_items: number;
  pendientes_count: number;
  movimientos_planificados_count: number;
  vacaciones_count: number;
  coberturas_count: number;
  items: AgendaItemUnificado[];
}

export interface GuardarEventoAgendaInput {
  id?: number | null;
  titulo: string;
  descripcion?: string;
  categoria: CategoriaAgenda;
  prioridad?: PrioridadAgenda;
  fecha_inicio: string;
  fecha_fin?: string | null;
  hora_inicio?: string | null;
  hora_fin?: string | null;
  todo_el_dia?: boolean;
  estado?: EstadoAgenda;
  empleado_id?: number | null;
  sucursal_id?: number | null;
  sucursal_destino_id?: number | null;
  tipo_movimiento_plan?: "COBERTURA_TEMPORAL" | "TRANSFERENCIA_PERMANENTE" | null;
  color?: ColorAgenda;
  notas?: string;
}

export type EstadoVacaciones =
  | "PROGRAMADA"
  | "APROBADA"
  | "EN_CURSO"
  | "COMPLETADA"
  | "CANCELADA";

export interface VacacionPlanDetalle {
  id: number;
  empleado_id: number;
  numero_empleado: string;
  nombre_completo: string;
  puesto: string;
  patron: string;
  sucursal_id: number;
  sucursal_nombre: string;
  anio_correspondiente: number;
  fecha_inicio: string;
  fecha_fin: string;
  dias_solicitados: number;
  prima_vacacional_incluida: boolean;
  estado: EstadoVacaciones | string;
  cubierto_por_empleado_id: number | null;
  cubierto_por_nombre: string | null;
  motivo: string;
  observaciones: string;
  incidencia_sincronizada_id: number | null;
  usuario_responsable: string;
  aprobado_por: string | null;
  traslape_sucursal_count: number;
  traslape_sucursal_nombres: string[];
  created_at: string;
  updated_at: string;
}

export interface SaldoVacacionesEmpleado {
  empleado_id: number;
  numero_empleado: string;
  nombre_completo: string;
  puesto: string;
  patron: string;
  sucursal_id: number;
  sucursal_nombre: string;
  fecha_ingreso: string;
  anios_antiguedad: number;
  dias_derecho_lft: number;
  dias_programados: number;
  dias_disfrutados: number;
  dias_disponibles: number;
  excede_saldo: boolean;
}

export interface TableroVacacionesResumen {
  anio: number;
  fecha_hoy: string;
  total_empleados_activos: number;
  total_planes_activos: number;
  en_curso_hoy_count: number;
  programadas_o_aprobadas_count: number;
  traslapes_sucursal_count: number;
  pendientes_sincronizar_nomina: number;
  saldos: SaldoVacacionesEmpleado[];
  planes: VacacionPlanDetalle[];
}

export interface ProgramarVacacionesInput {
  empleado_id: number;
  fecha_inicio: string;
  fecha_fin: string;
  dias_solicitados: number;
  prima_vacacional_incluida?: boolean;
  aprobar_inmediato?: boolean;
  cubierto_por_empleado_id?: number | null;
  motivo?: string;
  observaciones?: string;
}

export interface ReprogramarVacacionesInput {
  id: number;
  fecha_inicio: string;
  fecha_fin: string;
  dias_solicitados: number;
  cubierto_por_empleado_id?: number | null;
  observaciones?: string;
}
