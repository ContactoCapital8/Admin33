import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  Download,
  ExternalLink,
  FileSpreadsheet,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { apiEtapa2 } from "../api/etapa2";
import { apiEtapa4 } from "../api/etapa4";
import { apiEtapa5 } from "../api/etapa5";
import { formatCentesimas, type Periodo } from "../types/etapa2";
import {
  formatPctCentesimas,
  type ExcelExportadoInfo,
  type TableroAnalitica,
} from "../types/etapa5";
import { formatCentavos } from "../types/nucleo";
import {
  btnClass,
  cardClass,
  EmptyState,
  LoadingBlock,
  selectClass,
  StatusBadge,
} from "./ui/primitives";
import { useToast } from "./ui/ToastContext";

export function AnaliticaReportesView() {
  const [periodos, setPeriodos] = useState<Periodo[]>([]);
  const [periodoId, setPeriodoId] = useState<number | null>(null);
  const [tablero, setTablero] = useState<TableroAnalitica | null>(null);
  const [ultimoExcel, setUltimoExcel] = useState<ExcelExportadoInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [exportando, setExportando] = useState(false);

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

  const cargarTablero = useCallback(
    async (pid: number | null) => {
      setLoading(true);
      try {
        const t = await apiEtapa5.obtenerTableroAnalitica(pid);
        setTablero(t);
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
    void cargarTablero(periodoId);
  }, [periodoId, cargarTablero]);

  const handleExportarExcel = async () => {
    if (periodoId === null) return;
    setExportando(true);
    try {
      const info = await apiEtapa5.exportarNominaXlsx(periodoId);
      setUltimoExcel(info);
      notifySuccess(`Excel con fórmulas generado (${info.total_recibos} recibo(s)).`);
    } catch (err) {
      notifyError(err);
    } finally {
      setExportando(false);
    }
  };

  const handleDescargarExcel = async (ruta: string, codigo: string) => {
    try {
      const bytes = await apiEtapa4.leerPdfGeneradoBytes(ruta);
      const blob = new Blob([new Uint8Array(bytes)], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `nomina_${codigo}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      notifyError(err);
    }
  };

  const maxEvolucionNeto =
    tablero?.evolucion_periodos.reduce((m, e) => Math.max(m, e.total_neto_centavos), 0) ?? 0;

  return (
    <div className="space-y-4">
      <div className={`${cardClass("p-3.5")} flex flex-wrap items-center justify-between gap-3`}>
        <div className="flex items-center gap-3">
          <div className="h-8 w-8 rounded-lg bg-[#F2FAF5] border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 flex items-center justify-center text-emerald-600 dark:text-indigo-400">
            <BarChart3 className="w-4 h-4" />
          </div>
          <span className="text-xs text-[#52635B] dark:text-[#A1A1AA]">Periodo analizado:</span>
          <select
            value={periodoId ?? ""}
            onChange={(e) => setPeriodoId(e.target.value ? Number(e.target.value) : null)}
            className={selectClass("text-xs tabular-nums min-w-[230px]")}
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
        </div>

        <button
          type="button"
          disabled={exportando || periodoId === null}
          onClick={() => void handleExportarExcel()}
          className={btnClass("primary")}
        >
          <FileSpreadsheet className="w-4 h-4" />
          {exportando ? "Exportando..." : "Exportar Excel con Fórmulas (.xlsx)"}
        </button>
      </div>

      {ultimoExcel && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 dark:border-indigo-500/30 dark:bg-indigo-500/10 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <StatusBadge tone="emerald">Excel con fórmulas listo</StatusBadge>
            <span className="font-mono text-[#0F1F18] dark:text-[#FAFAFA] truncate">
              {ultimoExcel.ruta_archivo}
            </span>
            <span className="text-[#52635B] dark:text-[#A1A1AA] tabular-nums shrink-0">
              ({ultimoExcel.total_recibos} recibo(s))
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void apiEtapa4.abrirPdfGenerado(ultimoExcel.ruta_archivo)}
              className={btnClass("primary", "sm")}
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Abrir en Excel
            </button>
            <button
              type="button"
              onClick={() =>
                void handleDescargarExcel(ultimoExcel.ruta_archivo, ultimoExcel.periodo_codigo)
              }
              className={btnClass("secondary", "sm")}
            >
              <Download className="w-3.5 h-3.5" />
              Guardar copia .xlsx
            </button>
          </div>
        </div>
      )}

      {loading && !tablero ? (
        <LoadingBlock text="Calculando tablero de analítica local..." />
      ) : tablero ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiCard
              label="Personal Activo / Bajas"
              value={`${tablero.rotacion.activos_actuales} activos`}
              sub={`${tablero.rotacion.bajas_totales} baja(s) · Rotación ${formatPctCentesimas(
                tablero.rotacion.tasa_rotacion_centesimas_pct
              )}`}
              icon={<Users className="w-3.5 h-3.5 text-emerald-600 dark:text-indigo-400" />}
            />
            <KpiCard
              label="Movimientos del Periodo"
              value={`+${tablero.rotacion.altas_en_periodo} / -${tablero.rotacion.bajas_en_periodo}`}
              sub="Altas vs Bajas en el rango del periodo"
              icon={<Activity className="w-3.5 h-3.5 text-[#52635B] dark:text-zinc-400" />}
            />
            <KpiCard
              label="Cartera Préstamos Activa"
              value={formatCentavos(tablero.cartera_prestamos.saldo_activo_centavos)}
              sub={`${tablero.cartera_prestamos.folios_activos} activos · ${tablero.cartera_prestamos.folios_pausados} pausados`}
              accent="amber"
              icon={<Wallet className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />}
            />
            <KpiCard
              label="Recuperado / Congelado Baja"
              value={formatCentavos(tablero.cartera_prestamos.total_recuperado_centavos)}
              sub={`Congelado por baja: ${formatCentavos(
                tablero.cartera_prestamos.saldo_congelado_baja_centavos
              )}`}
              accent="emerald"
              icon={<TrendingUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <section className={`${cardClass("overflow-hidden")} lg:col-span-7`}>
              <div className="px-4 py-2.5 border-b border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5]/70 dark:bg-[#18181B]/60 text-xs font-semibold uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
                Costo de Nómina por Sucursal{" "}
                {tablero.periodo_analizado_codigo ? `(${tablero.periodo_analizado_codigo})` : ""}
              </div>
              <div className="overflow-x-auto">
                {tablero.costo_por_sucursal.length === 0 ? (
                  <EmptyState
                    title="Sin recibos calculados en este periodo"
                    description="Calcula la pre-nómina del periodo para ver la distribución por sucursal."
                  />
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-emerald-50/90 dark:bg-[#09090B] text-[#52635B] dark:text-[#A1A1AA] uppercase border-b border-emerald-950/10 dark:border-white/10 text-[11px] tracking-wider backdrop-blur">
                      <tr>
                        <th className="px-3.5 py-2.5">Sucursal</th>
                        <th className="px-3.5 py-2.5 text-right">Emp.</th>
                        <th className="px-3.5 py-2.5 text-right">Neto</th>
                        <th className="px-3.5 py-2.5 text-right">Tarjeta / Efec.</th>
                        <th className="px-3.5 py-2.5 w-36 text-right">% Costo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-emerald-950/[0.06] dark:divide-white/5">
                      {tablero.costo_por_sucursal.map((c) => {
                        const pctBar = Math.min(100, Math.round(c.participacion_centesimas_pct / 100));
                        return (
                          <tr
                            key={c.sucursal_id}
                            className="hover:bg-emerald-50/40 dark:hover:bg-[#18181B]/50"
                          >
                            <td className="px-3.5 py-2.5 font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
                              {c.sucursal_nombre}
                            </td>
                            <td className="px-3.5 py-2.5 text-right tabular-nums text-[#52635B] dark:text-[#A1A1AA]">
                              {c.empleados_pagados}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                              {formatCentavos(c.total_neto_centavos)}
                            </td>
                            <td className="px-3.5 py-2.5 text-right text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                              {formatCentavos(c.total_tarjeta_centavos)} /{" "}
                              {formatCentavos(c.total_efectivo_centavos)}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <div className="flex items-center justify-end gap-2">
                                <div className="w-16 h-1.5 rounded-full bg-emerald-950/[0.06] dark:bg-[#18181B] overflow-hidden">
                                  <div
                                    className="h-full bg-teal-600 dark:bg-indigo-500"
                                    style={{ width: `${pctBar}%` }}
                                  />
                                </div>
                                <span className="text-teal-700 dark:text-indigo-300 w-14 text-right tabular-nums">
                                  {formatPctCentesimas(c.participacion_centesimas_pct)}
                                </span>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </section>

            <section className={`${cardClass("overflow-hidden")} lg:col-span-5`}>
              <div className="px-4 py-2.5 border-b border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5]/70 dark:bg-[#18181B]/60 text-xs font-semibold uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
                Ausentismo e Incidencias por Sucursal
              </div>
              <div className="overflow-x-auto">
                {tablero.ausentismo_por_sucursal.length === 0 ? (
                  <EmptyState
                    title="Sin incidencias registradas"
                    description="No hay faltas, permisos sin goce, incapacidades ni retardos en el periodo."
                  />
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-emerald-50/90 dark:bg-[#09090B] text-[#52635B] dark:text-[#A1A1AA] uppercase border-b border-emerald-950/10 dark:border-white/10 text-[11px] tracking-wider backdrop-blur">
                      <tr>
                        <th className="px-3.5 py-2.5">Sucursal</th>
                        <th className="px-3.5 py-2.5 text-right">Faltas</th>
                        <th className="px-3.5 py-2.5 text-right">PSG</th>
                        <th className="px-3.5 py-2.5 text-right">Incap.</th>
                        <th className="px-3.5 py-2.5 text-right">Ret.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-emerald-950/[0.06] dark:divide-white/5">
                      {tablero.ausentismo_por_sucursal.map((a) => (
                        <tr
                          key={a.sucursal_nombre}
                          className="hover:bg-emerald-50/40 dark:hover:bg-[#18181B]/50"
                        >
                          <td className="px-3.5 py-2.5 text-[#0F1F18] dark:text-[#FAFAFA]">
                            {a.sucursal_nombre}
                          </td>
                          <td className="px-3.5 py-2.5 text-right text-red-600 dark:text-red-300 tabular-nums">
                            {formatCentesimas(a.faltas_centesimas)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right text-amber-700 dark:text-amber-300 tabular-nums">
                            {formatCentesimas(a.permisos_sin_goce_centesimas)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                            {formatCentesimas(a.incapacidades_centesimas)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                            {a.retardos_count}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </section>
          </div>

          <section className={`${cardClass("p-4")} space-y-3`}>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
              Evolución Histórica de Costo de Nómina (Últimos Periodos)
            </h3>
            {tablero.evolucion_periodos.length === 0 ? (
              <p className="text-xs text-[#52635B] dark:text-[#A1A1AA]">
                Aún no hay periodos calculados.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                {tablero.evolucion_periodos.map((ev) => {
                  const pct =
                    maxEvolucionNeto > 0
                      ? Math.max(6, Math.round((ev.total_neto_centavos * 100) / maxEvolucionNeto))
                      : 0;
                  return (
                    <div
                      key={ev.periodo_id}
                      className="rounded-lg border border-emerald-950/10 bg-[#F2FAF5]/80 dark:border-white/10 dark:bg-[#18181B] p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-emerald-700 dark:text-indigo-400">
                          {ev.codigo}
                        </span>
                        <StatusBadge tone={ev.estado === "CERRADO" ? "amber" : "neutral"}>
                          {ev.estado}
                        </StatusBadge>
                      </div>
                      <div className="text-base font-semibold text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums">
                        {formatCentavos(ev.total_neto_centavos)}
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-emerald-950/[0.06] dark:bg-[#09090B] overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-emerald-600 to-teal-500 dark:bg-none dark:bg-indigo-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                        {ev.empleados_pagados} emp · Efec:{" "}
                        {formatCentavos(ev.total_efectivo_centavos)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  accent,
  icon,
}: {
  label: string;
  value: string;
  sub: string;
  accent?: "emerald" | "amber";
  icon: React.ReactNode;
}) {
  const cls =
    accent === "emerald"
      ? "text-emerald-700 dark:text-emerald-300"
      : accent === "amber"
      ? "text-amber-700 dark:text-amber-300"
      : "text-[#0F1F18] dark:text-[#FAFAFA]";
  return (
    <div className={cardClass("p-4")}>
      <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
        <span>{label}</span>
        {icon}
      </div>
      <div className={`text-lg font-semibold mt-1.5 tabular-nums ${cls}`}>{value}</div>
      <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA] mt-0.5 tabular-nums">
        {sub}
      </div>
    </div>
  );
}
