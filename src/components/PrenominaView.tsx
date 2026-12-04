import { useCallback, useEffect, useMemo, useState } from "react";
import { apiEtapa2 } from "../api/etapa2";
import { apiEtapa3 } from "../api/etapa3";
import type { Periodo } from "../types/etapa2";
import type { ReciboConPartidas, ResumenNominaPeriodo } from "../types/etapa3";
import { formatCentavos, type Sucursal } from "../types/nucleo";

interface Props {
  sucursales: Sucursal[];
}

export function PrenominaView({ sucursales }: Props) {
  const [periodos, setPeriodos] = useState<Periodo[]>([]);
  const [periodoId, setPeriodoId] = useState<number | null>(null);
  const [resumen, setResumen] = useState<ResumenNominaPeriodo | null>(null);
  const [filtroSucursal, setFiltroSucursal] = useState<number | "TODAS">("TODAS");
  const [subTab, setSubTab] = useState<"RECIBOS" | "ALERTAS">("RECIBOS");
  const [reciboDetalle, setReciboDetalle] = useState<ReciboConPartidas | null>(null);

  const [calculando, setCalculando] = useState(false);
  const [cerrando, setCerrando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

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

  const cargarResumen = useCallback(async (pid: number | null) => {
    if (pid === null) {
      setResumen(null);
      setReciboDetalle(null);
      return;
    }
    try {
      const res = await apiEtapa3.obtenerResumenNominaPeriodo(pid);
      setResumen(res);
      setReciboDetalle(null);
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    }
  }, []);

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
    if (filtroSucursal === "TODAS") return resumen.recibos;
    return resumen.recibos.filter((r) => r.sucursal_id === filtroSucursal);
  }, [resumen, filtroSucursal]);

  const handleCalcular = async () => {
    if (periodoId === null) return;
    setCalculando(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await apiEtapa3.calcularPrenominaPeriodo(periodoId);
      setResumen(res);
      setReciboDetalle(null);
      setFeedback(
        `Pre-nómina calculada: ${res.total_recibos} recibo(s), neto total ${formatCentavos(res.total_neto_centavos)}.`
      );
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    } finally {
      setCalculando(false);
    }
  };

  const handleCerrarPeriodo = async () => {
    if (periodoId === null || !periodoActual) return;
    const confirmar = window.confirm(
      `¿Cerrar definitivamente el periodo ${periodoActual.codigo}?\n\nEsto aplicará los abonos de préstamos, congelará todos los recibos y bloqueará cambios futuros.`
    );
    if (!confirmar) return;
    const motivo = window.prompt("Motivo / nota de cierre:", "Cierre oficial de nómina");
    if (motivo === null) return;

    setCerrando(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await apiEtapa3.cerrarPeriodo(periodoId, motivo);
      setResumen(res);
      await cargarPeriodos();
      setFeedback(`Periodo ${periodoActual.codigo} CERRADO y congelado exitosamente.`);
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    } finally {
      setCerrando(false);
    }
  };

  const handleSelectRecibo = async (reciboId: number) => {
    try {
      const det = await apiEtapa3.obtenerReciboConPartidas(reciboId);
      setReciboDetalle(det);
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    }
  };

  const handleResolverAlerta = async (alertaId: number) => {
    const nota = window.prompt("Nota de resolución / validación obligatoria:", "Verificado por RH");
    if (!nota || !nota.trim()) return;
    setError(null);
    try {
      await apiEtapa3.resolverAlerta(alertaId, nota);
      await cargarResumen(periodoId);
      setFeedback("Alerta marcada como resuelta en bitácora.");
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    }
  };

  return (
    <div className="space-y-4">
      {/* Barra de control */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={periodoId ?? ""}
            onChange={(e) => setPeriodoId(e.target.value ? Number(e.target.value) : null)}
            className="rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm font-mono text-zinc-100"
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
            className="rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100"
          >
            <option value="TODAS">Todas las sucursales</option>
            {sucursales.map((s) => (
              <option key={s.id} value={s.id}>
                {s.codigo} — {s.nombre}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!esCerrado && periodoId !== null && (
            <>
              <button
                type="button"
                disabled={calculando}
                onClick={() => void handleCalcular()}
                className="px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-zinc-950 text-xs font-semibold disabled:opacity-50"
              >
                {calculando ? "Calculando..." : "Calcular / Recalcular Pre-nómina"}
              </button>
              <button
                type="button"
                disabled={cerrando || !resumen || resumen.total_recibos === 0}
                onClick={() => void handleCerrarPeriodo()}
                className="px-4 py-1.5 rounded bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold disabled:opacity-40"
              >
                {cerrando ? "Cerrando..." : "Cerrar Periodo (Congelar)"}
              </button>
            </>
          )}
          {esCerrado && (
            <span className="px-3 py-1 rounded bg-zinc-800 border border-zinc-700 text-xs font-mono text-amber-300">
              PERIODO CERRADO · INMUTABLE
            </span>
          )}
        </div>
      </div>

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

      {/* Totales del periodo */}
      {resumen && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <TotalCard label="Percepciones" value={formatCentavos(resumen.total_percepciones_centavos)} />
            <TotalCard label="Deducciones" value={formatCentavos(resumen.total_deducciones_centavos)} />
            <TotalCard
              label="Total Neto"
              value={formatCentavos(resumen.total_neto_centavos)}
              accent="emerald"
            />
            <TotalCard
              label="Dispersión Tarjeta"
              value={formatCentavos(resumen.total_tarjeta_centavos)}
            />
            <TotalCard
              label="Sobres Efectivo"
              value={formatCentavos(resumen.total_efectivo_centavos)}
              accent="amber"
            />
          </div>

          <div className="flex items-center gap-2 border-b border-zinc-800 pb-2">
            <button
              type="button"
              onClick={() => setSubTab("RECIBOS")}
              className={`px-3 py-1.5 rounded text-xs font-medium ${
                subTab === "RECIBOS"
                  ? "bg-emerald-600 text-zinc-950 font-semibold"
                  : "bg-zinc-900 text-zinc-300 border border-zinc-800"
              }`}
            >
              Recibos Calculados ({recibosFiltrados.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab("ALERTAS")}
              className={`px-3 py-1.5 rounded text-xs font-medium flex items-center gap-2 ${
                subTab === "ALERTAS"
                  ? "bg-amber-500 text-zinc-950 font-semibold"
                  : "bg-zinc-900 text-zinc-300 border border-zinc-800"
              }`}
            >
              <span>Alertas Matemáticas ({resumen.alertas.length})</span>
              {resumen.alertas_criticas_pendientes > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-mono">
                  {resumen.alertas_criticas_pendientes} CRÍTICA(S)
                </span>
              )}
            </button>
          </div>

          {subTab === "RECIBOS" ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-7 rounded-lg border border-zinc-800 bg-zinc-900/60 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-zinc-950 text-zinc-400 uppercase border-b border-zinc-800">
                      <tr>
                        <th className="px-3 py-2">Empleado</th>
                        <th className="px-3 py-2">Esquema</th>
                        <th className="px-3 py-2 text-right">Percep.</th>
                        <th className="px-3 py-2 text-right">Deduc.</th>
                        <th className="px-3 py-2 text-right">Neto</th>
                        <th className="px-3 py-2 text-right">Tarjeta / Efectivo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/70">
                      {recibosFiltrados.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center text-zinc-500 text-sm">
                            Presiona &quot;Calcular / Recalcular Pre-nómina&quot; para generar los
                            recibos.
                          </td>
                        </tr>
                      ) : (
                        recibosFiltrados.map((r) => (
                          <tr
                            key={r.id}
                            onClick={() => void handleSelectRecibo(r.id)}
                            className={`cursor-pointer transition ${
                              reciboDetalle?.recibo.id === r.id
                                ? "bg-emerald-500/12"
                                : "hover:bg-zinc-800/50"
                            }`}
                          >
                            <td className="px-3 py-2">
                              <div className="font-medium text-zinc-100">
                                <span className="font-mono text-emerald-300">
                                  {r.numero_empleado}
                                </span>{" "}
                                {r.nombre_completo}
                              </div>
                              <div className="text-[11px] text-zinc-400">{r.sucursal_nombre}</div>
                            </td>
                            <td className="px-3 py-2 font-mono">
                              <span>{r.esquema_pago_usado}</span>
                              {r.estado_calculo === "CON_ALERTAS" && (
                                <span className="ml-1.5 text-[10px] px-1 py-0.5 rounded bg-amber-500/20 text-amber-300">
                                  ALERTA
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-zinc-200">
                              {formatCentavos(r.total_percepciones_centavos)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-red-300">
                              {formatCentavos(r.total_deducciones_centavos)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold text-emerald-300">
                              {formatCentavos(r.neto_centavos)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-[11px] text-zinc-300">
                              T: {formatCentavos(r.pago_tarjeta_centavos)} · E:{" "}
                              {formatCentavos(r.pago_efectivo_centavos)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="lg:col-span-5 rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
                {!reciboDetalle ? (
                  <div className="py-12 text-center text-sm text-zinc-500">
                    Haz clic en un recibo para inspeccionar su desglose matemático exacto.
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="border-b border-zinc-800 pb-3 flex justify-between items-start">
                      <div>
                        <div className="font-mono text-xs text-emerald-300">
                          {reciboDetalle.recibo.numero_empleado} ·{" "}
                          {reciboDetalle.recibo.esquema_pago_usado}
                        </div>
                        <h3 className="text-sm font-semibold text-zinc-100">
                          {reciboDetalle.recibo.nombre_completo}
                        </h3>
                        <p className="text-xs text-zinc-400">
                          Sueldo base usado:{" "}
                          {formatCentavos(reciboDetalle.recibo.sueldo_base_usado_centavos)} · Diario:{" "}
                          {formatCentavos(reciboDetalle.recibo.sueldo_diario_usado_centavos)}
                        </p>
                      </div>
                      <div className="text-right font-mono">
                        <div className="text-xs text-zinc-400">Neto</div>
                        <div className="text-base font-semibold text-emerald-300">
                          {formatCentavos(reciboDetalle.recibo.neto_centavos)}
                        </div>
                      </div>
                    </div>

                    <div className="divide-y divide-zinc-800/70 text-xs">
                      {reciboDetalle.partidas.map((p) => (
                        <div key={p.id} className="py-2 flex items-center justify-between gap-2">
                          <div>
                            <span
                              className={`font-mono text-[10px] px-1.5 py-0.5 rounded mr-2 ${
                                p.naturaleza === "PERCEPCION"
                                  ? "bg-emerald-500/15 text-emerald-300"
                                  : "bg-red-500/15 text-red-300"
                              }`}
                            >
                              {p.naturaleza === "PERCEPCION" ? "+" : "-"}
                            </span>
                            <span className="text-zinc-200">{p.concepto}</span>
                          </div>
                          <span className="font-mono text-zinc-100">
                            {formatCentavos(p.monto_centavos)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-zinc-950 text-zinc-400 uppercase border-b border-zinc-800">
                  <tr>
                    <th className="px-3 py-2">Severidad</th>
                    <th className="px-3 py-2">Código</th>
                    <th className="px-3 py-2">Empleado</th>
                    <th className="px-3 py-2">Detalle</th>
                    <th className="px-3 py-2">Estado</th>
                    <th className="px-3 py-2 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {resumen.alertas.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-zinc-500 text-sm">
                        Sin alertas matemáticas en este periodo.
                      </td>
                    </tr>
                  ) : (
                    resumen.alertas.map((a) => (
                      <tr key={a.id}>
                        <td className="px-3 py-2 font-mono">
                          <span
                            className={`px-2 py-0.5 rounded border text-[10px] ${
                              a.severidad === "CRITICA"
                                ? "bg-red-500/20 text-red-300 border-red-500/40"
                                : "bg-amber-500/20 text-amber-300 border-amber-500/40"
                            }`}
                          >
                            {a.severidad}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-mono text-zinc-300">{a.codigo}</td>
                        <td className="px-3 py-2">
                          <span className="font-mono text-emerald-300">{a.numero_empleado}</span>{" "}
                          {a.nombre_completo}
                        </td>
                        <td className="px-3 py-2 text-zinc-300">{a.mensaje}</td>
                        <td className="px-3 py-2 font-mono">
                          {a.resuelta ? (
                            <span className="text-emerald-300">RESUELTA ({a.nota_resolucion})</span>
                          ) : (
                            <span className="text-amber-300">PENDIENTE</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {!a.resuelta && !esCerrado && (
                            <button
                              type="button"
                              onClick={() => void handleResolverAlerta(a.id)}
                              className="px-2.5 py-1 rounded border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                            >
                              Resolver
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function TotalCard({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: "emerald" | "amber";
}) {
  const color =
    accent === "emerald"
      ? "text-emerald-300"
      : accent === "amber"
      ? "text-amber-300"
      : "text-zinc-100";
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-3">
      <div className="text-[11px] uppercase tracking-wider text-zinc-400">{label}</div>
      <div className={`text-base font-mono font-semibold mt-1 ${color}`}>{value}</div>
    </div>
  );
}
