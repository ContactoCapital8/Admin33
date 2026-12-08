import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Building2,
  Clock,
  CreditCard,
  History,
  Repeat,
  RotateCcw,
  Search,
  UserCheck,
  UserPlus,
  UserX,
} from "lucide-react";
import { api } from "../api/nucleo";
import { apiEtapa7 } from "../api/etapa7";
import { apiEtapa9 } from "../api/etapa9";
import type { CandidatoPrefill } from "../types/etapa9";
import {
  centavosAInputStr,
  formatCentavos,
  hoyIso,
  parsePesosACentavos,
  type BajaResultado,
  type EmpleadoDetalle,
  type EmpleadoResumen,
  type EsquemaPago,
  type ModalidadSueldo,
  type NaturalezaConcepto,
  type PatronEmpleado,
  type Sucursal,
} from "../types/nucleo";
import { ExpedienteTimelinePanel } from "./ExpedienteTimelinePanel";
import { NuevoEmpleadoModal } from "./NuevoEmpleadoModal";
import { ConfirmDialog } from "./ui/ConfirmDialog";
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

interface Props {
  sucursales: Sucursal[];
  onRefreshSucursales: () => Promise<void>;
  onIrSucursales: () => void;
  focusEmpleadoId?: number | null;
  focusTab?: TabFicha | null;
  soloLectura?: boolean;
  prefillCandidato?: CandidatoPrefill | null;
  onClearPrefillCandidato?: () => void;
}

export type TabFicha = "DATOS" | "SALARIOS" | "RECURRENTES" | "TRAYECTORIA" | "BAJA";

function schemeBadgeTone(esquema: string): "amber" | "emerald" | "indigo" | "neutral" {
  if (esquema === "EFECTIVO") return "amber";
  if (esquema === "TARJETA") return "emerald";
  if (esquema === "MIXTO" || esquema === "MIXTO_VARIABLE") return "indigo";
  return "neutral";
}

export function EmpleadosView({
  sucursales,
  onRefreshSucursales,
  onIrSucursales,
  focusEmpleadoId,
  focusTab,
  soloLectura = false,
  prefillCandidato = null,
  onClearPrefillCandidato,
}: Props) {
  const [empleados, setEmpleados] = useState<EmpleadoResumen[]>([]);
  const [filtroSucursal, setFiltroSucursal] = useState<number | "TODAS">("TODAS");
  const [filtroPatron, setFiltroPatron] = useState<"TODOS" | PatronEmpleado>("TODOS");
  const [filtroEstado, setFiltroEstado] = useState<"ACTIVO" | "BAJA" | "TODOS">("ACTIVO");
  const [busqueda, setBusqueda] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detalle, setDetalle] = useState<EmpleadoDetalle | null>(null);
  const [tab, setTab] = useState<TabFicha>("DATOS");
  const [showNuevoModal, setShowNuevoModal] = useState(false);

  const [isDirtyFicha, setIsDirtyFicha] = useState(false);
  const [pendingSelectId, setPendingSelectId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);

  const searchRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const { notifyError, notifySuccess } = useToast();

  const cargarEmpleados = useCallback(async () => {
    setLoading(true);
    try {
      const soloActivos =
        filtroEstado === "ACTIVO" ? true : filtroEstado === "BAJA" ? false : null;
      const suc = filtroSucursal === "TODAS" ? null : filtroSucursal;
      const pat = filtroPatron === "TODOS" ? null : filtroPatron;
      const list = await api.listarEmpleados(suc, soloActivos, pat);
      setEmpleados(list);
      setSelectedId((prev) => {
        if (prev !== null && list.some((e) => e.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      notifyError(err);
    } finally {
      setLoading(false);
    }
  }, [filtroEstado, filtroPatron, filtroSucursal, notifyError]);

  const cargarDetalle = useCallback(
    async (id: number | null) => {
      if (id === null) {
        setDetalle(null);
        return;
      }
      try {
        const det = await api.obtenerEmpleadoDetalle(id);
        setDetalle(det);
        setIsDirtyFicha(false);
      } catch (err) {
        notifyError(err);
      }
    },
    [notifyError]
  );

  useEffect(() => {
    void cargarEmpleados();
  }, [cargarEmpleados]);

  useEffect(() => {
    void cargarDetalle(selectedId);
  }, [selectedId, cargarDetalle]);

  useEffect(() => {
    if (focusEmpleadoId !== null && focusEmpleadoId !== undefined) {
      setSelectedId(focusEmpleadoId);
    }
  }, [focusEmpleadoId]);

  useEffect(() => {
    if (focusTab) {
      setTab(focusTab);
    }
  }, [focusTab, focusEmpleadoId]);

  useEffect(() => {
    if (prefillCandidato && !soloLectura) {
      setShowNuevoModal(true);
    }
  }, [prefillCandidato, soloLectura]);

  useEffect(() => {
    if (selectedId !== null) {
      itemRefs.current[selectedId]?.scrollIntoView({ block: "nearest" });
    }
  }, [selectedId]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return empleados;
    return empleados.filter(
      (e) =>
        e.nombre_completo.toLowerCase().includes(q) ||
        e.numero_empleado.toLowerCase().includes(q) ||
        e.puesto.toLowerCase().includes(q)
    );
  }, [empleados, busqueda]);

  const solicitarSeleccion = useCallback(
    (nuevoId: number) => {
      if (nuevoId === selectedId) return;
      if (isDirtyFicha && tab === "DATOS") {
        setPendingSelectId(nuevoId);
      } else {
        setSelectedId(nuevoId);
      }
    },
    [selectedId, isDirtyFicha, tab]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showNuevoModal || pendingSelectId !== null) return;
      if (e.ctrlKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setShowNuevoModal(true);
        return;
      }
      if (
        (e.ctrlKey && e.key.toLowerCase() === "f") ||
        (e.key === "/" && !isEditableTarget(e.target))
      ) {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (isEditableTarget(e.target)) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (filtrados.length === 0) return;
        e.preventDefault();
        const idx = filtrados.findIndex((item) => item.id === selectedId);
        const nextIdx =
          e.key === "ArrowDown"
            ? Math.min(filtrados.length - 1, idx + 1)
            : Math.max(0, idx <= 0 ? 0 : idx - 1);
        solicitarSeleccion(filtrados[nextIdx].id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [filtrados, selectedId, showNuevoModal, pendingSelectId, solicitarSeleccion]);

  const handleCreated = async (nuevo: EmpleadoDetalle) => {
    if (prefillCandidato) {
      try {
        await apiEtapa9.vincularEmpleadoASolicitud(
          prefillCandidato.solicitud_id,
          nuevo.empleado.id
        );
      } catch (err) {
        notifyError(err);
      }
      onClearPrefillCandidato?.();
    }
    await onRefreshSucursales();
    await cargarEmpleados();
    setSelectedId(nuevo.empleado.id);
    setDetalle(nuevo);
    setTab("DATOS");
    notifySuccess(`Empleado ${nuevo.empleado.numero_empleado} registrado con salario inicial.`);
  };

  if (sucursales.length === 0) {
    return (
      <div className={cardClass("p-8")}>
        <EmptyState
          title="Primero crea una sucursal"
          description="Para dar de alta empleados necesitas al menos una sucursal activa (por ejemplo: Matriz Centro)."
          action={
            <button type="button" onClick={onIrSucursales} className={btnClass("primary")}>
              <Building2 className="w-4 h-4" />
              Ir a Sucursales (Alt+3)
            </button>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className={`${cardClass("p-3.5")} flex flex-wrap items-center justify-between gap-3`}>
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[280px]">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#52635B] dark:text-[#A1A1AA] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchRef}
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por nombre, número o puesto (/ o Ctrl+F)..."
              className={inputClass("sm:w-72 pl-8 text-xs")}
            />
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

          <select
            value={filtroPatron}
            onChange={(e) => setFiltroPatron(e.target.value as "TODOS" | PatronEmpleado)}
            className={selectClass("text-xs font-medium")}
          >
            <option value="TODOS">Todos los patrones</option>
            <option value="CESAR">Patrón: CESAR</option>
            <option value="ROCIO">Patrón: ROCIO</option>
          </select>

          <div className="inline-flex rounded-lg border border-emerald-950/10 bg-[#F2FAF5] dark:border-white/10 dark:bg-[#09090B] p-1 text-xs">
            {(["ACTIVO", "BAJA", "TODOS"] as const).map((est) => (
              <button
                key={est}
                type="button"
                onClick={() => setFiltroEstado(est)}
                className={`rounded-md px-3 py-1 font-medium transition ${
                  filtroEstado === est
                    ? "bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs dark:bg-none dark:bg-indigo-500 dark:shadow-none"
                    : "text-[#52635B] hover:text-[#0F1F18] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]"
                }`}
              >
                {est === "ACTIVO" ? "Activos" : est === "BAJA" ? "Bajas" : "Todos"}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowNuevoModal(true)}
          className={btnClass("primary")}
        >
          <UserPlus className="w-4 h-4" />
          Nuevo Empleado (Ctrl+N)
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <section
          className={`${cardClass("overflow-hidden flex flex-col max-h-[70vh]")} lg:col-span-5`}
        >
          <div className="px-4 py-2.5 border-b border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5]/70 dark:bg-[#18181B]/60 flex items-center justify-between text-xs text-[#52635B] dark:text-[#A1A1AA]">
            <span className="tabular-nums">
              {loading ? "Cargando..." : `${filtrados.length} empleado(s)`}
            </span>
            <span className="font-mono text-[11px]">↑ ↓ navegar</span>
          </div>

          <div className="divide-y divide-emerald-950/[0.06] dark:divide-white/5 overflow-y-auto flex-1">
            {loading && empleados.length === 0 ? (
              <LoadingBlock text="Cargando catálogo de empleados..." />
            ) : filtrados.length === 0 ? (
              <EmptyState
                title="Sin empleados que coincidan"
                description="Ajusta la búsqueda/filtros o da de alta un empleado nuevo."
                action={
                  <button
                    type="button"
                    onClick={() => setShowNuevoModal(true)}
                    className={btnClass("primary", "sm")}
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Nuevo Empleado
                  </button>
                }
              />
            ) : (
              filtrados.map((emp) => {
                const selected = emp.id === selectedId;
                return (
                  <button
                    key={emp.id}
                    ref={(el) => {
                      itemRefs.current[emp.id] = el;
                    }}
                    type="button"
                    onClick={() => solicitarSeleccion(emp.id)}
                    className={`w-full text-left px-4 py-3 transition flex items-start justify-between gap-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500 dark:focus-visible:ring-indigo-500 ${
                      selected
                        ? "bg-emerald-500/10 border-l-2 border-l-emerald-600 dark:bg-indigo-500/12 dark:border-l-indigo-500"
                        : "hover:bg-emerald-50/40 dark:hover:bg-[#18181B]/70"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs text-emerald-700 dark:text-indigo-400 tabular-nums">
                          {emp.numero_empleado}
                        </span>
                        <span className="font-medium text-sm text-[#0F1F18] dark:text-[#FAFAFA] truncate">
                          {emp.nombre_completo}
                        </span>
                      </div>
                      <div className="text-xs text-[#52635B] dark:text-[#A1A1AA] mt-0.5 truncate">
                        {emp.patron} · {emp.sucursal_nombre} · {emp.puesto}
                      </div>
                    </div>

                    <div className="text-right shrink-0 space-y-1">
                      <div className="text-xs font-semibold text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums">
                        {emp.modalidad_sueldo === "POR_HORA"
                          ? `${formatCentavos(emp.tarifa_hora_centavos)}/hr`
                          : formatCentavos(emp.sueldo_base_vigente_centavos)}
                      </div>
                      <div className="flex items-center justify-end gap-1">
                        {emp.modalidad_sueldo === "POR_HORA" && (
                          <StatusBadge tone="amber">HORA</StatusBadge>
                        )}
                        <StatusBadge tone={schemeBadgeTone(emp.esquema_pago)}>
                          {emp.esquema_pago === "MIXTO_VARIABLE" ? "MIXTO VAR" : emp.esquema_pago}
                        </StatusBadge>
                        {emp.estado === "BAJA" && <StatusBadge tone="red">BAJA</StatusBadge>}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        <section className={`${cardClass("overflow-hidden")} lg:col-span-7`}>
          {!detalle ? (
            <EmptyState
              title="Ningún empleado seleccionado"
              description="Elige un trabajador de la lista izquierda o registra uno nuevo."
            />
          ) : (
            <div>
              <div className="px-5 py-4 border-b border-emerald-950/10 dark:border-white/10 flex flex-wrap items-start justify-between gap-3 bg-[#F2FAF5]/70 dark:bg-[#18181B]/60">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge tone="emerald">{detalle.empleado.numero_empleado}</StatusBadge>
                    <h2 className="text-base font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                      {detalle.empleado.nombre_completo}
                    </h2>
                    <StatusBadge tone="indigo">{detalle.empleado.patron}</StatusBadge>
                    <StatusBadge tone={detalle.empleado.estado === "ACTIVO" ? "emerald" : "red"}>
                      {detalle.empleado.estado}
                    </StatusBadge>
                    {isDirtyFicha && tab === "DATOS" && (
                      <StatusBadge tone="amber">Cambios sin guardar</StatusBadge>
                    )}
                  </div>
                  <p className="text-xs text-[#52635B] dark:text-[#A1A1AA] mt-1 tabular-nums">
                    {detalle.empleado.sucursal_nombre} · {detalle.empleado.puesto} ·{" "}
                    {detalle.empleado.modalidad_sueldo === "POR_HORA"
                      ? `Por hora (${formatCentavos(detalle.empleado.tarifa_hora_centavos)}/hr)`
                      : "Sueldo fijo"}{" "}
                    · Ingreso:{" "}
                    <span className="font-mono text-[#0F1F18] dark:text-[#FAFAFA]">
                      {detalle.empleado.fecha_ingreso}
                    </span>
                    {detalle.empleado.fecha_baja && (
                      <>
                        {" "}
                        · Baja:{" "}
                        <span className="font-mono text-red-600 dark:text-red-300">
                          {detalle.empleado.fecha_baja}
                        </span>
                      </>
                    )}
                  </p>
                </div>

                <div className="text-right tabular-nums">
                  <div className="text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
                    Sueldo Base Vigente
                  </div>
                  <div className="text-lg font-semibold text-emerald-700 dark:text-emerald-300 mt-0.5">
                    {formatCentavos(detalle.empleado.sueldo_base_vigente_centavos)}
                  </div>
                  <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                    Diario: {formatCentavos(detalle.empleado.sueldo_diario_vigente_centavos)}
                  </div>
                </div>
              </div>

              <div className="px-5 pt-3 border-b border-emerald-950/10 dark:border-white/10 flex flex-wrap gap-1.5 bg-[#F7FCF9]/60 dark:bg-[#09090B]/40">
                {(
                  [
                    { key: "DATOS", label: "Ficha y Esquema", icon: UserCheck },
                    {
                      key: "SALARIOS",
                      label: `Historial Salarial (${detalle.historial_salarios.length})`,
                      icon: History,
                    },
                    {
                      key: "RECURRENTES",
                      label: `Programación (${detalle.empleado.recurrentes_activos_count})`,
                      icon: Repeat,
                    },
                    { key: "TRAYECTORIA", label: "Trayectoria", icon: Clock },
                    { key: "BAJA", label: "Baja / Reingreso", icon: UserX },
                  ] as const
                ).map(({ key, label, icon: Icon }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTab(key)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-t-md border-b-2 transition ${
                      tab === key
                        ? key === "BAJA"
                          ? "border-red-500 text-red-700 bg-white dark:border-red-400 dark:text-red-300 dark:bg-[#111114]"
                          : "border-emerald-600 text-emerald-800 bg-white dark:border-indigo-500 dark:text-[#FAFAFA] dark:bg-[#111114]"
                        : "border-transparent text-[#52635B] hover:text-[#0F1F18] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span className="tabular-nums">{label}</span>
                  </button>
                ))}
              </div>

              <div className="p-5">
                {tab === "DATOS" && (
                  <DatosEsquemaPanel
                    detalle={detalle}
                    sucursales={sucursales}
                    onDirtyChange={setIsDirtyFicha}
                    onUpdated={async (msg) => {
                      notifySuccess(msg);
                      setIsDirtyFicha(false);
                      await onRefreshSucursales();
                      await cargarEmpleados();
                      await cargarDetalle(detalle.empleado.id);
                    }}
                  />
                )}
                {tab === "SALARIOS" && (
                  <HistorialSalarialPanel
                    detalle={detalle}
                    onChanged={async (msg) => {
                      notifySuccess(msg);
                      await cargarEmpleados();
                      await cargarDetalle(detalle.empleado.id);
                    }}
                  />
                )}
                {tab === "RECURRENTES" && (
                  <RecurrentesPanel
                    detalle={detalle}
                    onChanged={async (msg) => {
                      notifySuccess(msg);
                      await cargarEmpleados();
                      await cargarDetalle(detalle.empleado.id);
                    }}
                  />
                )}
                {tab === "TRAYECTORIA" && (
                  <ExpedienteTimelinePanel
                    empleadoId={detalle.empleado.id}
                    soloLectura={soloLectura}
                  />
                )}
                {tab === "BAJA" && (
                  <BajaPanel
                    detalle={detalle}
                    sucursales={sucursales}
                    soloLectura={soloLectura}
                    onBajaAplicada={async (res) => {
                      notifySuccess(
                        `Baja aplicada (${res.fecha_baja}): ${res.salarios_cerrados} salario cerrado, ${res.recurrentes_cerrados} programación(es) cerrada(s), ${res.prestamos_congelados} préstamo(s) congelado(s).`
                      );
                      await onRefreshSucursales();
                      await cargarEmpleados();
                      await cargarDetalle(detalle.empleado.id);
                    }}
                    onReingresoAplicado={async (msg) => {
                      notifySuccess(msg);
                      await onRefreshSucursales();
                      await cargarEmpleados();
                      await cargarDetalle(detalle.empleado.id);
                    }}
                  />
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      <ShortcutBar
        items={[
          { key: "/", label: "Buscar empleado" },
          { key: "↑ ↓", label: "Cambiar empleado" },
          { key: "Ctrl+N", label: "Nuevo empleado" },
        ]}
      />

      {showNuevoModal && (
        <NuevoEmpleadoModal
          sucursales={sucursales}
          prefillCandidato={prefillCandidato}
          onClose={() => {
            setShowNuevoModal(false);
            onClearPrefillCandidato?.();
          }}
          onCreated={handleCreated}
        />
      )}

      <ConfirmDialog
        open={pendingSelectId !== null}
        title="Cambios sin guardar en la ficha"
        tone="warning"
        confirmLabel="Descartar cambios"
        cancelLabel="Seguir editando"
        description="Tienes cambios sin guardar en la ficha del empleado actual. Si cambias de empleado se perderán."
        onCancel={() => setPendingSelectId(null)}
        onConfirm={() => {
          if (pendingSelectId !== null) {
            setIsDirtyFicha(false);
            setSelectedId(pendingSelectId);
            setPendingSelectId(null);
          }
        }}
      />
    </div>
  );
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function DatosEsquemaPanel({
  detalle,
  sucursales,
  onDirtyChange,
  onUpdated,
}: {
  detalle: EmpleadoDetalle;
  sucursales: Sucursal[];
  onDirtyChange: (dirty: boolean) => void;
  onUpdated: (msg: string) => Promise<void>;
}) {
  const emp = detalle.empleado;
  const esBaja = emp.estado === "BAJA";
  const { notifyError } = useToast();

  const [numeroEmpleado, setNumeroEmpleado] = useState(emp.numero_empleado);
  const [nombreCompleto, setNombreCompleto] = useState(emp.nombre_completo);
  const [sucursalId, setSucursalId] = useState(emp.sucursal_id);
  const [patron, setPatron] = useState<PatronEmpleado>(emp.patron);
  const [puesto, setPuesto] = useState(emp.puesto);
  const [esquemaPago, setEsquemaPago] = useState<EsquemaPago>(emp.esquema_pago);
  const [tarjetaFijaPesos, setTarjetaFijaPesos] = useState(
    emp.monto_tarjeta_fijo_centavos > 0 ? centavosAInputStr(emp.monto_tarjeta_fijo_centavos) : ""
  );
  const [modalidadSueldo, setModalidadSueldo] = useState<ModalidadSueldo>(emp.modalidad_sueldo);
  const [tarifaHoraPesos, setTarifaHoraPesos] = useState(
    emp.tarifa_hora_centavos > 0 ? centavosAInputStr(emp.tarifa_hora_centavos) : ""
  );
  const [banco, setBanco] = useState(emp.banco);
  const [clabe, setClabe] = useState(emp.clabe_o_cuenta);
  const [curp, setCurp] = useState(emp.curp ?? "");
  const [rfc, setRfc] = useState(emp.rfc ?? "");
  const [nss, setNss] = useState(emp.nss ?? "");
  const [notas, setNotas] = useState(emp.notas);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setNumeroEmpleado(emp.numero_empleado);
    setNombreCompleto(emp.nombre_completo);
    setSucursalId(emp.sucursal_id);
    setPatron(emp.patron);
    setPuesto(emp.puesto);
    setEsquemaPago(emp.esquema_pago);
    setTarjetaFijaPesos(
      emp.monto_tarjeta_fijo_centavos > 0 ? centavosAInputStr(emp.monto_tarjeta_fijo_centavos) : ""
    );
    setModalidadSueldo(emp.modalidad_sueldo);
    setTarifaHoraPesos(
      emp.tarifa_hora_centavos > 0 ? centavosAInputStr(emp.tarifa_hora_centavos) : ""
    );
    setBanco(emp.banco);
    setClabe(emp.clabe_o_cuenta);
    setCurp(emp.curp ?? "");
    setRfc(emp.rfc ?? "");
    setNss(emp.nss ?? "");
    setNotas(emp.notas);
  }, [emp]);

  useEffect(() => {
    const origTarjeta =
      emp.monto_tarjeta_fijo_centavos > 0 ? centavosAInputStr(emp.monto_tarjeta_fijo_centavos) : "";
    const origTarifa =
      emp.tarifa_hora_centavos > 0 ? centavosAInputStr(emp.tarifa_hora_centavos) : "";
    const dirty =
      numeroEmpleado !== emp.numero_empleado ||
      nombreCompleto !== emp.nombre_completo ||
      sucursalId !== emp.sucursal_id ||
      patron !== emp.patron ||
      puesto !== emp.puesto ||
      esquemaPago !== emp.esquema_pago ||
      tarjetaFijaPesos !== origTarjeta ||
      modalidadSueldo !== emp.modalidad_sueldo ||
      tarifaHoraPesos !== origTarifa ||
      banco !== emp.banco ||
      clabe !== emp.clabe_o_cuenta ||
      curp !== (emp.curp ?? "") ||
      rfc !== (emp.rfc ?? "") ||
      nss !== (emp.nss ?? "") ||
      notas !== emp.notas;
    onDirtyChange(dirty);
  }, [
    numeroEmpleado,
    nombreCompleto,
    sucursalId,
    patron,
    puesto,
    esquemaPago,
    tarjetaFijaPesos,
    modalidadSueldo,
    tarifaHoraPesos,
    banco,
    clabe,
    curp,
    rfc,
    nss,
    notas,
    emp,
    onDirtyChange,
  ]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    let montoTarjeta = 0;
    if (esquemaPago === "MIXTO") {
      const parsed = parsePesosACentavos(tarjetaFijaPesos);
      if (parsed === null || parsed <= 0) {
        notifyError("En esquema MIXTO el monto fijo por tarjeta debe ser mayor a 0.");
        return;
      }
      montoTarjeta = parsed;
    }

    let tarifaHoraCentavos = 0;
    if (modalidadSueldo === "POR_HORA") {
      const parsed = parsePesosACentavos(tarifaHoraPesos);
      if (parsed === null || parsed <= 0) {
        notifyError("En modalidad POR_HORA la tarifa por hora debe ser mayor a 0.");
        return;
      }
      tarifaHoraCentavos = parsed;
    }

    setSaving(true);
    try {
      await api.actualizarEmpleado({
        id: emp.id,
        numero_empleado: numeroEmpleado,
        nombre_completo: nombreCompleto,
        curp: curp.trim() || null,
        rfc: rfc.trim() || null,
        nss: nss.trim() || null,
        sucursal_id: sucursalId,
        patron,
        puesto,
        esquema_pago: esquemaPago,
        monto_tarjeta_fijo_centavos: montoTarjeta,
        modalidad_sueldo: modalidadSueldo,
        tarifa_hora_centavos: tarifaHoraCentavos,
        banco,
        clabe_o_cuenta: clabe,
        notas,
      });
      await onUpdated(`Ficha y esquema de pago de ${numeroEmpleado} actualizados.`);
    } catch (err) {
      notifyError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
      {esBaja && (
        <div className="rounded-lg border border-red-200 bg-red-50 text-red-800 dark:border-red-500/30 dark:bg-red-500/10 p-3 text-xs dark:text-red-200 tabular-nums">
          Empleado dado de BAJA el {emp.fecha_baja} ({emp.motivo_baja}). Ficha en modo solo lectura.
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
            No. Empleado
          </label>
          <input
            type="text"
            disabled={esBaja}
            value={numeroEmpleado}
            onChange={(e) => setNumeroEmpleado(e.target.value)}
            className={inputClass("w-full font-mono uppercase")}
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
            Nombre Completo
          </label>
          <input
            type="text"
            disabled={esBaja}
            value={nombreCompleto}
            onChange={(e) => setNombreCompleto(e.target.value)}
            className={inputClass("w-full")}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
            Sucursal
          </label>
          <select
            disabled={esBaja}
            value={sucursalId}
            onChange={(e) => setSucursalId(Number(e.target.value))}
            className={`${selectClass()} w-full`}
          >
            {sucursales.map((s) => (
              <option key={s.id} value={s.id} disabled={!s.activa && s.id !== emp.sucursal_id}>
                {s.codigo} — {s.nombre} {!s.activa ? "(Inactiva)" : ""}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">Patrón *</label>
          <select
            disabled={esBaja}
            value={patron}
            onChange={(e) => setPatron(e.target.value as PatronEmpleado)}
            className={`${selectClass("font-medium")} w-full`}
          >
            <option value="CESAR">CESAR</option>
            <option value="ROCIO">ROCIO</option>
          </select>
        </div>
        <div>
          <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">Puesto</label>
          <input
            type="text"
            disabled={esBaja}
            value={puesto}
            onChange={(e) => setPuesto(e.target.value)}
            className={inputClass("w-full")}
          />
        </div>
      </div>

      <div className="rounded-lg border border-emerald-950/10 bg-[#F2FAF5]/70 dark:border-white/10 dark:bg-[#18181B]/70 p-4 space-y-3">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
          <CreditCard className="w-3.5 h-3.5 text-emerald-600 dark:text-indigo-400" />
          Esquema de Pago, Modalidad y Datos Bancarios
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
              Modalidad de Sueldo
            </label>
            <select
              disabled={esBaja}
              value={modalidadSueldo}
              onChange={(e) => setModalidadSueldo(e.target.value as ModalidadSueldo)}
              className={`${selectClass()} w-full`}
            >
              <option value="FIJO_PERIODO">Fijo por Periodo</option>
              <option value="POR_HORA">Por Hora Trabajada</option>
            </select>
          </div>

          {modalidadSueldo === "POR_HORA" && (
            <div>
              <label className="block text-xs text-emerald-700 dark:text-emerald-300 mb-1">
                Tarifa por Hora ($)
              </label>
              <input
                type="text"
                disabled={esBaja}
                value={tarifaHoraPesos}
                onChange={(e) => setTarifaHoraPesos(e.target.value)}
                placeholder="50.00"
                className={inputClass("w-full font-mono tabular-nums")}
              />
            </div>
          )}

          <div>
            <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
              Esquema de Pago
            </label>
            <select
              disabled={esBaja}
              value={esquemaPago}
              onChange={(e) => setEsquemaPago(e.target.value as EsquemaPago)}
              className={`${selectClass("font-mono")} w-full`}
            >
              <option value="EFECTIVO">EFECTIVO</option>
              <option value="MIXTO_VARIABLE">MIXTO VARIABLE (Contadora)</option>
              <option value="TARJETA">TARJETA</option>
              <option value="MIXTO">MIXTO (Tarjeta Fija)</option>
            </select>
          </div>

          {esquemaPago === "MIXTO" && (
            <div>
              <label className="block text-xs text-teal-700 dark:text-indigo-300 mb-1">
                Monto Fijo Tarjeta ($)
              </label>
              <input
                type="text"
                disabled={esBaja}
                value={tarjetaFijaPesos}
                onChange={(e) => setTarjetaFijaPesos(e.target.value)}
                placeholder="2000.00"
                className={inputClass(
                  "w-full font-mono tabular-nums border-emerald-500/50 dark:border-indigo-500/50"
                )}
              />
            </div>
          )}

          <div>
            <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">Banco</label>
            <input
              type="text"
              disabled={esBaja}
              value={banco}
              onChange={(e) => setBanco(e.target.value)}
              className={inputClass("w-full")}
            />
          </div>

          <div>
            <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
              CLABE / Cuenta
            </label>
            <input
              type="text"
              disabled={esBaja}
              value={clabe}
              onChange={(e) => setClabe(e.target.value)}
              className={inputClass("w-full font-mono")}
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-emerald-950/10 dark:border-white/10">
        <div>
          <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">CURP</label>
          <input
            type="text"
            disabled={esBaja}
            value={curp}
            onChange={(e) => setCurp(e.target.value)}
            className={inputClass("w-full font-mono uppercase text-xs")}
          />
        </div>
        <div>
          <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">RFC</label>
          <input
            type="text"
            disabled={esBaja}
            value={rfc}
            onChange={(e) => setRfc(e.target.value)}
            className={inputClass("w-full font-mono uppercase text-xs")}
          />
        </div>
        <div>
          <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">NSS</label>
          <input
            type="text"
            disabled={esBaja}
            value={nss}
            onChange={(e) => setNss(e.target.value)}
            className={inputClass("w-full font-mono uppercase text-xs")}
          />
        </div>
      </div>

      <div>
        <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">Notas</label>
        <input
          type="text"
          disabled={esBaja}
          value={notas}
          onChange={(e) => setNotas(e.target.value)}
          className={inputClass("w-full")}
        />
      </div>

      {!esBaja && (
        <div className="pt-2 flex justify-end">
          <button type="submit" disabled={saving} className={btnClass("primary")}>
            {saving ? "Guardando..." : "Guardar Ficha y Esquema"}
          </button>
        </div>
      )}
    </form>
  );
}

function HistorialSalarialPanel({
  detalle,
  onChanged,
}: {
  detalle: EmpleadoDetalle;
  onChanged: (msg: string) => Promise<void>;
}) {
  const esBaja = detalle.empleado.estado === "BAJA";
  const [sueldoBasePesos, setSueldoBasePesos] = useState("");
  const [diasRef, setDiasRef] = useState("15");
  const [fechaInicio, setFechaInicio] = useState(hoyIso());
  const [motivo, setMotivo] = useState("");
  const [saving, setSaving] = useState(false);
  const { notifyError } = useToast();

  const centavosPrev = parsePesosACentavos(sueldoBasePesos);
  const diasInt = Number.parseInt(diasRef, 10) || 15;
  const diarioPrev =
    centavosPrev && centavosPrev > 0 && diasInt > 0 ? Math.round(centavosPrev / diasInt) : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (centavosPrev === null || centavosPrev <= 0) {
      notifyError("Captura un sueldo base válido en pesos (ej. 5200.00).");
      return;
    }

    setSaving(true);
    try {
      await api.cambiarSalario({
        empleado_id: detalle.empleado.id,
        sueldo_base_centavos: centavosPrev,
        sueldo_diario_centavos: null,
        dias_periodo_referencia: diasInt,
        fecha_inicio: fechaInicio,
        motivo_cambio: motivo,
      });
      setSueldoBasePesos("");
      setMotivo("");
      await onChanged("Nuevo salario vigente registrado; periodos pasados permanecen intactos.");
    } catch (err) {
      notifyError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="overflow-x-auto rounded-lg border border-emerald-950/10 dark:border-white/10">
        <table className="w-full text-left text-xs">
          <thead className="bg-emerald-50/90 dark:bg-[#09090B] text-[#52635B] dark:text-[#A1A1AA] uppercase border-b border-emerald-950/10 dark:border-white/10 text-[11px] tracking-wider">
            <tr>
              <th className="px-3.5 py-2.5">Vigencia</th>
              <th className="px-3.5 py-2.5 text-right">Sueldo Base</th>
              <th className="px-3.5 py-2.5 text-right">Sueldo Diario</th>
              <th className="px-3.5 py-2.5">Motivo</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-emerald-950/[0.06] dark:divide-white/5">
            {detalle.historial_salarios.map((s) => (
              <tr
                key={s.id}
                className={
                  s.fecha_fin === null ? "bg-emerald-50/60 dark:bg-indigo-500/8" : ""
                }
              >
                <td className="px-3.5 py-2.5 font-mono text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums">
                  {s.fecha_inicio} →{" "}
                  {s.fecha_fin ?? (
                    <span className="ml-1">
                      <StatusBadge tone="emerald">VIGENTE</StatusBadge>
                    </span>
                  )}
                </td>
                <td className="px-3.5 py-2.5 text-right text-[#0F1F18] dark:text-[#FAFAFA] font-medium tabular-nums">
                  {formatCentavos(s.sueldo_base_centavos)}
                </td>
                <td className="px-3.5 py-2.5 text-right text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                  {formatCentavos(s.sueldo_diario_centavos)}
                </td>
                <td className="px-3.5 py-2.5 text-[#52635B] dark:text-[#A1A1AA]">
                  {s.motivo_cambio}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!esBaja && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="rounded-lg border border-emerald-950/10 bg-[#F2FAF5]/70 dark:border-white/10 dark:bg-[#18181B]/70 p-4 space-y-3"
        >
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
            Registrar Cambio Salarial (cierra vigencia actual sin alterar periodos cerrados)
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                Nuevo Sueldo Base ($) *
              </label>
              <input
                type="text"
                required
                value={sueldoBasePesos}
                onChange={(e) => setSueldoBasePesos(e.target.value)}
                placeholder="5500.00"
                className={inputClass("w-full font-mono tabular-nums")}
              />
              {diarioPrev !== null && (
                <p className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300 mt-1 tabular-nums">
                  ≈ {formatCentavos(diarioPrev)} / día
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                Días Ref.
              </label>
              <select
                value={diasRef}
                onChange={(e) => setDiasRef(e.target.value)}
                className={`${selectClass("font-mono tabular-nums")} w-full`}
              >
                <option value="7">7 días</option>
                <option value="14">14 días</option>
                <option value="15">15 días</option>
                <option value="30">30 días</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                Vigente Desde *
              </label>
              <input
                type="date"
                required
                value={fechaInicio}
                onChange={(e) => setFechaInicio(e.target.value)}
                className={inputClass("w-full font-mono tabular-nums")}
              />
            </div>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 items-end">
            <div className="flex-1 w-full">
              <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                Motivo del Cambio *
              </label>
              <input
                type="text"
                required
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                placeholder="Ajuste por desempeño, incremento anual..."
                className={inputClass("w-full")}
              />
            </div>
            <button type="submit" disabled={saving} className={btnClass("primary")}>
              {saving ? "Aplicando..." : "Aplicar Cambio Salarial"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function RecurrentesPanel({
  detalle,
  onChanged,
}: {
  detalle: EmpleadoDetalle;
  onChanged: (msg: string) => Promise<void>;
}) {
  const esBaja = detalle.empleado.estado === "BAJA";
  const [naturaleza, setNaturaleza] = useState<NaturalezaConcepto>("PERCEPCION");
  const [concepto, setConcepto] = useState("");
  const [montoPesos, setMontoPesos] = useState("");
  const [fechaInicio, setFechaInicio] = useState(hoyIso());
  const [saving, setSaving] = useState(false);
  const [cerrarTargetId, setCerrarTargetId] = useState<number | null>(null);
  const { notifyError } = useToast();

  const handleCrear = async (e: React.FormEvent) => {
    e.preventDefault();
    const centavos = parsePesosACentavos(montoPesos);
    if (centavos === null || centavos <= 0) {
      notifyError("Captura un monto válido mayor a 0.");
      return;
    }
    setSaving(true);
    try {
      await api.crearRecurrente({
        empleado_id: detalle.empleado.id,
        naturaleza,
        concepto,
        monto_centavos: centavos,
        fecha_inicio: fechaInicio,
        fecha_fin: null,
      });
      setConcepto("");
      setMontoPesos("");
      await onChanged("Concepto recurrente programado.");
    } catch (err) {
      notifyError(err);
    } finally {
      setSaving(false);
    }
  };

  const ejecutarCierre = async (id: number, motivo: string) => {
    setSaving(true);
    try {
      await api.desactivarRecurrente(id, hoyIso(), motivo);
      setCerrarTargetId(null);
      await onChanged("Programación recurrente cerrada.");
    } catch (err) {
      notifyError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="overflow-x-auto rounded-lg border border-emerald-950/10 dark:border-white/10">
        <table className="w-full text-left text-xs">
          <thead className="bg-emerald-50/90 dark:bg-[#09090B] text-[#52635B] dark:text-[#A1A1AA] uppercase border-b border-emerald-950/10 dark:border-white/10 text-[11px] tracking-wider">
            <tr>
              <th className="px-3.5 py-2.5">Tipo</th>
              <th className="px-3.5 py-2.5">Concepto</th>
              <th className="px-3.5 py-2.5 text-right">Monto</th>
              <th className="px-3.5 py-2.5">Vigencia</th>
              <th className="px-3.5 py-2.5 text-right">Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-emerald-950/[0.06] dark:divide-white/5">
            {detalle.conceptos_recurrentes.length === 0 ? (
              <tr>
                <td
                  colSpan={5}
                  className="px-3.5 py-6 text-center text-[#52635B] dark:text-[#A1A1AA]"
                >
                  Sin programación recurrente registrada.
                </td>
              </tr>
            ) : (
              detalle.conceptos_recurrentes.map((r) => (
                <tr key={r.id} className="hover:bg-emerald-50/40 dark:hover:bg-[#18181B]/50">
                  <td className="px-3.5 py-2.5">
                    <StatusBadge tone={r.naturaleza === "PERCEPCION" ? "emerald" : "amber"}>
                      {r.naturaleza}
                    </StatusBadge>
                  </td>
                  <td className="px-3.5 py-2.5 text-[#0F1F18] dark:text-[#FAFAFA]">
                    {r.concepto}
                  </td>
                  <td className="px-3.5 py-2.5 text-right text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums">
                    {formatCentavos(r.monto_centavos)}
                  </td>
                  <td className="px-3.5 py-2.5 font-mono text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                    {r.fecha_inicio} → {r.fecha_fin ?? "Abierta"}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    {r.activo ? (
                      <button
                        type="button"
                        onClick={() => setCerrarTargetId(r.id)}
                        className={btnClass("secondary", "sm")}
                      >
                        Cerrar
                      </button>
                    ) : (
                      <StatusBadge tone="neutral">CERRADO</StatusBadge>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {!esBaja && (
        <form
          onSubmit={(e) => void handleCrear(e)}
          className="rounded-lg border border-emerald-950/10 bg-[#F2FAF5]/70 dark:border-white/10 dark:bg-[#18181B]/70 p-4 space-y-3"
        >
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
            Programar Percepción o Deducción Recurrente
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select
              value={naturaleza}
              onChange={(e) => setNaturaleza(e.target.value as NaturalezaConcepto)}
              className={selectClass("font-mono text-xs")}
            >
              <option value="PERCEPCION">PERCEPCION</option>
              <option value="DEDUCCION">DEDUCCION</option>
            </select>
            <input
              type="text"
              required
              value={concepto}
              onChange={(e) => setConcepto(e.target.value)}
              placeholder="Concepto (ej. Bono transporte)"
              className={`sm:col-span-2 ${inputClass()}`}
            />
            <input
              type="text"
              required
              value={montoPesos}
              onChange={(e) => setMontoPesos(e.target.value)}
              placeholder="Monto $"
              className={inputClass("font-mono tabular-nums")}
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <label className="text-xs text-[#52635B] dark:text-[#A1A1AA]">Inicio:</label>
              <input
                type="date"
                required
                value={fechaInicio}
                onChange={(e) => setFechaInicio(e.target.value)}
                className={inputClass("font-mono text-xs w-auto tabular-nums")}
              />
            </div>
            <button type="submit" disabled={saving} className={btnClass("primary")}>
              {saving ? "Guardando..." : "+ Programar Recurrente"}
            </button>
          </div>
        </form>
      )}

      <ConfirmDialog
        open={cerrarTargetId !== null}
        title="Cerrar concepto recurrente"
        tone="warning"
        requireMotivo
        initialMotivo="Cierre manual desde ficha de empleado"
        confirmLabel="Cerrar programación"
        busy={saving}
        description="Ya no se aplicará en los próximos cálculos de pre-nómina."
        onCancel={() => setCerrarTargetId(null)}
        onConfirm={(motivo) => {
          if (cerrarTargetId !== null) return ejecutarCierre(cerrarTargetId, motivo);
        }}
      />
    </div>
  );
}

function BajaPanel({
  detalle,
  sucursales,
  soloLectura,
  onBajaAplicada,
  onReingresoAplicado,
}: {
  detalle: EmpleadoDetalle;
  sucursales: Sucursal[];
  soloLectura: boolean;
  onBajaAplicada: (res: BajaResultado) => Promise<void>;
  onReingresoAplicado: (msg: string) => Promise<void>;
}) {
  const emp = detalle.empleado;
  const [fechaBaja, setFechaBaja] = useState(hoyIso());
  const [motivoBaja, setMotivoBaja] = useState("");
  const [confirmado, setConfirmado] = useState(false);

  // Estado de reingreso
  const [mostrarReingreso, setMostrarReingreso] = useState(false);
  const [fechaReingreso, setFechaReingreso] = useState(hoyIso());
  const [reSucId, setReSucId] = useState(emp.sucursal_id);
  const [rePatron, setRePatron] = useState<PatronEmpleado>(emp.patron);
  const [rePuesto, setRePuesto] = useState(emp.puesto);
  const [reSueldoPesos, setReSueldoPesos] = useState(
    emp.sueldo_base_vigente_centavos
      ? centavosAInputStr(emp.sueldo_base_vigente_centavos)
      : "2500.00"
  );
  const [reMotivo, setReMotivo] = useState("");
  const [reObs, setReObs] = useState("");

  const [saving, setSaving] = useState(false);
  const { notifyError } = useToast();

  const handleReingreso = async (e: React.FormEvent) => {
    e.preventDefault();
    const sueldoCent = parsePesosACentavos(reSueldoPesos);
    if (sueldoCent === null || sueldoCent <= 0) {
      notifyError("Captura un sueldo base válido para el reingreso.");
      return;
    }
    setSaving(true);
    try {
      await apiEtapa7.reingresarEmpleado({
        empleado_id: emp.id,
        fecha_reingreso: fechaReingreso,
        sucursal_id: reSucId,
        patron: rePatron,
        puesto: rePuesto,
        esquema_pago: emp.esquema_pago,
        monto_tarjeta_fijo_centavos: emp.monto_tarjeta_fijo_centavos,
        modalidad_sueldo: emp.modalidad_sueldo,
        tarifa_hora_centavos: emp.tarifa_hora_centavos,
        sueldo_base_centavos: sueldoCent,
        dias_periodo_referencia: 7,
        motivo: reMotivo,
        observaciones: reObs,
      });
      setMostrarReingreso(false);
      await onReingresoAplicado(
        `Reingreso registrado para ${emp.nombre_completo} conservando su trayectoria previa.`
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setSaving(false);
    }
  };

  if (emp.estado === "BAJA") {
    return (
      <div className="space-y-4">
        <div className="rounded-lg border border-red-200 bg-red-50 text-red-900 dark:border-red-500/30 dark:bg-red-500/10 p-4 space-y-2 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold text-red-800 dark:text-red-200 flex items-center gap-2">
              <UserX className="w-4 h-4 text-red-600 dark:text-red-400" />
              Empleado dado de BAJA
            </p>
            {!soloLectura && (
              <button
                type="button"
                onClick={() => setMostrarReingreso((v) => !v)}
                className={btnClass("primary", "sm")}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {mostrarReingreso ? "Ocultar formulario" : "Registrar Reingreso"}
              </button>
            )}
          </div>
          <p className="text-xs text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums">
            Fecha de baja: <span className="font-mono">{emp.fecha_baja}</span> · Motivo:{" "}
            {emp.motivo_baja}
          </p>
          <p className="text-xs text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
            Saldo de préstamos congelado/pendiente:{" "}
            <span className="font-mono text-amber-700 dark:text-amber-300">
              {formatCentavos(emp.prestamos_activos_saldo_centavos)}
            </span>
          </p>
        </div>

        {mostrarReingreso && !soloLectura && (
          <form
            onSubmit={(e) => void handleReingreso(e)}
            className="rounded-lg border border-emerald-950/10 bg-[#F7FCF9] dark:border-white/10 dark:bg-[#18181B]/70 p-4 space-y-3"
          >
            <div className="text-xs font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
              Reingreso laboral (preserva historial salarial y acontecimientos previos)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                  Fecha Reingreso *
                </label>
                <input
                  type="date"
                  required
                  value={fechaReingreso}
                  onChange={(e) => setFechaReingreso(e.target.value)}
                  className={inputClass("w-full font-mono tabular-nums")}
                />
              </div>
              <div>
                <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                  Sucursal *
                </label>
                <select
                  value={reSucId}
                  onChange={(e) => setReSucId(Number(e.target.value))}
                  className={`${selectClass()} w-full`}
                >
                  {sucursales
                    .filter((s) => s.activa)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.codigo} — {s.nombre}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                  Patrón *
                </label>
                <select
                  value={rePatron}
                  onChange={(e) => setRePatron(e.target.value as PatronEmpleado)}
                  className={`${selectClass()} w-full`}
                >
                  <option value="CESAR">CESAR</option>
                  <option value="ROCIO">ROCIO</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                  Puesto *
                </label>
                <input
                  type="text"
                  required
                  value={rePuesto}
                  onChange={(e) => setRePuesto(e.target.value)}
                  className={inputClass("w-full")}
                />
              </div>
              <div>
                <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                  Sueldo Base Periodo ($) *
                </label>
                <input
                  type="text"
                  required
                  value={reSueldoPesos}
                  onChange={(e) => setReSueldoPesos(e.target.value)}
                  className={inputClass("w-full font-mono tabular-nums")}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                  Motivo del reingreso *
                </label>
                <input
                  type="text"
                  required
                  value={reMotivo}
                  onChange={(e) => setReMotivo(e.target.value)}
                  placeholder="Ej. Reincorporación autorizada"
                  className={inputClass("w-full")}
                />
              </div>
              <div>
                <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                  Observaciones
                </label>
                <input
                  type="text"
                  value={reObs}
                  onChange={(e) => setReObs(e.target.value)}
                  className={inputClass("w-full")}
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button type="submit" disabled={saving} className={btnClass("primary")}>
                <RotateCcw className="w-4 h-4" />
                {saving ? "Procesando..." : "Confirmar Reingreso"}
              </button>
            </div>
          </form>
        )}
      </div>
    );
  }

  const handleBaja = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmado) {
      notifyError("Marca la casilla de confirmación antes de ejecutar la baja.");
      return;
    }
    setSaving(true);
    try {
      const res = await api.darBajaEmpleado({
        empleado_id: emp.id,
        fecha_baja: fechaBaja,
        motivo_baja: motivoBaja,
      });
      await onBajaAplicada(res);
    } catch (err) {
      notifyError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleBaja(e)} className="space-y-4">
      <div className="rounded-lg border border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 p-4 text-xs dark:text-amber-100 space-y-1.5">
        <p className="font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
          <AlertTriangle className="w-4 h-4" />
          Impacto de propagación automática al dar de baja:
        </p>
        <ul className="list-disc pl-5 space-y-1 text-[#0F1F18]/90 dark:text-[#FAFAFA]/90">
          <li>Se cerrará la vigencia del salario actual en la fecha de baja.</li>
          <li className="tabular-nums">
            Se cerrarán{" "}
            <span className="font-mono text-[#0F1F18] dark:text-[#FAFAFA] font-semibold">
              {emp.recurrentes_activos_count}
            </span>{" "}
            concepto(s) recurrente(s) / programación futura activa.
          </li>
          <li className="tabular-nums">
            Se congelará el saldo de préstamos pendientes (
            <span className="font-mono text-amber-700 dark:text-amber-300">
              {formatCentavos(emp.prestamos_activos_saldo_centavos)}
            </span>
            ) con estado <span className="font-mono">CONGELADO_BAJA</span>.
          </li>
          <li>Se registrará el evento completo en la bitácora inmutable de auditoría.</li>
        </ul>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
            Fecha de Baja *
          </label>
          <input
            type="date"
            required
            value={fechaBaja}
            onChange={(e) => setFechaBaja(e.target.value)}
            className={inputClass("w-full font-mono tabular-nums")}
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
            Motivo de Baja *
          </label>
          <input
            type="text"
            required
            value={motivoBaja}
            onChange={(e) => setMotivoBaja(e.target.value)}
            placeholder="Renuncia voluntaria, término de contrato..."
            className={inputClass("w-full")}
          />
        </div>
      </div>

      <label className="flex items-center gap-2 text-xs text-[#0F1F18] dark:text-[#FAFAFA]">
        <input
          type="checkbox"
          checked={confirmado}
          onChange={(e) => setConfirmado(e.target.checked)}
          className="rounded border-emerald-950/20 bg-white text-red-600 dark:border-white/20 dark:bg-[#18181B] dark:text-red-500"
        />
        Confirmo procesar la baja y propagar el cierre de salario, programación futura y congelamiento
        de préstamos.
      </label>

      <div className="flex justify-end">
        <button type="submit" disabled={saving || !confirmado} className={btnClass("danger")}>
          {saving ? "Procesando baja..." : "Ejecutar Baja con Propagación"}
        </button>
      </div>
    </form>
  );
}
