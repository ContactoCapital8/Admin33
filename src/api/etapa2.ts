import { invoke } from "@tauri-apps/api/core";
import type {
  CrearIncidenciaInput,
  CrearPeriodoInput,
  CrearPrestamoInput,
  EstadoCuentaPrestamo,
  IncidenciaDetalle,
  PegadoPreview,
  Periodo,
  PrestamoResumen,
  RegistrarAbonoInput,
} from "../types/etapa2";

export const apiEtapa2 = {
  listarPeriodos: () => invoke<Periodo[]>("listar_periodos"),
  crearPeriodo: (input: CrearPeriodoInput) => invoke<Periodo>("crear_periodo", { input }),

  listarIncidenciasPeriodo: (
    periodoId: number,
    sucursalId: number | null,
    empleadoId: number | null
  ) =>
    invoke<IncidenciaDetalle[]>("listar_incidencias_periodo", {
      periodoId,
      sucursalId,
      empleadoId,
    }),
  crearIncidencia: (input: CrearIncidenciaInput) =>
    invoke<IncidenciaDetalle>("crear_incidencia", { input }),
  eliminarIncidencia: (incidenciaId: number, motivo: string) =>
    invoke<void>("eliminar_incidencia", { incidenciaId, motivo }),
  previsualizarPegadoIncidencias: (periodoId: number, textoTabla: string) =>
    invoke<PegadoPreview>("previsualizar_pegado_incidencias", { periodoId, textoTabla }),
  confirmarPegadoIncidencias: (periodoId: number, textoTabla: string) =>
    invoke<number>("confirmar_pegado_incidencias", { periodoId, textoTabla }),

  listarPrestamos: (empleadoId: number | null, estado: string | null) =>
    invoke<PrestamoResumen[]>("listar_prestamos", { empleadoId, estado }),
  crearPrestamo: (input: CrearPrestamoInput) =>
    invoke<PrestamoResumen>("crear_prestamo", { input }),
  pausarPrestamo: (prestamoId: number, motivo: string) =>
    invoke<PrestamoResumen>("pausar_prestamo", { prestamoId, motivo }),
  reanudarPrestamo: (prestamoId: number, motivo: string) =>
    invoke<PrestamoResumen>("reanudar_prestamo", { prestamoId, motivo }),
  registrarAbonoDirecto: (input: RegistrarAbonoInput) =>
    invoke<EstadoCuentaPrestamo>("registrar_abono_directo", { input }),
  obtenerEstadoCuentaPrestamo: (prestamoId: number) =>
    invoke<EstadoCuentaPrestamo>("obtener_estado_cuenta_prestamo", { prestamoId }),
};
