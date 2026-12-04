import { invoke } from "@tauri-apps/api/core";
import type { ReciboConPartidas } from "../types/etapa3";
import type {
  AgregarAjusteReciboInput,
  ImpresionLote,
  ImpresionLoteDetalle,
  PdfGeneradoInfo,
  ResumenEfectivoPeriodo,
} from "../types/etapa4";

export const apiEtapa4 = {
  agregarAjusteAuditadoRecibo: (input: AgregarAjusteReciboInput) =>
    invoke<ReciboConPartidas>("agregar_ajuste_auditado_recibo", { input }),
  eliminarAjusteAuditadoRecibo: (partidaId: number, motivo: string) =>
    invoke<ReciboConPartidas>("eliminar_ajuste_auditado_recibo", { partidaId, motivo }),
  marcarReciboRevisado: (reciboId: number, revisado: boolean) =>
    invoke<ReciboConPartidas>("marcar_recibo_revisado", { reciboId, revisado }),

  obtenerResumenEfectivoSucursales: (periodoId: number) =>
    invoke<ResumenEfectivoPeriodo>("obtener_resumen_efectivo_sucursales", { periodoId }),

  listarImpresorasLocales: () => invoke<string[]>("listar_impresoras_locales"),
  crearLoteImpresion: (
    periodoId: number,
    formato: "MEDIA_CARTA_PDF" | "TERMICA_80MM_ESCPOS",
    sucursalId: number | null,
    esquemaPago: string | null
  ) =>
    invoke<ImpresionLoteDetalle>("crear_lote_impresion", {
      periodoId,
      formato,
      sucursalId,
      esquemaPago,
    }),
  listarLotesPeriodo: (periodoId: number) =>
    invoke<ImpresionLote[]>("listar_lotes_periodo", { periodoId }),
  obtenerLoteDetalle: (loteId: number) =>
    invoke<ImpresionLoteDetalle>("obtener_lote_detalle", { loteId }),
  generarPdfLote: (loteId: number, desdeOrden: number) =>
    invoke<PdfGeneradoInfo>("generar_pdf_lote", { loteId, desdeOrden }),
  generarPdfResumenEfectivo: (periodoId: number) =>
    invoke<PdfGeneradoInfo>("generar_pdf_resumen_efectivo", { periodoId }),
  imprimirLoteEscpos: (
    loteId: number,
    nombreImpresora: string,
    desdeOrden: number | null
  ) =>
    invoke<ImpresionLoteDetalle>("imprimir_lote_escpos", {
      loteId,
      nombreImpresora,
      desdeOrden,
    }),
  reportarAtascoLote: (loteId: number, ordenAtasco: number) =>
    invoke<ImpresionLoteDetalle>("reportar_atasco_lote", { loteId, ordenAtasco }),
  abrirPdfGenerado: (rutaArchivo: string) =>
    invoke<void>("abrir_pdf_generado", { rutaArchivo }),
  leerPdfGeneradoBytes: (rutaArchivo: string) =>
    invoke<number[]>("leer_pdf_generado_bytes", { rutaArchivo }),
};
