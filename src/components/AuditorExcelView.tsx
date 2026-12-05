import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertOctagon,
  CheckCircle2,
  ClipboardPaste,
  FileSpreadsheet,
  History,
  Upload,
} from "lucide-react";
import { apiEtapa2 } from "../api/etapa2";
import { apiEtapa3 } from "../api/etapa3";
import type { Periodo } from "../types/etapa2";
import type {
  ConciliacionResultado,
  ConciliacionResumen,
  HallazgoConciliacion,
} from "../types/etapa3";
import { formatCentavos } from "../types/nucleo";
import {
  btnClass,
  cardClass,
  EmptyState,
  inputClass,
  selectClass,
  StatusBadge,
} from "./ui/primitives";
import { useToast } from "./ui/ToastContext";

function findingBadgeTone(tipo: HallazgoConciliacion["tipo_hallazgo"]): "red" | "amber" | "indigo" {
  if (tipo === "PAGO_DOBLE" || tipo === "CAMBIO_SUELDO_NO_AUTORIZADO") return "red";
  if (
    tipo === "DIFERENCIA_NETO" ||
    tipo === "OMISION_PRESTAMO" ||
    tipo === "DISCREPANCIA_CALCULO_HORAS"
  )
    return "amber";
  return "indigo";
}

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

  const coincidenciaPct = useMemo(() => {
    if (!resultado || resultado.conciliacion.total_filas <= 0) return 100;
    const ok = Math.max(
      0,
      resultado.conciliacion.total_filas - resultado.conciliacion.total_discrepancias
    );
    return Math.round((ok / resultado.conciliacion.total_filas) * 100);
  }, [resultado]);

  return (
    <div className="space-y-4">
      <div className={`${cardClass("p-3.5")} flex flex-wrap items-center justify-between gap-3`}>
        <div className="flex flex-wrap items-center gap-3">
          <div className="h-8 w-8 rounded-lg bg-[#F2FAF5] border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 flex items-center justify-center text-emerald-600 dark:text-indigo-400">
            <FileSpreadsheet className="w-4 h-4" />
          </div>
          <span className="text-xs text-[#52635B] dark:text-[#A1A1AA]">Periodo a auditar:</span>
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

        <label className={`cursor-pointer ${btnClass("primary")}`}>
          <Upload className="w-4 h-4" />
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-5 space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => void handleDrop(e)}
            className={`rounded-xl border-2 border-dashed p-5 text-center transition text-xs space-y-1.5 ${
              dragOver
                ? "border-emerald-500 bg-emerald-50 text-emerald-900 dark:border-indigo-500 dark:bg-indigo-500/10 dark:text-indigo-200"
                : "border-emerald-950/15 bg-white text-[#52635B] hover:border-emerald-500/40 dark:border-white/15 dark:bg-[#111114] dark:text-[#A1A1AA] dark:hover:border-white/25"
            }`}
          >
            <Upload className="w-5 h-5 mx-auto text-emerald-600 dark:text-indigo-400" />
            <div>
              Arrastra y suelta aquí el archivo{" "}
              <span className="font-mono text-[#0F1F18] dark:text-[#FAFAFA]">.xlsx</span> /{" "}
              <span className="font-mono text-[#0F1F18] dark:text-[#FAFAFA]">.xls</span> de
              contabilidad
            </div>
          </div>

          <form
            onSubmit={(e) => void handleAuditarTexto(e)}
            className={`${cardClass("p-4")} space-y-3`}
          >
            <div className="flex items-start gap-2.5">
              <ClipboardPaste className="w-4 h-4 text-emerald-600 dark:text-indigo-400 mt-0.5 shrink-0" />
              <div>
                <h3 className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                  Pegado directo desde Excel (Ctrl+V)
                </h3>
                <p className="text-xs text-[#52635B] dark:text-[#A1A1AA] mt-0.5">
                  Columnas esperadas:{" "}
                  <span className="font-mono text-[#0F1F18] dark:text-[#FAFAFA]">
                    NUMERO | NOMBRE | SUELDO | PRESTAMO | NETO
                  </span>
                </p>
              </div>
            </div>

            <textarea
              rows={6}
              value={textoPegado}
              onChange={(e) => setTextoPegado(e.target.value)}
              placeholder={
                "NUMERO\tNOMBRE\tSUELDO\tPRESTAMO\tNETO\nEMP-01\tAna Mixta\t4500.00\t400.00\t3800.00"
              }
              className={inputClass("w-full font-mono text-xs p-3 tabular-nums")}
            />

            <button
              type="submit"
              disabled={running || periodoId === null || !textoPegado.trim()}
              className={`${btnClass("secondary")} w-full`}
            >
              {running ? "Comparando..." : "Ejecutar Auditoría Matemática"}
            </button>

            {historial.length > 0 && (
              <div className="pt-3 border-t border-emerald-950/10 dark:border-white/10 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
                  <History className="w-3.5 h-3.5" />
                  Auditorías anteriores ({historial.length})
                </div>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {historial.map((h) => {
                    const active = resultado?.conciliacion.id === h.id;
                    return (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => {
                          setFiltroTipo("TODOS");
                          void apiEtapa3.obtenerConciliacion(h.id).then(setResultado);
                        }}
                        className={`w-full text-left px-3 py-2 rounded-md text-xs flex items-center justify-between gap-2 border transition ${
                          active
                            ? "bg-emerald-50 border-emerald-300 text-[#0F1F18] dark:bg-indigo-500/12 dark:border-indigo-500/40 dark:text-[#FAFAFA]"
                            : "bg-[#F7FCF9] border-emerald-950/10 text-[#52635B] hover:text-[#0F1F18] hover:bg-emerald-50/60 dark:bg-[#18181B]/70 dark:border-white/10 dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] dark:hover:bg-[#18181B]"
                        }`}
                      >
                        <span className="truncate">{h.nombre_archivo}</span>
                        <StatusBadge tone={h.total_discrepancias === 0 ? "emerald" : "red"}>
                          <span className="tabular-nums">{h.total_discrepancias} hallazgo(s)</span>
                        </StatusBadge>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </form>
        </div>

        <section className={`${cardClass("overflow-hidden")} lg:col-span-7`}>
          {!resultado ? (
            <EmptyState
              title="Sin conciliación activa"
              description="Carga o arrastra un archivo .xlsx/.xls, o pega la tabla de contabilidad para comparar contra la pre-nómina."
            />
          ) : (
            <div>
              <div className="px-4 py-3.5 border-b border-emerald-950/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-3 bg-[#F2FAF5]/70 dark:bg-[#18181B]/60">
                <div>
                  <h3 className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                    {resultado.conciliacion.nombre_archivo}
                  </h3>
                  <p className="text-xs text-[#52635B] dark:text-[#A1A1AA] tabular-nums mt-0.5">
                    {resultado.conciliacion.total_filas} fila(s) analizadas ·{" "}
                    <span className="font-mono">{resultado.conciliacion.origen}</span>
                  </p>
                </div>
                <StatusBadge
                  tone={resultado.conciliacion.total_discrepancias === 0 ? "emerald" : "red"}
                >
                  {resultado.conciliacion.total_discrepancias === 0 ? (
                    <span className="inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" /> SIN DISCREPANCIAS
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <AlertOctagon className="w-3 h-3" />{" "}
                      {resultado.conciliacion.total_discrepancias} DISCREPANCIA(S)
                    </span>
                  )}
                </StatusBadge>
              </div>

              <div className="grid grid-cols-3 gap-3 p-4 border-b border-emerald-950/10 dark:border-white/10 bg-[#F7FCF9]/60 dark:bg-[#09090B]/40">
                <div className="rounded-md bg-white border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 px-3 py-2">
                  <div className="text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
                    Filas Excel
                  </div>
                  <div className="text-base font-semibold text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums mt-0.5">
                    {resultado.conciliacion.total_filas}
                  </div>
                </div>
                <div className="rounded-md bg-white border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 px-3 py-2">
                  <div className="text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
                    Hallazgos
                  </div>
                  <div
                    className={`text-base font-semibold tabular-nums mt-0.5 ${
                      resultado.conciliacion.total_discrepancias === 0
                        ? "text-emerald-700 dark:text-emerald-300"
                        : "text-red-600 dark:text-red-300"
                    }`}
                  >
                    {resultado.conciliacion.total_discrepancias}
                  </div>
                </div>
                <div className="rounded-md bg-white border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 px-3 py-2">
                  <div className="text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
                    Coincidencia
                  </div>
                  <div className="text-base font-semibold text-teal-700 dark:text-indigo-300 tabular-nums mt-0.5">
                    {coincidenciaPct}%
                  </div>
                </div>
              </div>

              {resultado.hallazgos.length > 0 && (
                <div className="px-4 py-2.5 border-b border-emerald-950/10 dark:border-white/10 flex flex-wrap gap-1.5 bg-[#F2FAF5]/40 dark:bg-[#18181B]/30">
                  <button
                    type="button"
                    onClick={() => setFiltroTipo("TODOS")}
                    className={btnClass(filtroTipo === "TODOS" ? "primary" : "secondary", "sm")}
                  >
                    <span className="tabular-nums">Todos ({resultado.hallazgos.length})</span>
                  </button>
                  {Object.entries(conteoPorTipo).map(([tipo, count]) => (
                    <button
                      key={tipo}
                      type="button"
                      onClick={() => setFiltroTipo(tipo)}
                      className={btnClass(filtroTipo === tipo ? "warning" : "secondary", "sm")}
                    >
                      <span className="tabular-nums">
                        {tipo} ({count})
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div className="overflow-x-auto max-h-[56vh] overflow-y-auto">
                {hallazgosFiltrados.length === 0 ? (
                  <EmptyState
                    title="Conciliación cuadrada al 100%"
                    description="No se detectaron pagos dobles, cambios de sueldo, omisiones de préstamo ni diferencias en neto."
                  />
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-emerald-50/90 dark:bg-[#09090B] text-[#52635B] dark:text-[#A1A1AA] uppercase border-b border-emerald-950/10 dark:border-white/10 text-[11px] tracking-wider backdrop-blur">
                      <tr>
                        <th className="px-3.5 py-2.5">Hallazgo</th>
                        <th className="px-3.5 py-2.5">Empleado</th>
                        <th className="px-3.5 py-2.5 text-right">Sistema</th>
                        <th className="px-3.5 py-2.5 text-right">Excel</th>
                        <th className="px-3.5 py-2.5 text-right">Diferencia</th>
                        <th className="px-3.5 py-2.5">Detalle</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-emerald-950/[0.06] dark:divide-white/5">
                      {hallazgosFiltrados.map((h) => {
                        const diff = h.monto_excel_centavos - h.monto_sistema_centavos;
                        return (
                          <tr
                            key={h.id}
                            className="hover:bg-emerald-50/40 dark:hover:bg-[#18181B]/60"
                          >
                            <td className="px-3.5 py-2.5 whitespace-nowrap">
                              <StatusBadge tone={findingBadgeTone(h.tipo_hallazgo)}>
                                {h.tipo_hallazgo}
                              </StatusBadge>
                            </td>
                            <td className="px-3.5 py-2.5">
                              <span className="font-mono text-emerald-700 dark:text-indigo-400 mr-1.5 tabular-nums">
                                {h.numero_empleado_raw}
                              </span>
                              <span className="text-[#0F1F18] dark:text-[#FAFAFA]">
                                {h.nombre_raw}
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 text-right text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums">
                              {formatCentavos(h.monto_sistema_centavos)}
                            </td>
                            <td className="px-3.5 py-2.5 text-right text-amber-700 dark:text-amber-300 tabular-nums">
                              {formatCentavos(h.monto_excel_centavos)}
                            </td>
                            <td
                              className={`px-3.5 py-2.5 text-right font-semibold tabular-nums ${
                                diff === 0
                                  ? "text-[#52635B] dark:text-[#A1A1AA]"
                                  : "text-red-600 dark:text-red-300"
                              }`}
                            >
                              {diff > 0 ? `+${formatCentavos(diff)}` : formatCentavos(diff)}
                            </td>
                            <td className="px-3.5 py-2.5 text-[#52635B] dark:text-[#A1A1AA]">
                              {h.detalle}
                            </td>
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
