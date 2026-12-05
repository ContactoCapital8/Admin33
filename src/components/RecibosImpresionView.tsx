import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  Layers,
  Lock,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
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
import { formatCentavos, parsePesosACentavos, type PatronEmpleado, type Sucursal } from "../types/nucleo";
import { ResumenEfectivoPanel } from "./ResumenEfectivoPanel";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import { SlideDrawer } from "./ui/SlideDrawer";
import {
  btnClass,
  cardClass,
  EmptyState,
  inputClass,
  LoadingBlock,
  selectClass,
  ShortcutBar,
  StatusBadge,
} from "./ui/primitives";
import { useToast } from "./ui/ToastContext";

interface Props {
  sucursales: Sucursal[];
}

function schemeBadgeTone(esquema: string): "amber" | "emerald" | "indigo" | "neutral" {
  if (esquema === "EFECTIVO") return "amber";
  if (esquema === "TARJETA") return "emerald";
  if (esquema === "MIXTO" || esquema === "MIXTO_VARIABLE") return "indigo";
  return "neutral";
}

export function RecibosImpresionView({ sucursales }: Props) {
  const [periodos, setPeriodos] = useState<Periodo[]>([]);
  const [periodoId, setPeriodoId] = useState<number | null>(null);
  const [recibos, setRecibos] = useState<ReciboNomina[]>([]);
  const [filtroSucursal, setFiltroSucursal] = useState<number | "TODAS">("TODAS");
  const [filtroPatron, setFiltroPatron] = useState<"TODOS" | PatronEmpleado>("TODOS");
  const [filtroEsquema, setFiltroEsquema] = useState<string>("TODOS");
  const [busqueda, setBusqueda] = useState("");
  const [subTab, setSubTab] = useState<"REVISION" | "LOTES" | "EFECTIVO">("REVISION");
  const [loading, setLoading] = useState(false);

  const [selectedReciboId, setSelectedReciboId] = useState<number | null>(null);
  const [reciboDetalle, setReciboDetalle] = useState<ReciboConPartidas | null>(null);

  // Ajuste auditado en SlideDrawer (Candado 4)
  const [drawerAjusteOpen, setDrawerAjusteOpen] = useState(false);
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
      if (filtroPatron !== "TODOS" && r.patron_usado !== filtroPatron) return false;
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
  }, [recibos, filtroSucursal, filtroPatron, filtroEsquema, busqueda]);

  const revisadosCount = useMemo(
    () => filtrados.filter((r) => r.congelado || r.estado_calculo === "REVISADO").length,
    [filtrados]
  );

  const revisadosPct =
    filtrados.length > 0 ? Math.round((revisadosCount / filtrados.length) * 100) : 0;

  const loteActivo = loteDetalle?.lote ?? lotes[0] ?? null;
  const impresosPct =
    loteActivo && loteActivo.total_recibos > 0
      ? Math.round((loteActivo.ultimo_indice_impreso / loteActivo.total_recibos) * 100)
      : 0;

  useEffect(() => {
    if (subTab !== "REVISION" || eliminarPartidaId !== null || drawerAjusteOpen) return;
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
  }, [subTab, filtrados, selectedReciboId, eliminarPartidaId, drawerAjusteOpen]);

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
      setDrawerAjusteOpen(false);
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

  const percepcionesDetalle = useMemo(
    () => reciboDetalle?.partidas.filter((p) => p.naturaleza === "PERCEPCION") ?? [],
    [reciboDetalle]
  );

  const deduccionesDetalle = useMemo(
    () => reciboDetalle?.partidas.filter((p) => p.naturaleza === "DEDUCCION") ?? [],
    [reciboDetalle]
  );

  return (
    <div className="space-y-4">
      <div className={`${cardClass("p-4")} space-y-4`}>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pb-3.5 border-b border-emerald-950/10 dark:border-white/10">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#0F1F18] dark:text-[#FAFAFA] flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                Avance de Revisión (filtro actual)
              </span>
              <span className="text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                <strong className="text-[#0F1F18] dark:text-[#FAFAFA]">{revisadosCount}</strong> de{" "}
                <strong className="text-[#0F1F18] dark:text-[#FAFAFA]">{filtrados.length}</strong>{" "}
                recibos revisados ({revisadosPct}%)
              </span>
            </div>
            <div className="h-2 rounded-full bg-emerald-950/[0.06] border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  revisadosPct === 100 && filtrados.length > 0
                    ? "bg-emerald-500"
                    : "bg-gradient-to-r from-emerald-600 to-teal-500 dark:bg-none dark:bg-indigo-500"
                }`}
                style={{ width: `${revisadosPct}%` }}
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#0F1F18] dark:text-[#FAFAFA] flex items-center gap-1.5">
                <Printer className="w-3.5 h-3.5 text-teal-600 dark:text-indigo-400" />
                {loteActivo
                  ? `Último lote #${loteActivo.id} (${loteActivo.formato})`
                  : "Estado de impresión en lote"}
              </span>
              <span className="text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                {loteActivo ? (
                  <>
                    <strong className="text-[#0F1F18] dark:text-[#FAFAFA]">
                      {loteActivo.ultimo_indice_impreso}
                    </strong>{" "}
                    de{" "}
                    <strong className="text-[#0F1F18] dark:text-[#FAFAFA]">
                      {loteActivo.total_recibos}
                    </strong>{" "}
                    impresos ({impresosPct}%)
                  </>
                ) : (
                  "Sin lotes emitidos aún"
                )}
              </span>
            </div>
            <div className="h-2 rounded-full bg-emerald-950/[0.06] border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  loteActivo?.estado === "INTERRUMPIDO"
                    ? "bg-red-500"
                    : impresosPct === 100
                    ? "bg-emerald-500"
                    : "bg-gradient-to-r from-emerald-600 to-teal-500 dark:bg-none dark:bg-indigo-500"
                }`}
                style={{ width: `${impresosPct}%` }}
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={periodoId ?? ""}
              onChange={(e) => setPeriodoId(e.target.value ? Number(e.target.value) : null)}
              className={selectClass("text-xs tabular-nums min-w-[220px]")}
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
              value={filtroPatron}
              onChange={(e) => setFiltroPatron(e.target.value as "TODOS" | PatronEmpleado)}
              className={selectClass("text-xs font-medium")}
            >
              <option value="TODOS">Todos los patrones</option>
              <option value="CESAR">CESAR</option>
              <option value="ROCIO">ROCIO</option>
            </select>

            <select
              value={filtroEsquema}
              onChange={(e) => setFiltroEsquema(e.target.value)}
              className={selectClass("text-xs")}
            >
              <option value="TODOS">Todos los pagos</option>
              <option value="EFECTIVO">EFECTIVO</option>
              <option value="MIXTO_VARIABLE">MIXTO VARIABLE</option>
              <option value="TARJETA">TARJETA</option>
              <option value="MIXTO">MIXTO (Fijo)</option>
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#52635B] dark:text-[#A1A1AA] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar empleado o #..."
                className={inputClass("w-48 pl-8 text-xs")}
              />
            </div>
          </div>

          <StatusBadge
            tone={revisadosCount === filtrados.length && filtrados.length > 0 ? "emerald" : "neutral"}
          >
            <span className="tabular-nums">
              {revisadosCount}/{filtrados.length} revisados
            </span>
          </StatusBadge>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-emerald-950/10 dark:border-white/10">
          <button
            type="button"
            disabled={busy || filtrados.length === 0}
            onClick={() => void handleLotePdfMediaCarta()}
            className={btnClass("primary")}
          >
            <FileText className="w-4 h-4" />
            <span className="tabular-nums">
              {busy ? "Generando PDF..." : `Generar PDF Media Carta (${filtrados.length})`}
            </span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={impresoraSel}
              onChange={(e) => setImpresoraSel(e.target.value)}
              className={selectClass("w-56 text-xs")}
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
              <Printer className="w-4 h-4" />
              Imprimir Lote 80mm ESC/POS
            </button>
          </div>
        </div>
      </div>

      {ultimoPdfLote && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 dark:border-indigo-500/30 dark:bg-indigo-500/10 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <StatusBadge tone="emerald">PDF Media Carta</StatusBadge>
            <span className="font-mono text-[#0F1F18] dark:text-[#FAFAFA] truncate">
              {ultimoPdfLote.ruta_archivo}
            </span>
            <span className="text-[#52635B] dark:text-[#A1A1AA] tabular-nums shrink-0">
              ({ultimoPdfLote.total_recibos} recibo(s), {ultimoPdfLote.total_paginas} hoja(s))
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void apiEtapa4.abrirPdfGenerado(ultimoPdfLote.ruta_archivo)}
              className={btnClass("primary", "sm")}
            >
              <ExternalLink className="w-3.5 h-3.5" />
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
              <Download className="w-3.5 h-3.5" />
              Guardar copia .pdf
            </button>
          </div>
        </div>
      )}

      <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#F2FAF5] border border-emerald-950/10 dark:bg-[#111114] dark:border-white/10 p-1">
        <button
          type="button"
          onClick={() => setSubTab("REVISION")}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
            subTab === "REVISION"
              ? "bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs dark:bg-none dark:bg-indigo-500 dark:shadow-none"
              : "text-[#52635B] hover:text-[#0F1F18] hover:bg-white/70 dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] dark:hover:bg-[#18181B]"
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          Revisión Dividida y Ajustes
          <span className="tabular-nums opacity-80">({filtrados.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab("LOTES")}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
            subTab === "LOTES"
              ? "bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs dark:bg-none dark:bg-indigo-500 dark:shadow-none"
              : "text-[#52635B] hover:text-[#0F1F18] hover:bg-white/70 dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] dark:hover:bg-[#18181B]"
          }`}
        >
          <Printer className="w-3.5 h-3.5" />
          Lotes y Recuperación de Atasco
          <span className="tabular-nums opacity-80">({lotes.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab("EFECTIVO")}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
            subTab === "EFECTIVO"
              ? "bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs dark:bg-none dark:bg-indigo-500 dark:shadow-none"
              : "text-[#52635B] hover:text-[#0F1F18] hover:bg-white/70 dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] dark:hover:bg-[#18181B]"
          }`}
        >
          <Banknote className="w-3.5 h-3.5" />
          Hoja Efectivo y Billetes
        </button>
      </div>

      {loading && recibos.length === 0 ? (
        <LoadingBlock text="Cargando recibos y lotes de impresión..." />
      ) : (
        <>
          {subTab === "REVISION" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              <section
                className={`${cardClass("overflow-hidden flex flex-col max-h-[70vh]")} lg:col-span-5`}
              >
                <div className="px-4 py-2.5 border-b border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5]/70 dark:bg-[#18181B]/60 flex items-center justify-between text-xs text-[#52635B] dark:text-[#A1A1AA]">
                  <span className="tabular-nums">{filtrados.length} recibo(s) filtrado(s)</span>
                  <span className="font-mono text-[11px]">↑ ↓ navegar</span>
                </div>
                <div className="divide-y divide-emerald-950/[0.06] dark:divide-white/5 overflow-y-auto flex-1">
                  {filtrados.length === 0 ? (
                    <EmptyState
                      title="Sin recibos para estos filtros"
                      description="Calcula la pre-nómina del periodo o limpia los filtros de sucursal/esquema."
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
                          className={`w-full text-left px-4 py-3 transition flex items-center justify-between gap-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500 dark:focus-visible:ring-indigo-500 ${
                            sel
                              ? "bg-emerald-500/10 border-l-2 border-l-emerald-600 dark:bg-indigo-500/12 dark:border-l-indigo-500"
                              : "hover:bg-emerald-50/40 dark:hover:bg-[#18181B]/70"
                          }`}
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="text-sm font-medium text-[#0F1F18] dark:text-[#FAFAFA] truncate">
                              <span className="font-mono text-xs text-emerald-700 dark:text-indigo-400 mr-2 tabular-nums">
                                {r.numero_empleado}
                              </span>
                              {r.nombre_completo}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#52635B] dark:text-[#A1A1AA] truncate">
                              <span className="truncate">
                                {r.patron_usado} · {r.sucursal_nombre}
                              </span>
                              <StatusBadge tone={schemeBadgeTone(r.esquema_pago_usado)}>
                                {r.esquema_pago_usado === "MIXTO_VARIABLE"
                                  ? "MIXTO VAR"
                                  : r.esquema_pago_usado}
                              </StatusBadge>
                              {r.tipo_recibo === "HORAS_EXTRA" && (
                                <StatusBadge tone="indigo">VALE H. EXTRA</StatusBadge>
                              )}
                            </div>
                          </div>

                          <div className="text-right shrink-0 space-y-1">
                            <div className="text-xs font-semibold text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums">
                              {formatCentavos(r.neto_centavos)}
                            </div>
                            <StatusBadge
                              tone={
                                r.congelado
                                  ? "amber"
                                  : r.estado_calculo === "REVISADO"
                                  ? "emerald"
                                  : "neutral"
                              }
                            >
                              {r.congelado ? "CONGELADO" : r.estado_calculo}
                            </StatusBadge>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </section>

              <section className="lg:col-span-7 space-y-4">
                {!reciboDetalle ? (
                  <div className={cardClass()}>
                    <EmptyState
                      title="Selecciona un recibo"
                      description="Elige un recibo de la lista para revisar su vista previa viva o agregar ajustes auditados."
                    />
                  </div>
                ) : (
                  <div className={`${cardClass("p-5")} space-y-5`}>
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-emerald-950/10 dark:border-white/10 pb-4">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#52635B] dark:text-[#A1A1AA]">
                          <span className="font-mono text-emerald-700 dark:text-indigo-400 tabular-nums">
                            Recibo #{reciboDetalle.recibo.id}
                          </span>
                          <span>·</span>
                          <span className="font-mono tabular-nums">
                            {periodoActual?.codigo ?? ""}
                          </span>
                          <StatusBadge
                            tone={schemeBadgeTone(reciboDetalle.recibo.esquema_pago_usado)}
                          >
                            {reciboDetalle.recibo.esquema_pago_usado === "MIXTO_VARIABLE"
                              ? "MIXTO VARIABLE"
                              : reciboDetalle.recibo.esquema_pago_usado}
                          </StatusBadge>
                          <StatusBadge tone="neutral">
                            {reciboDetalle.recibo.patron_usado}
                          </StatusBadge>
                          {reciboDetalle.recibo.tipo_recibo === "HORAS_EXTRA" && (
                            <StatusBadge tone="indigo">VALE HORAS EXTRA</StatusBadge>
                          )}
                          {reciboDetalle.recibo.congelado && (
                            <StatusBadge tone="amber">
                              <span className="inline-flex items-center gap-1">
                                <Lock className="w-3 h-3" /> CONGELADO
                              </span>
                            </StatusBadge>
                          )}
                        </div>
                        <h3 className="text-base font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                          <span className="font-mono text-sm text-[#52635B] dark:text-[#A1A1AA] mr-2 tabular-nums">
                            {reciboDetalle.recibo.numero_empleado}
                          </span>
                          {reciboDetalle.recibo.nombre_completo}
                        </h3>
                        <p className="text-xs text-[#52635B] dark:text-[#A1A1AA]">
                          Sucursal:{" "}
                          <span className="text-[#0F1F18] dark:text-[#FAFAFA]">
                            {reciboDetalle.recibo.sucursal_nombre}
                          </span>
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {!reciboDetalle.recibo.congelado && (
                          <>
                            <button
                              type="button"
                              onClick={() => setDrawerAjusteOpen(true)}
                              className={btnClass("secondary", "sm")}
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Agregar Ajuste Auditado
                            </button>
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
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {reciboDetalle.recibo.estado_calculo === "REVISADO"
                                ? "Revisado"
                                : "Marcar Revisado"}
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="rounded-lg bg-[#F2FAF5]/80 border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 p-3">
                        <div className="text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
                          Sueldo Base
                        </div>
                        <div className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums mt-1">
                          {formatCentavos(reciboDetalle.recibo.sueldo_base_usado_centavos)}
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#F2FAF5]/80 border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 p-3">
                        <div className="text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
                          Percepciones
                        </div>
                        <div className="text-sm font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums mt-1">
                          {formatCentavos(reciboDetalle.recibo.total_percepciones_centavos)}
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#F2FAF5]/80 border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 p-3">
                        <div className="text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
                          Deducciones
                        </div>
                        <div className="text-sm font-semibold text-red-600 dark:text-red-300 tabular-nums mt-1">
                          {formatCentavos(reciboDetalle.recibo.total_deducciones_centavos)}
                        </div>
                      </div>
                      <div className="rounded-lg bg-emerald-50 border border-emerald-200 dark:bg-indigo-500/10 dark:border-indigo-500/30 p-3">
                        <div className="text-[11px] uppercase tracking-wider text-emerald-800 dark:text-indigo-300">
                          Neto a Pagar
                        </div>
                        <div className="text-base font-semibold text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums mt-0.5">
                          {formatCentavos(reciboDetalle.recibo.neto_centavos)}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                      <div className="rounded-lg border border-emerald-950/10 bg-[#F7FCF9]/70 dark:border-white/10 dark:bg-[#18181B]/70 p-3.5 space-y-2">
                        <div className="flex items-center justify-between border-b border-emerald-950/10 dark:border-white/10 pb-2">
                          <span className="font-semibold text-emerald-700 dark:text-emerald-300 uppercase tracking-wider text-[11px]">
                            Percepciones
                          </span>
                          <span className="text-[11px] text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                            {percepcionesDetalle.length} concepto(s)
                          </span>
                        </div>
                        <div className="space-y-1.5">
                          {percepcionesDetalle.map((p) => (
                            <div
                              key={p.id}
                              className="flex items-center justify-between gap-2 py-0.5"
                            >
                              <span
                                className="text-[#0F1F18] dark:text-[#FAFAFA] truncate"
                                title={p.motivo_ajuste ?? p.concepto}
                              >
                                {p.concepto}
                                {p.es_ajuste_manual && (
                                  <span className="ml-1.5 text-[10px] text-amber-700 dark:text-amber-300 font-mono">
                                    [AJUSTE]
                                  </span>
                                )}
                              </span>
                              <div className="flex items-center gap-2 shrink-0 tabular-nums">
                                <span className="text-[#0F1F18] dark:text-[#FAFAFA]">
                                  {formatCentavos(p.monto_centavos)}
                                </span>
                                {p.es_ajuste_manual && !reciboDetalle.recibo.congelado && (
                                  <button
                                    type="button"
                                    onClick={() => setEliminarPartidaId(p.id)}
                                    className="text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 p-0.5 rounded hover:bg-red-500/10"
                                    title="Eliminar ajuste auditado"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="rounded-lg border border-emerald-950/10 bg-[#F7FCF9]/70 dark:border-white/10 dark:bg-[#18181B]/70 p-3.5 space-y-2">
                        <div className="flex items-center justify-between border-b border-emerald-950/10 dark:border-white/10 pb-2">
                          <span className="font-semibold text-red-600 dark:text-red-300 uppercase tracking-wider text-[11px]">
                            Deducciones
                          </span>
                          <span className="text-[11px] text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                            {deduccionesDetalle.length} concepto(s)
                          </span>
                        </div>
                        {deduccionesDetalle.length === 0 ? (
                          <div className="text-[#52635B] dark:text-[#A1A1AA] py-2">
                            Sin deducciones aplicadas.
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            {deduccionesDetalle.map((p) => (
                              <div
                                key={p.id}
                                className="flex items-center justify-between gap-2 py-0.5"
                              >
                                <span
                                  className="text-[#0F1F18] dark:text-[#FAFAFA] truncate"
                                  title={p.motivo_ajuste ?? p.concepto}
                                >
                                  {p.concepto}
                                  {p.es_ajuste_manual && (
                                    <span className="ml-1.5 text-[10px] text-amber-700 dark:text-amber-300 font-mono">
                                      [AJUSTE]
                                    </span>
                                  )}
                                </span>
                                <div className="flex items-center gap-2 shrink-0 tabular-nums">
                                  <span className="text-red-600 dark:text-red-300">
                                    {formatCentavos(p.monto_centavos)}
                                  </span>
                                  {p.es_ajuste_manual && !reciboDetalle.recibo.congelado && (
                                    <button
                                      type="button"
                                      onClick={() => setEliminarPartidaId(p.id)}
                                      className="text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 p-0.5 rounded hover:bg-red-500/10"
                                      title="Eliminar ajuste auditado"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="border-t border-emerald-950/10 dark:border-white/10 pt-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex flex-wrap items-center gap-4 tabular-nums">
                        <span className="inline-flex items-center gap-1.5 text-[#52635B] dark:text-[#A1A1AA]">
                          <CreditCard className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          Tarjeta:{" "}
                          <strong className="text-[#0F1F18] dark:text-[#FAFAFA]">
                            {formatCentavos(reciboDetalle.recibo.pago_tarjeta_centavos)}
                          </strong>
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-[#52635B] dark:text-[#A1A1AA]">
                          <Banknote className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                          Sobre Efectivo:{" "}
                          <strong className="text-amber-700 dark:text-amber-300">
                            {formatCentavos(reciboDetalle.recibo.pago_efectivo_centavos)}
                          </strong>
                        </span>
                      </div>
                      <span className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                        Ajustes trazables vía bitácora (Candado 4)
                      </span>
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}

          {subTab === "LOTES" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              <section className={`${cardClass("overflow-hidden")} lg:col-span-5`}>
                <div className="px-4 py-2.5 border-b border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5]/70 dark:bg-[#18181B]/60 text-xs text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                  Historial de lotes de impresión ({lotes.length})
                </div>
                <div className="divide-y divide-emerald-950/[0.06] dark:divide-white/5">
                  {lotes.length === 0 ? (
                    <EmptyState
                      title="Sin lotes generados"
                      description="Genera un lote en PDF Media Carta o ESC/POS desde los botones superiores."
                    />
                  ) : (
                    lotes.map((l) => {
                      const pct =
                        l.total_recibos > 0
                          ? Math.round((l.ultimo_indice_impreso / l.total_recibos) * 100)
                          : 0;
                      const isSel = loteDetalle?.lote.id === l.id;
                      return (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() => void apiEtapa4.obtenerLoteDetalle(l.id).then(setLoteDetalle)}
                          className={`w-full text-left px-4 py-3 flex items-center justify-between gap-3 transition ${
                            isSel
                              ? "bg-emerald-500/10 border-l-2 border-l-emerald-600 dark:bg-indigo-500/12 dark:border-l-indigo-500"
                              : "hover:bg-emerald-50/40 dark:hover:bg-[#18181B]/70"
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex items-center gap-2 text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums">
                              <span>Lote #{l.id}</span>
                              <span className="text-[#52635B] dark:text-[#A1A1AA] font-mono text-[11px]">
                                {l.formato}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-1.5 rounded-full bg-emerald-950/[0.06] dark:bg-[#18181B] overflow-hidden">
                                <div
                                  className={`h-full ${
                                    l.estado === "INTERRUMPIDO"
                                      ? "bg-red-500"
                                      : l.estado === "COMPLETADO"
                                      ? "bg-emerald-500"
                                      : "bg-teal-600 dark:bg-indigo-500"
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <span className="text-[11px] text-[#52635B] dark:text-[#A1A1AA] tabular-nums shrink-0">
                                {l.ultimo_indice_impreso}/{l.total_recibos}
                              </span>
                            </div>
                          </div>
                          <StatusBadge
                            tone={
                              l.estado === "COMPLETADO"
                                ? "emerald"
                                : l.estado === "INTERRUMPIDO"
                                ? "red"
                                : l.estado === "EN_PROCESO"
                                ? "indigo"
                                : "neutral"
                            }
                          >
                            {l.estado}
                          </StatusBadge>
                        </button>
                      );
                    })
                  )}
                </div>
              </section>

              <section className={`${cardClass("overflow-hidden")} lg:col-span-7`}>
                {!loteDetalle ? (
                  <EmptyState
                    title="Selecciona un lote"
                    description="Aquí podrás verificar qué recibos salieron y reanudar exactamente desde donde se atascó el papel."
                  />
                ) : (
                  <div>
                    <div className="px-4 py-3.5 border-b border-emerald-950/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-3 bg-[#F2FAF5]/70 dark:bg-[#18181B]/60">
                      <div>
                        <h3 className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums">
                          Lote #{loteDetalle.lote.id} · {loteDetalle.lote.formato}
                        </h3>
                        <p className="text-xs text-[#52635B] dark:text-[#A1A1AA] tabular-nums mt-0.5">
                          Impresos: {loteDetalle.lote.ultimo_indice_impreso} de{" "}
                          {loteDetalle.lote.total_recibos} recibo(s)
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
                          className={btnClass("warning", "sm")}
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Reanudar desde #{loteDetalle.lote.ultimo_indice_impreso + 1}
                        </button>
                      )}
                    </div>

                    <div className="overflow-x-auto max-h-[58vh] overflow-y-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="sticky top-0 bg-emerald-50/90 dark:bg-[#09090B] text-[#52635B] dark:text-[#A1A1AA] uppercase border-b border-emerald-950/10 dark:border-white/10 text-[11px] tracking-wider backdrop-blur">
                          <tr>
                            <th className="px-3.5 py-2.5">#</th>
                            <th className="px-3.5 py-2.5">Empleado</th>
                            <th className="px-3.5 py-2.5">Pago</th>
                            <th className="px-3.5 py-2.5 text-right">Neto</th>
                            <th className="px-3.5 py-2.5">Estado</th>
                            <th className="px-3.5 py-2.5 text-right">Recuperación</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-emerald-950/[0.06] dark:divide-white/5">
                          {loteDetalle.items.map((it) => (
                            <tr
                              key={it.id}
                              className="hover:bg-emerald-50/40 dark:hover:bg-[#18181B]/50"
                            >
                              <td className="px-3.5 py-2.5 font-mono text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                                {it.orden}
                              </td>
                              <td className="px-3.5 py-2.5">
                                <span className="font-mono text-emerald-700 dark:text-indigo-400 mr-1.5 tabular-nums">
                                  {it.numero_empleado}
                                </span>
                                <span className="text-[#0F1F18] dark:text-[#FAFAFA]">
                                  {it.nombre_completo}
                                </span>
                              </td>
                              <td className="px-3.5 py-2.5">
                                <StatusBadge tone={schemeBadgeTone(it.esquema_pago_usado)}>
                                  {it.esquema_pago_usado}
                                </StatusBadge>
                              </td>
                              <td className="px-3.5 py-2.5 text-right text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums">
                                {formatCentavos(it.neto_centavos)}
                              </td>
                              <td className="px-3.5 py-2.5">
                                <StatusBadge
                                  tone={
                                    it.estado === "IMPRESO"
                                      ? "emerald"
                                      : it.estado === "ERROR"
                                      ? "red"
                                      : "amber"
                                  }
                                >
                                  {it.estado}
                                </StatusBadge>
                              </td>
                              <td className="px-3.5 py-2.5 text-right">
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
                                  <AlertTriangle className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                                  Atasco (#{it.orden})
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
          { key: "Esc", label: "Cerrar panel lateral" },
        ]}
      />

      <SlideDrawer
        open={drawerAjusteOpen && Boolean(reciboDetalle) && !reciboDetalle?.recibo.congelado}
        title="Agregar Ajuste Auditado"
        subtitle={
          reciboDetalle
            ? `${reciboDetalle.recibo.numero_empleado} — ${reciboDetalle.recibo.nombre_completo}`
            : undefined
        }
        onClose={() => setDrawerAjusteOpen(false)}
      >
        <form onSubmit={(e) => void handleAgregarAjuste(e)} className="space-y-4">
          <div className="rounded-lg bg-[#F2FAF5] border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 p-3 text-xs text-[#52635B] dark:text-[#A1A1AA]">
            Regla de auditoría (Candado 4): nunca se sobrescribe el neto directo; cada ajuste crea
            una partida trazable con motivo obligatorio y recalcula Tarjeta vs. Efectivo.
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
              Naturaleza
            </label>
            <select
              value={ajNat}
              onChange={(e) => setAjNat(e.target.value as "PERCEPCION" | "DEDUCCION")}
              className={selectClass("w-full")}
            >
              <option value="PERCEPCION">PERCEPCION (+)</option>
              <option value="DEDUCCION">DEDUCCION (-)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
              Concepto del ajuste
            </label>
            <input
              type="text"
              required
              value={ajConcepto}
              onChange={(e) => setAjConcepto(e.target.value)}
              placeholder="Ej. Bono puntualidad extraordinario"
              className={inputClass("w-full")}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
              Monto ($ MXN)
            </label>
            <input
              type="text"
              required
              value={ajMontoStr}
              onChange={(e) => setAjMontoStr(e.target.value)}
              placeholder="0.00"
              className={inputClass("w-full font-mono tabular-nums")}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
              Motivo obligatorio para bitácora
            </label>
            <textarea
              required
              rows={3}
              value={ajMotivo}
              onChange={(e) => setAjMotivo(e.target.value)}
              placeholder="Describe la razón del ajuste autorizado..."
              className={inputClass("w-full resize-none")}
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-emerald-950/10 dark:border-white/10">
            <button
              type="button"
              onClick={() => setDrawerAjusteOpen(false)}
              className={btnClass("secondary")}
            >
              Cancelar
            </button>
            <button type="submit" disabled={busy} className={btnClass("primary")}>
              Aplicar Ajuste Auditado
            </button>
          </div>
        </form>
      </SlideDrawer>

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
