import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Banknote,
  Calculator,
  CheckCircle2,
  CreditCard,
  Eye,
  FileSpreadsheet,
  Lock,
  Receipt,
  Search,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { apiEtapa2 } from "../api/etapa2";
import { apiEtapa3 } from "../api/etapa3";
import type { Periodo } from "../types/etapa2";
import type { ReciboConPartidas, ResumenNominaPeriodo } from "../types/etapa3";
import { formatCentavos, type PatronEmpleado, type Sucursal } from "../types/nucleo";
import { PlantillaContadoraPanel } from "./PlantillaContadoraPanel";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import { SlideDrawer } from "./ui/SlideDrawer";
import {
  btnClass,
  cardClass,
  EmptyState,
  inputClass,
  LoadingBlock,
  selectClass,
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

export function PrenominaView({ sucursales }: Props) {
  const [periodos, setPeriodos] = useState<Periodo[]>([]);
  const [periodoId, setPeriodoId] = useState<number | null>(null);
  const [resumen, setResumen] = useState<ResumenNominaPeriodo | null>(null);
  const [filtroSucursal, setFiltroSucursal] = useState<number | "TODAS">("TODAS");
  const [filtroPatron, setFiltroPatron] = useState<"TODOS" | PatronEmpleado>("TODOS");
  const [busqueda, setBusqueda] = useState("");
  const [subTab, setSubTab] = useState<"RECIBOS" | "ALERTAS" | "PLANTILLA">("RECIBOS");
  const [reciboDetalle, setReciboDetalle] = useState<ReciboConPartidas | null>(null);

  const [loading, setLoading] = useState(false);
  const [calculando, setCalculando] = useState(false);
  const [cerrando, setCerrando] = useState(false);
  const [showCerrarDialog, setShowCerrarDialog] = useState(false);
  const [resolverTargetId, setResolverTargetId] = useState<number | null>(null);

  const { notifyError, notifySuccess } = useToast();

  const cargarPeriodos = useCallback(async () => {
    try {
      const list = await apiEtapa2.listarPeriodos();
      setPeriodos(list);
      setPeriodoId((prev) => {
        if (prev !== null && list.some((p) => p.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      notifyError(err);
    }
  }, [notifyError]);

  const cargarResumen = useCallback(
    async (pid: number | null) => {
      if (pid === null) {
        setResumen(null);
        setReciboDetalle(null);
        return;
      }
      setLoading(true);
      try {
        const res = await apiEtapa3.obtenerResumenNominaPeriodo(pid);
        setResumen(res);
        setReciboDetalle(null);
      } catch (err) {
        notifyError(err);
      } finally {
        setLoading(false);
      }
    },
    [notifyError]
  );

  useEffect(() => {
    void cargarPeriodos();
  }, [cargarPeriodos]);

  useEffect(() => {
    void cargarResumen(periodoId);
  }, [periodoId, cargarResumen]);

  const periodoActual = periodos.find((p) => p.id === periodoId) ?? null;
  const esCerrado = periodoActual?.estado === "CERRADO";

  const recibosFiltrados = useMemo(() => {
    if (!resumen) return [];
    const q = busqueda.trim().toLowerCase();
    return resumen.recibos.filter((r) => {
      if (filtroSucursal !== "TODAS" && r.sucursal_id !== filtroSucursal) return false;
      if (filtroPatron !== "TODOS" && r.patron_usado !== filtroPatron) return false;
      if (
        q &&
        !r.nombre_completo.toLowerCase().includes(q) &&
        !r.numero_empleado.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [resumen, filtroSucursal, filtroPatron, busqueda]);

  const handleCalcular = async () => {
    if (periodoId === null) return;
    setCalculando(true);
    try {
      const res = await apiEtapa3.calcularPrenominaPeriodo(periodoId);
      setResumen(res);
      setReciboDetalle(null);
      notifySuccess(
        `Pre-nómina calculada: ${res.total_recibos} recibo(s), neto total ${formatCentavos(res.total_neto_centavos)}.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setCalculando(false);
    }
  };

  const ejecutarCierre = async (motivo: string) => {
    if (periodoId === null || !periodoActual) return;
    setCerrando(true);
    try {
      const res = await apiEtapa3.cerrarPeriodo(periodoId, motivo);
      setResumen(res);
      setShowCerrarDialog(false);
      await cargarPeriodos();
      notifySuccess(`Periodo ${periodoActual.codigo} CERRADO y congelado exitosamente.`);
    } catch (err) {
      notifyError(err);
    } finally {
      setCerrando(false);
    }
  };

  const handleSelectRecibo = async (reciboId: number) => {
    try {
      const det = await apiEtapa3.obtenerReciboConPartidas(reciboId);
      setReciboDetalle(det);
    } catch (err) {
      notifyError(err);
    }
  };

  const ejecutarResolverAlerta = async (alertaId: number, nota: string) => {
    setCerrando(true);
    try {
      await apiEtapa3.resolverAlerta(alertaId, nota);
      setResolverTargetId(null);
      await cargarResumen(periodoId);
      notifySuccess("Alerta marcada como resuelta en bitácora.");
    } catch (err) {
      notifyError(err);
    } finally {
      setCerrando(false);
    }
  };

  const criticasPendientes = resumen?.alertas_criticas_pendientes ?? 0;

  return (
    <div className="space-y-4">
      <div className={`${cardClass("p-3.5")} flex flex-wrap items-center justify-between gap-3`}>
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={periodoId ?? ""}
            onChange={(e) => setPeriodoId(e.target.value ? Number(e.target.value) : null)}
            className={selectClass("text-xs tabular-nums min-w-[230px]")}
          >
            {periodos.length === 0 ? (
              <option value="">Sin periodos creados (crea uno en Incidencias)</option>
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

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#52635B] dark:text-[#A1A1AA] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Filtrar recibos o #..."
              className={inputClass("w-48 pl-8 text-xs")}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!esCerrado && periodoId !== null && (
            <>
              <button
                type="button"
                disabled={calculando}
                onClick={() => void handleCalcular()}
                className={btnClass("primary")}
              >
                <Calculator className="w-4 h-4" />
                {calculando ? "Calculando..." : "Calcular / Recalcular Pre-nómina"}
              </button>
              <button
                type="button"
                disabled={
                  cerrando || !resumen || resumen.total_recibos === 0 || criticasPendientes > 0
                }
                onClick={() => setShowCerrarDialog(true)}
                title={
                  criticasPendientes > 0
                    ? "Resuelve las alertas críticas antes de cerrar"
                    : "Cerrar y congelar periodo"
                }
                className={btnClass("warning")}
              >
                <Lock className="w-4 h-4" />
                Cerrar Periodo (Congelar)
              </button>
            </>
          )}
          {esCerrado && (
            <StatusBadge tone="amber">
              <span className="inline-flex items-center gap-1">
                <Lock className="w-3 h-3" /> PERIODO CERRADO · INMUTABLE
              </span>
            </StatusBadge>
          )}
        </div>
      </div>

      {!esCerrado && criticasPendientes > 0 && (
        <div className="rounded-lg border border-red-200 bg-red-50 text-red-900 dark:border-red-500/30 dark:bg-red-500/10 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs dark:text-red-200">
          <span className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
            <span>
              Hay <strong className="tabular-nums">{criticasPendientes}</strong> alerta(s)
              CRÍTICA(s) sin resolver. El cierre del periodo está bloqueado hasta validar o
              corregir.
            </span>
          </span>
          <button
            type="button"
            onClick={() => setSubTab("ALERTAS")}
            className={btnClass("danger", "sm")}
          >
            Ir a resolver alertas
          </button>
        </div>
      )}

      {loading && !resumen ? (
        <LoadingBlock text="Cargando pre-nómina del periodo..." />
      ) : !resumen ? (
        <div className={cardClass()}>
          <EmptyState
            title="Sin periodo seleccionado"
            description="Crea un periodo en el módulo Incidencias para calcular la pre-nómina."
          />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <TotalCard
              label="Percepciones"
              value={formatCentavos(resumen.total_percepciones_centavos)}
              icon={<TrendingUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />}
            />
            <TotalCard
              label="Deducciones"
              value={formatCentavos(resumen.total_deducciones_centavos)}
              icon={<TrendingDown className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />}
            />
            <TotalCard
              label="Total Neto"
              value={formatCentavos(resumen.total_neto_centavos)}
              tone="indigo"
              icon={<Wallet className="w-3.5 h-3.5 text-teal-600 dark:text-indigo-400" />}
            />
            <TotalCard
              label="Dispersión Tarjeta"
              value={formatCentavos(resumen.total_tarjeta_centavos)}
              tone="emerald"
              icon={<CreditCard className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />}
            />
            <TotalCard
              label="Sobres Efectivo"
              value={formatCentavos(resumen.total_efectivo_centavos)}
              tone="amber"
              icon={<Banknote className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />}
            />
          </div>

          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#F2FAF5] border border-emerald-950/10 dark:bg-[#111114] dark:border-white/10 p-1">
            <button
              type="button"
              onClick={() => setSubTab("RECIBOS")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                subTab === "RECIBOS"
                  ? "bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs dark:bg-none dark:bg-indigo-500 dark:shadow-none"
                  : "text-[#52635B] hover:text-[#0F1F18] hover:bg-white/70 dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] dark:hover:bg-[#18181B]"
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              Recibos Calculados
              <span className="tabular-nums opacity-80">({recibosFiltrados.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab("ALERTAS")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                subTab === "ALERTAS"
                  ? "bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs dark:bg-none dark:bg-indigo-500 dark:shadow-none"
                  : "text-[#52635B] hover:text-[#0F1F18] hover:bg-white/70 dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] dark:hover:bg-[#18181B]"
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              Alertas Matemáticas
              <span className="tabular-nums opacity-80">({resumen.alertas.length})</span>
              {criticasPendientes > 0 && (
                <span className="ml-1 px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] tabular-nums">
                  {criticasPendientes} CRÍTICA(S)
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setSubTab("PLANTILLA")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                subTab === "PLANTILLA"
                  ? "bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs dark:bg-none dark:bg-indigo-500 dark:shadow-none"
                  : "text-[#52635B] hover:text-[#0F1F18] hover:bg-white/70 dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] dark:hover:bg-[#18181B]"
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Plantilla Contadora y Tarjeta
            </button>
          </div>

          {subTab === "PLANTILLA" && periodoActual ? (
            <PlantillaContadoraPanel
              periodoId={periodoActual.id}
              periodoCodigo={periodoActual.codigo}
              esCerrado={esCerrado}
              onImportadoYRecalcular={async () => {
                await handleCalcular();
                setSubTab("RECIBOS");
              }}
            />
          ) : subTab === "RECIBOS" ? (
            <div className={cardClass("overflow-hidden")}>
              <div className="overflow-x-auto max-h-[62vh] overflow-y-auto">
                {recibosFiltrados.length === 0 ? (
                  <EmptyState
                    title="Sin recibos calculados"
                    description='Presiona "Calcular / Recalcular Pre-nómina" para generar los recibos del periodo.'
                  />
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-emerald-50/90 dark:bg-[#09090B] text-[#52635B] dark:text-[#A1A1AA] uppercase border-b border-emerald-950/10 dark:border-white/10 text-[11px] tracking-wider backdrop-blur">
                      <tr>
                        <th className="px-4 py-2.5">Empleado</th>
                        <th className="px-4 py-2.5">Sucursal</th>
                        <th className="px-4 py-2.5">Esquema</th>
                        <th className="px-4 py-2.5 text-right">Percepciones</th>
                        <th className="px-4 py-2.5 text-right">Deducciones</th>
                        <th className="px-4 py-2.5 text-right">Neto</th>
                        <th className="px-4 py-2.5 text-right">Tarjeta / Efectivo</th>
                        <th className="px-4 py-2.5 text-right">Detalle</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-emerald-950/[0.06] dark:divide-white/5">
                      {recibosFiltrados.map((r) => {
                        const selected = reciboDetalle?.recibo.id === r.id;
                        return (
                          <tr
                            key={r.id}
                            onClick={() => void handleSelectRecibo(r.id)}
                            className={`cursor-pointer transition ${
                              selected
                                ? "bg-emerald-500/10 dark:bg-indigo-500/12"
                                : "hover:bg-emerald-50/40 dark:hover:bg-[#18181B]/70"
                            }`}
                          >
                            <td className="px-4 py-2.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-emerald-700 dark:text-indigo-400 tabular-nums">
                                  {r.numero_empleado}
                                </span>
                                <span className="font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
                                  {r.nombre_completo}
                                </span>
                                <StatusBadge tone="neutral">{r.patron_usado}</StatusBadge>
                                {r.tipo_recibo === "HORAS_EXTRA" && (
                                  <StatusBadge tone="indigo">VALE H. EXTRA</StatusBadge>
                                )}
                                {r.estado_calculo === "CON_ALERTAS" && (
                                  <StatusBadge tone="amber">ALERTA</StatusBadge>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-2.5 text-[#52635B] dark:text-[#A1A1AA]">
                              {r.sucursal_nombre}
                            </td>
                            <td className="px-4 py-2.5">
                              <StatusBadge tone={schemeBadgeTone(r.esquema_pago_usado)}>
                                {r.esquema_pago_usado === "MIXTO_VARIABLE"
                                  ? "MIXTO VAR"
                                  : r.esquema_pago_usado}
                              </StatusBadge>
                            </td>
                            <td className="px-4 py-2.5 text-right text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums">
                              {formatCentavos(r.total_percepciones_centavos)}
                            </td>
                            <td className="px-4 py-2.5 text-right text-red-600 dark:text-red-300 tabular-nums">
                              {formatCentavos(r.total_deducciones_centavos)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                              {formatCentavos(r.neto_centavos)}
                            </td>
                            <td className="px-4 py-2.5 text-right text-[11px] text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                              T: {formatCentavos(r.pago_tarjeta_centavos)} · E:{" "}
                              <span className="text-amber-700 dark:text-amber-300">
                                {formatCentavos(r.pago_efectivo_centavos)}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleSelectRecibo(r.id);
                                }}
                                className={btnClass("ghost", "sm")}
                                title="Inspeccionar desglose matemático"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          ) : (
            <div className={cardClass("overflow-hidden")}>
              {resumen.alertas.length === 0 ? (
                <EmptyState
                  title="Sin alertas matemáticas en este periodo"
                  description="Todos los recibos cumplen las validaciones de asistencia, variación y descuentos."
                />
              ) : (
                <div className="overflow-x-auto max-h-[62vh] overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-emerald-50/90 dark:bg-[#09090B] text-[#52635B] dark:text-[#A1A1AA] uppercase border-b border-emerald-950/10 dark:border-white/10 text-[11px] tracking-wider backdrop-blur">
                      <tr>
                        <th className="px-4 py-2.5">Severidad</th>
                        <th className="px-4 py-2.5">Código</th>
                        <th className="px-4 py-2.5">Empleado</th>
                        <th className="px-4 py-2.5">Detalle</th>
                        <th className="px-4 py-2.5">Estado</th>
                        <th className="px-4 py-2.5 text-right">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-emerald-950/[0.06] dark:divide-white/5">
                      {resumen.alertas.map((a) => (
                        <tr
                          key={a.id}
                          className="hover:bg-emerald-50/40 dark:hover:bg-[#18181B]/60"
                        >
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <StatusBadge
                              tone={
                                a.severidad === "CRITICA"
                                  ? "red"
                                  : a.severidad === "ADVERTENCIA"
                                  ? "amber"
                                  : "indigo"
                              }
                            >
                              {a.severidad}
                            </StatusBadge>
                          </td>
                          <td className="px-4 py-2.5 font-mono text-[#52635B] dark:text-[#A1A1AA]">
                            {a.codigo}
                          </td>
                          <td className="px-4 py-2.5">
                            <span className="font-mono text-emerald-700 dark:text-indigo-400 mr-1.5 tabular-nums">
                              {a.numero_empleado}
                            </span>
                            <span className="text-[#0F1F18] dark:text-[#FAFAFA]">
                              {a.nombre_completo}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-[#52635B] dark:text-[#A1A1AA]">
                            {a.mensaje}
                          </td>
                          <td className="px-4 py-2.5">
                            {a.resuelta ? (
                              <StatusBadge tone="emerald">
                                <span className="inline-flex items-center gap-1">
                                  <CheckCircle2 className="w-3 h-3" /> RESUELTA ({a.nota_resolucion})
                                </span>
                              </StatusBadge>
                            ) : (
                              <StatusBadge tone="amber">PENDIENTE</StatusBadge>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                            {a.recibo_id !== null && (
                              <button
                                type="button"
                                onClick={() => void handleSelectRecibo(a.recibo_id!)}
                                className={btnClass("ghost", "sm")}
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Ver recibo
                              </button>
                            )}
                            {!a.resuelta && !esCerrado && (
                              <button
                                type="button"
                                onClick={() => setResolverTargetId(a.id)}
                                className={btnClass("secondary", "sm")}
                              >
                                Resolver
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}

      <SlideDrawer
        open={reciboDetalle !== null}
        title={
          reciboDetalle
            ? `${reciboDetalle.recibo.numero_empleado} — ${reciboDetalle.recibo.nombre_completo}`
            : "Desglose de recibo"
        }
        subtitle={
          reciboDetalle
            ? `${reciboDetalle.recibo.sucursal_nombre} · Esquema ${reciboDetalle.recibo.esquema_pago_usado}`
            : undefined
        }
        onClose={() => setReciboDetalle(null)}
      >
        {reciboDetalle && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-lg bg-[#F2FAF5]/80 border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 p-3">
                <div className="text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
                  Sueldo Base Usado
                </div>
                <div className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums mt-1">
                  {formatCentavos(reciboDetalle.recibo.sueldo_base_usado_centavos)}
                </div>
              </div>
              <div className="rounded-lg bg-[#F2FAF5]/80 border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 p-3">
                <div className="text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
                  Sueldo Diario
                </div>
                <div className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums mt-1">
                  {formatCentavos(reciboDetalle.recibo.sueldo_diario_usado_centavos)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-xs">
              <div className="rounded-lg bg-[#F2FAF5]/80 border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 p-3">
                <div className="text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
                  Tarjeta
                </div>
                <div className="text-sm font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums mt-1">
                  {formatCentavos(reciboDetalle.recibo.pago_tarjeta_centavos)}
                </div>
              </div>
              <div className="rounded-lg bg-[#F2FAF5]/80 border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 p-3">
                <div className="text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
                  Efectivo
                </div>
                <div className="text-sm font-semibold text-amber-700 dark:text-amber-300 tabular-nums mt-1">
                  {formatCentavos(reciboDetalle.recibo.pago_efectivo_centavos)}
                </div>
              </div>
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 dark:bg-indigo-500/10 dark:border-indigo-500/30 p-3">
                <div className="text-[11px] uppercase tracking-wider text-emerald-800 dark:text-indigo-300">
                  Neto
                </div>
                <div className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums mt-1">
                  {formatCentavos(reciboDetalle.recibo.neto_centavos)}
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-emerald-950/10 bg-[#F7FCF9]/60 dark:border-white/10 dark:bg-[#18181B]/60 overflow-hidden">
              <div className="px-3.5 py-2 border-b border-emerald-950/10 dark:border-white/10 text-[11px] font-semibold uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
                Partidas calculadas ({reciboDetalle.partidas.length})
              </div>
              <div className="divide-y divide-emerald-950/[0.06] dark:divide-white/5 text-xs">
                {reciboDetalle.partidas.map((p) => (
                  <div
                    key={p.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      <span
                        className={`font-mono text-[10px] px-1.5 py-0.5 rounded shrink-0 ${
                          p.naturaleza === "PERCEPCION"
                            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300"
                            : "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300"
                        }`}
                      >
                        {p.naturaleza === "PERCEPCION" ? "+" : "-"}
                      </span>
                      <span className="text-[#0F1F18] dark:text-[#FAFAFA] truncate">
                        {p.concepto}
                      </span>
                    </div>
                    <span className="text-[#0F1F18] dark:text-[#FAFAFA] font-medium tabular-nums shrink-0">
                      {formatCentavos(p.monto_centavos)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </SlideDrawer>

      <ConfirmDialog
        open={showCerrarDialog}
        title={`Cerrar periodo ${periodoActual?.codigo ?? ""}`}
        tone="warning"
        requireMotivo
        motivoLabel="Nota / motivo oficial de cierre"
        initialMotivo="Cierre oficial de nómina"
        confirmLabel="Cerrar y Congelar Definitivamente"
        busy={cerrando}
        description={
          <div className="space-y-2">
            <p>
              Al cerrar se aplicarán los abonos de préstamos y se congelarán{" "}
              <strong className="tabular-nums">{resumen?.total_recibos ?? 0} recibo(s)</strong>{" "}
              (acción irreversible).
            </p>
            {resumen && (
              <div className="rounded-lg border border-emerald-950/10 bg-[#F2FAF5] dark:border-white/10 dark:bg-[#09090B] p-3 font-mono text-[11px] space-y-1 tabular-nums text-[#0F1F18] dark:text-[#FAFAFA]">
                <div>Total Neto: {formatCentavos(resumen.total_neto_centavos)}</div>
                <div>
                  Tarjeta: {formatCentavos(resumen.total_tarjeta_centavos)} · Efectivo:{" "}
                  {formatCentavos(resumen.total_efectivo_centavos)}
                </div>
              </div>
            )}
          </div>
        }
        onCancel={() => setShowCerrarDialog(false)}
        onConfirm={(motivo) => ejecutarCierre(motivo)}
      />

      <ConfirmDialog
        open={resolverTargetId !== null}
        title="Resolver alerta matemática"
        tone="primary"
        requireMotivo
        motivoLabel="Nota de validación / resolución"
        initialMotivo="Verificado por RH"
        confirmLabel="Marcar resuelta"
        busy={cerrando}
        description="Esta nota quedará guardada en la bitácora de auditoría del periodo."
        onCancel={() => setResolverTargetId(null)}
        onConfirm={(nota) => {
          if (resolverTargetId !== null) return ejecutarResolverAlerta(resolverTargetId, nota);
        }}
      />
    </div>
  );
}

function TotalCard({
  label,
  value,
  tone,
  icon,
}: {
  label: string;
  value: string;
  tone?: "emerald" | "amber" | "indigo";
  icon: React.ReactNode;
}) {
  const valueColor =
    tone === "emerald"
      ? "text-emerald-700 dark:text-emerald-300"
      : tone === "amber"
      ? "text-amber-700 dark:text-amber-300"
      : tone === "indigo"
      ? "text-teal-700 dark:text-indigo-300"
      : "text-[#0F1F18] dark:text-[#FAFAFA]";

  return (
    <div className={cardClass("p-3.5")}>
      <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
        <span>{label}</span>
        {icon}
      </div>
      <div className={`text-lg font-semibold mt-1.5 tabular-nums ${valueColor}`}>{value}</div>
    </div>
  );
}
