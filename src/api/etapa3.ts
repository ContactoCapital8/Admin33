import { invoke } from "@tauri-apps/api/core";
import type {
  ConciliacionResultado,
  ConciliacionResumen,
  ReciboConPartidas,
  ResumenNominaPeriodo,
} from "../types/etapa3";

export const apiEtapa3 = {
  calcularPrenominaPeriodo: (periodoId: number) =>
    invoke<ResumenNominaPeriodo>("calcular_prenomina_periodo", { periodoId }),
  obtenerResumenNominaPeriodo: (periodoId: number) =>
    invoke<ResumenNominaPeriodo>("obtener_resumen_nomina_periodo", { periodoId }),
  obtenerReciboConPartidas: (reciboId: number) =>
    invoke<ReciboConPartidas>("obtener_recibo_con_partidas", { reciboId }),
  resolverAlerta: (alertaId: number, nota: string) =>
    invoke<void>("resolver_alerta", { alertaId, nota }),
  cerrarPeriodo: (periodoId: number, motivoCierre: string) =>
    invoke<ResumenNominaPeriodo>("cerrar_periodo", { periodoId, motivoCierre }),

  auditarExcelTexto: (periodoId: number, nombreOrigen: string, textoTabla: string) =>
    invoke<ConciliacionResultado>("auditar_excel_texto", {
      periodoId,
      nombreOrigen,
      textoTabla,
    }),
  auditarExcelBytes: (periodoId: number, nombreArchivo: string, bytes: number[]) =>
    invoke<ConciliacionResultado>("auditar_excel_bytes", {
      periodoId,
      nombreArchivo,
      bytes,
    }),
  listarConciliacionesPeriodo: (periodoId: number) =>
    invoke<ConciliacionResumen[]>("listar_conciliaciones_periodo", { periodoId }),
  obtenerConciliacion: (conciliacionId: number) =>
    invoke<ConciliacionResultado>("obtener_conciliacion", { conciliacionId }),
};
