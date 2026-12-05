import {
  AlertTriangle,
  CalendarCheck,
  CalendarDays,
  Check,
  Clock,
  Edit3,
  FileCheck2,
  Palmtree,
  Plus,
  RefreshCw,
  Search,
  Send,
  UserCheck,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiEtapa8 } from "../api/etapa8";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import { btnClass, cardClass, inputClass, selectClass, StatusBadge } from "./ui/primitives";
import { useToast } from "./ui/ToastContext";
import type { Periodo } from "../types/etapa2";
import type {
  SaldoVacacionesEmpleado,
  TableroVacacionesResumen,
  VacacionPlanDetalle,
} from "../types/etapa8";
import type { EmpleadoResumen, Sucursal } from "../types/nucleo";

interface VacacionesViewProps {
  sucursales: Sucursal[];
  empleados: EmpleadoResumen[];
  periodos: Periodo[];
  soloLectura?: boolean;
  onVerExpediente?: (empleadoId: number) => void;
  onDataChanged?: () => void;
}

type TabVacaciones = "PLANES" | "TIMELINE" | "SALDOS";

const MESES_CORTOS = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];

function contarDiasRango(inicioIso: string, finIso: string, excluirDomingos: boolean): number {
  if (!inicioIso || !finIso || finIso < inicioIso) return 0;
  const [yi, mi, di] = inicioIso.split("-").map(Number);
  const [yf, mf, df] = finIso.split("-").map(Number);
  const cur = new Date(yi, (mi || 1) - 1, di || 1);
  const end = new Date(yf, (mf || 1) - 1, df || 1);
  let count = 0;
  let guard = 0;
  while (cur <= end && guard < 400) {
    if (!excluirDomingos || cur.getDay() !== 0) {
      count++;
    }
    cur.setDate(cur.getDate() + 1);
    guard++;
  }
  return Math.max(1, count);
}

function tonoEstadoVac(estado: string): "emerald" | "indigo" | "amber" | "red" | "neutral" {
  switch (estado) {
    case "APROBADA":
    case "COMPLETADA":
      return "emerald";
    case "EN_CURSO":
      return "indigo";
    case "PROGRAMADA":
      return "amber";
    case "CANCELADA":
      return "red";
    default:
      return "neutral";
  }
}

export function VacacionesView({
  sucursales,
  empleados,
  periodos,
  soloLectura = false,
  onVerExpediente,
  onDataChanged,
}: VacacionesViewProps) {
  const anioActual = new Date().getFullYear();
  const mesActual = new Date().getMonth();

  const [tab, setTab] = useState<TabVacaciones>("PLANES");
  const [anio, setAnio] = useState<number>(anioActual);
  const [mesTimeline, setMesTimeline] = useState<number>(mesActual);
  const [sucursalFiltro, setSucursalFiltro] = useState<number | "">("");
  const [estadoFiltro, setEstadoFiltro] = useState<string>("ACTIVAS");
  const [busqueda, setBusqueda] = useState("");

  const [resumen, setResumen] = useState<TableroVacacionesResumen | null>(null);
  const [cargando, setCargando] = useState(false);

  // Modal Programar / Reprogramar
  const [modalOpen, setModalOpen] = useState(false);
  const [reprogPlan, setReprogPlan] = useState<VacacionPlanDetalle | null>(null);
  const [formEmpId, setFormEmpId] = useState<number | "">("");
  const [formFechaIni, setFormFechaIni] = useState(`${anioActual}-07-01`);
  const [formFechaFin, setFormFechaFin] = useState(`${anioActual}-07-06`);
  const [excluirDomingos, setExcluirDomingos] = useState(true);
  const [formDias, setFormDias] = useState<number>(5);
  const [formCubiertoPor, setFormCubiertoPor] = useState<number | "">("");
  const [formPrima, setFormPrima] = useState(false);
  const [formAprobarInmediato, setFormAprobarInmediato] = useState(false);
  const [formMotivo, setFormMotivo] = useState("Periodo vacacional");
  const [formObs, setFormObs] = useState("");
  const [guardando, setGuardando] = useState(false);

  // Modal Sincronizar a Pre-nómina
  const [syncPlan, setSyncPlan] = useState<VacacionPlanDetalle | null>(null);
  const [syncPeriodoId, setSyncPeriodoId] = useState<number | "">("");
  const [sincronizando, setSincronizando] = useState(false);

  // Confirmar cancelación
  const [cancelarPlan, setCancelarPlan] = useState<VacacionPlanDetalle | null>(null);

  const { notifyError, notifySuccess } = useToast();

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const res = await apiEtapa8.obtenerPlanificacionVacaciones(
        anio,
        sucursalFiltro === "" ? null : sucursalFiltro
      );
      setResumen(res);
    } catch (err) {
      notifyError(err);
    } finally {
      setCargando(false);
    }
  }, [anio, sucursalFiltro, notifyError]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const periodosBorrador = useMemo(
    () => periodos.filter((p) => p.estado === "BORRADOR"),
    [periodos]
  );

  const planesFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return (resumen?.planes ?? []).filter((p) => {
      if (estadoFiltro === "ACTIVAS" && p.estado === "CANCELADA") return false;
      if (estadoFiltro !== "ACTIVAS" && estadoFiltro !== "TODOS" && p.estado !== estadoFiltro) {
        return false;
      }
      if (q) {
        const hay = `${p.numero_empleado} ${p.nombre_completo} ${p.sucursal_nombre} ${p.motivo} ${p.puesto}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [resumen, estadoFiltro, busqueda]);

  const saldosFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return (resumen?.saldos ?? []).filter((s) => {
      if (!q) return true;
      return `${s.numero_empleado} ${s.nombre_completo} ${s.sucursal_nombre} ${s.puesto}`
        .toLowerCase()
        .includes(q);
    });
  }, [resumen, busqueda]);

  const saldoSeleccionadoModal: SaldoVacacionesEmpleado | null = useMemo(() => {
    const eid = reprogPlan ? reprogPlan.empleado_id : formEmpId === "" ? null : Number(formEmpId);
    if (!eid || !resumen) return null;
    return resumen.saldos.find((s) => s.empleado_id === eid) ?? null;
  }, [reprogPlan, formEmpId, resumen]);

  // Detección en vivo de traslape en la misma sucursal dentro del formulario
  const traslapesEnModal = useMemo(() => {
    const eid = reprogPlan ? reprogPlan.empleado_id : formEmpId === "" ? null : Number(formEmpId);
    if (!eid || !resumen || !formFechaIni || !formFechaFin || formFechaFin < formFechaIni) {
      return [];
    }
    const emp = empleados.find((e) => e.id === eid);
    if (!emp) return [];
    return resumen.planes.filter(
      (p) =>
        p.estado !== "CANCELADA" &&
        p.id !== reprogPlan?.id &&
        p.empleado_id !== eid &&
        p.sucursal_id === emp.sucursal_id &&
        p.fecha_inicio <= formFechaFin &&
        p.fecha_fin >= formFechaIni
    );
  }, [reprogPlan, formEmpId, resumen, formFechaIni, formFechaFin, empleados]);

  const abrirProgramar = (empPreset?: number) => {
    if (soloLectura) return;
    const ini = `${anio}-${String(mesActual + 1).padStart(2, "0")}-01`;
    const fin = `${anio}-${String(mesActual + 1).padStart(2, "0")}-06`;
    setReprogPlan(null);
    setFormEmpId(empPreset ?? "");
    setFormFechaIni(ini);
    setFormFechaFin(fin);
    setExcluirDomingos(true);
    setFormDias(contarDiasRango(ini, fin, true));
    setFormCubiertoPor("");
    setFormPrima(false);
    setFormAprobarInmediato(false);
    setFormMotivo("Periodo vacacional");
    setFormObs("");
    setModalOpen(true);
  };

  const abrirReprogramar = (p: VacacionPlanDetalle) => {
    if (soloLectura) return;
    setReprogPlan(p);
    setFormEmpId(p.empleado_id);
    setFormFechaIni(p.fecha_inicio);
    setFormFechaFin(p.fecha_fin);
    setFormDias(p.dias_solicitados);
    setFormCubiertoPor(p.cubierto_por_empleado_id ?? "");
    setFormObs(p.observaciones);
    setModalOpen(true);
  };

  const recalcularDias = (ini: string, fin: string, exclDom: boolean) => {
    if (ini && fin && fin >= ini) {
      setFormDias(contarDiasRango(ini, fin, exclDom));
    }
  };

  const handleGuardarPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setGuardando(true);
    try {
      if (reprogPlan) {
        await apiEtapa8.reprogramarVacaciones({
          id: reprogPlan.id,
          fecha_inicio: formFechaIni,
          fecha_fin: formFechaFin,
          dias_solicitados: Number(formDias),
          cubierto_por_empleado_id: formCubiertoPor === "" ? null : Number(formCubiertoPor),
          observaciones: formObs,
        });
        notifySuccess("Vacaciones reprogramadas y actualizadas en el expediente.");
      } else {
        await apiEtapa8.programarVacaciones({
          empleado_id: Number(formEmpId),
          fecha_inicio: formFechaIni,
          fecha_fin: formFechaFin,
          dias_solicitados: Number(formDias),
          prima_vacacional_incluida: formPrima,
          aprobar_inmediato: formAprobarInmediato,
          cubierto_por_empleado_id: formCubiertoPor === "" ? null : Number(formCubiertoPor),
          motivo: formMotivo,
          observaciones: formObs,
        });
        notifySuccess("Periodo vacacional programado correctamente.");
      }
      setModalOpen(false);
      await cargar();
      onDataChanged?.();
    } catch (err) {
      notifyError(err);
    } finally {
      setGuardando(false);
    }
  };

  const handleCambiarEstado = async (id: number, nuevoEstado: string, motivo = "") => {
    try {
      await apiEtapa8.actualizarEstadoVacaciones(id, nuevoEstado, motivo);
      notifySuccess(`Plan vacacional actualizado a ${nuevoEstado}.`);
      await cargar();
      onDataChanged?.();
    } catch (err) {
      notifyError(err);
    }
  };

  const handleCancelarConfirmado = async (motivo?: string) => {
    if (!cancelarPlan) return;
    try {
      await apiEtapa8.actualizarEstadoVacaciones(
        cancelarPlan.id,
        "CANCELADA",
        motivo || "Cancelación solicitada"
      );
      setCancelarPlan(null);
      notifySuccess("Vacaciones canceladas.");
      await cargar();
      onDataChanged?.();
    } catch (err) {
      notifyError(err);
    }
  };

  const handleSincronizarNomina = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!syncPlan || syncPeriodoId === "") return;
    setSincronizando(true);
    try {
      await apiEtapa8.sincronizarVacacionesAPeriodo(syncPlan.id, Number(syncPeriodoId));
      setSyncPlan(null);
      notifySuccess("Incidencia VACACIONES enviada al periodo de Pre-nómina.");
      await cargar();
      onDataChanged?.();
    } catch (err) {
      notifyError(err);
    } finally {
      setSincronizando(false);
    }
  };

  // Días del mes para Timeline mensual
  const diasMesTimeline = useMemo(() => {
    const total = new Date(anio, mesTimeline + 1, 0).getDate();
    return Array.from({ length: total }, (_, i) => {
      const d = i + 1;
      const iso = `${anio}-${String(mesTimeline + 1).padStart(2, "0")}-${String(d).padStart(
        2,
        "0"
      )}`;
      return { dia: d, iso };
    });
  }, [anio, mesTimeline]);

  return (
    <div className="space-y-4">
      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className={cardClass("p-3.5")}>
          <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">Personal activo</div>
          <div className="text-xl font-semibold tabular-nums">
            {resumen?.total_empleados_activos ?? 0}
          </div>
        </div>
        <div className={cardClass("p-3.5")}>
          <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">En vacaciones hoy</div>
          <div className="text-xl font-semibold tabular-nums text-indigo-700 dark:text-indigo-300">
            {resumen?.en_curso_hoy_count ?? 0}
          </div>
        </div>
        <div className={cardClass("p-3.5")}>
          <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
            Programadas / Aprobadas
          </div>
          <div className="text-xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
            {resumen?.programadas_o_aprobadas_count ?? 0}
          </div>
        </div>
        <div className={cardClass("p-3.5")}>
          <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
            Traslapes en sucursal
          </div>
          <div className="text-xl font-semibold tabular-nums text-amber-700 dark:text-amber-300">
            {resumen?.traslapes_sucursal_count ?? 0}
          </div>
        </div>
        <div className={cardClass("p-3.5 col-span-2 md:col-span-1")}>
          <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
            Pendientes enviar a nómina
          </div>
          <div className="text-xl font-semibold tabular-nums text-sky-700 dark:text-sky-300">
            {resumen?.pendientes_sincronizar_nomina ?? 0}
          </div>
        </div>
      </div>

      {/* Controles y pestañas */}
      <div className={cardClass("p-3.5 space-y-3")}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5] dark:bg-[#18181B] p-0.5">
              {(
                [
                  { id: "PLANES", label: "Planes y Solicitudes" },
                  { id: "TIMELINE", label: "Calendario por Sucursal" },
                  { id: "SALDOS", label: "Saldos LFT" },
                ] as { id: TabVacaciones; label: string }[]
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                    tab === t.id
                      ? "bg-white text-emerald-800 shadow-xs dark:bg-indigo-600 dark:text-white"
                      : "text-[#52635B] hover:text-[#0F1F18] dark:text-[#A1A1AA] dark:hover:text-white"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <select
              value={anio}
              onChange={(e) => setAnio(Number(e.target.value))}
              className={selectClass("font-mono text-xs tabular-nums")}
            >
              {[anioActual - 1, anioActual, anioActual + 1].map((y) => (
                <option key={y} value={y}>
                  Año {y}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void cargar()}
              className={btnClass("secondary", "sm")}
              title="Actualizar"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${cargando ? "animate-spin" : ""}`} />
            </button>
            {!soloLectura && (
              <button
                type="button"
                onClick={() => abrirProgramar()}
                className={btnClass("primary", "sm")}
              >
                <Plus className="w-3.5 h-3.5" />
                Programar vacaciones
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#52635B] dark:text-zinc-500 absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar empleado, puesto o sucursal..."
              className={inputClass("pl-8 text-xs")}
            />
          </div>

          <select
            value={sucursalFiltro}
            onChange={(e) => setSucursalFiltro(e.target.value ? Number(e.target.value) : "")}
            className={selectClass("text-xs")}
          >
            <option value="">Todas las sucursales</option>
            {sucursales.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nombre}
              </option>
            ))}
          </select>

          {tab === "PLANES" ? (
            <select
              value={estadoFiltro}
              onChange={(e) => setEstadoFiltro(e.target.value)}
              className={selectClass("text-xs")}
            >
              <option value="ACTIVAS">Activas (sin canceladas)</option>
              <option value="PROGRAMADA">Programadas</option>
              <option value="APROBADA">Aprobadas</option>
              <option value="EN_CURSO">En curso</option>
              <option value="COMPLETADA">Completadas</option>
              <option value="CANCELADA">Canceladas</option>
              <option value="TODOS">Todos los estados</option>
            </select>
          ) : tab === "TIMELINE" ? (
            <select
              value={mesTimeline}
              onChange={(e) => setMesTimeline(Number(e.target.value))}
              className={selectClass("text-xs")}
            >
              {MESES_CORTOS.map((m, idx) => (
                <option key={m} value={idx}>
                  {m} {anio}
                </option>
              ))}
            </select>
          ) : (
            <div className="text-xs flex items-center text-[#52635B] dark:text-[#A1A1AA] px-2">
              Cálculo automático LFT México (12 días año 1, +2 hasta año 5, +2 c/5 años)
            </div>
          )}
        </div>
      </div>

      {/* TAB 1: PLANES Y SOLICITUDES */}
      {tab === "PLANES" && (
        <div className="space-y-2.5">
          {planesFiltrados.length === 0 ? (
            <div className={cardClass("p-10 text-center text-xs text-[#52635B] dark:text-[#A1A1AA] space-y-2")}>
              <Palmtree className="w-7 h-7 mx-auto text-emerald-600/60 dark:text-indigo-400/60" />
              <p>No hay periodos de vacaciones registrados con estos filtros.</p>
            </div>
          ) : (
            planesFiltrados.map((p) => (
              <div key={p.id} className={cardClass("p-4 space-y-2.5")}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-[#52635B] dark:text-[#A1A1AA]">
                        {p.numero_empleado}
                      </span>
                      <span className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                        {p.nombre_completo}
                      </span>
                      <StatusBadge tone={tonoEstadoVac(p.estado)}>{p.estado}</StatusBadge>
                      <StatusBadge tone="neutral">{p.sucursal_nombre}</StatusBadge>
                      {p.prima_vacacional_incluida && (
                        <StatusBadge tone="emerald">Con prima vacacional</StatusBadge>
                      )}
                      {p.incidencia_sincronizada_id !== null && (
                        <StatusBadge tone="indigo">En Pre-nómina</StatusBadge>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-[#52635B] dark:text-[#A1A1AA]">
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#0F1F18] dark:text-[#FAFAFA]">
                        <CalendarDays className="w-3.5 h-3.5 text-emerald-600 dark:text-indigo-400" />
                        {p.fecha_inicio} → {p.fecha_fin} ({p.dias_solicitados} días)
                      </span>
                      <span>
                        {p.puesto} · Patrón {p.patron}
                      </span>
                      {p.cubierto_por_nombre && (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
                          <UserCheck className="w-3.5 h-3.5" />
                          Cubre: {p.cubierto_por_nombre}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {onVerExpediente && (
                      <button
                        type="button"
                        onClick={() => onVerExpediente(p.empleado_id)}
                        className={btnClass("secondary", "sm")}
                      >
                        Expediente
                      </button>
                    )}

                    {!soloLectura && p.estado === "PROGRAMADA" && (
                      <button
                        type="button"
                        onClick={() => void handleCambiarEstado(p.id, "APROBADA")}
                        className={btnClass("primary", "sm")}
                      >
                        <Check className="w-3.5 h-3.5" />
                        Aprobar
                      </button>
                    )}

                    {!soloLectura && p.estado === "APROBADA" && (
                      <button
                        type="button"
                        onClick={() => void handleCambiarEstado(p.id, "EN_CURSO")}
                        className={btnClass("secondary", "sm")}
                      >
                        <Clock className="w-3.5 h-3.5" />
                        En curso
                      </button>
                    )}

                    {!soloLectura && p.estado === "EN_CURSO" && (
                      <button
                        type="button"
                        onClick={() => void handleCambiarEstado(p.id, "COMPLETADA")}
                        className={btnClass("primary", "sm")}
                      >
                        <FileCheck2 className="w-3.5 h-3.5" />
                        Completar
                      </button>
                    )}

                    {!soloLectura &&
                      (p.estado === "APROBADA" || p.estado === "EN_CURSO" || p.estado === "COMPLETADA") &&
                      p.incidencia_sincronizada_id === null && (
                        <button
                          type="button"
                          onClick={() => {
                            setSyncPlan(p);
                            setSyncPeriodoId(periodosBorrador[0]?.id ?? "");
                          }}
                          className={btnClass("secondary", "sm")}
                        >
                          <Send className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                          Enviar a Pre-nómina
                        </button>
                      )}

                    {!soloLectura &&
                      (p.estado === "PROGRAMADA" || p.estado === "APROBADA") &&
                      p.incidencia_sincronizada_id === null && (
                        <button
                          type="button"
                          onClick={() => abrirReprogramar(p)}
                          className={btnClass("secondary", "sm")}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Reprogramar
                        </button>
                      )}

                    {!soloLectura && p.estado !== "CANCELADA" && p.estado !== "COMPLETADA" && (
                      <button
                        type="button"
                        onClick={() => setCancelarPlan(p)}
                        className={btnClass("ghost", "sm")}
                      >
                        Cancelar
                      </button>
                    )}
                  </div>
                </div>

                {p.traslape_sucursal_count > 0 && p.estado !== "CANCELADA" && (
                  <div className="rounded-md border border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200 px-3 py-2 text-xs flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>
                      <strong>Traslape en {p.sucursal_nombre}:</strong> coincide con{" "}
                      {p.traslape_sucursal_nombres.join(", ")}. Verifica cobertura.
                    </span>
                  </div>
                )}

                {(p.motivo || p.observaciones) && (
                  <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA] border-t border-emerald-950/8 dark:border-white/[0.06] pt-2">
                    <span className="font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
                      Motivo:
                    </span>{" "}
                    {p.motivo}
                    {p.observaciones ? ` · ${p.observaciones}` : ""}
                    {p.aprobado_por ? ` · Aprobó: ${p.aprobado_por}` : ""}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 2: TIMELINE MENSUAL POR EMPLEADO */}
      {tab === "TIMELINE" && (
        <div className={cardClass("overflow-x-auto")}>
          <table className="w-full text-[11px] border-collapse">
            <thead>
              <tr className="bg-emerald-50/70 dark:bg-[#18181B] border-b border-emerald-950/10 dark:border-white/10">
                <th className="text-left p-2.5 font-semibold sticky left-0 bg-emerald-50/95 dark:bg-[#18181B] min-w-[190px] z-10">
                  Empleado · Sucursal
                </th>
                {diasMesTimeline.map((d) => (
                  <th
                    key={d.iso}
                    className={`p-1 text-center font-mono tabular-nums min-w-[26px] border-l border-emerald-950/5 dark:border-white/5 ${
                      d.iso === resumen?.fecha_hoy
                        ? "bg-emerald-500/20 text-emerald-900 dark:bg-indigo-500/30 dark:text-white"
                        : ""
                    }`}
                  >
                    {d.dia}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-emerald-950/8 dark:divide-white/[0.06]">
              {saldosFiltrados.map((emp) => {
                const vacsEmp = (resumen?.planes ?? []).filter(
                  (p) => p.empleado_id === emp.empleado_id && p.estado !== "CANCELADA"
                );
                return (
                  <tr key={emp.empleado_id} className="hover:bg-emerald-50/30 dark:hover:bg-white/[0.02]">
                    <td className="p-2 sticky left-0 bg-white dark:bg-[#111114] border-r border-emerald-950/10 dark:border-white/10 z-10">
                      <div className="font-medium text-[#0F1F18] dark:text-[#FAFAFA] truncate max-w-[180px]">
                        {emp.nombre_completo}
                      </div>
                      <div className="text-[10px] text-[#52635B] dark:text-[#A1A1AA] truncate max-w-[180px]">
                        {emp.sucursal_nombre} · Disp: {emp.dias_disponibles}d
                      </div>
                    </td>
                    {diasMesTimeline.map((d) => {
                      const planDia = vacsEmp.find(
                        (p) => p.fecha_inicio <= d.iso && p.fecha_fin >= d.iso
                      );
                      const cellTone = !planDia
                        ? ""
                        : planDia.traslape_sucursal_count > 0
                          ? "bg-amber-400/80 dark:bg-amber-500/70 text-amber-950 dark:text-black font-bold"
                          : planDia.estado === "APROBADA" || planDia.estado === "COMPLETADA"
                            ? "bg-emerald-500/80 dark:bg-emerald-500/65 text-white"
                            : planDia.estado === "EN_CURSO"
                              ? "bg-indigo-500/80 text-white"
                              : "bg-sky-400/75 text-sky-950 dark:text-white";
                      return (
                        <td
                          key={d.iso}
                          title={
                            planDia
                              ? `${planDia.nombre_completo}: ${planDia.fecha_inicio} al ${planDia.fecha_fin} (${planDia.estado})${
                                  planDia.traslape_sucursal_count > 0
                                    ? ` · Traslape con ${planDia.traslape_sucursal_nombres.join(", ")}`
                                    : ""
                                }`
                              : ""
                          }
                          className={`border-l border-emerald-950/5 dark:border-white/5 text-center ${cellTone}`}
                        >
                          {planDia ? "V" : ""}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="px-3 py-2 border-t border-emerald-950/10 dark:border-white/10 flex flex-wrap gap-4 text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-sky-400/75 inline-block" /> Programada
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-emerald-500/80 inline-block" /> Aprobada / Completada
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-indigo-500/80 inline-block" /> En curso
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-amber-400/80 inline-block" /> Traslape en sucursal
            </span>
          </div>
        </div>
      )}

      {/* TAB 3: SALDOS LFT */}
      {tab === "SALDOS" && (
        <div className={cardClass("overflow-x-auto")}>
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-emerald-50/70 dark:bg-[#18181B] border-b border-emerald-950/10 dark:border-white/10 text-left text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                <th className="p-3">Empleado</th>
                <th className="p-3">Sucursal</th>
                <th className="p-3">Ingreso / Antigüedad</th>
                <th className="p-3 text-right">Derecho LFT</th>
                <th className="p-3 text-right">Programados</th>
                <th className="p-3 text-right">Disfrutados</th>
                <th className="p-3 text-right">Disponibles</th>
                <th className="p-3 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-emerald-950/8 dark:divide-white/[0.06]">
              {saldosFiltrados.map((s) => (
                <tr key={s.empleado_id} className="hover:bg-emerald-50/40 dark:hover:bg-white/[0.03]">
                  <td className="p-3">
                    <div className="font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
                      {s.nombre_completo}
                    </div>
                    <div className="text-[11px] font-mono text-[#52635B] dark:text-[#A1A1AA]">
                      {s.numero_empleado} · {s.puesto}
                    </div>
                  </td>
                  <td className="p-3 text-[#52635B] dark:text-[#A1A1AA]">{s.sucursal_nombre}</td>
                  <td className="p-3 font-mono tabular-nums text-[11px]">
                    {s.fecha_ingreso} ·{" "}
                    <span className="text-[#52635B] dark:text-[#A1A1AA]">
                      {s.anios_antiguedad} año(s)
                    </span>
                  </td>
                  <td className="p-3 text-right font-mono tabular-nums font-semibold">
                    {s.dias_derecho_lft}d
                  </td>
                  <td className="p-3 text-right font-mono tabular-nums text-amber-700 dark:text-amber-300">
                    {s.dias_programados}d
                  </td>
                  <td className="p-3 text-right font-mono tabular-nums text-indigo-700 dark:text-indigo-300">
                    {s.dias_disfrutados}d
                  </td>
                  <td className="p-3 text-right">
                    <StatusBadge tone={s.excede_saldo ? "red" : s.dias_disponibles > 0 ? "emerald" : "neutral"}>
                      {s.excede_saldo ? "Excede LFT" : `${s.dias_disponibles}d libres`}
                    </StatusBadge>
                  </td>
                  <td className="p-3 text-right">
                    {!soloLectura && (
                      <button
                        type="button"
                        onClick={() => abrirProgramar(s.empleado_id)}
                        className={btnClass("secondary", "sm")}
                      >
                        <Plus className="w-3 h-3" />
                        Programar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* MODAL PROGRAMAR / REPROGRAMAR VACACIONES */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-emerald-950/30 dark:bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleGuardarPlan(e)}
            className="w-full max-w-lg rounded-xl border border-emerald-950/15 dark:border-white/10 bg-white dark:bg-[#111114] shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5]/80 dark:bg-[#18181B]/70 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA] flex items-center gap-2">
                <CalendarCheck className="w-4 h-4 text-emerald-600 dark:text-indigo-400" />
                {reprogPlan
                  ? `Reprogramar vacaciones · ${reprogPlan.nombre_completo}`
                  : "Programar periodo vacacional"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className={btnClass("ghost", "sm")}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 max-h-[78vh] overflow-y-auto text-xs">
              {!reprogPlan && (
                <div>
                  <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">Empleado *</label>
                  <select
                    required
                    value={formEmpId}
                    onChange={(e) => setFormEmpId(e.target.value ? Number(e.target.value) : "")}
                    className={selectClass("w-full")}
                  >
                    <option value="">-- Seleccionar empleado activo --</option>
                    {empleados
                      .filter((emp) => emp.estado === "ACTIVO")
                      .map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.numero_empleado} · {emp.nombre_completo} ({emp.sucursal_nombre})
                        </option>
                      ))}
                  </select>
                </div>
              )}

              {saldoSeleccionadoModal && (
                <div className="rounded-lg border border-emerald-500/20 bg-emerald-50/70 dark:border-indigo-500/30 dark:bg-indigo-500/10 p-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                      Saldo {anio}: {saldoSeleccionadoModal.dias_disponibles} de{" "}
                      {saldoSeleccionadoModal.dias_derecho_lft} días disponibles
                    </div>
                    <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                      Antigüedad: {saldoSeleccionadoModal.anios_antiguedad} año(s) · Ya asignados:{" "}
                      {saldoSeleccionadoModal.dias_programados + saldoSeleccionadoModal.dias_disfrutados}d
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    Fecha inicio *
                  </label>
                  <input
                    type="date"
                    required
                    value={formFechaIni}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFormFechaIni(val);
                      const fin = formFechaFin < val ? val : formFechaFin;
                      setFormFechaFin(fin);
                      recalcularDias(val, fin, excluirDomingos);
                    }}
                    className={inputClass()}
                  />
                </div>
                <div>
                  <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    Fecha término *
                  </label>
                  <input
                    type="date"
                    required
                    min={formFechaIni}
                    value={formFechaFin}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFormFechaFin(val);
                      recalcularDias(formFechaIni, val, excluirDomingos);
                    }}
                    className={inputClass()}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                <div>
                  <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    Días de vacación a descontar *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    required
                    value={formDias}
                    onChange={(e) => setFormDias(Math.max(1, Number(e.target.value)))}
                    className={inputClass("font-mono tabular-nums")}
                  />
                </div>
                <label className="inline-flex items-center gap-2 pb-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={excluirDomingos}
                    onChange={(e) => {
                      const chk = e.target.checked;
                      setExcluirDomingos(chk);
                      recalcularDias(formFechaIni, formFechaFin, chk);
                    }}
                  />
                  <span>Excluir domingos al calcular</span>
                </label>
              </div>

              {traslapesEnModal.length > 0 && (
                <div className="rounded-md border border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200 p-2.5 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <div>
                    <strong>Aviso de traslape en la sucursal:</strong> en estas fechas ya hay
                    vacaciones registradas de{" "}
                    <strong>{traslapesEnModal.map((t) => t.nombre_completo).join(", ")}</strong>.
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">
                  Cubierto por (opcional)
                </label>
                <select
                  value={formCubiertoPor}
                  onChange={(e) => setFormCubiertoPor(e.target.value ? Number(e.target.value) : "")}
                  className={selectClass("w-full")}
                >
                  <option value="">-- Sin cobertura designada --</option>
                  {empleados
                    .filter(
                      (emp) =>
                        emp.estado === "ACTIVO" &&
                        emp.id !== (reprogPlan ? reprogPlan.empleado_id : Number(formEmpId))
                    )
                    .map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.numero_empleado} · {emp.nombre_completo} ({emp.sucursal_nombre})
                      </option>
                    ))}
                </select>
              </div>

              {!reprogPlan && (
                <>
                  <div className="flex flex-wrap gap-4 pt-1">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formPrima}
                        onChange={(e) => setFormPrima(e.target.checked)}
                      />
                      <span>Incluye prima vacacional</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formAprobarInmediato}
                        onChange={(e) => setFormAprobarInmediato(e.target.checked)}
                      />
                      <span>Aprobar inmediatamente</span>
                    </label>
                  </div>

                  <div>
                    <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">Motivo</label>
                    <input
                      type="text"
                      value={formMotivo}
                      onChange={(e) => setFormMotivo(e.target.value)}
                      className={inputClass()}
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">
                  Observaciones
                </label>
                <textarea
                  rows={2}
                  value={formObs}
                  onChange={(e) => setFormObs(e.target.value)}
                  className={inputClass("resize-none")}
                />
              </div>
            </div>

            <div className="px-5 py-3 border-t border-emerald-950/10 dark:border-white/10 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className={btnClass("secondary")}
              >
                Cancelar
              </button>
              <button type="submit" disabled={guardando} className={btnClass("primary")}>
                {guardando ? "Guardando..." : reprogPlan ? "Guardar cambios" : "Programar"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL ENVIAR A PRE-NÓMINA */}
      {syncPlan && (
        <div
          className="fixed inset-0 z-50 bg-emerald-950/30 dark:bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleSincronizarNomina(e)}
            className="w-full max-w-md rounded-xl border border-emerald-950/15 dark:border-white/10 bg-white dark:bg-[#111114] shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5]/80 dark:bg-[#18181B]/70 flex items-center justify-between">
              <h3 className="text-sm font-semibold">Enviar vacaciones a Pre-nómina</h3>
              <button
                type="button"
                onClick={() => setSyncPlan(null)}
                className={btnClass("ghost", "sm")}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <p className="text-[#52635B] dark:text-[#A1A1AA]">
                Se registrará una incidencia automática de tipo{" "}
                <strong className="font-mono text-[#0F1F18] dark:text-white">VACACIONES</strong>{" "}
                por <strong className="font-mono">{syncPlan.dias_solicitados}</strong> día(s) para{" "}
                <strong>{syncPlan.nombre_completo}</strong>.
              </p>

              {periodosBorrador.length === 0 ? (
                <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                  No hay periodos en estado <code>BORRADOR</code> disponibles. Abre o crea uno en
                  Pre-nómina / Incidencias primero.
                </div>
              ) : (
                <div>
                  <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    Periodo destino (BORRADOR) *
                  </label>
                  <select
                    required
                    value={syncPeriodoId}
                    onChange={(e) => setSyncPeriodoId(Number(e.target.value))}
                    className={selectClass("w-full font-mono")}
                  >
                    {periodosBorrador.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.codigo} · {p.nombre} ({p.fecha_inicio} al {p.fecha_fin})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <div className="px-5 py-3 border-t border-emerald-950/10 dark:border-white/10 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSyncPlan(null)}
                className={btnClass("secondary")}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={sincronizando || periodosBorrador.length === 0}
                className={btnClass("primary")}
              >
                {sincronizando ? "Enviando..." : "Confirmar envío"}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={cancelarPlan !== null}
        title="Cancelar periodo vacacional"
        description={
          cancelarPlan
            ? `Se cancelarán las vacaciones de ${cancelarPlan.nombre_completo} (${cancelarPlan.fecha_inicio} al ${cancelarPlan.fecha_fin}) y se limpiará su aviso automático del expediente.`
            : ""
        }
        confirmLabel="Cancelar vacaciones"
        tone="danger"
        requireMotivo
        motivoLabel="Motivo de cancelación"
        motivoPlaceholder="Ej. Reprogramación por cierre de mes..."
        onCancel={() => setCancelarPlan(null)}
        onConfirm={(m) => void handleCancelarConfirmado(m)}
      />
    </div>
  );
}
