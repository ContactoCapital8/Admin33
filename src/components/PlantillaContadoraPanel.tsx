import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Download,
  FileSpreadsheet,
  Save,
  Upload,
} from "lucide-react";
import { apiEtapa4 } from "../api/etapa4";
import { apiEtapa6 } from "../api/etapa6";
import { formatCentesimas } from "../types/etapa2";
import type { DispersionTarjetaItem, PlantillaImportPreview } from "../types/etapa6";
import {
  centavosAInputStr,
  formatCentavos,
  parsePesosACentavos,
  type PatronEmpleado,
} from "../types/nucleo";
import { btnClass, cardClass, EmptyState, inputClass, selectClass, StatusBadge } from "./ui/primitives";
import { useToast } from "./ui/ToastContext";

interface Props {
  periodoId: number;
  periodoCodigo: string;
  esCerrado: boolean;
  onImportadoYRecalcular: () => Promise<void>;
}

export function PlantillaContadoraPanel({
  periodoId,
  periodoCodigo,
  esCerrado,
  onImportadoYRecalcular,
}: Props) {
  const [dispersiones, setDispersiones] = useState<DispersionTarjetaItem[]>([]);
  const [ediciones, setEdiciones] = useState<Record<number, string>>({});
  const [filtroPatron, setFiltroPatron] = useState<"TODOS" | PatronEmpleado>("TODOS");
  const [soloMixtoVar, setSoloMixtoVar] = useState(true);

  const [archivoNombre, setArchivoNombre] = useState<string | null>(null);
  const [archivoBytes, setArchivoBytes] = useState<number[] | null>(null);
  const [textoPegado, setTextoPegado] = useState("");
  const [preview, setPreview] = useState<PlantillaImportPreview | null>(null);

  const [generando, setGenerando] = useState(false);
  const [analizando, setAnalizando] = useState(false);
  const [importando, setImportando] = useState(false);
  const [guardandoTarjetaId, setGuardandoTarjetaId] = useState<number | null>(null);

  const { notifyError, notifySuccess } = useToast();

  const cargarDispersiones = useCallback(async () => {
    try {
      const list = await apiEtapa6.listarDispersionTarjetaPeriodo(periodoId);
      setDispersiones(list);
      const map: Record<number, string> = {};
      for (const d of list) {
        map[d.empleado_id] = d.tarjeta_centavos > 0 ? centavosAInputStr(d.tarjeta_centavos) : "";
      }
      setEdiciones(map);
    } catch (err) {
      notifyError(err);
    }
  }, [periodoId, notifyError]);

  useEffect(() => {
    void cargarDispersiones();
    setPreview(null);
    setArchivoBytes(null);
    setArchivoNombre(null);
    setTextoPegado("");
  }, [periodoId, cargarDispersiones]);

  const dispersionesFiltradas = useMemo(() => {
    return dispersiones.filter((d) => {
      if (filtroPatron !== "TODOS" && d.patron !== filtroPatron) return false;
      if (
        soloMixtoVar &&
        d.esquema_pago !== "MIXTO_VARIABLE" &&
        d.esquema_pago !== "MIXTO" &&
        d.tarjeta_centavos === 0
      ) {
        return false;
      }
      return true;
    });
  }, [dispersiones, filtroPatron, soloMixtoVar]);

  const handleDescargarPlantilla = async () => {
    setGenerando(true);
    try {
      const info = await apiEtapa6.generarPlantillaContadoraXlsx(periodoId);
      const bytes = await apiEtapa4.leerPdfGeneradoBytes(info.ruta_archivo);
      const blob = new Blob([new Uint8Array(bytes)], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `plantilla-contadora-${info.periodo_codigo}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      notifySuccess(
        `Plantilla Excel descargada (${info.total_empleados} empleados: CESAR ${info.total_cesar}, ROCIO ${info.total_rocio}).`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setGenerando(false);
    }
  };

  const ejecutarPreview = async (bytes: number[] | null, nombre: string | null, texto: string) => {
    setAnalizando(true);
    try {
      const prev = await apiEtapa6.previsualizarPlantillaContadora({
        periodo_id: periodoId,
        archivo_bytes: bytes,
        nombre_archivo: nombre,
        texto_tabla: bytes ? null : texto,
      });
      setPreview(prev);
    } catch (err) {
      notifyError(err);
      setPreview(null);
    } finally {
      setAnalizando(false);
    }
  };

  const handleArchivoXlsx = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    const bytes = Array.from(new Uint8Array(buffer));
    setArchivoNombre(file.name);
    setArchivoBytes(bytes);
    setTextoPegado("");
    e.target.value = "";
    await ejecutarPreview(bytes, file.name, "");
  };

  const handleConfirmarImport = async () => {
    if (!preview || preview.total_errores > 0) return;
    setImportando(true);
    try {
      const res = await apiEtapa6.confirmarPlantillaContadora({
        periodo_id: periodoId,
        archivo_bytes: archivoBytes,
        nombre_archivo: archivoNombre,
        texto_tabla: archivoBytes ? null : textoPegado,
      });
      notifySuccess(
        `Plantilla importada: ${res.dispersiones_actualizadas} tarjetas, ${res.incidencias_creadas} conceptos, ${res.vales_horas_extra_creados} vale(s) horas extra. Recalculando pre-nómina...`
      );
      setPreview(null);
      setArchivoBytes(null);
      setArchivoNombre(null);
      setTextoPegado("");
      await cargarDispersiones();
      await onImportadoYRecalcular();
    } catch (err) {
      notifyError(err);
    } finally {
      setImportando(false);
    }
  };

  const handleGuardarTarjeta = async (item: DispersionTarjetaItem) => {
    const raw = (ediciones[item.empleado_id] ?? "").trim();
    const centavos = raw === "" ? 0 : parsePesosACentavos(raw);
    if (centavos === null || centavos < 0) {
      notifyError("Captura un monto de tarjeta válido (ej. 1600.00).");
      return;
    }
    setGuardandoTarjetaId(item.empleado_id);
    try {
      await apiEtapa6.guardarDispersionTarjeta({
        periodo_id: periodoId,
        empleado_id: item.empleado_id,
        tarjeta_centavos: centavos,
      });
      notifySuccess(`Tarjeta de ${item.numero_empleado} actualizada a ${formatCentavos(centavos)}.`);
      await cargarDispersiones();
    } catch (err) {
      notifyError(err);
    } finally {
      setGuardandoTarjetaId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <section className={`${cardClass("p-4 space-y-3")} lg:col-span-5`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA] flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-indigo-400" />
                Plantilla Oficial Contadora (.xlsx)
              </h3>
              <p className="text-xs text-[#52635B] dark:text-[#A1A1AA] mt-1">
                Descarga la plantilla pre-llenada por Patrón (CESAR y ROCIO), envíala a contabilidad y
                súbela aquí al regreso.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={generando}
              onClick={() => void handleDescargarPlantilla()}
              className={btnClass("secondary", "sm")}
            >
              <Download className="w-3.5 h-3.5" />
              {generando ? "Generando..." : `Descargar Plantilla ${periodoCodigo}`}
            </button>

            {!esCerrado && (
              <label className={`cursor-pointer ${btnClass("primary", "sm")}`}>
                <Upload className="w-3.5 h-3.5" />
                {analizando ? "Analizando..." : "Subir Excel Contadora"}
                <input
                  type="file"
                  accept=".xlsx,.xlsm,.xls"
                  disabled={analizando || importando}
                  onChange={(e) => void handleArchivoXlsx(e)}
                  className="hidden"
                />
              </label>
            )}
          </div>

          {archivoNombre && (
            <div className="rounded-lg border border-emerald-500/25 bg-emerald-50/70 dark:bg-emerald-500/10 px-3 py-2 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-between">
              <span className="font-mono truncate">{archivoNombre}</span>
              <StatusBadge tone="emerald">Cargado</StatusBadge>
            </div>
          )}

          {!esCerrado && (
            <div className="space-y-2 pt-2 border-t border-emerald-950/10 dark:border-white/10">
              <label className="block text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                O pega directamente filas de Excel (No. Emp, Horas, Sueldo, Tarjeta, P.Dom, Tickets...):
              </label>
              <textarea
                rows={4}
                value={textoPegado}
                onChange={(e) => {
                  setTextoPegado(e.target.value);
                  setArchivoBytes(null);
                  setArchivoNombre(null);
                }}
                placeholder={"No. Emp\tHoras\tSueldo\tTarjeta\tP. Dom\tINFONAVIT\tTickets\tFaltantes\n049\t0\t2200\t1600\t80\t420\t117\t50"}
                className={inputClass("w-full font-mono text-xs p-2.5 tabular-nums")}
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={analizando || !textoPegado.trim()}
                  onClick={() => void ejecutarPreview(null, null, textoPegado)}
                  className={btnClass("secondary", "sm")}
                >
                  Analizar Tabla Pegada
                </button>
              </div>
            </div>
          )}
        </section>

        <section className={`${cardClass("overflow-hidden")} lg:col-span-7`}>
          <div className="px-4 py-3 border-b border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5]/70 dark:bg-[#18181B]/60 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-emerald-600 dark:text-indigo-400" />
              <span className="text-xs font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                Tarjeta Variable del Periodo
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={filtroPatron}
                onChange={(e) => setFiltroPatron(e.target.value as "TODOS" | PatronEmpleado)}
                className={selectClass("text-xs")}
              >
                <option value="TODOS">Todos los patrones</option>
                <option value="CESAR">CESAR</option>
                <option value="ROCIO">ROCIO</option>
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs text-[#52635B] dark:text-[#A1A1AA] cursor-pointer">
                <input
                  type="checkbox"
                  checked={soloMixtoVar}
                  onChange={(e) => setSoloMixtoVar(e.target.checked)}
                />
                Solo Mixto/Tarjeta
              </label>
            </div>
          </div>

          {dispersionesFiltradas.length === 0 ? (
            <EmptyState
              title="Sin empleados filtrados con tarjeta variable"
              description="Asigna esquema MIXTO_VARIABLE o desmarca el filtro para capturar tarjetas manuales."
            />
          ) : (
            <div className="overflow-x-auto max-h-[42vh] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-emerald-50/90 dark:bg-[#09090B] text-[#52635B] dark:text-[#A1A1AA] uppercase border-b border-emerald-950/10 dark:border-white/10 text-[11px] tracking-wider">
                  <tr>
                    <th className="px-3.5 py-2">Empleado</th>
                    <th className="px-3.5 py-2">Patrón / Sucursal</th>
                    <th className="px-3.5 py-2">Esquema</th>
                    <th className="px-3.5 py-2 text-right">Tarjeta Periodo ($)</th>
                    {!esCerrado && <th className="px-3.5 py-2 text-right">Guardar</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-emerald-950/[0.06] dark:divide-white/5">
                  {dispersionesFiltradas.map((d) => (
                    <tr key={d.empleado_id} className="hover:bg-emerald-50/40 dark:hover:bg-[#18181B]/60">
                      <td className="px-3.5 py-2">
                        <span className="font-mono text-emerald-700 dark:text-indigo-400 mr-1.5 tabular-nums">
                          {d.numero_empleado}
                        </span>
                        <span className="text-[#0F1F18] dark:text-[#FAFAFA]">{d.nombre_completo}</span>
                      </td>
                      <td className="px-3.5 py-2 text-[#52635B] dark:text-[#A1A1AA]">
                        {d.patron} · {d.sucursal_nombre}
                      </td>
                      <td className="px-3.5 py-2">
                        <StatusBadge tone={d.esquema_pago === "MIXTO_VARIABLE" ? "indigo" : "neutral"}>
                          {d.esquema_pago === "MIXTO_VARIABLE" ? "MIXTO VAR" : d.esquema_pago}
                        </StatusBadge>
                      </td>
                      <td className="px-3.5 py-2 text-right">
                        <input
                          type="text"
                          disabled={esCerrado}
                          value={ediciones[d.empleado_id] ?? ""}
                          onChange={(e) =>
                            setEdiciones((prev) => ({ ...prev, [d.empleado_id]: e.target.value }))
                          }
                          placeholder="0.00"
                          className={inputClass("w-28 text-right font-mono tabular-nums text-xs")}
                        />
                      </td>
                      {!esCerrado && (
                        <td className="px-3.5 py-2 text-right">
                          <button
                            type="button"
                            disabled={guardandoTarjetaId === d.empleado_id}
                            onClick={() => void handleGuardarTarjeta(d)}
                            className={btnClass("ghost", "sm")}
                            title="Guardar monto de tarjeta"
                          >
                            <Save className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {preview && (
        <section className={cardClass("overflow-hidden")}>
          <div className="px-4 py-3 border-b border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5]/70 dark:bg-[#18181B]/60 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                Vista previa: {preview.fuente_nombre}
              </span>
              <StatusBadge tone="emerald">{preview.total_validas} válida(s)</StatusBadge>
              {preview.total_errores > 0 && (
                <StatusBadge tone="red">{preview.total_errores} error(es)</StatusBadge>
              )}
              {preview.duplicados_detectados > 0 && (
                <StatusBadge tone="red">{preview.duplicados_detectados} duplicado(s)</StatusBadge>
              )}
              {preview.discrepancias_horas_detectadas > 0 && (
                <StatusBadge tone="amber">
                  {preview.discrepancias_horas_detectadas} discrepancia(s) de horas
                </StatusBadge>
              )}
              {preview.diferencias_prestamo_detectadas > 0 && (
                <StatusBadge tone="amber">
                  {preview.diferencias_prestamo_detectadas} dif. préstamo
                </StatusBadge>
              )}
              <StatusBadge tone="indigo">
                Tarjeta: {formatCentavos(preview.total_tarjeta_centavos)}
              </StatusBadge>
              {preview.total_vales_horas_extra > 0 && (
                <StatusBadge tone="indigo">
                  {preview.total_vales_horas_extra} vale(s) H. Extra
                </StatusBadge>
              )}
            </div>

            {!esCerrado && (
              <button
                type="button"
                disabled={importando || preview.total_errores > 0 || preview.total_validas === 0}
                onClick={() => void handleConfirmarImport()}
                className={btnClass("primary", "sm")}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {importando ? "Importando..." : "Confirmar e Importar y Recalcular"}
              </button>
            )}
          </div>

          <div className="overflow-x-auto max-h-[48vh] overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-emerald-50/90 dark:bg-[#09090B] text-[#52635B] dark:text-[#A1A1AA] uppercase border-b border-emerald-950/10 dark:border-white/10 text-[11px] tracking-wider">
                <tr>
                  <th className="px-3 py-2">Hoja/Lín</th>
                  <th className="px-3 py-2">Empleado</th>
                  <th className="px-3 py-2 text-right">Horas</th>
                  <th className="px-3 py-2 text-right">Sueldo Sis.</th>
                  <th className="px-3 py-2 text-right">Tarjeta</th>
                  <th className="px-3 py-2 text-right">Tickets/Falt.</th>
                  <th className="px-3 py-2 text-right">Vale H. Extra</th>
                  <th className="px-3 py-2">Diagnóstico</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-emerald-950/[0.06] dark:divide-white/5">
                {preview.filas.map((f, idx) => (
                  <tr
                    key={`${f.hoja}-${f.linea}-${idx}`}
                    className={
                      !f.valida
                        ? "bg-red-50 dark:bg-red-500/10"
                        : f.discrepancia_horas_centavos !== 0 || f.advertencias.length > 0
                        ? "bg-amber-50/60 dark:bg-amber-500/5"
                        : ""
                    }
                  >
                    <td className="px-3 py-2 font-mono text-[11px] text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                      {f.hoja}:{f.linea}
                    </td>
                    <td className="px-3 py-2">
                      <span className="font-mono text-emerald-700 dark:text-indigo-400 mr-1.5 tabular-nums">
                        {f.numero_empleado}
                      </span>
                      <span className="text-[#0F1F18] dark:text-[#FAFAFA]">
                        {f.nombre_empleado ?? "—"}
                      </span>
                      {f.es_solo_horas_extra && (
                        <StatusBadge tone="indigo">SOLO H. EXTRA</StatusBadge>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {f.horas_centesimas > 0 ? formatCentesimas(f.horas_centesimas) : "—"}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {formatCentavos(f.sueldo_calculado_sistema_centavos)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {formatCentavos(f.tarjeta_centavos)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-red-600 dark:text-red-300">
                      {f.tickets_centavos + f.faltantes_centavos > 0
                        ? formatCentavos(f.tickets_centavos + f.faltantes_centavos)
                        : "—"}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-teal-700 dark:text-indigo-300">
                      {f.horas_extra_separadas_centavos > 0
                        ? formatCentavos(
                            f.horas_extra_separadas_centavos - f.tickets_horas_extra_centavos
                          )
                        : "—"}
                    </td>
                    <td className="px-3 py-2 text-[11px]">
                      {f.error ? (
                        <span className="text-red-700 dark:text-red-300 font-medium">{f.error}</span>
                      ) : f.advertencias.length > 0 ? (
                        <span className="text-amber-700 dark:text-amber-300 inline-flex items-start gap-1">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{f.advertencias.join(" · ")}</span>
                        </span>
                      ) : (
                        <StatusBadge tone="emerald">OK</StatusBadge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
