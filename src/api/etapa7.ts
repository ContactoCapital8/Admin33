import { invoke } from "@tauri-apps/api/core";
import type { EmpleadoDetalle } from "../types/nucleo";
import type {
  AcontecimientoDetalle,
  CoberturaItem,
  CrearAcontecimientoManualInput,
  DocumentoAdjunto,
  DocumentoAdjuntoInput,
  DocumentoDescarga,
  ExpedienteEmpleado,
  MoverEmpleadoPermanenteInput,
  MovimientoPersonalItem,
  RegistrarCoberturaInput,
  ReingresarEmpleadoInput,
  TableroDistribucion,
} from "../types/etapa7";

export const apiEtapa7 = {
  reingresarEmpleado: (input: ReingresarEmpleadoInput) =>
    invoke<EmpleadoDetalle>("reingresar_empleado", { input }),

  obtenerTableroDistribucion: (fechaReferencia?: string | null) =>
    invoke<TableroDistribucion>("obtener_tablero_distribucion", {
      fechaReferencia: fechaReferencia ?? null,
    }),
  registrarCoberturaSucursal: (input: RegistrarCoberturaInput) =>
    invoke<CoberturaItem>("registrar_cobertura_sucursal", { input }),
  cerrarCoberturaSucursal: (
    coberturaId: number,
    nuevoEstado: "FINALIZADA" | "CANCELADA",
    motivo: string
  ) =>
    invoke<CoberturaItem>("cerrar_cobertura_sucursal", {
      coberturaId,
      nuevoEstado,
      motivo,
    }),
  moverEmpleadoPermanente: (input: MoverEmpleadoPermanenteInput) =>
    invoke<MovimientoPersonalItem>("mover_empleado_permanente", { input }),

  obtenerExpedienteEmpleado: (empleadoId: number, ordenAsc = false) =>
    invoke<ExpedienteEmpleado>("obtener_expediente_empleado", {
      empleadoId,
      ordenAsc,
    }),
  crearAcontecimientoManual: (input: CrearAcontecimientoManualInput) =>
    invoke<AcontecimientoDetalle>("crear_acontecimiento_manual", { input }),
  adjuntarDocumentoAcontecimiento: (
    acontecimientoId: number,
    documento: DocumentoAdjuntoInput
  ) =>
    invoke<DocumentoAdjunto>("adjuntar_documento_acontecimiento", {
      acontecimientoId,
      documento,
    }),
  leerDocumentoAcontecimiento: (documentoId: number) =>
    invoke<DocumentoDescarga>("leer_documento_acontecimiento", { documentoId }),
  eliminarAcontecimientoManual: (acontecimientoId: number, motivo: string) =>
    invoke<void>("eliminar_acontecimiento_manual", { acontecimientoId, motivo }),
};
