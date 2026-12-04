import { useCallback, useEffect, useMemo, useState } from "react";
import { apiEtapa2 } from "../api/etapa2";
import { apiEtapa3 } from "../api/etapa3";
import { apiEtapa4 } from "../api/etapa4";
import type { Periodo } from "../types/etapa2";
import type { ReciboConPartidas, ReciboNomina } from "../types/etapa3";
import type {
  ImpresionLote,
  ImpresionLoteDetalle,
  PdfGeneradoInfo,
  ResumenEfectivoPeriodo,
} from "../types/etapa4";
import { formatCentavos, parsePesosACentavos, type Sucursal } from "../types/nucleo";
import { ResumenEfectivoPanel } from "./ResumenEfectivoPanel";

interface Props {
  sucursales: Sucursal[];
}

export function RecibosImpresionView({ sucursales }: Props) {
  const [periodos, setPeriodos] = useState<Periodo[]>([]);
  const [periodoId, setPeriodoId] = useState<number | null>(null);
  const [recibos, setRecibos] = useState<ReciboNomina[]>([]);
  const [filtroSucursal, setFiltroSucursal] = useState<number | "TODAS">("TODAS");
  const [filtroEsquema, setFiltroEsquema] = useState<string>("TODOS");
  const [subTab, setSubTab] = useState<"REVISION" | "LOTES" | "EFECTIVO">("REVISION");

  const [selectedReciboId, setSelectedReciboId] = useState<number | null>(null);
  const [reciboDetalle, setReciboDetalle] = useState<ReciboConPartidas | null>(null);

  // Ajuste auditado (Candado 4)
  const [ajNat, setAjNat] = useState<"PERCEPCION" | "DEDUCCION">("PERCEPCION");
  const [ajConcepto, setAjConcepto] = useState("");
  const [ajMontoStr, setAjMontoStr] = useState("");
  const [ajMotivo, setAjMotivo] = useState("");

  // Impresión y lotes
  const [impresoras, setImpresoras] = useState<string[]>([]);
  const [impresoraSel, setImpresoraSel] = useState<string>("");
  const [lotes, setLotes] = useState<ImpresionLote[]>([]);
  const [loteDetalle, setLoteDetalle] = useState<ImpresionLoteDetalle | null>(null);
  const [ultimoPdfLote, setUltimoPdfLote] = useState<PdfGeneradoInfo | null>(null);

  // Efectivo
  const [resumenEfectivo, setResumenEfectivo] = useState<ResumenEfectivoPeriodo | null>(null);
  const [ultimoPdfEfectivo, setUltimoPdfEfectivo] = useState<PdfGeneradoInfo | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const cargarInicial = useCallback(async () => {
    try {
      const [pers, printers] = await Promise.all([
        apiEtapa2.listarPeriodos(),
        apiEtapa4.listarImpresorasLocales().catch(() => [] as string[]),
      ]);
      setPeriodos(pers);
      setImpresoras(printers);
      if (printers.length > 0 && !impresoraSel) {
        const epson = printers.find((p) => p.toLowerCase().includes("tm-t") || p.toLowerCase().includes("epson"));
        setImpresoraSel(epson ?? printers[0]);
      }
      setPeriodoId((prev) => {
        if (prev !== null && pers.some((p) => p.id === prev)) return prev;
        return pers[0]?.id ?? null;
      });
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    }
  }, [impresoraSel]);

  const cargarDatosPeriodo = useCallback(async (pid: number | null) => {
    if (pid === null) {
      setRecibos([]);
      setLotes([]);
      setResumenEfectivo(null);
      setSelectedReciboId(null);
      setReciboDetalle(null);
      return;
    }
    try {
      const [nom, lts, efe] = await Promise.all([
        apiEtapa3.obtenerResumenNominaPeriodo(pid),
        apiEtapa4.listarLotesPeriodo(pid),
        apiEtapa4.obtenerResumenEfectivoSucursales(pid),
      ]);
      setRecibos(nom.recibos);
      setLotes(lts);
      setResumenEfectivo(efe);
      setSelectedReciboId((prev) => {
        if (prev !== null && nom.recibos.some((r) => r.id === prev)) return prev;
        return nom.recibos[0]?.id ?? null;
      });
      if (lts[0]) {
        const det = await apiEtapa4.obtenerLoteDetalle(lts[0].id);
        setLoteDetalle(det);
      } else {
        setLoteDetalle(null);
      }
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    }
  }, []);

  useEffect(() => {
    void cargarInicial();
  }, [cargarInicial]);

  useEffect(() => {
    void cargarDatosPeriodo(periodoId);
  }, [periodoId, cargarDatosPeriodo]);

  useEffect(() => {
    if (selectedReciboId === null) {
      setReciboDetalle(null);
      return;
    }
    void apiEtapa3
      .obtenerReciboConPartidas(selectedReciboId)
      .then(setReciboDetalle)
      .catch((err) => setError(typeof err === "string" ? err : JSON.stringify(err)));
  }, [selectedReciboId]);

  const filtrados = useMemo(() => {
    return recibos.filter((r) => {
      if (filtroSucursal !== "TODAS" && r.sucursal_id !== filtroSucursal) return false;
      if (filtroEsquema !== "TODOS" && r.esquema_pago_usado !== filtroEsquema) return false;
      return true;
    });
  }, [recibos, filtroSucursal, filtroEsquema]);

  useEffect(() => {
    if (subTab !== "REVISION") return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA")
      ) {
        return;
      }
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && filtrados.length > 0) {
        e.preventDefault();
        const idx = filtrados.findIndex((r) => r.id === selectedReciboId);
        const nextIdx =
          e.key === "ArrowDown"
            ? Math.min(filtrados.length - 1, idx + 1)
            : Math.max(0, idx <= 0 ? 0 : idx - 1);
        setSelectedReciboId(filtrados[nextIdx].id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [subTab, filtrados, selectedReciboId]);

  const periodoActual = periodos.find((p) => p.id === periodoId) ?? null;

  const descargarPdfBytes = async (ruta: string, nombreSugerido: string) => {
    try {
      const bytes = await apiEtapa4.leerPdfGeneradoBytes(ruta);
      const blob = new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = nombreSugerido;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    }
  };

  const handleLotePdfMediaCarta = async () => {
    if (periodoId === null) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const suc = filtroSucursal === "TODAS" ? null : filtroSucursal;
      const esq = filtroEsquema === "TODOS" ? null : filtroEsquema;
      const lote = await apiEtapa4.crearLoteImpresion(periodoId, "MEDIA_CARTA_PDF", suc, esq);
      const pdfInfo = await apiEtapa4.generarPdfLote(lote.lote.id, 1);
      setUltimoPdfLote(pdfInfo);
      setFeedback(
        `PDF Media Carta generado: ${pdfInfo.total_recibos} recibo(s) en ${pdfInfo.total_paginas} hoja(s) Carta.`
      );
      await cargarDatosPeriodo(periodoId);
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLoteTermicoEscpos = async () => {
    if (periodoId === null) return;
    if (!impresoraSel) {
      setError("Selecciona una impresora térmica Windows (ej. Epson TM-T200) para imprimir.");
      return;
    }
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const suc = filtroSucursal === "TODAS" ? null : filtroSucursal;
      const esq = filtroEsquema === "TODOS" ? null : filtroEsquema;
      const lote = await apiEtapa4.crearLoteImpresion(
        periodoId,
        "TERMICA_80MM_ESCPOS",
        suc,
        esq
      );
      const det = await apiEtapa4.imprimirLoteEscpos(lote.lote.id, impresoraSel, 1);
      setLoteDetalle(det);
      setFeedback(
        `Lote ESC/POS completado: ${det.lote.ultimo_indice_impreso}/${det.lote.total_recibos} tickets enviados.`
      );
      await cargarDatosPeriodo(periodoId);
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
      await cargarDatosPeriodo(periodoId);
      setSubTab("LOTES");
    } finally {
      setBusy(false);
    }
  };

  const handleAgregarAjuste = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reciboDetalle) return;
    setError(null);
    setFeedback(null);
    const centavos = parsePesosACentavos(ajMontoStr);
    if (centavos === null || centavos <= 0) {
      setError("Captura un monto válido en pesos mayor a 0.");
      return;
    }

    setBusy(true);
    try {
      const actualizado = await apiEtapa4.agregarAjusteAuditadoRecibo({
        recibo_id: reciboDetalle.recibo.id,
        naturaleza: ajNat,
        concepto: ajConcepto,
        monto_centavos: centavos,
        motivo: ajMotivo,
      });
      setReciboDetalle(actualizado);
      setAjConcepto("");
      setAjMontoStr("");
      setAjMotivo("");
      setFeedback("Ajuste auditado aplicado; neto y dispersión recalculados.");
      await cargarDatosPeriodo(periodoId);
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    } finally {
      setBusy(false);
    }
  };

  const handleEliminarAjuste = async (partidaId: number) => {
    const motivo = window.prompt("Motivo obligatorio para eliminar el ajuste auditado:");
    if (!motivo || !motivo.trim()) return;
    setError(null);
    try {
      const actualizado = await apiEtapa4.eliminarAjusteAuditadoRecibo(partidaId, motivo);
      setReciboDetalle(actualizado);
      setFeedback("Ajuste eliminado y registrado en bitácora.");
      await cargarDatosPeriodo(periodoId);
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    }
  };

  const handleToggleRevisado = async () => {
    if (!reciboDetalle) return;
    const yaRev = reciboDetalle.recibo.estado_calculo === "REVISADO";
    setError(null);
    try {
      const act = await apiEtapa4.marcarReciboRevisado(reciboDetalle.recibo.id, !yaRev);
      setReciboDetalle(act);
      await cargarDatosPeriodo(periodoId);
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    }
  };

  const handleReanudarLote = async (lote: ImpresionLote, desdeOrden: number) => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      if (lote.formato === "MEDIA_CARTA_PDF") {
        const pdf = await apiEtapa4.generarPdfLote(lote.id, desdeOrden);
        setUltimoPdfLote(pdf);
        setFeedback(
          `PDF recuperado desde recibo #${desdeOrden}: ${pdf.total_recibos} recibo(s) en ${pdf.total_paginas} hoja(s).`
        );
      } else {
        if (!impresoraSel) {
          setError("Selecciona una impresora térmica ESC/POS para reanudar.");
          return;
        }
        const det = await apiEtapa4.imprimirLoteEscpos(lote.id, impresoraSel, desdeOrden);
        setLoteDetalle(det);
        setFeedback(`Lote ESC/POS reanudado y completado desde #${desdeOrden}.`);
      }
      await cargarDatosPeriodo(periodoId);
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
      await cargarDatosPeriodo(periodoId);
    } finally {
      setBusy(false);
    }
  };

  const handleReportarAtasco = async (loteId: number, orden: number) => {
    setError(null);
    try {
      const det = await apiEtapa4.reportarAtascoLote(loteId, orden);
      setLoteDetalle(det);
      setFeedback(
        `Atasco marcado desde recibo #${orden}. Usa "Reanudar" para imprimir exactamente desde ese recibo.`
      );
      await cargarDatosPeriodo(periodoId);
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    }
  };

  return (
    <div className="space-y-4">
      {/* Barra superior de lote e impresoras */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={periodoId ?? ""}
            onChange={(e) => setPeriodoId(e.target.value ? Number(e.target.value) : null)}
            className="rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm font-mono text-zinc-100"
          >
            {periodos.length === 0 ? (
              <option value="">Sin periodos</option>
            ) : (
              periodos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.codigo} · {p.nombre} [{p.estado}]
                </option>
              ))
            )}
          </select>

          <select
            value={filtroSucursal}
            onChange={(e) =>
              setFiltroSucursal(e.target.value === "TODAS" ? "TODAS" : Number(e.target.value))
            }
            className="rounded bg-zinc-950 border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-100"
          >
            <option value="TODAS">Todas las sucursales</option>
            {sucursales.map((s) => (
              <option key={s.id} value={s.id}>
                {s.codigo} — {s.nombre}
              </option>
            ))}
          </select>

          <select
            value={filtroEsquema}
            onChange={(e) => setFiltroEsquema(e.target.value)}
            className="rounded bg-zinc-950 border border-zinc-700 px-2.5 py-1.5 text-xs font-mono text-zinc-100"
          >
            <option value="TODOS">Todos los pagos</option>
            <option value="EFECTIVO">EFECTIVO</option>
            <option value="TARJETA">TARJETA</option>
            <option value="MIXTO">MIXTO</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy || filtrados.length === 0}
            onClick={() => void handleLotePdfMediaCarta()}
            className="px-3.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-zinc-950 text-xs font-semibold disabled:opacity-40"
          >
            PDF Lote Media Carta ({filtrados.length})
          </button>

          <div className="flex items-center gap-1.5">
            <select
              value={impresoraSel}
              onChange={(e) => setImpresoraSel(e.target.value)}
              className="w-44 rounded bg-zinc-950 border border-zinc-700 px-2 py-1.5 text-xs text-zinc-100"
              title="Impresora térmica 80 mm (Epson TM-T200)"
            >
              {impresoras.length === 0 ? (
                <option value="">Sin impresoras detectadas</option>
              ) : (
                impresoras.map((imp) => (
                  <option key={imp} value={imp}>
                    {imp}
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              disabled={busy || filtrados.length === 0 || !impresoraSel}
              onClick={() => void handleLoteTermicoEscpos()}
              className="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-xs font-semibold disabled:opacity-40"
            >
              Imprimir 80mm ESC/POS
            </button>
          </div>
        </div>
      </div>

      {ultimoPdfLote && (
        <div className="rounded border border-emerald-500/40 bg-emerald-950/35 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div>
            <span className="font-semibold text-emerald-300">PDF Media Carta listo:</span>{" "}
            <span className="font-mono text-zinc-200">{ultimoPdfLote.ruta_archivo}</span> (
            {ultimoPdfLote.total_recibos} recibo(s), {ultimoPdfLote.total_paginas} hoja(s) Carta)
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void apiEtapa4.abrirPdfGenerado(ultimoPdfLote.ruta_archivo)}
              className="px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-zinc-950 font-semibold"
            >
              Abrir PDF en Windows (Imprimir)
            </button>
            <button
              type="button"
              onClick={() =>
                void descargarPdfBytes(
                  ultimoPdfLote.ruta_archivo,
                  `recibos_${periodoActual?.codigo ?? "nomina"}.pdf`
                )
              }
              className="px-3 py-1 rounded border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-zinc-100"
            >
              Guardar copia .pdf
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded border border-red-500/40 bg-red-950/50 p-3 text-xs text-red-200">
          {error}
        </div>
      )}
      {feedback && (
        <div className="rounded border border-emerald-500/40 bg-emerald-950/40 p-3 text-xs text-emerald-200">
          {feedback}
        </div>
      )}

      {/* Sub-pestañas */}
      <div className="flex flex-wrap gap-2 border-b border-zinc-800 pb-2">
        <button
          type="button"
          onClick={() => setSubTab("REVISION")}
          className={`px-3 py-1.5 rounded text-xs font-medium ${
            subTab === "REVISION"
              ? "bg-emerald-600 text-zinc-950 font-semibold"
              : "bg-zinc-900 text-zinc-300 border border-zinc-800"
          }`}
        >
          Revisión Dividida y Ajustes ({filtrados.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab("LOTES")}
          className={`px-3 py-1.5 rounded text-xs font-medium ${
            subTab === "LOTES"
              ? "bg-emerald-600 text-zinc-950 font-semibold"
              : "bg-zinc-900 text-zinc-300 border border-zinc-800"
          }`}
        >
          Lotes y Recuperación de Atasco ({lotes.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab("EFECTIVO")}
          className={`px-3 py-1.5 rounded text-xs font-medium ${
            subTab === "EFECTIVO"
              ? "bg-amber-500 text-zinc-950 font-semibold"
              : "bg-zinc-900 text-zinc-300 border border-zinc-800"
          }`}
        >
          Hoja Efectivo y Billetes por Sucursal
        </button>
      </div>

      {subTab === "REVISION" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Lista izquierda con navegación por flechas */}
          <section className="lg:col-span-5 rounded-lg border border-zinc-800 bg-zinc-900/60 overflow-hidden flex flex-col max-h-[68vh]">
            <div className="px-4 py-2 border-b border-zinc-800 flex items-center justify-between text-xs text-zinc-400">
              <span>{filtrados.length} recibo(s) filtrado(s)</span>
              <span className="font-mono">↑ ↓ navegar</span>
            </div>
            <div className="divide-y divide-zinc-800/70 overflow-y-auto flex-1">
              {filtrados.length === 0 ? (
                <div className="p-8 text-center text-sm text-zinc-500">
                  No hay recibos calculados para estos filtros.
                </div>
              ) : (
                filtrados.map((r) => {
                  const sel = r.id === selectedReciboId;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setSelectedReciboId(r.id)}
                      className={`w-full text-left px-4 py-2.5 transition flex items-center justify-between gap-2 ${
                        sel
                          ? "bg-emerald-500/12 border-l-2 border-l-emerald-400"
                          : "hover:bg-zinc-800/50"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-zinc-100 truncate">
                          <span className="font-mono text-xs text-emerald-300 mr-1.5">
                            {r.numero_empleado}
                          </span>
                          {r.nombre_completo}
                        </div>
                        <div className="text-[11px] text-zinc-400 truncate">
                          {r.sucursal_nombre} · {r.esquema_pago_usado}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono text-xs font-semibold text-zinc-100">
                          {formatCentavos(r.neto_centavos)}
                        </div>
                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                            r.congelado
                              ? "bg-zinc-800 text-amber-300 border-zinc-700"
                              : r.estado_calculo === "REVISADO"
                              ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                              : "bg-zinc-900 text-zinc-400 border-zinc-700"
                          }`}
                        >
                          {r.congelado ? "CONGELADO" : r.estado_calculo}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </section>

          {/* Vista previa viva + Ajustes auditados */}
          <section className="lg:col-span-7 space-y-4">
            {!reciboDetalle ? (
              <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-10 text-center text-sm text-zinc-500">
                Selecciona un recibo de la lista para ver su vista previa viva.
              </div>
            ) : (
              <>
                {/* Vista previa viva estilo Media Carta */}
                <div className="rounded-lg border border-zinc-700 bg-zinc-950 p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-800 pb-3">
                    <div>
                      <div className="text-xs font-mono uppercase text-emerald-400">
                        Vista Previa Recibo #{reciboDetalle.recibo.id} ·{" "}
                        {periodoActual?.codigo ?? ""}
                      </div>
                      <h3 className="text-base font-semibold text-zinc-100 mt-0.5">
                        {reciboDetalle.recibo.numero_empleado} —{" "}
                        {reciboDetalle.recibo.nombre_completo}
                      </h3>
                      <p className="text-xs text-zinc-400">
                        {reciboDetalle.recibo.sucursal_nombre} · Esquema:{" "}
                        <span className="font-mono text-zinc-200">
                          {reciboDetalle.recibo.esquema_pago_usado}
                        </span>{" "}
                        · S. Base:{" "}
                        <span className="font-mono">
                          {formatCentavos(reciboDetalle.recibo.sueldo_base_usado_centavos)}
                        </span>
                      </p>
                    </div>

                    {!reciboDetalle.recibo.congelado && (
                      <button
                        type="button"
                        onClick={() => void handleToggleRevisado()}
                        className={`px-3 py-1.5 rounded text-xs font-semibold border ${
                          reciboDetalle.recibo.estado_calculo === "REVISADO"
                            ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                            : "bg-zinc-800 text-zinc-200 border-zinc-700 hover:bg-zinc-700"
                        }`}
                      >
                        {reciboDetalle.recibo.estado_calculo === "REVISADO"
                          ? "✓ Revisado"
                          : "Marcar como Revisado"}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                    <div className="rounded border border-zinc-800 p-3 space-y-1.5">
                      <div className="font-semibold text-emerald-300 uppercase border-b border-zinc-800 pb-1">
                        Percepciones
                      </div>
                      {reciboDetalle.partidas
                        .filter((p) => p.naturaleza === "PERCEPCION")
                        .map((p) => (
                          <div key={p.id} className="flex items-center justify-between gap-2">
                            <span className="text-zinc-200 truncate" title={p.motivo_ajuste ?? p.concepto}>
                              {p.concepto}
                              {p.es_ajuste_manual && (
                                <span className="ml-1 text-[10px] text-amber-300 font-mono">
                                  [AJUSTE]
                                </span>
                              )}
                            </span>
                            <div className="flex items-center gap-2 shrink-0 font-mono">
                              <span>{formatCentavos(p.monto_centavos)}</span>
                              {p.es_ajuste_manual && !reciboDetalle.recibo.congelado && (
                                <button
                                  type="button"
                                  onClick={() => void handleEliminarAjuste(p.id)}
                                  className="text-red-400 hover:text-red-300"
                                  title="Eliminar ajuste"
                                >
                                  ×
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                    </div>

                    <div className="rounded border border-zinc-800 p-3 space-y-1.5">
                      <div className="font-semibold text-red-300 uppercase border-b border-zinc-800 pb-1">
                        Deducciones
                      </div>
                      {reciboDetalle.partidas.filter((p) => p.naturaleza === "DEDUCCION").length ===
                      0 ? (
                        <div className="text-zinc-500">Sin deducciones.</div>
                      ) : (
                        reciboDetalle.partidas
                          .filter((p) => p.naturaleza === "DEDUCCION")
                          .map((p) => (
                            <div key={p.id} className="flex items-center justify-between gap-2">
                              <span className="text-zinc-200 truncate" title={p.motivo_ajuste ?? p.concepto}>
                                {p.concepto}
                                {p.es_ajuste_manual && (
                                  <span className="ml-1 text-[10px] text-amber-300 font-mono">
                                    [AJUSTE]
                                  </span>
                                )}
                              </span>
                              <div className="flex items-center gap-2 shrink-0 font-mono">
                                <span className="text-red-300">
                                  {formatCentavos(p.monto_centavos)}
                                </span>
                                {p.es_ajuste_manual && !reciboDetalle.recibo.congelado && (
                                  <button
                                    type="button"
                                    onClick={() => void handleEliminarAjuste(p.id)}
                                    className="text-red-400 hover:text-red-300"
                                    title="Eliminar ajuste"
                                  >
                                    ×
                                  </button>
                                )}
                              </div>
                            </div>
                          ))
                      )}
                    </div>
                  </div>

                  <div className="border-t border-zinc-800 pt-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs font-mono text-zinc-400">
                      Tarjeta:{" "}
                      <span className="text-zinc-100">
                        {formatCentavos(reciboDetalle.recibo.pago_tarjeta_centavos)}
                      </span>{" "}
                      · Sobre Efectivo:{" "}
                      <span className="text-amber-300">
                        {formatCentavos(reciboDetalle.recibo.pago_efectivo_centavos)}
                      </span>
                    </div>
                    <div className="font-mono text-base font-semibold text-emerald-300">
                      NETO: {formatCentavos(reciboDetalle.recibo.neto_centavos)}
                    </div>
                  </div>
                </div>

                {/* Ajuste auditado (Candado 4) */}
                {!reciboDetalle.recibo.congelado && (
                  <form
                    onSubmit={(e) => void handleAgregarAjuste(e)}
                    className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 space-y-3"
                  >
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                      Agregar Partida de Ajuste Auditado (Nunca se edita el neto directo)
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <select
                        value={ajNat}
                        onChange={(e) => setAjNat(e.target.value as "PERCEPCION" | "DEDUCCION")}
                        className="rounded bg-zinc-950 border border-zinc-700 px-2.5 py-1.5 text-xs font-mono text-zinc-100"
                      >
                        <option value="PERCEPCION">PERCEPCION (+)</option>
                        <option value="DEDUCCION">DEDUCCION (-)</option>
                      </select>
                      <input
                        type="text"
                        required
                        value={ajConcepto}
                        onChange={(e) => setAjConcepto(e.target.value)}
                        placeholder="Concepto del ajuste"
                        className="sm:col-span-2 rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100"
                      />
                      <input
                        type="text"
                        required
                        value={ajMontoStr}
                        onChange={(e) => setAjMontoStr(e.target.value)}
                        placeholder="Monto $"
                        className="rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm font-mono text-zinc-100"
                      />
                    </div>
                    <div className="flex flex-wrap gap-3 items-center">
                      <input
                        type="text"
                        required
                        value={ajMotivo}
                        onChange={(e) => setAjMotivo(e.target.value)}
                        placeholder="Motivo obligatorio para bitácora de auditoría..."
                        className="flex-1 min-w-[220px] rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100"
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-zinc-950 text-xs font-semibold disabled:opacity-50"
                      >
                        Aplicar Ajuste Auditado
                      </button>
                    </div>
                  </form>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {subTab === "LOTES" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <section className="lg:col-span-5 rounded-lg border border-zinc-800 bg-zinc-900/60 overflow-hidden">
            <div className="px-4 py-2.5 border-b border-zinc-800 text-xs text-zinc-400">
              Historial de lotes de impresión ({lotes.length})
            </div>
            <div className="divide-y divide-zinc-800/70">
              {lotes.length === 0 ? (
                <div className="p-8 text-center text-sm text-zinc-500">
                  Aún no has generado lotes en este periodo.
                </div>
              ) : (
                lotes.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => void apiEtapa4.obtenerLoteDetalle(l.id).then(setLoteDetalle)}
                    className={`w-full text-left px-4 py-3 flex items-center justify-between gap-2 ${
                      loteDetalle?.lote.id === l.id
                        ? "bg-emerald-500/10 border-l-2 border-l-emerald-400"
                        : "hover:bg-zinc-800/50"
                    }`}
                  >
                    <div>
                      <div className="font-mono text-xs text-zinc-100">
                        Lote #{l.id} · {l.formato}
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        Avance: {l.ultimo_indice_impreso}/{l.total_recibos} recibo(s)
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                        l.estado === "COMPLETADO"
                          ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                          : l.estado === "INTERRUMPIDO"
                          ? "bg-red-500/15 text-red-300 border-red-500/30"
                          : "bg-zinc-800 text-zinc-300 border-zinc-700"
                      }`}
                    >
                      {l.estado}
                    </span>
                  </button>
                ))
              )}
            </div>
          </section>

          <section className="lg:col-span-7 rounded-lg border border-zinc-800 bg-zinc-900/60 overflow-hidden">
            {!loteDetalle ? (
              <div className="p-10 text-center text-sm text-zinc-500">
                Selecciona un lote para ver su progreso y recuperar impresiones ante atascos.
              </div>
            ) : (
              <div>
                <div className="px-4 py-3 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-2 bg-zinc-950/40">
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-100">
                      Lote #{loteDetalle.lote.id} ({loteDetalle.lote.formato})
                    </h3>
                    <p className="text-xs text-zinc-400">
                      Impresos: {loteDetalle.lote.ultimo_indice_impreso} de{" "}
                      {loteDetalle.lote.total_recibos}
                    </p>
                  </div>
                  {loteDetalle.lote.ultimo_indice_impreso < loteDetalle.lote.total_recibos && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void handleReanudarLote(
                          loteDetalle.lote,
                          loteDetalle.lote.ultimo_indice_impreso + 1
                        )
                      }
                      className="px-3.5 py-1.5 rounded bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold"
                    >
                      Reanudar desde #{loteDetalle.lote.ultimo_indice_impreso + 1}
                    </button>
                  )}
                </div>

                <div className="overflow-x-auto max-h-[56vh] overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-zinc-950 text-zinc-400 uppercase border-b border-zinc-800">
                      <tr>
                        <th className="px-3 py-2">#</th>
                        <th className="px-3 py-2">Empleado</th>
                        <th className="px-3 py-2">Neto</th>
                        <th className="px-3 py-2">Estado</th>
                        <th className="px-3 py-2 text-right">Recuperación</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/70">
                      {loteDetalle.items.map((it) => (
                        <tr key={it.id}>
                          <td className="px-3 py-2 font-mono text-zinc-400">{it.orden}</td>
                          <td className="px-3 py-2">
                            <span className="font-mono text-emerald-300">
                              {it.numero_empleado}
                            </span>{" "}
                            {it.nombre_completo}
                          </td>
                          <td className="px-3 py-2 font-mono">
                            {formatCentavos(it.neto_centavos)}
                          </td>
                          <td className="px-3 py-2 font-mono">
                            <span
                              className={
                                it.estado === "IMPRESO"
                                  ? "text-emerald-300"
                                  : it.estado === "ERROR"
                                  ? "text-red-300"
                                  : "text-amber-300"
                              }
                            >
                              {it.estado}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => void handleReportarAtasco(loteDetalle.lote.id, it.orden)}
                              className="px-2 py-0.5 rounded border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                            >
                              Atasco aquí (#{it.orden})
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {subTab === "EFECTIVO" && (
        <ResumenEfectivoPanel
          resumen={resumenEfectivo}
          generandoPdf={busy}
          ultimoPdf={ultimoPdfEfectivo}
          onGenerarPdf={async () => {
            if (periodoId === null) return;
            setBusy(true);
            setError(null);
            try {
              const info = await apiEtapa4.generarPdfResumenEfectivo(periodoId);
              setUltimoPdfEfectivo(info);
              setFeedback("PDF de Hoja Resumen de Efectivo generado.");
            } catch (err) {
              setError(typeof err === "string" ? err : JSON.stringify(err));
            } finally {
              setBusy(false);
            }
          }}
          onAbrirPdf={(ruta) => apiEtapa4.abrirPdfGenerado(ruta)}
          onDescargarPdf={descargarPdfBytes}
        />
      )}
    </div>
  );
}
