import { useCallback, useEffect, useState } from "react";
import { apiEtapa2 } from "../api/etapa2";
import { apiEtapa3 } from "../api/etapa3";
import type { Periodo } from "../types/etapa2";
import type { ConciliacionResultado, ConciliacionResumen } from "../types/etapa3";
import { formatCentavos } from "../types/nucleo";

export function AuditorExcelView() {
  const [periodos, setPeriodos] = useState<Periodo[]>([]);
  const [periodoId, setPeriodoId] = useState<number | null>(null);
  const [historial, setHistorial] = useState<ConciliacionResumen[]>([]);
  const [resultado, setResultado] = useState<ConciliacionResultado | null>(null);

  const [textoPegado, setTextoPegado] = useState("");
  const [running, setRunning] = useState(false);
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

  const cargarHistorial = useCallback(async (pid: number | null) => {
    if (pid === null) {
      setHistorial([]);
      setResultado(null);
      return;
    }
    try {
      const list = await apiEtapa3.listarConciliacionesPeriodo(pid);
      setHistorial(list);
      if (list[0]) {
        const res = await apiEtapa3.obtenerConciliacion(list[0].id);
        setResultado(res);
      } else {
        setResultado(null);
      }
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    }
  }, []);

  useEffect(() => {
    void cargarPeriodos();
  }, [cargarPeriodos]);

  useEffect(() => {
    void cargarHistorial(periodoId);
  }, [periodoId, cargarHistorial]);

  const handleArchivoXlsx = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || periodoId === null) return;
    setRunning(true);
    setError(null);
    try {
      const buffer = await file.arrayBuffer();
      const bytes = Array.from(new Uint8Array(buffer));
      const res = await apiEtapa3.auditarExcelBytes(periodoId, file.name, bytes);
      setResultado(res);
      const list = await apiEtapa3.listarConciliacionesPeriodo(periodoId);
      setHistorial(list);
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    } finally {
      setRunning(false);
      e.target.value = "";
    }
  };

  const handleAuditarTexto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (periodoId === null || !textoPegado.trim()) return;
    setRunning(true);
    setError(null);
    try {
      const res = await apiEtapa3.auditarExcelTexto(
        periodoId,
        "Pegado directo Ctrl+V",
        textoPegado
      );
      setResultado(res);
      const list = await apiEtapa3.listarConciliacionesPeriodo(periodoId);
      setHistorial(list);
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-zinc-400">Periodo a auditar:</span>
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

        <label className="cursor-pointer px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-zinc-950 text-xs font-semibold">
          {running ? "Auditando..." : "Cargar Archivo .xlsx / .xls (calamine)"}
          <input
            type="file"
            accept=".xlsx,.xls"
            disabled={running || periodoId === null}
            onChange={(e) => void handleArchivoXlsx(e)}
            className="hidden"
          />
        </label>
      </div>

      {error && (
        <div className="rounded border border-red-500/40 bg-red-950/50 p-3 text-xs text-red-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <form
          onSubmit={(e) => void handleAuditarTexto(e)}
          className="lg:col-span-5 rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 space-y-3"
        >
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">
              Comparar Tabla Pegada de Contadora (Ctrl+V)
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Detecta pagos dobles, cambios de sueldo no autorizados, omisiones de préstamo y
              diferencias en neto.
            </p>
          </div>
          <textarea
            rows={7}
            value={textoPegado}
            onChange={(e) => setTextoPegado(e.target.value)}
            placeholder={"NUMERO\tNOMBRE\tSUELDO\tPRESTAMO\tNETO\nEMP-01\tAna Mixta\t4500.00\t400.00\t3800.00"}
            className="w-full rounded bg-zinc-950 border border-zinc-700 p-3 text-xs font-mono text-zinc-100 focus:outline-none focus:border-emerald-500"
          />
          <button
            type="submit"
            disabled={running || periodoId === null || !textoPegado.trim()}
            className="w-full px-4 py-2 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-semibold text-zinc-100 disabled:opacity-40"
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
                    onClick={() => void apiEtapa3.obtenerConciliacion(h.id).then(setResultado)}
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

        <section className="lg:col-span-7 rounded-lg border border-zinc-800 bg-zinc-900/60 overflow-hidden">
          {!resultado ? (
            <div className="p-10 text-center text-sm text-zinc-500">
              Carga un archivo .xlsx/.xls o pega la tabla de contabilidad para auditar el periodo.
            </div>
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
                  className={`px-2.5 py-1 rounded text-xs font-mono border ${
                    resultado.conciliacion.total_discrepancias === 0
                      ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                      : "bg-red-500/15 text-red-300 border-red-500/30"
                  }`}
                >
                  {resultado.conciliacion.total_discrepancias === 0
                    ? "SIN DISCREPANCIAS"
                    : `${resultado.conciliacion.total_discrepancias} DISCREPANCIA(S)`}
                </span>
              </div>

              <div className="overflow-x-auto max-h-[60vh] overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-950 text-zinc-400 uppercase border-b border-zinc-800">
                    <tr>
                      <th className="px-3 py-2">Hallazgo</th>
                      <th className="px-3 py-2">Empleado</th>
                      <th className="px-3 py-2 text-right">Sistema</th>
                      <th className="px-3 py-2 text-right">Excel</th>
                      <th className="px-3 py-2">Detalle</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {resultado.hallazgos.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-emerald-300 text-sm">
                          Conciliación cuadrada al 100% en centavos exactos.
                        </td>
                      </tr>
                    ) : (
                      resultado.hallazgos.map((h) => (
                        <tr key={h.id}>
                          <td className="px-3 py-2 font-mono">
                            <span className="px-1.5 py-0.5 rounded bg-red-500/20 text-red-300 border border-red-500/30 text-[10px]">
                              {h.tipo_hallazgo}
                            </span>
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
                          <td className="px-3 py-2 text-zinc-300">{h.detalle}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
