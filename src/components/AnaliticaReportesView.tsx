import { useCallback, useEffect, useState } from "react";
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

export function AnaliticaReportesView() {
  const [periodos, setPeriodos] = useState<Periodo[]>([]);
  const [periodoId, setPeriodoId] = useState<number | null>(null);
  const [tablero, setTablero] = useState<TableroAnalitica | null>(null);
  const [ultimoExcel, setUltimoExcel] = useState<ExcelExportadoInfo | null>(null);
  const [exportando, setExportando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cargarPeriodos = useCallback(async () => {
    try {
      const list = await apiEtapa2.listarPeriodos();
      setPeriodos(list);
      setPeriodoId((prev) => {
        if (prev !== null && list.some((p) => p.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    }
  }, []);

  const cargarTablero = useCallback(async (pid: number | null) => {
    try {
      const t = await apiEtapa5.obtenerTableroAnalitica(pid);
      setTablero(t);
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    }
  }, []);

  useEffect(() => {
    void cargarPeriodos();
  }, [cargarPeriodos]);

  useEffect(() => {
    void cargarTablero(periodoId);
  }, [periodoId, cargarTablero]);

  const handleExportarExcel = async () => {
    if (periodoId === null) return;
    setExportando(true);
    setError(null);
    try {
      const info = await apiEtapa5.exportarNominaXlsx(periodoId);
      setUltimoExcel(info);
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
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
      setError(typeof err === "string" ? err : JSON.stringify(err));
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="text-xs text-zinc-400">Periodo analizado:</span>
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
        </div>

        <button
          type="button"
          disabled={exportando || periodoId === null}
          onClick={() => void handleExportarExcel()}
          className="px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-zinc-950 text-xs font-semibold disabled:opacity-40"
        >
          {exportando ? "Exportando..." : "Exportar Excel con Fórmulas (.xlsx)"}
        </button>
      </div>

      {ultimoExcel && (
        <div className="rounded border border-emerald-500/40 bg-emerald-950/35 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div>
            <span className="font-semibold text-emerald-300">Excel con fórmulas listo:</span>{" "}
            <span className="font-mono text-zinc-200">{ultimoExcel.ruta_archivo}</span> (
            {ultimoExcel.total_recibos} recibo(s))
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void apiEtapa4.abrirPdfGenerado(ultimoExcel.ruta_archivo)}
              className="px-3 py-1 rounded bg-emerald-600 text-zinc-950 font-semibold"
            >
              Abrir en Excel
            </button>
            <button
              type="button"
              onClick={() =>
                void handleDescargarExcel(ultimoExcel.ruta_archivo, ultimoExcel.periodo_codigo)
              }
              className="px-3 py-1 rounded border border-zinc-700 bg-zinc-800 text-zinc-100"
            >
              Guardar copia .xlsx
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded border border-red-500/40 bg-red-950/50 p-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {tablero && (
        <>
          {/* KPIs principales */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiCard
              label="Personal Activo / Bajas"
              value={`${tablero.rotacion.activos_actuales} activos`}
              sub={`${tablero.rotacion.bajas_totales} baja(s) · Rotación ${formatPctCentesimas(
                tablero.rotacion.tasa_rotacion_centesimas_pct
              )}`}
            />
            <KpiCard
              label="Movimientos del Periodo"
              value={`+${tablero.rotacion.altas_en_periodo} / -${tablero.rotacion.bajas_en_periodo}`}
              sub="Altas vs Bajas en el rango del periodo"
            />
            <KpiCard
              label="Cartera Préstamos Activa"
              value={formatCentavos(tablero.cartera_prestamos.saldo_activo_centavos)}
              sub={`${tablero.cartera_prestamos.folios_activos} activos · ${tablero.cartera_prestamos.folios_pausados} pausados`}
              accent="amber"
            />
            <KpiCard
              label="Recuperado / Congelado Baja"
              value={formatCentavos(tablero.cartera_prestamos.total_recuperado_centavos)}
              sub={`Congelado por baja: ${formatCentavos(
                tablero.cartera_prestamos.saldo_congelado_baja_centavos
              )}`}
              accent="emerald"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Costo por sucursal */}
            <section className="lg:col-span-7 rounded-lg border border-zinc-800 bg-zinc-900/60 overflow-hidden">
              <div className="px-4 py-2.5 border-b border-zinc-800 text-xs font-semibold uppercase tracking-wider text-zinc-300">
                Costo de Nómina por Sucursal{" "}
                {tablero.periodo_analizado_codigo ? `(${tablero.periodo_analizado_codigo})` : ""}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-950 text-zinc-400 uppercase border-b border-zinc-800">
                    <tr>
                      <th className="px-3 py-2">Sucursal</th>
                      <th className="px-3 py-2 text-right">Emp.</th>
                      <th className="px-3 py-2 text-right">Neto</th>
                      <th className="px-3 py-2 text-right">Tarjeta / Efec.</th>
                      <th className="px-3 py-2 text-right">% Costo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {tablero.costo_por_sucursal.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-zinc-500">
                          Sin recibos calculados en este periodo.
                        </td>
                      </tr>
                    ) : (
                      tablero.costo_por_sucursal.map((c) => (
                        <tr key={c.sucursal_id}>
                          <td className="px-3 py-2 font-medium text-zinc-100">
                            {c.sucursal_nombre}
                          </td>
                          <td className="px-3 py-2 text-right font-mono">{c.empleados_pagados}</td>
                          <td className="px-3 py-2 text-right font-mono font-semibold text-emerald-300">
                            {formatCentavos(c.total_neto_centavos)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-zinc-300">
                            {formatCentavos(c.total_tarjeta_centavos)} /{" "}
                            {formatCentavos(c.total_efectivo_centavos)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-amber-300">
                            {formatPctCentesimas(c.participacion_centesimas_pct)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Ausentismo */}
            <section className="lg:col-span-5 rounded-lg border border-zinc-800 bg-zinc-900/60 overflow-hidden">
              <div className="px-4 py-2.5 border-b border-zinc-800 text-xs font-semibold uppercase tracking-wider text-zinc-300">
                Ausentismo e Incidencias por Sucursal
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-950 text-zinc-400 uppercase border-b border-zinc-800">
                    <tr>
                      <th className="px-3 py-2">Sucursal</th>
                      <th className="px-3 py-2 text-right">Faltas</th>
                      <th className="px-3 py-2 text-right">PSG</th>
                      <th className="px-3 py-2 text-right">Incap.</th>
                      <th className="px-3 py-2 text-right">Ret.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {tablero.ausentismo_por_sucursal.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-zinc-500">
                          Sin incidencias de ausentismo registradas.
                        </td>
                      </tr>
                    ) : (
                      tablero.ausentismo_por_sucursal.map((a) => (
                        <tr key={a.sucursal_nombre}>
                          <td className="px-3 py-2 text-zinc-100">{a.sucursal_nombre}</td>
                          <td className="px-3 py-2 text-right font-mono text-red-300">
                            {formatCentesimas(a.faltas_centesimas)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-amber-300">
                            {formatCentesimas(a.permisos_sin_goce_centesimas)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-zinc-300">
                            {formatCentesimas(a.incapacidades_centesimas)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-zinc-300">
                            {a.retardos_count}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          {/* Evolución histórica */}
          <section className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
              Evolución Histórica de Costo de Nómina (Últimos Periodos)
            </h3>
            {tablero.evolucion_periodos.length === 0 ? (
              <p className="text-xs text-zinc-500">Aún no hay periodos calculados.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                {tablero.evolucion_periodos.map((ev) => (
                  <div
                    key={ev.periodo_id}
                    className="rounded border border-zinc-800 bg-zinc-950/70 p-3 space-y-1"
                  >
                    <div className="flex justify-between font-mono">
                      <span className="text-emerald-300">{ev.codigo}</span>
                      <span className="text-zinc-400">{ev.estado}</span>
                    </div>
                    <div className="font-mono text-sm font-semibold text-zinc-100">
                      {formatCentavos(ev.total_neto_centavos)}
                    </div>
                    <div className="text-[11px] font-mono text-zinc-400">
                      {ev.empleados_pagados} emp · E: {formatCentavos(ev.total_efectivo_centavos)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: string;
  sub: string;
  accent?: "emerald" | "amber";
}) {
  const cls =
    accent === "emerald"
      ? "text-emerald-300"
      : accent === "amber"
      ? "text-amber-300"
      : "text-zinc-100";
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-3.5">
      <div className="text-[11px] uppercase tracking-wider text-zinc-400">{label}</div>
      <div className={`text-lg font-mono font-semibold mt-1 ${cls}`}>{value}</div>
      <div className="text-[11px] text-zinc-400 mt-0.5">{sub}</div>
    </div>
  );
}
