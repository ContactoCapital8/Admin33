import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { ConfirmDialog } from "./ui/ConfirmDialog";
import {
  badgeClass,
  btnClass,
  EmptyState,
  inputClass,
  LoadingBlock,
  selectClass,
  ShortcutBar,
} from "./ui/primitives";
import { useToast } from "./ui/ToastContext";

interface Props {
  sucursales: Sucursal[];
}

export function RecibosImpresionView({ sucursales }: Props) {
  const [periodos, setPeriodos] = useState<Periodo[]>([]);
  const [periodoId, setPeriodoId] = useState<number | null>(null);
  const [recibos, setRecibos] = useState<ReciboNomina[]>([]);
  const [filtroSucursal, setFiltroSucursal] = useState<number | "TODAS">("TODAS");
  const [filtroEsquema, setFiltroEsquema] = useState<string>("TODOS");
  const [busqueda, setBusqueda] = useState("");
  const [subTab, setSubTab] = useState<"REVISION" | "LOTES" | "EFECTIVO">("REVISION");
  const [loading, setLoading] = useState(false);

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

  // Diálogos de confirmación
  const [eliminarPartidaId, setEliminarPartidaId] = useState<number | null>(null);
  const [atascoTarget, setAtascoTarget] = useState<{
    loteId: number;
    orden: number;
    total: number;
  } | null>(null);

  const [busy, setBusy] = useState(false);
  const itemRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const { notifyError, notifySuccess } = useToast();

  const cargarInicial = useCallback(async () => {
    try {
      const [pers, printers] = await Promise.all([
        apiEtapa2.listarPeriodos(),
        apiEtapa4.listarImpresorasLocales().catch(() => [] as string[]),
      ]);
      setPeriodos(pers);
      setImpresoras(printers);
      if (printers.length > 0 && !impresoraSel) {
        const epson = printers.find(
          (p) => p.toLowerCase().includes("tm-t") || p.toLowerCase().includes("epson")
        );
        setImpresoraSel(epson ?? printers[0]);
      }
      setPeriodoId((prev) => {
        if (prev !== null && pers.some((p) => p.id === prev)) return prev;
        return pers[0]?.id ?? null;
      });
    } catch (err) {
      notifyError(err);
    }
  }, [impresoraSel, notifyError]);

  const cargarDatosPeriodo = useCallback(
    async (pid: number | null) => {
      if (pid === null) {
        setRecibos([]);
        setLotes([]);
        setResumenEfectivo(null);
        setSelectedReciboId(null);
        setReciboDetalle(null);
        return;
      }
      setLoading(true);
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
        notifyError(err);
      } finally {
        setLoading(false);
      }
    },
    [notifyError]
  );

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
    itemRefs.current[selectedReciboId]?.scrollIntoView({ block: "nearest" });
    void apiEtapa3
      .obtenerReciboConPartidas(selectedReciboId)
      .then(setReciboDetalle)
      .catch(notifyError);
  }, [selectedReciboId, notifyError]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return recibos.filter((r) => {
      if (filtroSucursal !== "TODAS" && r.sucursal_id !== filtroSucursal) return false;
      if (filtroEsquema !== "TODOS" && r.esquema_pago_usado !== filtroEsquema) return false;
      if (
        q &&
        !r.nombre_completo.toLowerCase().includes(q) &&
        !r.numero_empleado.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [recibos, filtroSucursal, filtroEsquema, busqueda]);

  const revisadosCount = useMemo(
    () => filtrados.filter((r) => r.congelado || r.estado_calculo === "REVISADO").length,
    [filtrados]
  );

  useEffect(() => {
    if (subTab !== "REVISION" || eliminarPartidaId !== null) return;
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
  }, [subTab, filtrados, selectedReciboId, eliminarPartidaId]);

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
      notifyError(err);
    }
  };

  const handleLotePdfMediaCarta = async () => {
    if (periodoId === null) return;
    setBusy(true);
    try {
      const suc = filtroSucursal === "TODAS" ? null : filtroSucursal;
      const esq = filtroEsquema === "TODOS" ? null : filtroEsquema;
      const lote = await apiEtapa4.crearLoteImpresion(periodoId, "MEDIA_CARTA_PDF", suc, esq);
      const pdfInfo = await apiEtapa4.generarPdfLote(lote.lote.id, 1);
      setUltimoPdfLote(pdfInfo);
      notifySuccess(
        `PDF Media Carta generado: ${pdfInfo.total_recibos} recibo(s) en ${pdfInfo.total_paginas} hoja(s) Carta.`
      );
      await cargarDatosPeriodo(periodoId);
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleLoteTermicoEscpos = async () => {
    if (periodoId === null) return;
    if (!impresoraSel) {
      notifyError("Selecciona una impresora térmica Windows (ej. Epson TM-T200) para imprimir.");
      return;
    }
    setBusy(true);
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
      notifySuccess(
        `Lote ESC/POS completado: ${det.lote.ultimo_indice_impreso}/${det.lote.total_recibos} tickets enviados.`
      );
      await cargarDatosPeriodo(periodoId);
    } catch (err) {
      notifyError(err);
      await cargarDatosPeriodo(periodoId);
      setSubTab("LOTES");
    } finally {
      setBusy(false);
    }
  };

  const handleAgregarAjuste = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reciboDetalle) return;
    const centavos = parsePesosACentavos(ajMontoStr);
    if (centavos === null || centavos <= 0) {
      notifyError("Captura un monto válido en pesos mayor a 0.");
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
      notifySuccess("Ajuste auditado aplicado; neto y dispersión recalculados.");
      await cargarDatosPeriodo(periodoId);
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  };

  const ejecutarEliminarAjuste = async (partidaId: number, motivo: string) => {
    setBusy(true);
    try {
      const actualizado = await apiEtapa4.eliminarAjusteAuditadoRecibo(partidaId, motivo);
      setReciboDetalle(actualizado);
      setEliminarPartidaId(null);
      notifySuccess("Ajuste eliminado y registrado en bitácora.");
      await cargarDatosPeriodo(periodoId);
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleRevisado = async () => {
    if (!reciboDetalle) return;
    const yaRev = reciboDetalle.recibo.estado_calculo === "REVISADO";
    try {
      const act = await apiEtapa4.marcarReciboRevisado(reciboDetalle.recibo.id, !yaRev);
      setReciboDetalle(act);
      await cargarDatosPeriodo(periodoId);
    } catch (err) {
      notifyError(err);
    }
  };

  const handleReanudarLote = async (lote: ImpresionLote, desdeOrden: number) => {
    setBusy(true);
    try {
      if (lote.formato === "MEDIA_CARTA_PDF") {
        const pdf = await apiEtapa4.generarPdfLote(lote.id, desdeOrden);
        setUltimoPdfLote(pdf);
        notifySuccess(
          `PDF recuperado desde recibo #${desdeOrden}: ${pdf.total_recibos} recibo(s) en ${pdf.total_paginas} hoja(s).`
        );
      } else {
        if (!impresoraSel) {
          notifyError("Selecciona una impresora térmica ESC/POS para reanudar.");
          return;
        }
        const det = await apiEtapa4.imprimirLoteEscpos(lote.id, impresoraSel, desdeOrden);
        setLoteDetalle(det);
        notifySuccess(`Lote ESC/POS reanudado y completado desde #${desdeOrden}.`);
      }
      await cargarDatosPeriodo(periodoId);
    } catch (err) {
      notifyError(err);
      await cargarDatosPeriodo(periodoId);
    } finally {
      setBusy(false);
    }
  };

  const ejecutarReportarAtasco = async (loteId: number, orden: number) => {
    setBusy(true);
    try {
      const det = await apiEtapa4.reportarAtascoLote(loteId, orden);
      setLoteDetalle(det);
      setAtascoTarget(null);
      notifySuccess(
        `Atasco marcado desde recibo #${orden}. Usa "Reanudar" para imprimir exactamente desde ese recibo.`
      );
      await cargarDatosPeriodo(periodoId);
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Nivel 1: Periodo, filtros y progreso */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={periodoId ?? ""}
              onChange={(e) => setPeriodoId(e.target.value ? Number(e.target.value) : null)}
              className={selectClass("font-mono text-xs")}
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
              className={selectClass("text-xs")}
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
              className={selectClass("font-mono text-xs")}
            >
              <option value="TODOS">Todos los pagos</option>
              <option value="EFECTIVO">EFECTIVO</option>
              <option value="TARJETA">TARJETA</option>
              <option value="MIXTO">MIXTO</option>
            </select>

            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar recibo..."
              className={inputClass("w-40 text-xs")}
            />
          </div>

          <span className={badgeClass(revisadosCount === filtrados.length && filtrados.length > 0 ? "emerald" : "neutral")}>
            Revisados: {revisadosCount} / {filtrados.length}
          </span>
        </div>

        {/* Nivel 2: Acciones de impresión en lote */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-zinc-800/80">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy || filtrados.length === 0}
              onClick={() => void handleLotePdfMediaCarta()}
              className={btnClass("primary")}
            >
              {busy ? "Generando..." : `Generar PDF Media Carta (${filtrados.length})`}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={impresoraSel}
              onChange={(e) => setImpresoraSel(e.target.value)}
              className={selectClass("w-52 text-xs")}
              title="Impresora térmica 80 mm (Epson TM-T200)"
            >
              {impresoras.length === 0 ? (
                <option value="">Sin impresoras térmicas detectadas</option>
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
              className={btnClass("secondary")}
            >
              Imprimir Lote 80mm ESC/POS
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
              className={btnClass("primary", "sm")}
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
              className={btnClass("secondary", "sm")}
            >
              Guardar copia .pdf
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-b border-zinc-800 pb-2">
        <button
          type="button"
          onClick={() => setSubTab("REVISION")}
          className={btnClass(subTab === "REVISION" ? "primary" : "secondary", "sm")}
        >
          Revisión Dividida y Ajustes ({filtrados.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab("LOTES")}
          className={btnClass(subTab === "LOTES" ? "primary" : "secondary", "sm")}
        >
          Lotes y Recuperación de Atasco ({lotes.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab("EFECTIVO")}
          className={btnClass(subTab === "EFECTIVO" ? "warning" : "secondary", "sm")}
        >
          Hoja Efectivo y Billetes por Sucursal
        </button>
      </div>

      {loading && recibos.length === 0 ? (
        <LoadingBlock text="Cargando recibos y lotes de impresión..." />
      ) : (
        <>
          {subTab === "REVISION" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <section className="lg:col-span-5 rounded-lg border border-zinc-800 bg-zinc-900/60 overflow-hidden flex flex-col max-h-[66vh]">
                <div className="px-4 py-2 border-b border-zinc-800 flex items-center justify-between text-xs text-zinc-400">
                  <span>{filtrados.length} recibo(s) filtrado(s)</span>
                  <span className="font-mono">↑ ↓ navegar</span>
                </div>
                <div className="divide-y divide-zinc-800/70 overflow-y-auto flex-1">
                  {filtrados.length === 0 ? (
                    <EmptyState
                      title="Sin recibos para estos filtros"
                      description="Calcula la pre-nómina en Alt+5 o limpia los filtros de sucursal/esquema."
                    />
                  ) : (
                    filtrados.map((r) => {
                      const sel = r.id === selectedReciboId;
                      return (
                        <button
                          key={r.id}
                          ref={(el) => {
                            itemRefs.current[r.id] = el;
                          }}
                          type="button"
                          onClick={() => setSelectedReciboId(r.id)}
                          className={`w-full text-left px-4 py-2.5 transition flex items-center justify-between gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400 ${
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
                              className={badgeClass(
                                r.congelado
                                  ? "amber"
                                  : r.estado_calculo === "REVISADO"
                                  ? "emerald"
                                  : "neutral"
                              )}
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

              <section className="lg:col-span-7 space-y-4">
                {!reciboDetalle ? (
                  <div className="rounded-lg border border-zinc-800 bg-zinc-900/60">
                    <EmptyState
                      title="Selecciona un recibo"
                      description="Elige un recibo de la lista para revisar su vista previa viva o agregar ajustes auditados."
                    />
                  </div>
                ) : (
                  <>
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
                            className={btnClass(
                              reciboDetalle.recibo.estado_calculo === "REVISADO"
                                ? "primary"
                                : "secondary",
                              "sm"
                            )}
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
                                <span
                                  className="text-zinc-200 truncate"
                                  title={p.motivo_ajuste ?? p.concepto}
                                >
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
                                      onClick={() => setEliminarPartidaId(p.id)}
                                      className="text-red-400 hover:text-red-300 px-1"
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
                          {reciboDetalle.partidas.filter((p) => p.naturaleza === "DEDUCCION")
                            .length === 0 ? (
                            <div className="text-zinc-500">Sin deducciones.</div>
                          ) : (
                            reciboDetalle.partidas
                              .filter((p) => p.naturaleza === "DEDUCCION")
                              .map((p) => (
                                <div key={p.id} className="flex items-center justify-between gap-2">
                                  <span
                                    className="text-zinc-200 truncate"
                                    title={p.motivo_ajuste ?? p.concepto}
                                  >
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
                                        onClick={() => setEliminarPartidaId(p.id)}
                                        className="text-red-400 hover:text-red-300 px-1"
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
                            className={selectClass("font-mono text-xs")}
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
                            className={`sm:col-span-2 ${inputClass()}`}
                          />
                          <input
                            type="text"
                            required
                            value={ajMontoStr}
                            onChange={(e) => setAjMontoStr(e.target.value)}
                            placeholder="Monto $"
                            className={inputClass("font-mono")}
                          />
                        </div>
                        <div className="flex flex-wrap gap-3 items-center">
                          <input
                            type="text"
                            required
                            value={ajMotivo}
                            onChange={(e) => setAjMotivo(e.target.value)}
                            placeholder="Motivo obligatorio para bitácora de auditoría..."
                            className={`flex-1 min-w-[220px] ${inputClass()}`}
                          />
                          <button type="submit" disabled={busy} className={btnClass("primary")}>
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
                    <EmptyState
                      title="Sin lotes generados"
                      description="Genera un lote en PDF Media Carta o ESC/POS desde los botones superiores."
                    />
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
                          className={badgeClass(
                            l.estado === "COMPLETADO"
                              ? "emerald"
                              : l.estado === "INTERRUMPIDO"
                              ? "red"
                              : "neutral"
                          )}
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
                  <EmptyState
                    title="Selecciona un lote"
                    description="Aquí podrás verificar qué recibos salieron y reanudar exactamente desde donde se atascó el papel."
                  />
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
                          className={btnClass("warning")}
                        >
                          Reanudar desde #{loteDetalle.lote.ultimo_indice_impreso + 1}
                        </button>
                      )}
                    </div>

                    <div className="overflow-x-auto max-h-[56vh] overflow-y-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="sticky top-0 bg-zinc-950 text-zinc-400 uppercase border-b border-zinc-800">
                          <tr>
                            <th className="px-3 py-2">#</th>
                            <th className="px-3 py-2">Empleado</th>
                            <th className="px-3 py-2 text-right">Neto</th>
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
                              <td className="px-3 py-2 text-right font-mono">
                                {formatCentavos(it.neto_centavos)}
                              </td>
                              <td className="px-3 py-2 font-mono">
                                <span
                                  className={badgeClass(
                                    it.estado === "IMPRESO"
                                      ? "emerald"
                                      : it.estado === "ERROR"
                                      ? "red"
                                      : "amber"
                                  )}
                                >
                                  {it.estado}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-right">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAtascoTarget({
                                      loteId: loteDetalle.lote.id,
                                      orden: it.orden,
                                      total: loteDetalle.lote.total_recibos,
                                    })
                                  }
                                  className={btnClass("secondary", "sm")}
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
                try {
                  const info = await apiEtapa4.generarPdfResumenEfectivo(periodoId);
                  setUltimoPdfEfectivo(info);
                  notifySuccess("PDF de Hoja Resumen de Efectivo generado.");
                } catch (err) {
                  notifyError(err);
                } finally {
                  setBusy(false);
                }
              }}
              onAbrirPdf={(ruta) => apiEtapa4.abrirPdfGenerado(ruta)}
              onDescargarPdf={descargarPdfBytes}
            />
          )}
        </>
      )}

      <ShortcutBar
        items={[
          { key: "↑ ↓", label: "Cambiar recibo en revisión" },
          { key: "Enter", label: "Aplicar ajuste" },
        ]}
      />

      <ConfirmDialog
        open={eliminarPartidaId !== null}
        title="Eliminar ajuste auditado"
        tone="danger"
        requireMotivo
        initialMotivo="Corrección de ajuste"
        confirmLabel="Eliminar ajuste"
        busy={busy}
        description="Se recalcularán automáticamente el neto y la dispersión tarjeta/efectivo."
        onCancel={() => setEliminarPartidaId(null)}
        onConfirm={(motivo) => {
          if (eliminarPartidaId !== null) return ejecutarEliminarAjuste(eliminarPartidaId, motivo);
        }}
      />

      <ConfirmDialog
        open={atascoTarget !== null}
        title={`Preparar reimpresión desde recibo #${atascoTarget?.orden ?? ""}`}
        tone="warning"
        confirmLabel="Marcar atasco y preparar"
        busy={busy}
        description={
          atascoTarget ? (
            <p>
              Los recibos del <strong>#{atascoTarget.orden}</strong> al{" "}
              <strong>#{atascoTarget.total}</strong> ({atascoTarget.total - atascoTarget.orden + 1}{" "}
              recibo(s)) pasarán a estado <code>PENDIENTE</code> para reimprimir desde allí sin
              repetir los anteriores.
            </p>
          ) : null
        }
        onCancel={() => setAtascoTarget(null)}
        onConfirm={() => {
          if (atascoTarget) return ejecutarReportarAtasco(atascoTarget.loteId, atascoTarget.orden);
        }}
      />
    </div>
  );
}
