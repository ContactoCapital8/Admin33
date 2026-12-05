import { invoke } from "@tauri-apps/api/core";
import type {
  AgendaEvento,
  AgendaResumenRango,
  GuardarEventoAgendaInput,
  ProgramarVacacionesInput,
  ReprogramarVacacionesInput,
  TableroVacacionesResumen,
  VacacionPlanDetalle,
} from "../types/etapa8";

export const apiEtapa8 = {
  obtenerAgendaRango: (
    fechaDesde: string,
    fechaHasta: string,
    sucursalId?: number | null,
    empleadoId?: number | null
  ) =>
    invoke<AgendaResumenRango>("obtener_agenda_rango", {
      fechaDesde,
      fechaHasta,
      sucursalId: sucursalId ?? null,
      empleadoId: empleadoId ?? null,
    }),

  guardarEventoAgenda: (input: GuardarEventoAgendaInput) =>
    invoke<AgendaEvento>("guardar_evento_agenda", { input }),

  actualizarEstadoOFechaAgenda: (
    id: number,
    fechaInicio?: string | null,
    fechaFin?: string | null,
    estado?: string | null
  ) =>
    invoke<AgendaEvento>("actualizar_estado_o_fecha_agenda", {
      id,
      fechaInicio: fechaInicio ?? null,
      fechaFin: fechaFin ?? null,
      estado: estado ?? null,
    }),

  eliminarEventoAgenda: (id: number) =>
    invoke<void>("eliminar_evento_agenda", { id }),

  ejecutarMovimientoDesdeAgenda: (eventoId: number) =>
    invoke<AgendaEvento>("ejecutar_movimiento_desde_agenda", { eventoId }),

  obtenerPlanificacionVacaciones: (
    anio?: number | null,
    sucursalId?: number | null
  ) =>
    invoke<TableroVacacionesResumen>("obtener_planificacion_vacaciones", {
      anio: anio ?? null,
      sucursalId: sucursalId ?? null,
    }),

  programarVacaciones: (input: ProgramarVacacionesInput) =>
    invoke<VacacionPlanDetalle>("programar_vacaciones", { input }),

  actualizarEstadoVacaciones: (id: number, nuevoEstado: string, motivo: string) =>
    invoke<VacacionPlanDetalle>("actualizar_estado_vacaciones", {
      id,
      nuevoEstado,
      motivo,
    }),

  reprogramarVacaciones: (input: ReprogramarVacacionesInput) =>
    invoke<VacacionPlanDetalle>("reprogramar_vacaciones", { input }),

  sincronizarVacacionesAPeriodo: (vacacionId: number, periodoId: number) =>
    invoke<VacacionPlanDetalle>("sincronizar_vacaciones_a_periodo", {
      vacacionId,
      periodoId,
    }),
};
