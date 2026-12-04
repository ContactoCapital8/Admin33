import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api/nucleo";
import { apiEtapa2 } from "../api/etapa2";
import type {
  EstadoCuentaPrestamo,
  EstadoPrestamo,
  PrestamoResumen,
  TipoPrestamo,
} from "../types/etapa2";
import {
  centavosAInputStr,
  formatCentavos,
  hoyIso,
  parsePesosACentavos,
  type EmpleadoResumen,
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

export function PrestamosView() {
  const [prestamos, setPrestamos] = useState<PrestamoResumen[]>([]);
  const [empleados, setEmpleados] = useState<EmpleadoResumen[]>([]);
  const [filtroEstado, setFiltroEstado] = useState<string>("TODOS");
  const [busqueda, setBusqueda] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [estadoCuenta, setEstadoCuenta] = useState<EstadoCuentaPrestamo | null>(null);
  const [showNuevo, setShowNuevo] = useState(false);
  const [loading, setLoading] = useState(false);

  // Abono directo
  const [abonoMontoPesos, setAbonoMontoPesos] = useState("");
  const [abonoFecha, setAbonoFecha] = useState(hoyIso());
  const [abonoNotas, setAbonoNotas] = useState("");
  const [saving, setSaving] = useState(false);

  const [pausaTarget, setPausaTarget] = useState<PrestamoResumen | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const { notifyError, notifySuccess } = useToast();

  const cargarPrestamos = useCallback(async () => {
    setLoading(true);
    try {
      const est = filtroEstado === "TODOS" ? null : filtroEstado;
      const [list, emps] = await Promise.all([
        apiEtapa2.listarPrestamos(null, est),
        api.listarEmpleados(null, true),
      ]);
      setPrestamos(list);
      setEmpleados(emps);
      setSelectedId((prev) => {
        if (prev !== null && list.some((p) => p.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      notifyError(err);
    } finally {
      setLoading(false);
    }
  }, [filtroEstado, notifyError]);

  const cargarEstadoCuenta = useCallback(
    async (id: number | null) => {
      if (id === null) {
        setEstadoCuenta(null);
        return;
      }
      try {
        const edo = await apiEtapa2.obtenerEstadoCuentaPrestamo(id);
        setEstadoCuenta(edo);
      } catch (err) {
        notifyError(err);
      }
    },
    [notifyError]
  );

  useEffect(() => {
    void cargarPrestamos();
  }, [cargarPrestamos]);

  useEffect(() => {
    void cargarEstadoCuenta(selectedId);
  }, [selectedId, cargarEstadoCuenta]);

  useEffect(() => {
    if (selectedId !== null) {
      itemRefs.current[selectedId]?.scrollIntoView({ block: "nearest" });
    }
  }, [selectedId]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return prestamos;
    return prestamos.filter(
      (p) =>
        p.folio.toLowerCase().includes(q) ||
        p.nombre_completo.toLowerCase().includes(q) ||
        p.numero_empleado.toLowerCase().includes(q)
    );
  }, [prestamos, busqueda]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (pausaTarget !== null) return;
      if (e.ctrlKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setShowNuevo((v) => !v);
        return;
      }
      const target = e.target;
      const editable =
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA");
      if ((e.ctrlKey && e.key.toLowerCase() === "f") || (e.key === "/" && !editable)) {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (editable || filtrados.length === 0) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const idx = filtrados.findIndex((p) => p.id === selectedId);
        const nextIdx =
          e.key === "ArrowDown"
            ? Math.min(filtrados.length - 1, idx + 1)
            : Math.max(0, idx <= 0 ? 0 : idx - 1);
        setSelectedId(filtrados[nextIdx].id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [filtrados, selectedId, pausaTarget]);

  const ejecutarPausaReanudacion = async (p: PrestamoResumen, motivo: string) => {
    const esPausado = p.estado === "PAUSADO";
    setSaving(true);
    try {
      if (esPausado) {
        await apiEtapa2.reanudarPrestamo(p.id, motivo);
        notifySuccess(`Préstamo ${p.folio} reanudado (activo en nómina).`);
      } else {
        await apiEtapa2.pausarPrestamo(p.id, motivo);
        notifySuccess(`Préstamo ${p.folio} pausado.`);
      }
      setPausaTarget(null);
      await cargarPrestamos();
      await cargarEstadoCuenta(p.id);
    } catch (err) {
      notifyError(err);
    } finally {
      setSaving(false);
    }
  };

  const abonoCentavosPreview = parsePesosACentavos(abonoMontoPesos);
  const abonoExcedeSaldo =
    estadoCuenta !== null &&
    abonoCentavosPreview !== null &&
    abonoCentavosPreview > estadoCuenta.prestamo.saldo_pendiente_centavos;

  const handleRegistrarAbono = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!estadoCuenta) return;
    if (abonoCentavosPreview === null || abonoCentavosPreview <= 0) {
      notifyError("Captura un monto de abono válido mayor a 0.");
      return;
    }

    const p = estadoCuenta.prestamo;
    const origen = p.estado === "CONGELADO_BAJA" ? "LIQUIDACION_BAJA" : "PAGO_DIRECTO";

    setSaving(true);
    try {
      const nuevoEdo = await apiEtapa2.registrarAbonoDirecto({
        prestamo_id: p.id,
        monto_centavos: abonoCentavosPreview,
        origen,
        fecha_abono: abonoFecha,
        notas: abonoNotas,
      });
      setAbonoMontoPesos("");
      setAbonoNotas("");
      setEstadoCuenta(nuevoEdo);
      notifySuccess(
        `Abono registrado. Saldo actual: ${formatCentavos(nuevoEdo.prestamo.saldo_pendiente_centavos)}.`
      );
      await cargarPrestamos();
    } catch (err) {
      notifyError(err);
    } finally {
      setSaving(false);
    }
  };

  const progresoPct = estadoCuenta
    ? Math.min(
        100,
        Math.round(
          (estadoCuenta.prestamo.total_abonado_centavos * 100) /
            Math.max(1, estadoCuenta.prestamo.monto_total_centavos)
        )
      )
    : 0;

  const periodosRestantes =
    estadoCuenta &&
    estadoCuenta.prestamo.saldo_pendiente_centavos > 0 &&
    estadoCuenta.prestamo.abono_periodico_centavos > 0
      ? Math.ceil(
          estadoCuenta.prestamo.saldo_pendiente_centavos /
            estadoCuenta.prestamo.abono_periodico_centavos
        )
      : 0;

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <input
            ref={searchRef}
            type="text"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por folio o empleado (/ o Ctrl+F)..."
            className={inputClass("sm:w-72")}
          />
          <select
            value={filtroEstado}
            onChange={(e) => setFiltroEstado(e.target.value)}
            className={selectClass("font-mono text-xs")}
          >
            <option value="TODOS">Todos los estados</option>
            <option value="ACTIVO">ACTIVO</option>
            <option value="PAUSADO">PAUSADO</option>
            <option value="CONGELADO_BAJA">CONGELADO_BAJA</option>
            <option value="LIQUIDADO">LIQUIDADO</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => setShowNuevo((v) => !v)}
          className={btnClass(showNuevo ? "secondary" : "primary")}
        >
          {showNuevo ? "Cerrar Formulario" : "+ Nuevo Préstamo / Vale (Ctrl+N)"}
        </button>
      </div>

      {showNuevo && (
        <NuevoPrestamoForm
          empleados={empleados}
          onCreated={async (p) => {
            setShowNuevo(false);
            await cargarPrestamos();
            setSelectedId(p.id);
            notifySuccess(
              `Folio ${p.folio} otorgado por ${formatCentavos(p.monto_total_centavos)}.`
            );
          }}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-5 rounded-lg border border-zinc-800 bg-zinc-900/60 overflow-hidden flex flex-col max-h-[66vh]">
          <div className="px-4 py-2.5 border-b border-zinc-800 flex justify-between text-xs text-zinc-400">
            <span>{loading ? "Cargando..." : `${filtrados.length} préstamo(s) / vale(s)`}</span>
            <span className="font-mono">↑ ↓ navegar</span>
          </div>
          <div className="divide-y divide-zinc-800/70 overflow-y-auto flex-1">
            {loading && prestamos.length === 0 ? (
              <LoadingBlock text="Cargando cartera de préstamos..." />
            ) : filtrados.length === 0 ? (
              <EmptyState
                title="Sin préstamos con este filtro"
                description="Otorga un nuevo préstamo/vale o cambia el filtro de estado."
                action={
                  <button
                    type="button"
                    onClick={() => setShowNuevo(true)}
                    className={btnClass("primary", "sm")}
                  >
                    + Nuevo Préstamo / Vale
                  </button>
                }
              />
            ) : (
              filtrados.map((p) => {
                const selected = p.id === selectedId;
                return (
                  <button
                    key={p.id}
                    ref={(el) => {
                      itemRefs.current[p.id] = el;
                    }}
                    type="button"
                    onClick={() => setSelectedId(p.id)}
                    className={`w-full text-left px-4 py-3 transition flex items-start justify-between gap-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400 ${
                      selected
                        ? "bg-emerald-500/12 border-l-2 border-l-emerald-400"
                        : "hover:bg-zinc-800/50"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs text-emerald-300">{p.folio}</span>
                        <span className={badgeClass("neutral")}>{p.tipo}</span>
                      </div>
                      <div className="text-sm font-medium text-zinc-100 mt-0.5 truncate">
                        {p.numero_empleado} — {p.nombre_completo}
                      </div>
                      <div className="text-xs text-zinc-400">
                        Abono periódico: {formatCentavos(p.abono_periodico_centavos)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-sm font-semibold text-zinc-100">
                        {formatCentavos(p.saldo_pendiente_centavos)}
                      </div>
                      <EstadoPrestamoBadge estado={p.estado} />
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        <section className="lg:col-span-7 rounded-lg border border-zinc-800 bg-zinc-900/60 overflow-hidden">
          {!estadoCuenta ? (
            <EmptyState
              title="Ningún préstamo seleccionado"
              description="Selecciona un folio de la lista izquierda para consultar su estado de cuenta."
            />
          ) : (
            <div className="p-5 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-800 pb-4">
                <div>
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono text-sm text-emerald-300">
                      {estadoCuenta.prestamo.folio}
                    </span>
                    <EstadoPrestamoBadge estado={estadoCuenta.prestamo.estado} />
                  </div>
                  <h2 className="text-base font-semibold text-zinc-100 mt-1">
                    {estadoCuenta.prestamo.numero_empleado} —{" "}
                    {estadoCuenta.prestamo.nombre_completo}
                  </h2>
                  <p className="text-xs text-zinc-400">
                    {estadoCuenta.prestamo.sucursal_nombre} · Otorgado:{" "}
                    <span className="font-mono">{estadoCuenta.prestamo.fecha_otorgamiento}</span>
                    {estadoCuenta.prestamo.motivo_estado &&
                      ` · ${estadoCuenta.prestamo.motivo_estado}`}
                  </p>
                </div>

                {(estadoCuenta.prestamo.estado === "ACTIVO" ||
                  estadoCuenta.prestamo.estado === "PAUSADO") && (
                  <button
                    type="button"
                    onClick={() => setPausaTarget(estadoCuenta.prestamo)}
                    className={btnClass(
                      estadoCuenta.prestamo.estado === "ACTIVO" ? "warning" : "primary",
                      "sm"
                    )}
                  >
                    {estadoCuenta.prestamo.estado === "ACTIVO"
                      ? "Pausar Abono Automático"
                      : "Reanudar Abono Automático"}
                  </button>
                )}
              </div>

              {/* Barra de amortización */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px] font-mono text-zinc-400">
                  <span>Progreso de amortización: {progresoPct}%</span>
                  <span>
                    {periodosRestantes > 0
                      ? `≈ ${periodosRestantes} periodo(s) restante(s)`
                      : "Liquidado"}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-zinc-950 border border-zinc-800 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all"
                    style={{ width: `${progresoPct}%` }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <MetricBox
                  label="Monto Otorgado"
                  value={formatCentavos(estadoCuenta.prestamo.monto_total_centavos)}
                />
                <MetricBox
                  label="Abono Periódico"
                  value={formatCentavos(estadoCuenta.prestamo.abono_periodico_centavos)}
                />
                <MetricBox
                  label="Total Abonado"
                  value={formatCentavos(estadoCuenta.prestamo.total_abonado_centavos)}
                  accent="emerald"
                />
                <MetricBox
                  label="Saldo Pendiente"
                  value={formatCentavos(estadoCuenta.prestamo.saldo_pendiente_centavos)}
                  accent="amber"
                />
              </div>

              {estadoCuenta.prestamo.saldo_pendiente_centavos > 0 &&
                estadoCuenta.prestamo.estado !== "CANCELADO" && (
                  <form
                    onSubmit={(e) => void handleRegistrarAbono(e)}
                    className="rounded border border-zinc-800 bg-zinc-950/50 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                        {estadoCuenta.prestamo.estado === "CONGELADO_BAJA"
                          ? "Registrar Liquidación por Baja"
                          : "Registrar Abono Directo en Caja"}
                      </h4>
                      <button
                        type="button"
                        onClick={() =>
                          setAbonoMontoPesos(
                            centavosAInputStr(estadoCuenta.prestamo.saldo_pendiente_centavos)
                          )
                        }
                        className={btnClass("secondary", "sm")}
                      >
                        Llenar saldo total (
                        {formatCentavos(estadoCuenta.prestamo.saldo_pendiente_centavos)})
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div>
                        <input
                          type="text"
                          required
                          value={abonoMontoPesos}
                          onChange={(e) => setAbonoMontoPesos(e.target.value)}
                          placeholder="Monto $"
                          className={inputClass(
                            `font-mono ${abonoExcedeSaldo ? "border-red-500" : ""}`
                          )}
                        />
                        {abonoExcedeSaldo && (
                          <p className="text-[11px] text-red-300 mt-1">
                            Excede el saldo pendiente
                          </p>
                        )}
                      </div>
                      <input
                        type="date"
                        required
                        value={abonoFecha}
                        onChange={(e) => setAbonoFecha(e.target.value)}
                        className={inputClass("font-mono text-xs")}
                      />
                      <input
                        type="text"
                        value={abonoNotas}
                        onChange={(e) => setAbonoNotas(e.target.value)}
                        placeholder="Notas / referencia..."
                        className={`sm:col-span-2 ${inputClass()}`}
                      />
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={saving || abonoExcedeSaldo}
                        className={btnClass("primary")}
                      >
                        {saving ? "Aplicando..." : "Aplicar Abono"}
                      </button>
                    </div>
                  </form>
                )}

              <div className="overflow-x-auto rounded border border-zinc-800 max-h-60 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-zinc-950 text-zinc-400 uppercase border-b border-zinc-800">
                    <tr>
                      <th className="px-3 py-2">Fecha</th>
                      <th className="px-3 py-2">Origen</th>
                      <th className="px-3 py-2 text-right">Saldo Ant.</th>
                      <th className="px-3 py-2 text-right">Abono</th>
                      <th className="px-3 py-2 text-right">Saldo Nuevo</th>
                      <th className="px-3 py-2">Notas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {estadoCuenta.abonos.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-3 py-6 text-center text-zinc-500">
                          Aún no se registran abonos para este folio.
                        </td>
                      </tr>
                    ) : (
                      estadoCuenta.abonos.map((a) => (
                        <tr key={a.id}>
                          <td className="px-3 py-2 font-mono text-zinc-300">{a.fecha_abono}</td>
                          <td className="px-3 py-2 font-mono text-zinc-300">{a.origen}</td>
                          <td className="px-3 py-2 text-right font-mono text-zinc-400">
                            {formatCentavos(a.saldo_anterior_centavos)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-emerald-300">
                            -{formatCentavos(a.monto_centavos)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-zinc-100">
                            {formatCentavos(a.saldo_nuevo_centavos)}
                          </td>
                          <td className="px-3 py-2 text-zinc-400">{a.notas || "—"}</td>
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

      <ShortcutBar
        items={[
          { key: "/", label: "Buscar folio o empleado" },
          { key: "↑ ↓", label: "Cambiar préstamo" },
          { key: "Ctrl+N", label: "Nuevo préstamo / vale" },
        ]}
      />

      <ConfirmDialog
        open={pausaTarget !== null}
        title={
          pausaTarget?.estado === "PAUSADO"
            ? `Reanudar abono de ${pausaTarget.folio}`
            : `Pausar abono de ${pausaTarget?.folio ?? ""}`
        }
        tone={pausaTarget?.estado === "PAUSADO" ? "primary" : "warning"}
        requireMotivo
        initialMotivo={
          pausaTarget?.estado === "PAUSADO"
            ? "Reanudación autorizada"
            : "Pausa temporal solicitada"
        }
        confirmLabel={pausaTarget?.estado === "PAUSADO" ? "Reanudar" : "Pausar abono"}
        busy={saving}
        description={
          pausaTarget?.estado === "PAUSADO"
            ? "El préstamo volverá a descontarse automáticamente en el cálculo de pre-nómina."
            : "Mientras esté pausado no se aplicarán descuentos automáticos en nómina."
        }
        onCancel={() => setPausaTarget(null)}
        onConfirm={(motivo) => {
          if (pausaTarget) return ejecutarPausaReanudacion(pausaTarget, motivo);
        }}
      />
    </div>
  );
}

function EstadoPrestamoBadge({ estado }: { estado: EstadoPrestamo }) {
  const tone: Record<EstadoPrestamo, "emerald" | "amber" | "red" | "neutral"> = {
    ACTIVO: "emerald",
    PAUSADO: "amber",
    CONGELADO_BAJA: "red",
    LIQUIDADO: "neutral",
    CANCELADO: "neutral",
  };
  return <span className={badgeClass(tone[estado])}>{estado}</span>;
}

function MetricBox({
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
    <div className="rounded border border-zinc-800 bg-zinc-950/60 p-3">
      <div className="text-[11px] text-zinc-400">{label}</div>
      <div className={`text-sm font-mono font-semibold mt-0.5 ${color}`}>{value}</div>
    </div>
  );
}

function NuevoPrestamoForm({
  empleados,
  onCreated,
}: {
  empleados: EmpleadoResumen[];
  onCreated: (p: PrestamoResumen) => Promise<void>;
}) {
  const [empleadoId, setEmpleadoId] = useState<number>(empleados[0]?.id ?? 0);
  const [tipo, setTipo] = useState<TipoPrestamo>("PRESTAMO");
  const [folio, setFolio] = useState("");
  const [montoPesos, setMontoPesos] = useState("");
  const [abonoPesos, setAbonoPesos] = useState("");
  const [fecha, setFecha] = useState(hoyIso());
  const [notas, setNotas] = useState("");
  const [saving, setSaving] = useState(false);
  const { notifyError } = useToast();

  const totalPrev = parsePesosACentavos(montoPesos);
  const abonoPrev = parsePesosACentavos(abonoPesos);
  const abonoMayorQueTotal =
    totalPrev !== null && abonoPrev !== null && totalPrev > 0 && abonoPrev > totalPrev;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (totalPrev === null || totalPrev <= 0) {
      notifyError("Captura un monto total válido mayor a 0.");
      return;
    }
    if (abonoPrev === null || abonoPrev <= 0) {
      notifyError("Captura un abono periódico válido mayor a 0.");
      return;
    }

    setSaving(true);
    try {
      const p = await apiEtapa2.crearPrestamo({
        empleado_id: empleadoId,
        folio: folio.trim() || null,
        tipo,
        monto_total_centavos: totalPrev,
        abono_periodico_centavos: abonoPrev,
        fecha_otorgamiento: fecha,
        notas,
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
        Otorgar Nuevo Préstamo / Vale / Anticipo
      </h3>
      <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
        <div className="sm:col-span-2">
          <EmpleadoCombobox empleados={empleados} value={empleadoId} onChange={setEmpleadoId} />
        </div>
        <select
          value={tipo}
          onChange={(e) => setTipo(e.target.value as TipoPrestamo)}
          className={selectClass("font-mono text-xs")}
        >
          <option value="PRESTAMO">PRESTAMO</option>
          <option value="VALE">VALE</option>
          <option value="ANTICIPO">ANTICIPO</option>
        </select>
        <input
          type="text"
          required
          value={montoPesos}
          onChange={(e) => setMontoPesos(e.target.value)}
          placeholder="Monto Total $"
          className={inputClass("font-mono")}
        />
        <div>
          <input
            type="text"
            required
            value={abonoPesos}
            onChange={(e) => setAbonoPesos(e.target.value)}
            placeholder="Abono/Periodo $"
            className={inputClass(`font-mono ${abonoMayorQueTotal ? "border-red-500" : ""}`)}
          />
          {abonoMayorQueTotal && (
            <p className="text-[10px] text-red-300 mt-0.5">No debe exceder el total</p>
          )}
        </div>
        <input
          type="date"
          required
          value={fecha}
          onChange={(e) => setFecha(e.target.value)}
          className={inputClass("font-mono text-xs")}
        />
      </div>
      <div className="flex flex-wrap gap-3 items-center justify-between">
        <div className="flex flex-1 gap-3 min-w-[260px]">
          <input
            type="text"
            value={folio}
            onChange={(e) => setFolio(e.target.value)}
            placeholder="Folio opcional (automático si vacío)"
            className={`w-56 ${inputClass("font-mono uppercase text-xs")}`}
          />
          <input
            type="text"
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
            placeholder="Motivo / notas..."
            className={`flex-1 ${inputClass()}`}
          />
        </div>
        <button
          type="submit"
          disabled={saving || empleados.length === 0 || abonoMayorQueTotal}
          className={btnClass("primary")}
        >
          {saving ? "Guardando..." : "Registrar Préstamo"}
        </button>
      </div>
    </form>
  );
}
