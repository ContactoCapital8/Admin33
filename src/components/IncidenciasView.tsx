import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api/nucleo";
import { apiEtapa2 } from "../api/etapa2";
import {
  formatCentesimas,
  type IncidenciaDetalle,
  type PegadoPreview,
  type Periodo,
  type TipoIncidencia,
  type TipoPeriodo,
} from "../types/etapa2";
import {
  formatCentavos,
  hoyIso,
  parsePesosACentavos,
  type EmpleadoResumen,
  type Sucursal,
} from "../types/nucleo";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import { EmpleadoCombobox } from "./ui/EmpleadoCombobox";
import {
  badgeClass,
  btnClass,
  EmptyState,
  inputClass,
  LoadingBlock,
  selectClass,
  ShortcutBar,
} from "./ui/primitives";
import { useToast } from "./ui/ToastContext";

interface Props {
  sucursales: Sucursal[];
}

const TIPOS_INCIDENCIA: { value: TipoIncidencia; label: string }[] = [
  { value: "FALTA", label: "Falta" },
  { value: "RETARDO", label: "Retardo" },
  { value: "HORA_EXTRA", label: "Hora Extra" },
  { value: "BONO", label: "Bono ($)" },
  { value: "DESCUENTO", label: "Descuento ($)" },
  { value: "PERMISO_CON_GOCE", label: "Permiso con goce" },
  { value: "PERMISO_SIN_GOCE", label: "Permiso sin goce" },
  { value: "INCAPACIDAD", label: "Incapacidad" },
  { value: "VACACIONES", label: "Vacaciones" },
];

export function IncidenciasView({ sucursales }: Props) {
  const [periodos, setPeriodos] = useState<Periodo[]>([]);
  const [periodoId, setPeriodoId] = useState<number | null>(null);
  const [empleados, setEmpleados] = useState<EmpleadoResumen[]>([]);
  const [filtroSucursal, setFiltroSucursal] = useState<number | "TODAS">("TODAS");
  const [incidencias, setIncidencias] = useState<IncidenciaDetalle[]>([]);
  const [loading, setLoading] = useState(false);

  const [modo, setModo] = useState<"MANUAL" | "EXCEL">("MANUAL");
  const [showNuevoPeriodo, setShowNuevoPeriodo] = useState(false);

  // Captura manual ágil
  const [empleadoId, setEmpleadoId] = useState<number>(0);
  const [tipo, setTipo] = useState<TipoIncidencia>("FALTA");
  const [fecha, setFecha] = useState(hoyIso());
  const [cantidadStr, setCantidadStr] = useState("1");
  const [montoStr, setMontoStr] = useState("");
  const [descripcion, setDescripcion] = useState("");

  // Pegado desde Excel (Ctrl+V)
  const [textoPegado, setTextoPegado] = useState("");
  const [preview, setPreview] = useState<PegadoPreview | null>(null);

  const [eliminarTarget, setEliminarTarget] = useState<IncidenciaDetalle | null>(null);
  const [saving, setSaving] = useState(false);

  const empleadoInputRef = useRef<HTMLInputElement>(null);
  const { notifyError, notifySuccess } = useToast();

  const periodoActual = periodos.find((p) => p.id === periodoId) ?? null;
  const esCerrado = periodoActual?.estado === "CERRADO";

  const cargarCatalogos = useCallback(async () => {
    try {
      const [pers, emps] = await Promise.all([
        apiEtapa2.listarPeriodos(),
        api.listarEmpleados(null, true),
      ]);
      setPeriodos(pers);
      setEmpleados(emps);
      setPeriodoId((prev) => {
        if (prev !== null && pers.some((p) => p.id === prev)) return prev;
        return pers[0]?.id ?? null;
      });
      setEmpleadoId((prev) => {
        if (prev > 0 && emps.some((e) => e.id === prev)) return prev;
        return emps[0]?.id ?? 0;
      });
    } catch (err) {
      notifyError(err);
    }
  }, [notifyError]);

  const cargarIncidencias = useCallback(async () => {
    if (periodoId === null) {
      setIncidencias([]);
      return;
    }
    setLoading(true);
    try {
      const suc = filtroSucursal === "TODAS" ? null : filtroSucursal;
      const list = await apiEtapa2.listarIncidenciasPeriodo(periodoId, suc, null);
      setIncidencias(list);
    } catch (err) {
      notifyError(err);
    } finally {
      setLoading(false);
    }
  }, [periodoId, filtroSucursal, notifyError]);

  useEffect(() => {
    void cargarCatalogos();
  }, [cargarCatalogos]);

  useEffect(() => {
    void cargarIncidencias();
  }, [cargarIncidencias]);

  // Ajustar fecha por defecto al rango del periodo cuando cambia el periodo seleccionado
  useEffect(() => {
    if (!periodoActual) return;
    const hoy = hoyIso();
    if (hoy >= periodoActual.fecha_inicio && hoy <= periodoActual.fecha_fin) {
      setFecha(hoy);
    } else {
      setFecha(periodoActual.fecha_inicio);
    }
  }, [periodoActual]);

  const fechaFueraDePeriodo =
    periodoActual !== null &&
    (fecha < periodoActual.fecha_inicio || fecha > periodoActual.fecha_fin);

  const resumenChips = useMemo(() => {
    let faltas = 0;
    let retardos = 0;
    let horasExtra = 0;
    let bonosCentavos = 0;
    let descCentavos = 0;
    for (const i of incidencias) {
      if (i.tipo === "FALTA" || i.tipo === "PERMISO_SIN_GOCE") faltas += i.cantidad_centesimas;
      else if (i.tipo === "RETARDO") retardos += 1;
      else if (i.tipo === "HORA_EXTRA") horasExtra += i.cantidad_centesimas;
      else if (i.tipo === "BONO") bonosCentavos += i.monto_centavos;
      else if (i.tipo === "DESCUENTO") descCentavos += i.monto_centavos;
    }
    return { faltas, retardos, horasExtra, bonosCentavos, descCentavos };
  }, [incidencias]);

  const evaluarPegado = useCallback(
    async (texto: string) => {
      setTextoPegado(texto);
      if (periodoId === null || !texto.trim()) {
        setPreview(null);
        return;
      }
      try {
        const prev = await apiEtapa2.previsualizarPegadoIncidencias(periodoId, texto);
        setPreview(prev);
      } catch (err) {
        notifyError(err);
      }
    },
    [periodoId, notifyError]
  );

  const handlePegarPortapapeles = async () => {
    try {
      const txt = await navigator.clipboard.readText();
      if (!txt.trim()) {
        notifyError("El portapapeles está vacío.");
        return;
      }
      await evaluarPegado(txt);
      notifySuccess("Tabla pegada desde el portapapeles y pre-validada.");
    } catch {
      notifyError("No se pudo leer el portapapeles; pega directamente con Ctrl+V dentro del cuadro.");
    }
  };

  const handleCrearManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (periodoId === null) return;

    const cantidadCentesimas =
      tipo === "BONO" || tipo === "DESCUENTO"
        ? 0
        : (parsePesosACentavos(cantidadStr || "0") ?? -1);
    if (cantidadCentesimas < 0) {
      notifyError("Cantidad inválida (usa enteros o hasta 2 decimales, ej. 1.5).");
      return;
    }

    const montoCentavos = montoStr.trim() ? (parsePesosACentavos(montoStr) ?? -1) : 0;
    if (montoCentavos < 0) {
      notifyError("Monto inválido en pesos.");
      return;
    }

    setSaving(true);
    try {
      await apiEtapa2.crearIncidencia({
        empleado_id: empleadoId,
        periodo_id: periodoId,
        tipo,
        fecha,
        cantidad_centesimas: cantidadCentesimas,
        monto_centavos: montoCentavos,
        descripcion,
      });
      setDescripcion("");
      setMontoStr("");
      setCantidadStr("1");
      notifySuccess("Incidencia registrada.");
      await cargarIncidencias();
      empleadoInputRef.current?.focus();
    } catch (err) {
      notifyError(err);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmarPegado = async () => {
    if (periodoId === null || !textoPegado.trim()) return;
    setSaving(true);
    try {
      const count = await apiEtapa2.confirmarPegadoIncidencias(periodoId, textoPegado);
      setTextoPegado("");
      setPreview(null);
      notifySuccess(`Se importaron ${count} incidencia(s) desde Excel.`);
      await cargarIncidencias();
    } catch (err) {
      notifyError(err);
    } finally {
      setSaving(false);
    }
  };

  const ejecutarEliminar = async (inc: IncidenciaDetalle, motivo: string) => {
    setSaving(true);
    try {
      await apiEtapa2.eliminarIncidencia(inc.id, motivo);
      setEliminarTarget(null);
      notifySuccess("Incidencia eliminada y registrada en bitácora.");
      await cargarIncidencias();
    } catch (err) {
      notifyError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Selector de Periodo */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-400">Periodo:</span>
            <select
              value={periodoId ?? ""}
              onChange={(e) => setPeriodoId(e.target.value ? Number(e.target.value) : null)}
              className={selectClass("font-mono text-xs")}
            >
              {periodos.length === 0 ? (
                <option value="">Sin periodos creados</option>
              ) : (
                periodos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.codigo} · {p.nombre} ({p.fecha_inicio} → {p.fecha_fin}) [{p.estado}]
                  </option>
                ))
              )}
            </select>
          </div>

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

          <button
            type="button"
            onClick={() => setShowNuevoPeriodo((v) => !v)}
            className={btnClass("secondary", "sm")}
          >
            {showNuevoPeriodo ? "Cerrar Nuevo Periodo" : "+ Nuevo Periodo"}
          </button>
        </div>

        <div className="inline-flex rounded-md border border-zinc-700 overflow-hidden text-xs">
          <button
            type="button"
            onClick={() => setModo("MANUAL")}
            className={`px-3 py-1.5 font-medium transition ${
              modo === "MANUAL"
                ? "bg-emerald-600 text-zinc-950 font-semibold"
                : "bg-zinc-950 text-zinc-300 hover:bg-zinc-800"
            }`}
          >
            Captura Ágil
          </button>
          <button
            type="button"
            onClick={() => setModo("EXCEL")}
            className={`px-3 py-1.5 font-medium transition ${
              modo === "EXCEL"
                ? "bg-emerald-600 text-zinc-950 font-semibold"
                : "bg-zinc-950 text-zinc-300 hover:bg-zinc-800"
            }`}
          >
            Pegar desde Excel (Ctrl+V)
          </button>
        </div>
      </div>

      {showNuevoPeriodo && (
        <NuevoPeriodoForm
          onCreated={async (p) => {
            setShowNuevoPeriodo(false);
            await cargarCatalogos();
            setPeriodoId(p.id);
            setFecha(p.fecha_inicio);
            notifySuccess(`Periodo ${p.codigo} creado en BORRADOR.`);
          }}
        />
      )}

      {!periodoActual && !showNuevoPeriodo && (
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60">
          <EmptyState
            title="No hay periodos de nómina creados"
            description="Crea tu primer periodo (semanal, quincenal o mensual) para empezar a capturar incidencias."
            action={
              <button
                type="button"
                onClick={() => setShowNuevoPeriodo(true)}
                className={btnClass("primary")}
              >
                + Crear primer periodo
              </button>
            }
          />
        </div>
      )}

      {periodoActual && esCerrado && (
        <div className="rounded border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-200">
          El periodo <span className="font-mono">{periodoActual.codigo}</span> está CERRADO. Las
          incidencias están en modo solo lectura.
        </div>
      )}

      {periodoActual && !esCerrado && modo === "MANUAL" && (
        <form
          onSubmit={(e) => void handleCrearManual(e)}
          className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-3 items-end">
            <div className="sm:col-span-2">
              <label className="block text-xs text-zinc-400 mb-1">Empleado (buscar) *</label>
              <EmpleadoCombobox
                empleados={empleados}
                value={empleadoId}
                onChange={setEmpleadoId}
                inputRefExternal={empleadoInputRef}
              />
            </div>

            <div>
              <label className="block text-xs text-zinc-400 mb-1">Tipo *</label>
              <select
                value={tipo}
                onChange={(e) => setTipo(e.target.value as TipoIncidencia)}
                className={`${selectClass()} w-full`}
              >
                {TIPOS_INCIDENCIA.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs text-zinc-400 mb-1">Fecha *</label>
              <input
                type="date"
                required
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
                className={inputClass(
                  `font-mono ${fechaFueraDePeriodo ? "border-amber-500/70" : ""}`
                )}
              />
            </div>

            {tipo !== "BONO" && tipo !== "DESCUENTO" ? (
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Cantidad (días/hrs)</label>
                <input
                  type="text"
                  value={cantidadStr}
                  onChange={(e) => setCantidadStr(e.target.value)}
                  placeholder="1 o 1.5"
                  className={inputClass("font-mono")}
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs text-emerald-300 mb-1">Monto ($) *</label>
                <input
                  type="text"
                  required
                  value={montoStr}
                  onChange={(e) => setMontoStr(e.target.value)}
                  placeholder="500.00"
                  className={inputClass("font-mono border-emerald-600/60")}
                />
              </div>
            )}

            <div>
              <label className="block text-xs text-zinc-400 mb-1">
                {tipo === "BONO" || tipo === "DESCUENTO" ? "Descripción" : "Monto Fijo ($) opc."}
              </label>
              {tipo === "BONO" || tipo === "DESCUENTO" ? (
                <input
                  type="text"
                  value={descripcion}
                  onChange={(e) => setDescripcion(e.target.value)}
                  placeholder="Motivo..."
                  className={inputClass()}
                />
              ) : (
                <input
                  type="text"
                  value={montoStr}
                  onChange={(e) => setMontoStr(e.target.value)}
                  placeholder="0.00"
                  className={inputClass("font-mono")}
                />
              )}
            </div>
          </div>

          {fechaFueraDePeriodo && (
            <p className="text-[11px] text-amber-300">
              Advertencia: la fecha {fecha} está fuera del rango del periodo (
              {periodoActual.fecha_inicio} al {periodoActual.fecha_fin}).
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            {tipo !== "BONO" && tipo !== "DESCUENTO" && (
              <input
                type="text"
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                placeholder="Descripción o nota opcional..."
                className={`flex-1 min-w-[240px] ${inputClass()}`}
              />
            )}
            <button
              type="submit"
              disabled={saving || empleados.length === 0}
              className={`${btnClass("primary")} ml-auto`}
            >
              {saving ? "Guardando..." : "+ Registrar Incidencia"}
            </button>
          </div>
        </form>
      )}

      {periodoActual && !esCerrado && modo === "EXCEL" && (
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                Importar Tabla desde Excel (Ctrl+V)
              </h3>
              <p className="text-xs text-zinc-400">
                Columnas esperadas (tabuladas):{" "}
                <span className="font-mono text-zinc-200">
                  numero_empleado | tipo | fecha | cantidad | monto | descripcion
                </span>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handlePegarPortapapeles()}
                className={btnClass("secondary", "sm")}
              >
                Pegar desde portapapeles
              </button>
              {preview && (
                <>
                  <span className={badgeClass("emerald")}>{preview.total_validas} válida(s)</span>
                  {preview.total_errores > 0 && (
                    <span className={badgeClass("red")}>{preview.total_errores} con error</span>
                  )}
                </>
              )}
            </div>
          </div>

          <textarea
            rows={5}
            value={textoPegado}
            onChange={(e) => void evaluarPegado(e.target.value)}
            placeholder={
              "EMP-001\tFALTA\t2026-02-04\t1\t0\tFalta injustificada\nEMP-002\tHORA_EXTRA\t05/02/2026\t2.5\t0\tInventario"
            }
            className={`${inputClass("font-mono text-xs p-3")}`}
          />

          {preview && preview.filas.length > 0 && (
            <div className="overflow-x-auto rounded border border-zinc-800 max-h-60 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-zinc-950 text-zinc-400 uppercase border-b border-zinc-800">
                  <tr>
                    <th className="px-3 py-2">Línea</th>
                    <th className="px-3 py-2">Empleado</th>
                    <th className="px-3 py-2">Tipo</th>
                    <th className="px-3 py-2">Fecha</th>
                    <th className="px-3 py-2 text-right">Cant.</th>
                    <th className="px-3 py-2 text-right">Monto</th>
                    <th className="px-3 py-2">Validación</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {preview.filas.map((f) => (
                    <tr key={f.linea} className={f.valida ? "" : "bg-red-950/35"}>
                      <td className="px-3 py-1.5 font-mono text-zinc-400">{f.linea}</td>
                      <td className="px-3 py-1.5">
                        <span className="font-mono text-emerald-300">{f.numero_empleado}</span>{" "}
                        <span className="text-zinc-300">{f.nombre_empleado ?? ""}</span>
                      </td>
                      <td className="px-3 py-1.5 font-mono">{f.tipo}</td>
                      <td className="px-3 py-1.5 font-mono">{f.fecha}</td>
                      <td className="px-3 py-1.5 text-right font-mono">
                        {formatCentesimas(f.cantidad_centesimas)}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono">
                        {formatCentavos(f.monto_centavos)}
                      </td>
                      <td className="px-3 py-1.5">
                        {f.valida ? (
                          <span className="text-emerald-300 font-mono">OK</span>
                        ) : (
                          <span className="text-red-300">{f.error}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setTextoPegado("");
                setPreview(null);
              }}
              className={btnClass("secondary", "sm")}
            >
              Limpiar
            </button>
            <button
              type="button"
              disabled={
                saving || !preview || preview.total_validas === 0 || preview.total_errores > 0
              }
              onClick={() => void handleConfirmarPegado()}
              className={btnClass("primary")}
            >
              {saving
                ? "Importando..."
                : `Importar ${preview?.total_validas ?? 0} fila(s) válida(s)`}
            </button>
          </div>
        </div>
      )}

      {/* Tabla de incidencias */}
      {periodoActual && (
        <section className="rounded-lg border border-zinc-800 bg-zinc-900/60 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-zinc-400">
              Incidencias registradas en {periodoActual.codigo} ({incidencias.length})
            </span>
            {incidencias.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={badgeClass("red")}>
                  Faltas/PSG: {formatCentesimas(resumenChips.faltas)} d
                </span>
                <span className={badgeClass("amber")}>Retardos: {resumenChips.retardos}</span>
                <span className={badgeClass("sky")}>
                  H. Extra: {formatCentesimas(resumenChips.horasExtra)} h
                </span>
                <span className={badgeClass("emerald")}>
                  Bonos: {formatCentavos(resumenChips.bonosCentavos)}
                </span>
                <span className={badgeClass("neutral")}>
                  Desc.: {formatCentavos(resumenChips.descCentavos)}
                </span>
              </div>
            )}
          </div>

          {loading ? (
            <LoadingBlock text="Cargando incidencias del periodo..." />
          ) : incidencias.length === 0 ? (
            <EmptyState
              title="Sin incidencias capturadas en este periodo"
              description="Captura arriba de forma individual o pega una tabla directamente desde Excel."
            />
          ) : (
            <div className="overflow-x-auto max-h-[52vh] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-zinc-950 text-zinc-400 uppercase border-b border-zinc-800">
                  <tr>
                    <th className="px-3 py-2">Fecha</th>
                    <th className="px-3 py-2">Empleado</th>
                    <th className="px-3 py-2">Sucursal</th>
                    <th className="px-3 py-2">Tipo</th>
                    <th className="px-3 py-2 text-right">Cantidad</th>
                    <th className="px-3 py-2 text-right">Monto</th>
                    <th className="px-3 py-2">Descripción</th>
                    <th className="px-3 py-2">Origen</th>
                    <th className="px-3 py-2 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {incidencias.map((inc) => (
                    <tr key={inc.id} className="hover:bg-zinc-800/40">
                      <td className="px-3 py-2 font-mono text-zinc-300">{inc.fecha}</td>
                      <td className="px-3 py-2">
                        <span className="font-mono text-emerald-300">{inc.numero_empleado}</span>{" "}
                        <span className="text-zinc-100">{inc.nombre_completo}</span>
                      </td>
                      <td className="px-3 py-2 text-zinc-400">{inc.sucursal_nombre}</td>
                      <td className="px-3 py-2 font-mono text-zinc-200">{inc.tipo}</td>
                      <td className="px-3 py-2 text-right font-mono text-zinc-200">
                        {formatCentesimas(inc.cantidad_centesimas)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-zinc-100">
                        {inc.monto_centavos > 0 ? formatCentavos(inc.monto_centavos) : "—"}
                      </td>
                      <td className="px-3 py-2 text-zinc-300">{inc.descripcion || "—"}</td>
                      <td className="px-3 py-2 font-mono text-[10px] text-zinc-400">
                        {inc.origen}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {!esCerrado && (
                          <button
                            type="button"
                            onClick={() => setEliminarTarget(inc)}
                            className={btnClass("danger", "sm")}
                          >
                            Eliminar
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <ShortcutBar
        items={[
          { key: "Enter", label: "Registrar incidencia" },
          { key: "Ctrl+V", label: "Pegar tabla en pestaña Excel" },
        ]}
      />

      <ConfirmDialog
        open={eliminarTarget !== null}
        title="Eliminar incidencia"
        tone="danger"
        requireMotivo
        initialMotivo="Corrección de captura"
        confirmLabel="Eliminar incidencia"
        busy={saving}
        description={
          <p>
            Se eliminará <strong>{eliminarTarget?.tipo}</strong> de{" "}
            <span className="font-mono">{eliminarTarget?.numero_empleado}</span> (
            {eliminarTarget?.fecha}).
          </p>
        }
        onCancel={() => setEliminarTarget(null)}
        onConfirm={(motivo) => {
          if (eliminarTarget) return ejecutarEliminar(eliminarTarget, motivo);
        }}
      />
    </div>
  );
}

function NuevoPeriodoForm({ onCreated }: { onCreated: (p: Periodo) => Promise<void> }) {
  const [codigo, setCodigo] = useState("");
  const [nombre, setNombre] = useState("");
  const [tipoPeriodo, setTipoPeriodo] = useState<TipoPeriodo>("QUINCENAL");
  const [fechaInicio, setFechaInicio] = useState(hoyIso());
  const [fechaFin, setFechaFin] = useState(hoyIso());
  const [fechaPago, setFechaPago] = useState(hoyIso());
  const [diasPeriodo, setDiasPeriodo] = useState("15");
  const [saving, setSaving] = useState(false);
  const { notifyError } = useToast();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const p = await apiEtapa2.crearPeriodo({
        codigo,
        nombre,
        tipo_periodo: tipoPeriodo,
        fecha_inicio: fechaInicio,
        fecha_fin: fechaFin,
        fecha_pago: fechaPago,
        dias_periodo: Number.parseInt(diasPeriodo, 10) || 15,
      });
      await onCreated(p);
    } catch (err) {
      notifyError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="rounded-lg border border-emerald-500/30 bg-zinc-900/80 p-4 space-y-3"
    >
      <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
        Nuevo Periodo de Nómina (BORRADOR)
      </h3>
      <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
        <input
          type="text"
          required
          value={codigo}
          onChange={(e) => setCodigo(e.target.value)}
          placeholder="2026-Q23"
          className={inputClass("font-mono uppercase text-xs")}
        />
        <input
          type="text"
          required
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          placeholder="1ra Quincena Dic"
          className={`sm:col-span-2 ${inputClass()}`}
        />
        <select
          value={tipoPeriodo}
          onChange={(e) => {
            const tp = e.target.value as TipoPeriodo;
            setTipoPeriodo(tp);
            setDiasPeriodo(tp === "SEMANAL" ? "7" : tp === "MENSUAL" ? "30" : "15");
          }}
          className={selectClass("font-mono text-xs")}
        >
          <option value="SEMANAL">SEMANAL</option>
          <option value="QUINCENAL">QUINCENAL</option>
          <option value="MENSUAL">MENSUAL</option>
          <option value="ESPECIAL">ESPECIAL</option>
        </select>
        <input
          type="number"
          min={1}
          required
          value={diasPeriodo}
          onChange={(e) => setDiasPeriodo(e.target.value)}
          className={inputClass("font-mono text-xs")}
          title="Días del periodo"
        />
        <button type="submit" disabled={saving} className={btnClass("primary")}>
          {saving ? "Creando..." : "Crear Periodo"}
        </button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="flex items-center gap-2">
          <span className="text-zinc-400">Inicio:</span>
          <input
            type="date"
            required
            value={fechaInicio}
            onChange={(e) => setFechaInicio(e.target.value)}
            className={inputClass("font-mono text-xs")}
          />
        </div>
        <div className="flex items-center gap-2">
          <span className="text-zinc-400">Fin:</span>
          <input
            type="date"
            required
            value={fechaFin}
            onChange={(e) => setFechaFin(e.target.value)}
            className={inputClass("font-mono text-xs")}
          />
        </div>
        <div className="flex items-center gap-2">
          <span className="text-zinc-400">Pago:</span>
          <input
            type="date"
            required
            value={fechaPago}
            onChange={(e) => setFechaPago(e.target.value)}
            className={inputClass("font-mono text-xs")}
          />
        </div>
      </div>
    </form>
  );
}
