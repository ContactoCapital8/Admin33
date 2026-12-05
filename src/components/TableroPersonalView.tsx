import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRightLeft,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  GripVertical,
  History,
  MapPin,
  Search,
  UserCheck,
  Users,
  XCircle,
} from "lucide-react";
import { apiEtapa7 } from "../api/etapa7";
import type {
  CoberturaItem,
  EmpleadoTarjetaTablero,
  TableroDistribucion,
} from "../types/etapa7";
import { hoyIso, type PatronEmpleado } from "../types/nucleo";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import { SlideDrawer } from "./ui/SlideDrawer";
import {
  btnClass,
  cardClass,
  EmptyState,
  inputClass,
  LoadingBlock,
  selectClass,
  StatusBadge,
} from "./ui/primitives";
import { useToast } from "./ui/ToastContext";

interface Props {
  soloLectura: boolean;
  onRefreshShell: () => Promise<void>;
  onVerExpediente: (empleadoId: number) => void;
}

interface OperacionPendiente {
  empleado: EmpleadoTarjetaTablero;
  sucursalDestinoId: number;
  sucursalDestinoNombre: string;
}

function situacionTone(
  sit: EmpleadoTarjetaTablero["situacion_operativa"]
): "emerald" | "indigo" | "amber" | "red" {
  if (sit === "DISPONIBLE") return "emerald";
  if (sit === "CUBRIENDO_SUCURSAL") return "indigo";
  if (sit === "NO_DISPONIBLE") return "amber";
  return "red";
}

function situacionLabel(sit: EmpleadoTarjetaTablero["situacion_operativa"]): string {
  if (sit === "DISPONIBLE") return "Disponible";
  if (sit === "CUBRIENDO_SUCURSAL") return "Cobertura Externa";
  if (sit === "NO_DISPONIBLE") return "No Disponible";
  return "Baja";
}

export function TableroPersonalView({
  soloLectura,
  onRefreshShell,
  onVerExpediente,
}: Props) {
  const [tablero, setTablero] = useState<TableroDistribucion | null>(null);
  const [fechaRef, setFechaRef] = useState<string>(hoyIso());
  const [loading, setLoading] = useState(false);

  // Filtros
  const [filtroSucursal, setFiltroSucursal] = useState<number | "TODAS">("TODAS");
  const [filtroPatron, setFiltroPatron] = useState<"TODOS" | PatronEmpleado>("TODOS");
  const [filtroPuesto, setFiltroPuesto] = useState<string>("TODOS");
  const [filtroSituacion, setFiltroSituacion] = useState<string>("ACTIVOS_OPERATIVOS");
  const [busqueda, setBusqueda] = useState("");

  // Drag & Drop (basado en Pointer Events para compatibilidad 100% con WebView2) y operación pendiente
  const [dragState, setDragState] = useState<{
    emp: EmpleadoTarjetaTablero;
    startX: number;
    startY: number;
    x: number;
    y: number;
    active: boolean;
  } | null>(null);
  const [dragOverSucId, setDragOverSucId] = useState<number | null>(null);
  const justDraggedRef = useRef(false);
  const [operacionPendiente, setOperacionPendiente] = useState<OperacionPendiente | null>(null);

  // Formulario de confirmación de movimiento
  const [tipoMovimiento, setTipoMovimiento] = useState<"COBERTURA" | "PERMANENTE">("COBERTURA");
  const [fechaInicio, setFechaInicio] = useState<string>(hoyIso());
  const [fechaFin, setFechaFin] = useState<string>(hoyIso());
  const [puestoNuevo, setPuestoNuevo] = useState<string>("");
  const [patronNuevo, setPatronNuevo] = useState<PatronEmpleado>("CESAR");
  const [motivoMov, setMotivoMov] = useState<string>("");
  const [obsMov, setObsMov] = useState<string>("");
  const [savingMov, setSavingMov] = useState(false);

  // Inspección rápida y drawer de coberturas
  const [tarjetaInspeccion, setTarjetaInspeccion] = useState<EmpleadoTarjetaTablero | null>(null);
  const [drawerCoberturasOpen, setDrawerCoberturasOpen] = useState(false);
  const [cerrarCobTarget, setCerrarCobTarget] = useState<{
    cob: CoberturaItem;
    estado: "FINALIZADA" | "CANCELADA";
  } | null>(null);

  const { notifyError, notifySuccess } = useToast();

  const cargarTablero = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiEtapa7.obtenerTableroDistribucion(fechaRef);
      setTablero(data);
    } catch (err) {
      notifyError(err);
    } finally {
      setLoading(false);
    }
  }, [fechaRef, notifyError]);

  useEffect(() => {
    void cargarTablero();
  }, [cargarTablero]);

  const puestosDisponibles = useMemo(() => {
    if (!tablero) return [];
    const set = new Set<string>();
    for (const s of tablero.sucursales) {
      for (const t of s.tarjetas) {
        if (t.puesto.trim()) set.add(t.puesto.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [tablero]);

  const cumpleFiltrosTarjeta = useCallback(
    (t: EmpleadoTarjetaTablero): boolean => {
      if (filtroPatron !== "TODOS" && t.patron !== filtroPatron) return false;
      if (filtroPuesto !== "TODOS" && t.puesto !== filtroPuesto) return false;
      if (filtroSituacion === "ACTIVOS_OPERATIVOS" && t.estado_empleado === "BAJA") return false;
      if (
        filtroSituacion !== "TODOS" &&
        filtroSituacion !== "ACTIVOS_OPERATIVOS" &&
        t.situacion_operativa !== filtroSituacion
      ) {
        return false;
      }
      const q = busqueda.trim().toLowerCase();
      if (
        q &&
        !t.nombre_completo.toLowerCase().includes(q) &&
        !t.numero_empleado.toLowerCase().includes(q) &&
        !t.puesto.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    },
    [filtroPatron, filtroPuesto, filtroSituacion, busqueda]
  );

  const columnasFiltradas = useMemo(() => {
    if (!tablero) return [];
    return tablero.sucursales
      .filter((s) => filtroSucursal === "TODAS" || s.id === filtroSucursal)
      .map((s) => ({
        ...s,
        tarjetasVisibles: s.tarjetas.filter(cumpleFiltrosTarjeta),
        prestadosVisibles: s.personal_prestado_afuera.filter(cumpleFiltrosTarjeta),
      }));
  }, [tablero, filtroSucursal, cumpleFiltrosTarjeta]);

  const prepararOperacionDestino = useCallback(
    (emp: EmpleadoTarjetaTablero, destId: number, destNombre: string) => {
      if (soloLectura) {
        notifyError(
          "Tu rol CONSULTA no tiene permisos para mover o asignar coberturas de personal."
        );
        return;
      }
      if (emp.estado_empleado === "BAJA") {
        notifyError("No se puede mover ni asignar cobertura a un empleado dado de BAJA.");
        return;
      }
      if (emp.sucursal_adscripcion_id === destId && !emp.es_cobertura_externa) {
        return;
      }
      setTipoMovimiento(
        emp.sucursal_adscripcion_id === destId ? "PERMANENTE" : "COBERTURA"
      );
      setFechaInicio(fechaRef || hoyIso());
      setFechaFin(fechaRef || hoyIso());
      setPuestoNuevo(emp.puesto);
      setPatronNuevo(emp.patron);
      setMotivoMov("");
      setObsMov("");
      setOperacionPendiente({
        empleado: emp,
        sucursalDestinoId: destId,
        sucursalDestinoNombre: destNombre,
      });
    },
    [soloLectura, notifyError, fechaRef]
  );

  const detectarSucursalBajoPuntero = (clientX: number, clientY: number) => {
    const elems = document.elementsFromPoint(clientX, clientY);
    for (const el of elems) {
      const colEl = (el as HTMLElement).closest?.("[data-drop-sucursal-id]") as HTMLElement | null;
      if (colEl) {
        const sid = Number(colEl.dataset.dropSucursalId);
        const sname = colEl.dataset.dropSucursalNombre ?? "";
        if (!Number.isNaN(sid)) {
          return { id: sid, nombre: sname };
        }
      }
    }
    return null;
  };

  useEffect(() => {
    if (!dragState) return;
    const onMove = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
      const active = dragState.active || dist >= 6;
      setDragState((prev) =>
        prev ? { ...prev, x: e.clientX, y: e.clientY, active } : null
      );
      if (active) {
        const hit = detectarSucursalBajoPuntero(e.clientX, e.clientY);
        setDragOverSucId(hit ? hit.id : null);
      }
    };
    const onUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
      const wasActive = dragState.active || dist >= 6;
      const emp = dragState.emp;
      setDragState(null);
      setDragOverSucId(null);
      if (wasActive) {
        justDraggedRef.current = true;
        window.setTimeout(() => {
          justDraggedRef.current = false;
        }, 80);
        const hit = detectarSucursalBajoPuntero(e.clientX, e.clientY);
        if (hit) {
          prepararOperacionDestino(emp, hit.id, hit.nombre);
        }
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [dragState, prepararOperacionDestino]);

  const handleConfirmarMovimiento = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!operacionPendiente) return;
    setSavingMov(true);
    try {
      if (tipoMovimiento === "COBERTURA") {
        await apiEtapa7.registrarCoberturaSucursal({
          empleado_id: operacionPendiente.empleado.id,
          sucursal_destino_id: operacionPendiente.sucursalDestinoId,
          fecha_inicio: fechaInicio,
          fecha_fin: fechaFin,
          motivo: motivoMov,
          observaciones: obsMov,
        });
        notifySuccess(
          `Cobertura temporal registrada: ${operacionPendiente.empleado.nombre_completo} cubre ${operacionPendiente.sucursalDestinoNombre} conservando su adscripción a ${operacionPendiente.empleado.sucursal_adscripcion_nombre}.`
        );
      } else {
        await apiEtapa7.moverEmpleadoPermanente({
          empleado_id: operacionPendiente.empleado.id,
          sucursal_destino_id: operacionPendiente.sucursalDestinoId,
          puesto_nuevo:
            puestoNuevo.trim() !== operacionPendiente.empleado.puesto
              ? puestoNuevo.trim()
              : null,
          patron_nuevo:
            patronNuevo !== operacionPendiente.empleado.patron ? patronNuevo : null,
          fecha_movimiento: fechaInicio,
          motivo: motivoMov,
          observaciones: obsMov,
        });
        notifySuccess(
          `Movimiento permanente aplicado: ${operacionPendiente.empleado.nombre_completo} ahora pertenece a ${operacionPendiente.sucursalDestinoNombre}.`
        );
      }
      setOperacionPendiente(null);
      await cargarTablero();
      await onRefreshShell();
    } catch (err) {
      notifyError(err);
    } finally {
      setSavingMov(false);
    }
  };

  const ejecutarCerrarCobertura = async (motivo: string) => {
    if (!cerrarCobTarget) return;
    setSavingMov(true);
    try {
      await apiEtapa7.cerrarCoberturaSucursal(
        cerrarCobTarget.cob.id,
        cerrarCobTarget.estado,
        motivo
      );
      notifySuccess(
        `Cobertura de ${cerrarCobTarget.cob.nombre_completo} marcada como ${cerrarCobTarget.estado}.`
      );
      setCerrarCobTarget(null);
      setTarjetaInspeccion(null);
      await cargarTablero();
      await onRefreshShell();
    } catch (err) {
      notifyError(err);
    } finally {
      setSavingMov(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* KPIs y controles superiores */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className={cardClass("p-3.5 flex items-center justify-between")}>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
              Personal Activo
            </div>
            <div className="text-xl font-semibold text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums mt-0.5">
              {tablero?.total_empleados_activos ?? 0}
            </div>
          </div>
          <Users className="w-5 h-5 text-emerald-600 dark:text-indigo-400" />
        </div>

        <div className={cardClass("p-3.5 flex items-center justify-between")}>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
              En Cobertura Temporal
            </div>
            <div className="text-xl font-semibold text-teal-700 dark:text-indigo-300 tabular-nums mt-0.5">
              {tablero?.total_en_cobertura ?? 0}
            </div>
          </div>
          <ArrowRightLeft className="w-5 h-5 text-teal-600 dark:text-indigo-400" />
        </div>

        <div className={cardClass("p-3.5 flex items-center justify-between")}>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
              No Disponibles Hoy
            </div>
            <div className="text-xl font-semibold text-amber-700 dark:text-amber-300 tabular-nums mt-0.5">
              {tablero?.total_no_disponibles ?? 0}
            </div>
          </div>
          <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400" />
        </div>

        <div className={cardClass("p-3.5 flex items-center justify-between")}>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
              Sucursales Activas
            </div>
            <div className="text-xl font-semibold text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums mt-0.5">
              {tablero?.sucursales.filter((s) => s.activa).length ?? 0}
            </div>
          </div>
          <Building2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
        </div>
      </div>

      {/* Barra de filtros */}
      <div className={`${cardClass("p-3.5")} flex flex-wrap items-center justify-between gap-2.5`}>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#52635B] dark:text-[#A1A1AA] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar empleado o puesto..."
              className={inputClass("w-52 pl-8 text-xs")}
            />
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <Calendar className="w-3.5 h-3.5 text-[#52635B] dark:text-[#A1A1AA]" />
            <input
              type="date"
              value={fechaRef}
              onChange={(e) => setFechaRef(e.target.value)}
              className={inputClass("font-mono text-xs tabular-nums")}
              title="Fecha de evaluación de coberturas"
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
            {(tablero?.sucursales ?? []).map((s) => (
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
            <option value="TODOS">Patrón: Todos</option>
            <option value="CESAR">CESAR</option>
            <option value="ROCIO">ROCIO</option>
          </select>

          <select
            value={filtroPuesto}
            onChange={(e) => setFiltroPuesto(e.target.value)}
            className={selectClass("text-xs")}
          >
            <option value="TODOS">Todos los puestos</option>
            {puestosDisponibles.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            value={filtroSituacion}
            onChange={(e) => setFiltroSituacion(e.target.value)}
            className={selectClass("text-xs")}
          >
            <option value="ACTIVOS_OPERATIVOS">Solo Activos</option>
            <option value="DISPONIBLE">Solo Disponibles</option>
            <option value="CUBRIENDO_SUCURSAL">Solo Cobertura Externa</option>
            <option value="NO_DISPONIBLE">Solo No Disponibles</option>
            <option value="BAJA">Solo Bajas</option>
            <option value="TODOS">Todos (incl. Bajas)</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => setDrawerCoberturasOpen(true)}
          className={btnClass("secondary", "sm")}
        >
          <Clock className="w-3.5 h-3.5" />
          Coberturas ({tablero?.coberturas_activas_y_programadas.length ?? 0})
        </button>
      </div>

      {!soloLectura && (
        <div className="rounded-lg border border-emerald-500/20 bg-emerald-50/70 dark:border-indigo-500/25 dark:bg-indigo-500/10 px-3.5 py-2 text-xs text-emerald-900 dark:text-indigo-200 flex items-center justify-between gap-2">
          <span>
            Arrastra la tarjeta de un empleado activo hacia otra sucursal para registrar una{" "}
            <strong>cobertura temporal</strong> o un <strong>movimiento permanente</strong> (con
            previsualización previa).
          </span>
        </div>
      )}

      {/* Tablero Kanban horizontal de sucursales */}
      {loading && !tablero ? (
        <LoadingBlock text="Cargando tablero visual de personal..." />
      ) : columnasFiltradas.length === 0 ? (
        <div className={cardClass()}>
          <EmptyState
            title="Sin sucursales para mostrar"
            description="Crea al menos una sucursal activa para visualizar la distribución del personal."
          />
        </div>
      ) : (
        <div className="flex gap-4 overflow-x-auto pb-3 items-start">
          {columnasFiltradas.map((col) => {
            const isOver = dragOverSucId === col.id;
            const pctDisp =
              col.tarjetas.length > 0
                ? Math.round((col.disponibles_count / col.tarjetas.length) * 100)
                : 0;
            return (
              <div
                key={col.id}
                data-drop-sucursal-id={col.id}
                data-drop-sucursal-nombre={col.nombre}
                className={`w-[320px] shrink-0 rounded-xl border transition-all flex flex-col max-h-[72vh] ${
                  isOver
                    ? "border-emerald-500 ring-2 ring-emerald-500/30 bg-emerald-50/70 dark:border-indigo-400 dark:ring-indigo-500/30 dark:bg-indigo-500/10"
                    : "border-emerald-950/10 bg-gradient-to-b from-white to-[#FAFEFC] dark:border-white/10 dark:bg-none dark:bg-[#111114] shadow-sm shadow-emerald-950/5 dark:shadow-none"
                }`}
              >
                {/* Encabezado de columna sucursal */}
                <div className="p-3.5 border-b border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5]/80 dark:bg-[#18181B]/70 rounded-t-xl space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white border border-emerald-950/10 text-emerald-700 dark:bg-[#09090B] dark:border-white/10 dark:text-indigo-300">
                          {col.codigo}
                        </span>
                        <h3 className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA] truncate">
                          {col.nombre}
                        </h3>
                      </div>
                      {col.direccion && (
                        <p className="text-[11px] text-[#52635B] dark:text-[#A1A1AA] truncate mt-0.5 flex items-center gap-1">
                          <MapPin className="w-3 h-3 shrink-0" />
                          {col.direccion}
                        </p>
                      )}
                    </div>
                    {!col.activa && <StatusBadge tone="red">Inactiva</StatusBadge>}
                  </div>

                  {/* Indicadores de distribución */}
                  <div className="grid grid-cols-3 gap-1.5 text-[11px] tabular-nums">
                    <div className="rounded-md bg-white/90 dark:bg-[#09090B]/70 border border-emerald-950/10 dark:border-white/10 px-2 py-1 text-center">
                      <div className="text-[10px] text-[#52635B] dark:text-[#A1A1AA]">Adscritos</div>
                      <div className="font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                        {col.adscritos_count}
                      </div>
                    </div>
                    <div className="rounded-md bg-white/90 dark:bg-[#09090B]/70 border border-emerald-950/10 dark:border-white/10 px-2 py-1 text-center">
                      <div className="text-[10px] text-[#52635B] dark:text-[#A1A1AA]">Cobertura</div>
                      <div className="font-semibold text-teal-700 dark:text-indigo-300">
                        +{col.cubriendo_aqui_count}
                      </div>
                    </div>
                    <div className="rounded-md bg-white/90 dark:bg-[#09090B]/70 border border-emerald-950/10 dark:border-white/10 px-2 py-1 text-center">
                      <div className="text-[10px] text-[#52635B] dark:text-[#A1A1AA]">Disp.</div>
                      <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                        {col.disponibles_count}
                      </div>
                    </div>
                  </div>

                  <div className="h-1.5 w-full rounded-full bg-emerald-950/10 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-emerald-500 to-teal-500 dark:from-indigo-500 dark:to-emerald-500 transition-all"
                      style={{ width: `${pctDisp}%` }}
                    />
                  </div>
                </div>

                {/* Lista de tarjetas de empleados presentes en esta sucursal */}
                <div className="p-2.5 space-y-2 overflow-y-auto flex-1">
                  {col.tarjetasVisibles.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-emerald-950/15 dark:border-white/10 p-5 text-center text-xs text-[#52635B] dark:text-[#A1A1AA]">
                      {isOver ? "Suelta aquí para asignar movimiento" : "Sin tarjetas con los filtros actuales"}
                    </div>
                  ) : (
                    col.tarjetasVisibles.map((t) => {
                      const canDrag = !soloLectura && t.estado_empleado === "ACTIVO";
                      const isDraggingThis = Boolean(dragState?.active && dragState.emp.id === t.id);
                      return (
                        <div
                          key={t.id}
                          onPointerDown={(e) => {
                            if (!canDrag || e.button !== 0) return;
                            if ((e.target as HTMLElement).closest("button, a, input, select")) {
                              return;
                            }
                            setDragState({
                              emp: t,
                              startX: e.clientX,
                              startY: e.clientY,
                              x: e.clientX,
                              y: e.clientY,
                              active: false,
                            });
                          }}
                          onClick={() => {
                            if (justDraggedRef.current) return;
                            setTarjetaInspeccion(t);
                          }}
                          className={`rounded-lg border p-3 space-y-2 transition select-none touch-none ${
                            canDrag ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
                          } ${
                            t.es_cobertura_externa
                              ? "border-teal-500/35 bg-teal-50/70 hover:border-teal-500/60 dark:border-indigo-500/40 dark:bg-indigo-500/10"
                              : "border-emerald-950/10 bg-white hover:border-emerald-500/40 dark:border-white/10 dark:bg-[#18181B]/70 dark:hover:border-white/25"
                          } ${isDraggingThis ? "opacity-40 scale-[0.98]" : ""}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                {canDrag && (
                                  <GripVertical className="w-3.5 h-3.5 text-[#52635B]/60 dark:text-zinc-500 shrink-0" />
                                )}
                                <span className="font-mono text-[11px] text-emerald-700 dark:text-indigo-400 tabular-nums">
                                  {t.numero_empleado}
                                </span>
                                <span className="text-xs font-semibold text-[#0F1F18] dark:text-[#FAFAFA] truncate">
                                  {t.nombre_completo}
                                </span>
                              </div>
                              <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA] mt-0.5 truncate">
                                {t.puesto} · <span className="font-medium">{t.patron}</span>
                              </div>
                            </div>

                            <StatusBadge tone={situacionTone(t.situacion_operativa)}>
                              {situacionLabel(t.situacion_operativa)}
                            </StatusBadge>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] pt-1 border-t border-emerald-950/[0.06] dark:border-white/5">
                            <span className="text-[#52635B] dark:text-[#A1A1AA] truncate">
                              Adscripción:{" "}
                              <strong className="text-[#0F1F18] dark:text-[#FAFAFA]">
                                {t.sucursal_adscripcion_nombre}
                              </strong>
                            </span>
                            {t.es_cobertura_externa && t.cobertura_activa && (
                              <span className="font-mono text-teal-700 dark:text-indigo-300 tabular-nums">
                                Hasta {t.cobertura_activa.fecha_fin}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}

                  {/* Referencia discreta de personal propio cubriendo afuera */}
                  {col.prestadosVisibles.length > 0 && (
                    <div className="pt-2 mt-2 border-t border-dashed border-emerald-950/15 dark:border-white/10 space-y-1.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
                        Cubriendo otra sucursal ({col.prestadosVisibles.length})
                      </div>
                      {col.prestadosVisibles.map((p) => (
                        <button
                          key={`away-${p.id}`}
                          type="button"
                          onClick={() => setTarjetaInspeccion(p)}
                          className="w-full text-left rounded-md border border-dashed border-teal-500/30 bg-[#F2FAF5]/60 dark:border-indigo-500/30 dark:bg-indigo-500/5 px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2 hover:bg-teal-50 dark:hover:bg-indigo-500/10"
                        >
                          <span className="truncate text-[#0F1F18] dark:text-[#FAFAFA]">
                            {p.numero_empleado} {p.nombre_completo}
                          </span>
                          <span className="font-mono text-[10px] text-teal-700 dark:text-indigo-300 shrink-0">
                            → {p.sucursal_operativa_nombre}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Drawer de inspección rápida del empleado sin salir del tablero */}
      <SlideDrawer
        open={tarjetaInspeccion !== null}
        title={
          tarjetaInspeccion
            ? `${tarjetaInspeccion.numero_empleado} — ${tarjetaInspeccion.nombre_completo}`
            : "Detalle de personal"
        }
        subtitle={
          tarjetaInspeccion
            ? `${tarjetaInspeccion.puesto} · Patrón ${tarjetaInspeccion.patron}`
            : undefined
        }
        onClose={() => setTarjetaInspeccion(null)}
      >
        {tarjetaInspeccion && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg border border-emerald-950/10 bg-[#F7FCF9] dark:border-white/10 dark:bg-[#18181B] p-3">
                <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                  Sucursal de adscripción
                </div>
                <div className="font-semibold text-[#0F1F18] dark:text-[#FAFAFA] mt-0.5">
                  {tarjetaInspeccion.sucursal_adscripcion_nombre}
                </div>
              </div>
              <div className="rounded-lg border border-emerald-950/10 bg-[#F7FCF9] dark:border-white/10 dark:bg-[#18181B] p-3">
                <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                  Ubicación operativa ({fechaRef})
                </div>
                <div className="font-semibold text-[#0F1F18] dark:text-[#FAFAFA] mt-0.5">
                  {tarjetaInspeccion.sucursal_operativa_nombre}
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-emerald-950/10 dark:border-white/10 p-3 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[#52635B] dark:text-[#A1A1AA]">Situación operativa:</span>
                <StatusBadge tone={situacionTone(tarjetaInspeccion.situacion_operativa)}>
                  {situacionLabel(tarjetaInspeccion.situacion_operativa)}
                </StatusBadge>
              </div>
              <p className="text-[#0F1F18] dark:text-[#FAFAFA] pt-1">
                {tarjetaInspeccion.motivo_situacion_corto}
              </p>
            </div>

            {tarjetaInspeccion.cobertura_activa && (
              <div className="rounded-lg border border-teal-500/30 bg-teal-50/70 dark:border-indigo-500/30 dark:bg-indigo-500/10 p-3.5 text-xs space-y-2">
                <div className="font-semibold text-teal-900 dark:text-indigo-200 flex items-center gap-1.5">
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  Cobertura temporal activa
                </div>
                <div className="text-[#0F1F18] dark:text-[#FAFAFA] space-y-1 tabular-nums">
                  <div>
                    Origen: <strong>{tarjetaInspeccion.cobertura_activa.sucursal_origen_nombre}</strong>{" "}
                    → Destino:{" "}
                    <strong>{tarjetaInspeccion.cobertura_activa.sucursal_destino_nombre}</strong>
                  </div>
                  <div>
                    Vigencia: {tarjetaInspeccion.cobertura_activa.fecha_inicio} al{" "}
                    {tarjetaInspeccion.cobertura_activa.fecha_fin}
                  </div>
                  <div>Motivo: {tarjetaInspeccion.cobertura_activa.motivo}</div>
                  {tarjetaInspeccion.cobertura_activa.observaciones && (
                    <div>Obs: {tarjetaInspeccion.cobertura_activa.observaciones}</div>
                  )}
                  <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                    Registró: {tarjetaInspeccion.cobertura_activa.usuario_responsable}
                  </div>
                </div>
                {!soloLectura && (
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        setCerrarCobTarget({
                          cob: tarjetaInspeccion.cobertura_activa!,
                          estado: "FINALIZADA",
                        })
                      }
                      className={btnClass("primary", "sm")}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Finalizar cobertura
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCerrarCobTarget({
                          cob: tarjetaInspeccion.cobertura_activa!,
                          estado: "CANCELADA",
                        })
                      }
                      className={btnClass("danger", "sm")}
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Cancelar
                    </button>
                  </div>
                )}
              </div>
            )}

            {!soloLectura && tarjetaInspeccion.estado_empleado === "ACTIVO" && tablero && (
              <div className="pt-2 border-t border-emerald-950/10 dark:border-white/10 space-y-2">
                <div className="text-xs font-medium text-[#52635B] dark:text-[#A1A1AA]">
                  Mover o asignar cobertura hacia otra sucursal:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {tablero.sucursales
                    .filter((s) => s.activa && s.id !== tarjetaInspeccion.sucursal_adscripcion_id)
                    .map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          const targetEmp = tarjetaInspeccion;
                          setTarjetaInspeccion(null);
                          prepararOperacionDestino(targetEmp, s.id, s.nombre);
                        }}
                        className={btnClass("secondary", "sm")}
                      >
                        <ArrowRightLeft className="w-3 h-3" />
                        {s.nombre}
                      </button>
                    ))}
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-emerald-950/10 dark:border-white/10 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  const id = tarjetaInspeccion.id;
                  setTarjetaInspeccion(null);
                  onVerExpediente(id);
                }}
                className={btnClass("primary")}
              >
                <History className="w-4 h-4" />
                Abrir Expediente Histórico
              </button>
            </div>
          </div>
        )}
      </SlideDrawer>

      {/* Drawer de previsualización y confirmación de movimiento pendiente */}
      <SlideDrawer
        open={operacionPendiente !== null}
        title="Confirmar Movimiento de Personal"
        subtitle={
          operacionPendiente
            ? `${operacionPendiente.empleado.numero_empleado} — ${operacionPendiente.empleado.nombre_completo}`
            : undefined
        }
        onClose={() => !savingMov && setOperacionPendiente(null)}
      >
        {operacionPendiente && (
          <form onSubmit={(e) => void handleConfirmarMovimiento(e)} className="space-y-4">
            <div className="rounded-lg border border-emerald-950/10 bg-[#F2FAF5]/80 dark:border-white/10 dark:bg-[#18181B] p-3.5 text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[#52635B] dark:text-[#A1A1AA]">Adscripción actual:</span>
                <strong className="text-[#0F1F18] dark:text-[#FAFAFA]">
                  {operacionPendiente.empleado.sucursal_adscripcion_nombre}
                </strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#52635B] dark:text-[#A1A1AA]">Sucursal destino:</span>
                <strong className="text-emerald-700 dark:text-indigo-300">
                  {operacionPendiente.sucursalDestinoNombre}
                </strong>
              </div>
            </div>

            <div>
              <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1.5">
                Tipo de operación *
              </label>
              <div className="grid grid-cols-1 gap-2">
                {operacionPendiente.empleado.sucursal_adscripcion_id !==
                  operacionPendiente.sucursalDestinoId && (
                  <label
                    className={`rounded-lg border p-3 cursor-pointer transition text-xs ${
                      tipoMovimiento === "COBERTURA"
                        ? "border-emerald-500 bg-emerald-50/70 dark:border-indigo-500 dark:bg-indigo-500/10"
                        : "border-emerald-950/10 dark:border-white/10"
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                      <input
                        type="radio"
                        name="tipoMov"
                        checked={tipoMovimiento === "COBERTURA"}
                        onChange={() => setTipoMovimiento("COBERTURA")}
                      />
                      Cobertura Temporal (conserva adscripción)
                    </div>
                    <p className="text-[11px] text-[#52635B] dark:text-[#A1A1AA] mt-1 pl-5">
                      Aparecerá trabajando temporalmente en {operacionPendiente.sucursalDestinoNombre},
                      pero seguirá perteneciendo administrativamente a{" "}
                      {operacionPendiente.empleado.sucursal_adscripcion_nombre}.
                    </p>
                  </label>
                )}

                <label
                  className={`rounded-lg border p-3 cursor-pointer transition text-xs ${
                    tipoMovimiento === "PERMANENTE"
                      ? "border-emerald-500 bg-emerald-50/70 dark:border-indigo-500 dark:bg-indigo-500/10"
                      : "border-emerald-950/10 dark:border-white/10"
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                    <input
                      type="radio"
                      name="tipoMov"
                      checked={tipoMovimiento === "PERMANENTE"}
                      onChange={() => setTipoMovimiento("PERMANENTE")}
                    />
                    Cambio Permanente de Adscripción
                  </div>
                  <p className="text-[11px] text-[#52635B] dark:text-[#A1A1AA] mt-1 pl-5">
                    Actualiza su sucursal oficial y registra el traslado permanente conservando toda
                    su trayectoria en el expediente histórico.
                  </p>
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                  {tipoMovimiento === "COBERTURA" ? "Fecha de inicio *" : "Fecha efectiva *"}
                </label>
                <input
                  type="date"
                  required
                  value={fechaInicio}
                  onChange={(e) => setFechaInicio(e.target.value)}
                  className={inputClass("w-full font-mono tabular-nums")}
                />
              </div>

              {tipoMovimiento === "COBERTURA" && (
                <div>
                  <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    Fecha de término *
                  </label>
                  <input
                    type="date"
                    required
                    value={fechaFin}
                    onChange={(e) => setFechaFin(e.target.value)}
                    className={inputClass("w-full font-mono tabular-nums")}
                  />
                </div>
              )}
            </div>

            {tipoMovimiento === "PERMANENTE" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    Puesto en destino
                  </label>
                  <input
                    type="text"
                    value={puestoNuevo}
                    onChange={(e) => setPuestoNuevo(e.target.value)}
                    className={inputClass("w-full")}
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    Patrón
                  </label>
                  <select
                    value={patronNuevo}
                    onChange={(e) => setPatronNuevo(e.target.value as PatronEmpleado)}
                    className={`${selectClass()} w-full`}
                  >
                    <option value="CESAR">CESAR</option>
                    <option value="ROCIO">ROCIO</option>
                  </select>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                Motivo del movimiento *
              </label>
              <input
                type="text"
                required
                value={motivoMov}
                onChange={(e) => setMotivoMov(e.target.value)}
                placeholder="Ej. Apoyo por incapacidad, refuerzo fin de semana, ascenso..."
                className={inputClass("w-full")}
              />
            </div>

            <div>
              <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                Observaciones
              </label>
              <textarea
                rows={3}
                value={obsMov}
                onChange={(e) => setObsMov(e.target.value)}
                placeholder="Detalles administrativos opcionales..."
                className={inputClass("w-full")}
              />
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-emerald-950/10 dark:border-white/10">
              <button
                type="button"
                disabled={savingMov}
                onClick={() => setOperacionPendiente(null)}
                className={btnClass("secondary")}
              >
                Cancelar
              </button>
              <button type="submit" disabled={savingMov} className={btnClass("primary")}>
                <UserCheck className="w-4 h-4" />
                {savingMov ? "Aplicando..." : "Confirmar Operación"}
              </button>
            </div>
          </form>
        )}
      </SlideDrawer>

      {/* Drawer de listado de coberturas activas y programadas */}
      <SlideDrawer
        open={drawerCoberturasOpen}
        title="Coberturas Temporales Activas y Programadas"
        subtitle="Control administrativo de apoyos entre sucursales"
        onClose={() => setDrawerCoberturasOpen(false)}
      >
        {!tablero || tablero.coberturas_activas_y_programadas.length === 0 ? (
          <EmptyState
            title="Sin coberturas abiertas"
            description="Arrastra una tarjeta de empleado hacia otra sucursal para registrar una cobertura temporal."
          />
        ) : (
          <div className="space-y-2.5">
            {tablero.coberturas_activas_y_programadas.map((c) => (
              <div
                key={c.id}
                className="rounded-lg border border-emerald-950/10 bg-[#F7FCF9] dark:border-white/10 dark:bg-[#18181B] p-3 text-xs space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                    {c.numero_empleado} — {c.nombre_completo}
                  </span>
                  <StatusBadge tone={c.estado === "ACTIVA" ? "indigo" : "amber"}>
                    {c.estado}
                  </StatusBadge>
                </div>
                <div className="text-[#52635B] dark:text-[#A1A1AA]">
                  De <strong>{c.sucursal_origen_nombre}</strong> a{" "}
                  <strong className="text-emerald-700 dark:text-indigo-300">
                    {c.sucursal_destino_nombre}
                  </strong>
                </div>
                <div className="font-mono text-[11px] text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                  {c.fecha_inicio} → {c.fecha_fin} · {c.motivo}
                </div>
                {!soloLectura && (
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setCerrarCobTarget({ cob: c, estado: "FINALIZADA" })}
                      className={btnClass("primary", "sm")}
                    >
                      Finalizar
                    </button>
                    <button
                      type="button"
                      onClick={() => setCerrarCobTarget({ cob: c, estado: "CANCELADA" })}
                      className={btnClass("danger", "sm")}
                    >
                      Cancelar
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </SlideDrawer>

      <ConfirmDialog
        open={cerrarCobTarget !== null}
        title={
          cerrarCobTarget?.estado === "FINALIZADA"
            ? "Finalizar cobertura temporal"
            : "Cancelar cobertura temporal"
        }
        tone={cerrarCobTarget?.estado === "FINALIZADA" ? "warning" : "danger"}
        confirmLabel="Confirmar"
        requireMotivo
        motivoLabel="Motivo"
        motivoPlaceholder="Ej. Concluyó el reemplazo o regresó el titular..."
        busy={savingMov}
        description={
          cerrarCobTarget
            ? `El empleado ${cerrarCobTarget.cob.nombre_completo} regresará visualmente a su sucursal de adscripción (${cerrarCobTarget.cob.sucursal_origen_nombre}).`
            : ""
        }
        onCancel={() => setCerrarCobTarget(null)}
        onConfirm={(motivo) => void ejecutarCerrarCobertura(motivo)}
      />

      {dragState?.active && (
        <div
          className="fixed pointer-events-none z-50 w-[280px] rounded-lg border-2 border-emerald-500 dark:border-indigo-400 bg-white/95 dark:bg-[#111114]/95 shadow-2xl p-2.5 space-y-1 opacity-95"
          style={{
            left: dragState.x + 14,
            top: dragState.y + 14,
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] text-emerald-700 dark:text-indigo-400">
              {dragState.emp.numero_empleado}
            </span>
            <span className="text-[10px] font-medium text-[#52635B] dark:text-[#A1A1AA]">
              Suelta en sucursal destino
            </span>
          </div>
          <div className="text-xs font-semibold text-[#0F1F18] dark:text-[#FAFAFA] truncate">
            {dragState.emp.nombre_completo}
          </div>
          <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA] truncate">
            {dragState.emp.puesto} · Adscrito: {dragState.emp.sucursal_adscripcion_nombre}
          </div>
        </div>
      )}
    </div>
  );
}
