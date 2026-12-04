import { useCallback, useEffect, useMemo, useState } from "react";
import { apiEtapa2 } from "../api/etapa2";
import { apiEtapa3 } from "../api/etapa3";
import type { Periodo } from "../types/etapa2";
import type { ReciboConPartidas, ResumenNominaPeriodo } from "../types/etapa3";
import { formatCentavos, type Sucursal } from "../types/nucleo";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import {
  badgeClass,
  btnClass,
  EmptyState,
  inputClass,
  LoadingBlock,
  selectClass,
} from "./ui/primitives";
import { useToast } from "./ui/ToastContext";

interface Props {
  sucursales: Sucursal[];
}

export function PrenominaView({ sucursales }: Props) {
  const [periodos, setPeriodos] = useState<Periodo[]>([]);
  const [periodoId, setPeriodoId] = useState<number | null>(null);
  const [resumen, setResumen] = useState<ResumenNominaPeriodo | null>(null);
  const [filtroSucursal, setFiltroSucursal] = useState<number | "TODAS">("TODAS");
  const [busqueda, setBusqueda] = useState("");
  const [subTab, setSubTab] = useState<"RECIBOS" | "ALERTAS">("RECIBOS");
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
      if (
        q &&
        !r.nombre_completo.toLowerCase().includes(q) &&
        !r.numero_empleado.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [resumen, filtroSucursal, busqueda]);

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
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={periodoId ?? ""}
            onChange={(e) => setPeriodoId(e.target.value ? Number(e.target.value) : null)}
            className={selectClass("font-mono text-xs")}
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

          <input
            type="text"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Filtrar recibos..."
            className={inputClass("w-44 text-xs")}
          />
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
                Cerrar Periodo (Congelar)
              </button>
            </>
          )}
          {esCerrado && <span className={badgeClass("amber")}>PERIODO CERRADO · INMUTABLE</span>}
        </div>
      </div>

      {!esCerrado && criticasPendientes > 0 && (
        <div className="rounded-lg border border-red-500/40 bg-red-950/30 p-3 flex flex-wrap items-center justify-between gap-3 text-xs text-red-200">
          <span>
            Hay <strong>{criticasPendientes}</strong> alerta(s) CRÍTICA(s) sin resolver. El cierre
            del periodo está bloqueado hasta validar o corregir.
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
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60">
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
            />
            <TotalCard
              label="Deducciones"
              value={formatCentavos(resumen.total_deducciones_centavos)}
            />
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
              className={btnClass(subTab === "RECIBOS" ? "primary" : "secondary", "sm")}
            >
              Recibos Calculados ({recibosFiltrados.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab("ALERTAS")}
              className={btnClass(subTab === "ALERTAS" ? "warning" : "secondary", "sm")}
            >
              <span>Alertas Matemáticas ({resumen.alertas.length})</span>
              {criticasPendientes > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-mono">
                  {criticasPendientes} CRÍTICA(S)
                </span>
              )}
            </button>
          </div>

          {subTab === "RECIBOS" ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-7 rounded-lg border border-zinc-800 bg-zinc-900/60 overflow-hidden">
                <div className="overflow-x-auto max-h-[58vh] overflow-y-auto">
                  {recibosFiltrados.length === 0 ? (
                    <EmptyState
                      title="Sin recibos calculados"
                      description='Presiona "Calcular / Recalcular Pre-nómina" para generar los recibos del periodo.'
                    />
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-zinc-950 text-zinc-400 uppercase border-b border-zinc-800">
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
                        {recibosFiltrados.map((r) => (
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
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>

              <div className="lg:col-span-5 rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
                {!reciboDetalle ? (
                  <EmptyState
                    title="Selecciona un recibo"
                    description="Haz clic en una fila de la izquierda para inspeccionar su desglose matemático."
                  />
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
              {resumen.alertas.length === 0 ? (
                <EmptyState
                  title="Sin alertas matemáticas en este periodo"
                  description="Todos los recibos cumplen las validaciones de asistencia, variación y descuentos."
                />
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-950 text-zinc-400 uppercase border-b border-zinc-800">
                    <tr>
                      <th className="px-3 py-2">Severidad</th>
                      <th className="px-3 py-2">Código</th>
                      <th className="px-3 py-2">Empleado</th>
                      <th className="px-3 py-2">Detalle</th>
                      <th className="px-3 py-2">Estado</th>
                      <th className="px-3 py-2 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {resumen.alertas.map((a) => (
                      <tr key={a.id}>
                        <td className="px-3 py-2 font-mono">
                          <span className={badgeClass(a.severidad === "CRITICA" ? "red" : "amber")}>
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
                        <td className="px-3 py-2 text-right space-x-1.5 whitespace-nowrap">
                          {a.recibo_id !== null && (
                            <button
                              type="button"
                              onClick={() => {
                                setSubTab("RECIBOS");
                                void handleSelectRecibo(a.recibo_id!);
                              }}
                              className={btnClass("ghost", "sm")}
                            >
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
              )}
            </div>
          )}
        </>
      )}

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
              <strong>{resumen?.total_recibos ?? 0} recibo(s)</strong> (acción irreversible).
            </p>
            {resumen && (
              <div className="rounded border border-zinc-800 bg-zinc-950 p-2.5 font-mono text-[11px] space-y-1">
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
