import { invoke } from "@tauri-apps/api/core";
import type {
  ArchivoSolicitudDescarga,
  ArchivoSolicitudInput,
  FilaConfirmarGoogleForms,
  GoogleFormsImportPreview,
  GuardarSolicitudInput,
  ResultadoImportGoogleForms,
  SolicitudArchivo,
  SolicitudDetalle,
  TableroSolicitudesResumen,
} from "../types/etapa9";

export const apiEtapa9 = {
  listarSolicitudes: (
    estatus?: string | null,
    puesto?: string | null,
    busqueda?: string | null
  ) =>
    invoke<TableroSolicitudesResumen>("listar_solicitudes_empleo", {
      estatus: estatus ?? null,
      puesto: puesto ?? null,
      busqueda: busqueda ?? null,
    }),

  obtenerSolicitudDetalle: (id: number) =>
    invoke<SolicitudDetalle>("obtener_solicitud_detalle", { id }),

  guardarSolicitud: (input: GuardarSolicitudInput) =>
    invoke<SolicitudDetalle>("guardar_solicitud_empleo", { input }),

  cambiarEstatusSolicitud: (
    id: number,
    estatus: string,
    notasReclutador?: string | null
  ) =>
    invoke<SolicitudDetalle>("cambiar_estatus_solicitud", {
      id,
      estatus,
      notasReclutador: notasReclutador ?? null,
    }),

  adjuntarArchivoSolicitud: (
    solicitudId: number,
    archivo: ArchivoSolicitudInput
  ) =>
    invoke<SolicitudArchivo>("adjuntar_archivo_solicitud", {
      solicitudId,
      archivo,
    }),

  leerArchivoSolicitud: (archivoId: number) =>
    invoke<ArchivoSolicitudDescarga>("leer_archivo_solicitud", { archivoId }),

  eliminarArchivoSolicitud: (archivoId: number) =>
    invoke<void>("eliminar_archivo_solicitud", { archivoId }),

  previsualizarGoogleFormsArchivo: (bytes: number[], nombreArchivo: string) =>
    invoke<GoogleFormsImportPreview>("previsualizar_google_forms_archivo", {
      bytes,
      nombreArchivo,
    }),

  confirmarImportacionGoogleForms: (filas: FilaConfirmarGoogleForms[]) =>
    invoke<ResultadoImportGoogleForms>("confirmar_importacion_google_forms", {
      filas,
    }),

  vincularEmpleadoASolicitud: (solicitudId: number, empleadoId: number) =>
    invoke<SolicitudDetalle>("vincular_empleado_a_solicitud", {
      solicitudId,
      empleadoId,
    }),
};
