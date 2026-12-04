import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Banknote,
  CheckCircle2,
  CreditCard,
  Pause,
  PauseCircle,
  Play,
  Plus,
  Search,
  Wallet,
} from "lucide-react";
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
import { SlideDrawer } from "./ui/SlideDrawer";
import {
  btnClass,
  cardClass,
  EmptyState,
  inputClass,
  LoadingBlock,
  selectClass,
  ShortcutBar,
  StatusBadge,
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

  const resumenCartera = useMemo(() => {
    let totalOtorgado = 0;
    let totalPendiente = 0;
    let totalAbonado = 0;
    let activosCount = 0;
    let pausadosCount = 0;
    for (const p of filtrados) {
      totalOtorgado += p.monto_total_centavos;
      totalPendiente += p.saldo_pendiente_centavos;
      totalAbonado += p.total_abonado_centavos;
      if (p.estado === "ACTIVO") activosCount += 1;
      if (p.estado === "PAUSADO") pausadosCount += 1;
    }
    return { totalOtorgado, totalPendiente, totalAbonado, activosCount, pausadosCount };
  }, [filtrados]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (pausaTarget !== null) return;
      if (e.ctrlKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setShowNuevo((v) => !v);
        return;
      }
      if (showNuevo) return;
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
  }, [filtrados, selectedId, pausaTarget, showNuevo]);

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
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className={cardClass("p-3.5")}>
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
            <span>Saldo Pendiente Cartera</span>
            <Wallet className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="text-lg font-semibold text-amber-700 dark:text-amber-300 tabular-nums mt-1">
            {formatCentavos(resumenCartera.totalPendiente)}
          </div>
        </div>
        <div className={cardClass("p-3.5")}>
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
            <span>Capital Recuperado</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="text-lg font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums mt-1">
            {formatCentavos(resumenCartera.totalAbonado)}
          </div>
        </div>
        <div className={cardClass("p-3.5")}>
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
            <span>Total Otorgado (filtro)</span>
            <Banknote className="w-3.5 h-3.5 text-teal-600 dark:text-indigo-400" />
          </div>
          <div className="text-lg font-semibold text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums mt-1">
            {formatCentavos(resumenCartera.totalOtorgado)}
          </div>
        </div>
        <div className={cardClass("p-3.5")}>
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
            <span>Folios Activos / Pausados</span>
            <PauseCircle className="w-3.5 h-3.5 text-[#52635B] dark:text-zinc-400" />
          </div>
          <div className="text-lg font-semibold text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums mt-1">
            {resumenCartera.activosCount}{" "}
            <span className="text-xs font-normal text-[#52635B] dark:text-[#A1A1AA]">
              activos · {resumenCartera.pausadosCount} pausados
            </span>
          </div>
        </div>
      </div>

      <div className={`${cardClass("p-3.5")} flex flex-wrap items-center justify-between gap-3`}>
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#52635B] dark:text-[#A1A1AA] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchRef}
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por folio o empleado (/ o Ctrl+F)..."
              className={inputClass("sm:w-72 pl-8 text-xs")}
            />
          </div>
          <select
            value={filtroEstado}
            onChange={(e) => setFiltroEstado(e.target.value)}
            className={selectClass("text-xs")}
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
          onClick={() => setShowNuevo(true)}
          className={btnClass("primary")}
        >
          <Plus className="w-4 h-4" />
          Nuevo Préstamo / Vale (Ctrl+N)
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <section
          className={`${cardClass("overflow-hidden flex flex-col max-h-[68vh]")} lg:col-span-5`}
        >
          <div className="px-4 py-2.5 border-b border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5]/70 dark:bg-[#18181B]/60 flex justify-between text-xs text-[#52635B] dark:text-[#A1A1AA]">
            <span className="tabular-nums">
              {loading ? "Cargando..." : `${filtrados.length} préstamo(s) / vale(s)`}
            </span>
            <span className="font-mono text-[11px]">↑ ↓ navegar</span>
          </div>
          <div className="divide-y divide-emerald-950/[0.06] dark:divide-white/5 overflow-y-auto flex-1">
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
                    <Plus className="w-3.5 h-3.5" />
                    Nuevo Préstamo / Vale
                  </button>
                }
              />
            ) : (
              filtrados.map((p) => {
                const selected = p.id === selectedId;
                const rowPct = Math.min(
                  100,
                  Math.round(
                    (p.total_abonado_centavos * 100) / Math.max(1, p.monto_total_centavos)
                  )
                );
                return (
                  <button
                    key={p.id}
                    ref={(el) => {
                      itemRefs.current[p.id] = el;
                    }}
                    type="button"
                    onClick={() => setSelectedId(p.id)}
                    className={`w-full text-left px-4 py-3 transition space-y-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500 dark:focus-visible:ring-indigo-500 ${
                      selected
                        ? "bg-emerald-500/10 border-l-2 border-l-emerald-600 dark:bg-indigo-500/12 dark:border-l-indigo-500"
                        : "hover:bg-emerald-50/40 dark:hover:bg-[#18181B]/70"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs text-emerald-700 dark:text-indigo-400 tabular-nums">
                            {p.folio}
                          </span>
                          <StatusBadge tone="neutral">{p.tipo}</StatusBadge>
                        </div>
                        <div className="text-sm font-medium text-[#0F1F18] dark:text-[#FAFAFA] mt-1 truncate">
                          <span className="text-[#52635B] dark:text-[#A1A1AA] font-mono text-xs mr-1.5 tabular-nums">
                            {p.numero_empleado}
                          </span>
                          {p.nombre_completo}
                        </div>
                      </div>
                      <div className="text-right shrink-0 space-y-1">
                        <div className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums">
                          {formatCentavos(p.saldo_pendiente_centavos)}
                        </div>
                        <EstadoPrestamoBadge estado={p.estado} />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                        <span>
                          Pagado {formatCentavos(p.total_abonado_centavos)} de{" "}
                          {formatCentavos(p.monto_total_centavos)}
                        </span>
                        <span className="text-[#0F1F18] dark:text-[#FAFAFA] font-medium">
                          {rowPct}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-emerald-950/[0.06] dark:bg-[#18181B] overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            p.estado === "LIQUIDADO"
                              ? "bg-emerald-500"
                              : p.estado === "PAUSADO"
                              ? "bg-amber-500"
                              : "bg-teal-600 dark:bg-indigo-500"
                          }`}
                          style={{ width: `${rowPct}%` }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        <section className={`${cardClass("overflow-hidden")} lg:col-span-7`}>
          {!estadoCuenta ? (
            <EmptyState
              title="Ningún préstamo seleccionado"
              description="Selecciona un folio de la lista izquierda para consultar su estado de cuenta."
            />
          ) : (
            <div className="p-5 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-emerald-950/10 dark:border-white/10 pb-4">
                <div>
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono text-sm text-emerald-700 dark:text-indigo-400 tabular-nums">
                      {estadoCuenta.prestamo.folio}
                    </span>
                    <StatusBadge tone="neutral">{estadoCuenta.prestamo.tipo}</StatusBadge>
                    <EstadoPrestamoBadge estado={estadoCuenta.prestamo.estado} />
                  </div>
                  <h2 className="text-base font-semibold text-[#0F1F18] dark:text-[#FAFAFA] mt-1.5">
                    <span className="font-mono text-sm text-[#52635B] dark:text-[#A1A1AA] mr-2 tabular-nums">
                      {estadoCuenta.prestamo.numero_empleado}
                    </span>
                    {estadoCuenta.prestamo.nombre_completo}
                  </h2>
                  <p className="text-xs text-[#52635B] dark:text-[#A1A1AA] mt-0.5 tabular-nums">
                    {estadoCuenta.prestamo.sucursal_nombre} · Otorgado:{" "}
                    <span className="font-mono text-[#0F1F18] dark:text-[#FAFAFA]">
                      {estadoCuenta.prestamo.fecha_otorgamiento}
                    </span>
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
                    {estadoCuenta.prestamo.estado === "ACTIVO" ? (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        Pausar Abono Automático
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        Reanudar Abono Automático
                      </>
                    )}
                  </button>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                  <span>
                    Progreso de amortización:{" "}
                    <strong className="text-[#0F1F18] dark:text-[#FAFAFA]">{progresoPct}%</strong>
                  </span>
                  <span>
                    {periodosRestantes > 0
                      ? `≈ ${periodosRestantes} periodo(s) restante(s)`
                      : "Liquidado"}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-emerald-950/[0.06] border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 ${
                      progresoPct >= 100
                        ? "bg-emerald-500"
                        : "bg-gradient-to-r from-emerald-600 to-teal-500 dark:bg-none dark:bg-indigo-500"
                    }`}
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
                    className="rounded-lg border border-emerald-950/10 bg-[#F2FAF5]/70 dark:border-white/10 dark:bg-[#18181B]/70 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-[#0F1F18] dark:text-[#FAFAFA] flex items-center gap-1.5">
                        <CreditCard className="w-3.5 h-3.5 text-emerald-600 dark:text-indigo-400" />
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
                        <span className="tabular-nums">
                          Llenar saldo total (
                          {formatCentavos(estadoCuenta.prestamo.saldo_pendiente_centavos)})
                        </span>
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
                            `w-full font-mono tabular-nums ${
                              abonoExcedeSaldo ? "border-red-500" : ""
                            }`
                          )}
                        />
                        {abonoExcedeSaldo && (
                          <p className="text-[11px] text-red-600 dark:text-red-300 mt-1">
                            Excede el saldo pendiente
                          </p>
                        )}
                      </div>
                      <input
                        type="date"
                        required
                        value={abonoFecha}
                        onChange={(e) => setAbonoFecha(e.target.value)}
                        className={inputClass("w-full font-mono text-xs tabular-nums")}
                      />
                      <input
                        type="text"
                        value={abonoNotas}
                        onChange={(e) => setAbonoNotas(e.target.value)}
                        placeholder="Notas / referencia..."
                        className={`sm:col-span-2 ${inputClass("w-full")}`}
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

              <div className="overflow-x-auto rounded-lg border border-emerald-950/10 dark:border-white/10 max-h-60 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-emerald-50/90 dark:bg-[#09090B] text-[#52635B] dark:text-[#A1A1AA] uppercase border-b border-emerald-950/10 dark:border-white/10 text-[11px] tracking-wider backdrop-blur">
                    <tr>
                      <th className="px-3.5 py-2.5">Fecha</th>
                      <th className="px-3.5 py-2.5">Origen</th>
                      <th className="px-3.5 py-2.5 text-right">Saldo Ant.</th>
                      <th className="px-3.5 py-2.5 text-right">Abono</th>
                      <th className="px-3.5 py-2.5 text-right">Saldo Nuevo</th>
                      <th className="px-3.5 py-2.5">Notas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-950/[0.06] dark:divide-white/5">
                    {estadoCuenta.abonos.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-3.5 py-6 text-center text-[#52635B] dark:text-[#A1A1AA]"
                        >
                          Aún no se registran abonos para este folio.
                        </td>
                      </tr>
                    ) : (
                      estadoCuenta.abonos.map((a) => (
                        <tr
                          key={a.id}
                          className="hover:bg-emerald-50/40 dark:hover:bg-[#18181B]/50"
                        >
                          <td className="px-3.5 py-2.5 font-mono text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums">
                            {a.fecha_abono}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <StatusBadge
                              tone={
                                a.origen === "NOMINA"
                                  ? "indigo"
                                  : a.origen === "LIQUIDACION_BAJA"
                                  ? "amber"
                                  : "emerald"
                              }
                            >
                              {a.origen}
                            </StatusBadge>
                          </td>
                          <td className="px-3.5 py-2.5 text-right text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                            {formatCentavos(a.saldo_anterior_centavos)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right text-emerald-700 dark:text-emerald-300 font-medium tabular-nums">
                            -{formatCentavos(a.monto_centavos)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right text-[#0F1F18] dark:text-[#FAFAFA] font-medium tabular-nums">
                            {formatCentavos(a.saldo_nuevo_centavos)}
                          </td>
                          <td className="px-3.5 py-2.5 text-[#52635B] dark:text-[#A1A1AA]">
                            {a.notas || "—"}
                          </td>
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

      <SlideDrawer
        open={showNuevo}
        title="Otorgar Nuevo Préstamo / Vale"
        subtitle="El abono periódico se descontará automáticamente en pre-nómina mientras esté ACTIVO."
        onClose={() => setShowNuevo(false)}
      >
        <NuevoPrestamoForm
          empleados={empleados}
          onCancel={() => setShowNuevo(false)}
          onCreated={async (p) => {
            setShowNuevo(false);
            await cargarPrestamos();
            setSelectedId(p.id);
            notifySuccess(
              `Folio ${p.folio} otorgado por ${formatCentavos(p.monto_total_centavos)}.`
            );
          }}
        />
      </SlideDrawer>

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
  return <StatusBadge tone={tone[estado]}>{estado}</StatusBadge>;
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
      ? "text-emerald-700 dark:text-emerald-300"
      : accent === "amber"
      ? "text-amber-700 dark:text-amber-300"
      : "text-[#0F1F18] dark:text-[#FAFAFA]";
  return (
    <div className="rounded-lg border border-emerald-950/10 bg-[#F2FAF5]/80 dark:border-white/10 dark:bg-[#18181B] p-3">
      <div className="text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
        {label}
      </div>
      <div className={`text-sm font-semibold mt-1 tabular-nums ${color}`}>{value}</div>
    </div>
  );
}

function NuevoPrestamoForm({
  empleados,
  onCancel,
  onCreated,
}: {
  empleados: EmpleadoResumen[];
  onCancel: () => void;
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
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA]">Empleado</label>
        <EmpleadoCombobox empleados={empleados} value={empleadoId} onChange={setEmpleadoId} />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA]">Tipo</label>
          <select
            value={tipo}
            onChange={(e) => setTipo(e.target.value as TipoPrestamo)}
            className={selectClass("w-full")}
          >
            <option value="PRESTAMO">PRESTAMO</option>
            <option value="VALE">VALE</option>
            <option value="ANTICIPO">ANTICIPO</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
            Fecha otorgamiento
          </label>
          <input
            type="date"
            required
            value={fecha}
            onChange={(e) => setFecha(e.target.value)}
            className={inputClass("w-full font-mono text-xs tabular-nums")}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
            Monto Total ($ MXN)
          </label>
          <input
            type="text"
            required
            value={montoPesos}
            onChange={(e) => setMontoPesos(e.target.value)}
            placeholder="0.00"
            className={inputClass("w-full font-mono tabular-nums")}
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
            Abono / Periodo ($ MXN)
          </label>
          <input
            type="text"
            required
            value={abonoPesos}
            onChange={(e) => setAbonoPesos(e.target.value)}
            placeholder="0.00"
            className={inputClass(
              `w-full font-mono tabular-nums ${abonoMayorQueTotal ? "border-red-500" : ""}`
            )}
          />
          {abonoMayorQueTotal && (
            <p className="text-[11px] text-red-600 dark:text-red-300">
              No debe exceder el total
            </p>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
          Folio opcional (automático si queda vacío)
        </label>
        <input
          type="text"
          value={folio}
          onChange={(e) => setFolio(e.target.value)}
          placeholder="Ej. PR-2026-01"
          className={inputClass("w-full font-mono uppercase text-xs")}
        />
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
          Motivo / notas
        </label>
        <textarea
          rows={3}
          value={notas}
          onChange={(e) => setNotas(e.target.value)}
          placeholder="Observaciones o motivo del préstamo..."
          className={inputClass("w-full resize-none")}
        />
      </div>

      <div className="flex items-center justify-end gap-2 pt-3 border-t border-emerald-950/10 dark:border-white/10">
        <button type="button" onClick={onCancel} className={btnClass("secondary")}>
          Cancelar
        </button>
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
