import { useCallback, useEffect, useMemo, useState } from "react";
import { apiEtapa2 } from "../api/etapa2";
import { apiEtapa3 } from "../api/etapa3";
import type { Periodo } from "../types/etapa2";
import type { ConciliacionResultado, ConciliacionResumen, HallazgoConciliacion } from "../types/etapa3";
import { formatCentavos } from "../types/nucleo";
import { badgeClass, btnClass, EmptyState, inputClass, selectClass } from "./ui/primitives";
import { useToast } from "./ui/ToastContext";

export function AuditorExcelView() {
  const [periodos, setPeriodos] = useState<Periodo[]>([]);
  const [periodoId, setPeriodoId] = useState<number | null>(null);
  const [historial, setHistorial] = useState<ConciliacionResumen[]>([]);
  const [resultado, setResultado] = useState<ConciliacionResultado | null>(null);
  const [filtroTipo, setFiltroTipo] = useState<string>("TODOS");
  const [dragOver, setDragOver] = useState(false);

  const [textoPegado, setTextoPegado] = useState("");
  const [running, setRunning] = useState(false);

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

  const cargarHistorial = useCallback(
    async (pid: number | null) => {
      if (pid === null) {
        setHistorial([]);
        setResultado(null);
        return;
      }
      try {
        const list = await apiEtapa3.listarConciliacionesPeriodo(pid);
        setHistorial(list);
        setFiltroTipo("TODOS");
        if (list[0]) {
          const res = await apiEtapa3.obtenerConciliacion(list[0].id);
          setResultado(res);
        } else {
          setResultado(null);
        }
      } catch (err) {
        notifyError(err);
      }
    },
    [notifyError]
  );

  useEffect(() => {
    void cargarPeriodos();
  }, [cargarPeriodos]);

  useEffect(() => {
    void cargarHistorial(periodoId);
  }, [periodoId, cargarHistorial]);

  const procesarArchivo = async (file: File) => {
    if (periodoId === null) return;
    setRunning(true);
    try {
      const buffer = await file.arrayBuffer();
      const bytes = Array.from(new Uint8Array(buffer));
      const res = await apiEtapa3.auditarExcelBytes(periodoId, file.name, bytes);
      setResultado(res);
      setFiltroTipo("TODOS");
      const list = await apiEtapa3.listarConciliacionesPeriodo(periodoId);
      setHistorial(list);
      notifySuccess(
        `Auditoría completada (${res.conciliacion.total_filas} filas, ${res.conciliacion.total_discrepancias} hallazgo(s)).`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setRunning(false);
    }
  };

  const handleArchivoXlsx = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await procesarArchivo(file);
    e.target.value = "";
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) await procesarArchivo(file);
  };

  const handleAuditarTexto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (periodoId === null || !textoPegado.trim()) return;
    setRunning(true);
    try {
      const res = await apiEtapa3.auditarExcelTexto(
        periodoId,
        "Pegado directo Ctrl+V",
        textoPegado
      );
      setResultado(res);
      setFiltroTipo("TODOS");
      const list = await apiEtapa3.listarConciliacionesPeriodo(periodoId);
      setHistorial(list);
      notifySuccess(`Auditoría completada: ${res.conciliacion.total_discrepancias} hallazgo(s).`);
    } catch (err) {
      notifyError(err);
    } finally {
      setRunning(false);
    }
  };

  const conteoPorTipo = useMemo(() => {
    const counts: Record<string, number> = {};
    if (!resultado) return counts;
    for (const h of resultado.hallazgos) {
      counts[h.tipo_hallazgo] = (counts[h.tipo_hallazgo] ?? 0) + 1;
    }
    return counts;
  }, [resultado]);

  const hallazgosFiltrados: HallazgoConciliacion[] = useMemo(() => {
    if (!resultado) return [];
    if (filtroTipo === "TODOS") return resultado.hallazgos;
    return resultado.hallazgos.filter((h) => h.tipo_hallazgo === filtroTipo);
  }, [resultado, filtroTipo]);

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-zinc-400">Periodo a auditar:</span>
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
        </div>

        <label className={`cursor-pointer ${btnClass("primary")}`}>
          {running ? "Auditando..." : "Seleccionar Archivo .xlsx / .xls"}
          <input
            type="file"
            accept=".xlsx,.xls"
            disabled={running || periodoId === null}
            onChange={(e) => void handleArchivoXlsx(e)}
            className="hidden"
          />
        </label>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 space-y-4">
          {/* Zona Drag & Drop */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => void handleDrop(e)}
            className={`rounded-lg border-2 border-dashed p-4 text-center transition text-xs ${
              dragOver
                ? "border-emerald-400 bg-emerald-500/10 text-emerald-200"
                : "border-zinc-700 bg-zinc-900/40 text-zinc-400"
            }`}
          >
            Arrastra y suelta aquí el archivo <span className="font-mono text-zinc-200">.xlsx</span>{" "}
            / <span className="font-mono text-zinc-200">.xls</span> de contabilidad
          </div>

          <form
            onSubmit={(e) => void handleAuditarTexto(e)}
            className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 space-y-3"
          >
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                O pega la tabla de Contadora (Ctrl+V)
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Columnas esperadas:{" "}
                <span className="font-mono text-zinc-200">
                  NUMERO | NOMBRE | SUELDO | PRESTAMO | NETO
                </span>
              </p>
            </div>
            <textarea
              rows={6}
              value={textoPegado}
              onChange={(e) => setTextoPegado(e.target.value)}
              placeholder={
                "NUMERO\tNOMBRE\tSUELDO\tPRESTAMO\tNETO\nEMP-01\tAna Mixta\t4500.00\t400.00\t3800.00"
              }
              className={inputClass("font-mono text-xs p-3")}
            />
            <button
              type="submit"
              disabled={running || periodoId === null || !textoPegado.trim()}
              className={`${btnClass("secondary")} w-full`}
            >
              {running ? "Comparando..." : "Ejecutar Auditoría Matemática"}
            </button>

            {historial.length > 0 && (
              <div className="pt-2 border-t border-zinc-800 space-y-1.5">
                <div className="text-[11px] uppercase text-zinc-400">Auditorías anteriores</div>
                <div className="space-y-1 max-h-36 overflow-y-auto">
                  {historial.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => {
                        setFiltroTipo("TODOS");
                        void apiEtapa3.obtenerConciliacion(h.id).then(setResultado);
                      }}
                      className={`w-full text-left px-2.5 py-1.5 rounded text-xs flex justify-between border ${
                        resultado?.conciliacion.id === h.id
                          ? "bg-emerald-500/10 border-emerald-500/40 text-emerald-200"
                          : "bg-zinc-950/60 border-zinc-800 text-zinc-300 hover:bg-zinc-800"
                      }`}
                    >
                      <span className="truncate">{h.nombre_archivo}</span>
                      <span className="font-mono shrink-0 ml-2">
                        {h.total_discrepancias} hallazgo(s)
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </form>
        </div>

        <section className="lg:col-span-7 rounded-lg border border-zinc-800 bg-zinc-900/60 overflow-hidden">
          {!resultado ? (
            <EmptyState
              title="Sin conciliación activa"
              description="Carga o arrastra un archivo .xlsx/.xls, o pega la tabla de contabilidad para comparar contra la pre-nómina."
            />
          ) : (
            <div>
              <div className="px-4 py-3 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-2 bg-zinc-950/40">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-100">
                    Resultado: {resultado.conciliacion.nombre_archivo}
                  </h3>
                  <p className="text-xs text-zinc-400">
                    {resultado.conciliacion.total_filas} fila(s) analizadas ·{" "}
                    {resultado.conciliacion.origen}
                  </p>
                </div>
                <span
                  className={badgeClass(
                    resultado.conciliacion.total_discrepancias === 0 ? "emerald" : "red"
                  )}
                >
                  {resultado.conciliacion.total_discrepancias === 0
                    ? "SIN DISCREPANCIAS"
                    : `${resultado.conciliacion.total_discrepancias} DISCREPANCIA(S)`}
                </span>
              </div>

              {resultado.hallazgos.length > 0 && (
                <div className="px-4 py-2.5 border-b border-zinc-800 flex flex-wrap gap-1.5 bg-zinc-950/20">
                  <button
                    type="button"
                    onClick={() => setFiltroTipo("TODOS")}
                    className={btnClass(filtroTipo === "TODOS" ? "primary" : "secondary", "sm")}
                  >
                    Todos ({resultado.hallazgos.length})
                  </button>
                  {Object.entries(conteoPorTipo).map(([tipo, count]) => (
                    <button
                      key={tipo}
                      type="button"
                      onClick={() => setFiltroTipo(tipo)}
                      className={btnClass(filtroTipo === tipo ? "warning" : "secondary", "sm")}
                    >
                      {tipo} ({count})
                    </button>
                  ))}
                </div>
              )}

              <div className="overflow-x-auto max-h-[60vh] overflow-y-auto">
                {hallazgosFiltrados.length === 0 ? (
                  <EmptyState
                    title="Conciliación cuadrada al 100%"
                    description="No se detectaron pagos dobles, cambios de sueldo, omisiones de préstamo ni diferencias en neto."
                  />
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-zinc-950 text-zinc-400 uppercase border-b border-zinc-800">
                      <tr>
                        <th className="px-3 py-2">Hallazgo</th>
                        <th className="px-3 py-2">Empleado</th>
                        <th className="px-3 py-2 text-right">Sistema</th>
                        <th className="px-3 py-2 text-right">Excel</th>
                        <th className="px-3 py-2 text-right">Diferencia</th>
                        <th className="px-3 py-2">Detalle</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/70">
                      {hallazgosFiltrados.map((h) => {
                        const diff = h.monto_excel_centavos - h.monto_sistema_centavos;
                        return (
                          <tr key={h.id}>
                            <td className="px-3 py-2 font-mono">
                              <span className={badgeClass("red")}>{h.tipo_hallazgo}</span>
                            </td>
                            <td className="px-3 py-2">
                              <span className="font-mono text-emerald-300">
                                {h.numero_empleado_raw}
                              </span>{" "}
                              <span className="text-zinc-200">{h.nombre_raw}</span>
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-zinc-200">
                              {formatCentavos(h.monto_sistema_centavos)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-amber-300">
                              {formatCentavos(h.monto_excel_centavos)}
                            </td>
                            <td
                              className={`px-3 py-2 text-right font-mono font-semibold ${
                                diff === 0 ? "text-zinc-400" : "text-red-300"
                              }`}
                            >
                              {diff > 0 ? `+${formatCentavos(diff)}` : formatCentavos(diff)}
                            </td>
                            <td className="px-3 py-2 text-zinc-300">{h.detalle}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
