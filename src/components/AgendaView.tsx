import {
  ArrowRight,
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  LayoutList,
  MoveRight,
  Play,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiEtapa8 } from "../api/etapa8";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import { btnClass, cardClass, inputClass, selectClass, StatusBadge } from "./ui/primitives";
import { useToast } from "./ui/ToastContext";
import type {
  AgendaItemUnificado,
  AgendaResumenRango,
  CategoriaAgenda,
  ColorAgenda,
  EstadoAgenda,
  GuardarEventoAgendaInput,
  PrioridadAgenda,
} from "../types/etapa8";
import type { EmpleadoResumen, Sucursal } from "../types/nucleo";

interface AgendaViewProps {
  sucursales: Sucursal[];
  empleados: EmpleadoResumen[];
  soloLectura?: boolean;
  onIrATablero?: (fecha?: string) => void;
  onIrAVacaciones?: () => void;
  onDataChanged?: () => void;
}

type ModoVistaAgenda = "MES" | "SEMANA" | "LISTA";

const DIAS_SEMANA = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const MESES = [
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

const CATEGORIAS_AGENDA: { value: CategoriaAgenda; label: string }[] = [
  { value: "MOVIMIENTO", label: "Movimiento de personal" },
  { value: "TAREA_RH", label: "Tarea RH / Seguimiento" },
  { value: "RECORDATORIO", label: "Recordatorio" },
  { value: "REUNION", label: "Reunión / Entrevista" },
  { value: "CONTRATO", label: "Contrato / Renovación" },
  { value: "VACACIONES", label: "Nota de vacaciones" },
  { value: "OTRO", label: "Otro evento" },
];

const PRIORIDADES: { value: PrioridadAgenda; label: string }[] = [
  { value: "BAJA", label: "Baja" },
  { value: "MEDIA", label: "Media" },
  { value: "ALTA", label: "Alta" },
  { value: "URGENTE", label: "Urgente" },
];

const COLORES: { value: ColorAgenda; label: string; chip: string }[] = [
  {
    value: "emerald",
    label: "Esmeralda",
    chip: "bg-emerald-50 border-emerald-500/30 text-emerald-800 dark:bg-emerald-500/15 dark:border-emerald-400/30 dark:text-emerald-200",
  },
  {
    value: "amber",
    label: "Ámbar",
    chip: "bg-amber-50 border-amber-500/30 text-amber-800 dark:bg-amber-500/15 dark:border-amber-400/30 dark:text-amber-200",
  },
  {
    value: "sky",
    label: "Cielo",
    chip: "bg-sky-50 border-sky-500/30 text-sky-800 dark:bg-sky-500/15 dark:border-sky-400/30 dark:text-sky-200",
  },
  {
    value: "indigo",
    label: "Índigo",
    chip: "bg-indigo-50 border-indigo-500/30 text-indigo-800 dark:bg-indigo-500/15 dark:border-indigo-400/30 dark:text-indigo-200",
  },
  {
    value: "rose",
    label: "Rosa",
    chip: "bg-rose-50 border-rose-500/30 text-rose-800 dark:bg-rose-500/15 dark:border-rose-400/30 dark:text-rose-200",
  },
  {
    value: "violet",
    label: "Violeta",
    chip: "bg-violet-50 border-violet-500/30 text-violet-800 dark:bg-violet-500/15 dark:border-violet-400/30 dark:text-violet-200",
  },
];

function chipColorClass(color: string): string {
  return COLORES.find((c) => c.value === color)?.chip ?? COLORES[0].chip;
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseIsoLocal(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function addDaysIso(iso: string, delta: number): string {
  const d = parseIsoLocal(iso);
  d.setDate(d.getDate() + delta);
  return toIsoDate(d);
}

function inicioSemanaLunes(d: Date): Date {
  const clone = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const jsDay = clone.getDay(); // 0=Dom..6=Sab
  const offset = jsDay === 0 ? -6 : 1 - jsDay;
  clone.setDate(clone.getDate() + offset);
  return clone;
}

function construirGridMes(anio: number, mesIdx: number): { fecha: string; enMes: boolean }[] {
  const primerDia = new Date(anio, mesIdx, 1);
  const inicio = inicioSemanaLunes(primerDia);
  const celdas: { fecha: string; enMes: boolean }[] = [];
  for (let i = 0; i < 42; i++) {
    const cur = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + i);
    celdas.push({
      fecha: toIsoDate(cur),
      enMes: cur.getMonth() === mesIdx,
    });
  }
  return celdas;
}

function construirDiasSemana(fechaBase: string): string[] {
  const inicio = inicioSemanaLunes(parseIsoLocal(fechaBase));
  return Array.from({ length: 7 }, (_, i) => {
    const cur = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + i);
    return toIsoDate(cur);
  });
}

function tonoEstadoAgenda(estado: string): "emerald" | "indigo" | "amber" | "red" | "neutral" {
  switch (estado) {
    case "COMPLETADA":
    case "FINALIZADA":
    case "APROBADA":
      return "emerald";
    case "EN_PROGRESO":
    case "ACTIVA":
    case "EN_CURSO":
      return "indigo";
    case "PENDIENTE":
    case "PROGRAMADA":
      return "amber";
    case "CANCELADA":
      return "red";
    default:
      return "neutral";
  }
}

export function AgendaView({
  sucursales,
  empleados,
  soloLectura = false,
  onIrATablero,
  onIrAVacaciones,
  onDataChanged,
}: AgendaViewProps) {
  const hoyIso = useMemo(() => toIsoDate(new Date()), []);
  const [modo, setModo] = useState<ModoVistaAgenda>("MES");
  const [cursorFecha, setCursorFecha] = useState<string>(hoyIso);
  const [fechaSeleccionada, setFechaSeleccionada] = useState<string>(hoyIso);

  const [sucursalFiltro, setSucursalFiltro] = useState<number | "">("");
  const [empleadoFiltro, setEmpleadoFiltro] = useState<number | "">("");
  const [categoriaFiltro, setCategoriaFiltro] = useState<string>("TODAS");
  const [estadoFiltro, setEstadoFiltro] = useState<string>("TODOS");
  const [busqueda, setBusqueda] = useState("");

  const [resumen, setResumen] = useState<AgendaResumenRango | null>(null);
  const [cargando, setCargando] = useState(false);

  // Drag & Drop entre días (Pointer Events para compatibilidad total en WebView2)
  const [dragAgenda, setDragAgenda] = useState<{
    id: number;
    titulo: string;
    color: string;
    fechaOrigen: string;
    startX: number;
    startY: number;
    x: number;
    y: number;
    active: boolean;
  } | null>(null);
  const [dropTargetDia, setDropTargetDia] = useState<string | null>(null);

  // Modal de creación / edición
  const [modalAbierto, setModalAbierto] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [formTitulo, setFormTitulo] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formCategoria, setFormCategoria] = useState<CategoriaAgenda>("TAREA_RH");
  const [formPrioridad, setFormPrioridad] = useState<PrioridadAgenda>("MEDIA");
  const [formEstado, setFormEstado] = useState<EstadoAgenda>("PENDIENTE");
  const [formFechaIni, setFormFechaIni] = useState(hoyIso);
  const [formFechaFin, setFormFechaFin] = useState(hoyIso);
  const [formTodoDia, setFormTodoDia] = useState(true);
  const [formHoraIni, setFormHoraIni] = useState("09:00");
  const [formHoraFin, setFormHoraFin] = useState("10:00");
  const [formEmpId, setFormEmpId] = useState<number | "">("");
  const [formSucId, setFormSucId] = useState<number | "">("");
  const [formSucDestId, setFormSucDestId] = useState<number | "">("");
  const [formTipoMov, setFormTipoMov] = useState<
    "COBERTURA_TEMPORAL" | "TRANSFERENCIA_PERMANENTE"
  >("COBERTURA_TEMPORAL");
  const [formColor, setFormColor] = useState<ColorAgenda>("emerald");
  const [formNotas, setFormNotas] = useState("");
  const [guardando, setGuardando] = useState(false);

  const [confirmEliminarId, setConfirmEliminarId] = useState<number | null>(null);
  const [confirmEjecutarItem, setConfirmEjecutarItem] = useState<AgendaItemUnificado | null>(null);

  const { notifyError, notifySuccess } = useToast();

  const cursorDateObj = useMemo(() => parseIsoLocal(cursorFecha), [cursorFecha]);
  const celdasMes = useMemo(
    () => construirGridMes(cursorDateObj.getFullYear(), cursorDateObj.getMonth()),
    [cursorDateObj]
  );
  const diasSemana = useMemo(() => construirDiasSemana(cursorFecha), [cursorFecha]);

  const rangoConsulta = useMemo(() => {
    if (modo === "MES") {
      return {
        desde: celdasMes[0].fecha,
        hasta: celdasMes[celdasMes.length - 1].fecha,
      };
    }
    if (modo === "SEMANA") {
      return {
        desde: diasSemana[0],
        hasta: diasSemana[diasSemana.length - 1],
      };
    }
    // LISTA: muestra desde inicio del mes hasta +60 días
    const ini = new Date(cursorDateObj.getFullYear(), cursorDateObj.getMonth(), 1);
    const fin = new Date(cursorDateObj.getFullYear(), cursorDateObj.getMonth() + 2, 0);
    return {
      desde: toIsoDate(ini),
      hasta: toIsoDate(fin),
    };
  }, [modo, celdasMes, diasSemana, cursorDateObj]);

  const cargarAgenda = useCallback(async () => {
    setCargando(true);
    try {
      const res = await apiEtapa8.obtenerAgendaRango(
        rangoConsulta.desde,
        rangoConsulta.hasta,
        sucursalFiltro === "" ? null : sucursalFiltro,
        empleadoFiltro === "" ? null : empleadoFiltro
      );
      setResumen(res);
    } catch (err) {
      notifyError(err);
    } finally {
      setCargando(false);
    }
  }, [rangoConsulta, sucursalFiltro, empleadoFiltro, notifyError]);

  useEffect(() => {
    void cargarAgenda();
  }, [cargarAgenda]);

  const itemsFiltrados = useMemo(() => {
    const base = resumen?.items ?? [];
    const q = busqueda.trim().toLowerCase();
    return base.filter((it) => {
      if (categoriaFiltro !== "TODAS" && it.categoria !== categoriaFiltro) return false;
      if (estadoFiltro !== "TODOS" && it.estado !== estadoFiltro) return false;
      if (q) {
        const hay = [
          it.titulo,
          it.descripcion,
          it.empleado_nombre ?? "",
          it.numero_empleado ?? "",
          it.sucursal_nombre ?? "",
          it.sucursal_destino_nombre ?? "",
          it.notas,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [resumen, categoriaFiltro, estadoFiltro, busqueda]);

  const itemsPorDia = useMemo(() => {
    const map = new Map<string, AgendaItemUnificado[]>();
    const rangoIni = rangoConsulta.desde;
    const rangoFin = rangoConsulta.hasta;
    for (const it of itemsFiltrados) {
      let cur = it.fecha_inicio < rangoIni ? rangoIni : it.fecha_inicio;
      const tope = it.fecha_fin > rangoFin ? rangoFin : it.fecha_fin;
      let guard = 0;
      while (cur <= tope && guard < 90) {
        const list = map.get(cur) ?? [];
        list.push(it);
        map.set(cur, list);
        cur = addDaysIso(cur, 1);
        guard++;
      }
    }
    return map;
  }, [itemsFiltrados, rangoConsulta]);

  const itemsDiaSeleccionado = useMemo(
    () => itemsPorDia.get(fechaSeleccionada) ?? [],
    [itemsPorDia, fechaSeleccionada]
  );

  const navegar = (dir: -1 | 1) => {
    const d = parseIsoLocal(cursorFecha);
    if (modo === "SEMANA") {
      d.setDate(d.getDate() + dir * 7);
    } else {
      d.setMonth(d.getMonth() + dir);
    }
    const next = toIsoDate(d);
    setCursorFecha(next);
  };

  const abrirNuevo = (fechaPreset?: string, categoriaPreset: CategoriaAgenda = "TAREA_RH") => {
    if (soloLectura) return;
    const f = fechaPreset ?? fechaSeleccionada;
    setEditId(null);
    setFormTitulo("");
    setFormDesc("");
    setFormCategoria(categoriaPreset);
    setFormPrioridad(categoriaPreset === "MOVIMIENTO" ? "ALTA" : "MEDIA");
    setFormEstado("PENDIENTE");
    setFormFechaIni(f);
    setFormFechaFin(f);
    setFormTodoDia(true);
    setFormHoraIni("09:00");
    setFormHoraFin("10:00");
    setFormEmpId("");
    setFormSucId(sucursalFiltro);
    setFormSucDestId("");
    setFormTipoMov("COBERTURA_TEMPORAL");
    setFormColor(categoriaPreset === "MOVIMIENTO" ? "amber" : "emerald");
    setFormNotas("");
    setModalAbierto(true);
  };

  const abrirEditar = (it: AgendaItemUnificado) => {
    if (soloLectura || !it.editable || !it.fuente_id) return;
    setEditId(it.fuente_id);
    setFormTitulo(it.titulo);
    setFormDesc(it.descripcion);
    setFormCategoria((it.categoria as CategoriaAgenda) || "TAREA_RH");
    setFormPrioridad((it.prioridad as PrioridadAgenda) || "MEDIA");
    setFormEstado((it.estado as EstadoAgenda) || "PENDIENTE");
    setFormFechaIni(it.fecha_inicio);
    setFormFechaFin(it.fecha_fin);
    setFormTodoDia(it.todo_el_dia);
    setFormHoraIni(it.hora_inicio ?? "09:00");
    setFormHoraFin(it.hora_fin ?? "10:00");
    setFormEmpId(it.empleado_id ?? "");
    setFormSucId(it.sucursal_id ?? "");
    setFormSucDestId(it.sucursal_destino_id ?? "");
    setFormTipoMov(
      (it.tipo_movimiento_plan as "COBERTURA_TEMPORAL" | "TRANSFERENCIA_PERMANENTE") ??
        "COBERTURA_TEMPORAL"
    );
    setFormColor((it.color as ColorAgenda) || "emerald");
    setFormNotas(it.notas);
    setModalAbierto(true);
  };

  const handleGuardar = async (e: React.FormEvent) => {
    e.preventDefault();
    setGuardando(true);
    try {
      const payload: GuardarEventoAgendaInput = {
        id: editId,
        titulo: formTitulo,
        descripcion: formDesc,
        categoria: formCategoria,
        prioridad: formPrioridad,
        fecha_inicio: formFechaIni,
        fecha_fin: formFechaFin || formFechaIni,
        hora_inicio: formTodoDia ? null : formHoraIni,
        hora_fin: formTodoDia ? null : formHoraFin,
        todo_el_dia: formTodoDia,
        estado: formEstado,
        empleado_id: formEmpId === "" ? null : Number(formEmpId),
        sucursal_id: formSucId === "" ? null : Number(formSucId),
        sucursal_destino_id:
          formCategoria === "MOVIMIENTO" && formSucDestId !== "" ? Number(formSucDestId) : null,
        tipo_movimiento_plan: formCategoria === "MOVIMIENTO" ? formTipoMov : null,
        color: formColor,
        notas: formNotas,
      };
      await apiEtapa8.guardarEventoAgenda(payload);
      setModalAbierto(false);
      setFechaSeleccionada(formFechaIni);
      notifySuccess(editId ? "Evento actualizado en la agenda." : "Evento agendado correctamente.");
      await cargarAgenda();
      onDataChanged?.();
    } catch (err) {
      notifyError(err);
    } finally {
      setGuardando(false);
    }
  };

  const handleCambiarEstado = async (id: number, nuevoEstado: EstadoAgenda) => {
    if (soloLectura) return;
    try {
      await apiEtapa8.actualizarEstadoOFechaAgenda(id, null, null, nuevoEstado);
      notifySuccess(`Estado actualizado a ${nuevoEstado}.`);
      await cargarAgenda();
      onDataChanged?.();
    } catch (err) {
      notifyError(err);
    }
  };

  const handleDropEnDia = useCallback(
    async (eventoId: number, fechaDestino: string) => {
      if (soloLectura) return;
      try {
        await apiEtapa8.actualizarEstadoOFechaAgenda(eventoId, fechaDestino, null, null);
        setFechaSeleccionada(fechaDestino);
        notifySuccess(`Evento reprogramado al ${fechaDestino}.`);
        await cargarAgenda();
        onDataChanged?.();
      } catch (err) {
        notifyError(err);
      }
    },
    [soloLectura, cargarAgenda, notifyError, notifySuccess, onDataChanged]
  );

  const detectarFechaBajoPuntero = (clientX: number, clientY: number): string | null => {
    const elems = document.elementsFromPoint(clientX, clientY);
    for (const el of elems) {
      const cell = (el as HTMLElement).closest?.("[data-drop-agenda-fecha]") as HTMLElement | null;
      if (cell?.dataset.dropAgendaFecha) {
        return cell.dataset.dropAgendaFecha;
      }
    }
    return null;
  };

  useEffect(() => {
    if (!dragAgenda) return;
    const onMove = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - dragAgenda.startX, e.clientY - dragAgenda.startY);
      const active = dragAgenda.active || dist >= 6;
      setDragAgenda((prev) =>
        prev ? { ...prev, x: e.clientX, y: e.clientY, active } : null
      );
      if (active) {
        setDropTargetDia(detectarFechaBajoPuntero(e.clientX, e.clientY));
      }
    };
    const onUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - dragAgenda.startX, e.clientY - dragAgenda.startY);
      const wasActive = dragAgenda.active || dist >= 6;
      const { id, fechaOrigen } = dragAgenda;
      setDragAgenda(null);
      setDropTargetDia(null);
      if (wasActive) {
        const dest = detectarFechaBajoPuntero(e.clientX, e.clientY);
        if (dest && dest !== fechaOrigen) {
          void handleDropEnDia(id, dest);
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
  }, [dragAgenda, handleDropEnDia]);

  const handleEliminar = async () => {
    if (confirmEliminarId === null) return;
    try {
      await apiEtapa8.eliminarEventoAgenda(confirmEliminarId);
      setConfirmEliminarId(null);
      notifySuccess("Evento eliminado de la agenda.");
      await cargarAgenda();
      onDataChanged?.();
    } catch (err) {
      notifyError(err);
    }
  };

  const handleEjecutarMovimiento = async () => {
    if (!confirmEjecutarItem?.fuente_id) return;
    try {
      await apiEtapa8.ejecutarMovimientoDesdeAgenda(confirmEjecutarItem.fuente_id);
      setConfirmEjecutarItem(null);
      notifySuccess("Movimiento aplicado al Tablero Personal y registrado en el Expediente.");
      await cargarAgenda();
      onDataChanged?.();
    } catch (err) {
      notifyError(err);
    }
  };

  const tituloPeriodo =
    modo === "SEMANA"
      ? `Semana ${diasSemana[0]} al ${diasSemana[6]}`
      : `${MESES[cursorDateObj.getMonth()]} ${cursorDateObj.getFullYear()}`;

  return (
    <div className="space-y-4">
      {/* Cabecera y KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className={cardClass("p-3.5")}>
          <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">Eventos en rango</div>
          <div className="text-xl font-semibold tabular-nums text-[#0F1F18] dark:text-[#FAFAFA]">
            {resumen?.total_items ?? 0}
          </div>
        </div>
        <div className={cardClass("p-3.5")}>
          <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">Pendientes / En curso</div>
          <div className="text-xl font-semibold tabular-nums text-amber-700 dark:text-amber-300">
            {resumen?.pendientes_count ?? 0}
          </div>
        </div>
        <div className={cardClass("p-3.5")}>
          <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">Movimientos planeados</div>
          <div className="text-xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
            {resumen?.movimientos_planificados_count ?? 0}
          </div>
        </div>
        <div className={cardClass("p-3.5")}>
          <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">Coberturas activas</div>
          <div className="text-xl font-semibold tabular-nums text-indigo-700 dark:text-indigo-300">
            {resumen?.coberturas_count ?? 0}
          </div>
        </div>
        <div className={cardClass("p-3.5 col-span-2 md:col-span-1")}>
          <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">Vacaciones visibles</div>
          <div className="text-xl font-semibold tabular-nums text-sky-700 dark:text-sky-300">
            {resumen?.vacaciones_count ?? 0}
          </div>
        </div>
      </div>

      {/* Barra de controles */}
      <div className={cardClass("p-3.5 space-y-3")}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5] dark:bg-[#18181B] p-0.5">
              {(["MES", "SEMANA", "LISTA"] as ModoVistaAgenda[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setModo(m)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    modo === m
                      ? "bg-white text-emerald-800 shadow-xs dark:bg-indigo-600 dark:text-white"
                      : "text-[#52635B] hover:text-[#0F1F18] dark:text-[#A1A1AA] dark:hover:text-white"
                  }`}
                >
                  {m === "MES" ? "Mes" : m === "SEMANA" ? "Semana" : "Lista"}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => navegar(-1)}
                className={btnClass("secondary", "sm")}
                title="Anterior"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setCursorFecha(hoyIso);
                  setFechaSeleccionada(hoyIso);
                }}
                className={btnClass("secondary", "sm")}
              >
                Hoy
              </button>
              <button
                type="button"
                onClick={() => navegar(1)}
                className={btnClass("secondary", "sm")}
                title="Siguiente"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <h2 className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA] px-1">
              {tituloPeriodo}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onIrATablero && (
              <button
                type="button"
                onClick={() => onIrATablero(fechaSeleccionada)}
                className={btnClass("secondary", "sm")}
              >
                <MoveRight className="w-3.5 h-3.5" />
                Ir al Tablero
              </button>
            )}
            {onIrAVacaciones && (
              <button
                type="button"
                onClick={onIrAVacaciones}
                className={btnClass("secondary", "sm")}
              >
                <CalendarDays className="w-3.5 h-3.5" />
                Vacaciones
              </button>
            )}
            <button
              type="button"
              onClick={() => void cargarAgenda()}
              className={btnClass("secondary", "sm")}
              title="Recargar agenda"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${cargando ? "animate-spin" : ""}`} />
            </button>
            {!soloLectura && (
              <>
                <button
                  type="button"
                  onClick={() => abrirNuevo(fechaSeleccionada, "MOVIMIENTO")}
                  className={btnClass("secondary", "sm")}
                >
                  <MoveRight className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  Planificar movimiento
                </button>
                <button
                  type="button"
                  onClick={() => abrirNuevo(fechaSeleccionada, "TAREA_RH")}
                  className={btnClass("primary", "sm")}
                >
                  <CalendarPlus className="w-3.5 h-3.5" />
                  Nuevo evento
                </button>
              </>
            )}
          </div>
        </div>

        {/* Filtros */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#52635B] dark:text-zinc-500 absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar título, empleado, nota..."
              className={inputClass("pl-8 text-xs")}
            />
          </div>

          <select
            value={categoriaFiltro}
            onChange={(e) => setCategoriaFiltro(e.target.value)}
            className={selectClass("text-xs")}
          >
            <option value="TODAS">Todas las categorías</option>
            {CATEGORIAS_AGENDA.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>

          <select
            value={estadoFiltro}
            onChange={(e) => setEstadoFiltro(e.target.value)}
            className={selectClass("text-xs")}
          >
            <option value="TODOS">Todos los estados</option>
            <option value="PENDIENTE">Pendiente / Programada</option>
            <option value="EN_PROGRESO">En progreso / Activa</option>
            <option value="COMPLETADA">Completada</option>
            <option value="CANCELADA">Cancelada</option>
          </select>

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

          <select
            value={empleadoFiltro}
            onChange={(e) => setEmpleadoFiltro(e.target.value ? Number(e.target.value) : "")}
            className={selectClass("text-xs")}
          >
            <option value="">Todos los empleados</option>
            {empleados.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.numero_empleado} · {emp.nombre_completo}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Área principal: Calendario / Lista + Panel del Día */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-8">
          {modo === "MES" && (
            <div className={cardClass("overflow-hidden")}>
              <div className="grid grid-cols-7 border-b border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5]/80 dark:bg-[#18181B]">
                {DIAS_SEMANA.map((d) => (
                  <div
                    key={d}
                    className="py-2 px-2 text-[11px] font-semibold text-center text-[#52635B] dark:text-[#A1A1AA]"
                  >
                    {d}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7">
                {celdasMes.map((celda) => {
                  const items = itemsPorDia.get(celda.fecha) ?? [];
                  const esHoy = celda.fecha === hoyIso;
                  const seleccionado = celda.fecha === fechaSeleccionada;
                  const esDrop = dropTargetDia === celda.fecha;
                  const diaNum = Number(celda.fecha.slice(-2));

                  return (
                    <div
                      key={celda.fecha}
                      data-drop-agenda-fecha={celda.fecha}
                      onClick={() => setFechaSeleccionada(celda.fecha)}
                      className={`min-h-[104px] p-1.5 border-r border-b border-emerald-950/8 dark:border-white/[0.06] cursor-pointer transition-colors flex flex-col gap-1 ${
                        !celda.enMes
                          ? "bg-emerald-950/[0.02] dark:bg-black/20 opacity-60"
                          : "bg-white/80 dark:bg-[#111114]"
                      } ${
                        seleccionado
                          ? "ring-2 ring-inset ring-emerald-500 dark:ring-indigo-500"
                          : ""
                      } ${
                        esDrop
                          ? "bg-emerald-100/70 dark:bg-indigo-500/20"
                          : "hover:bg-emerald-50/40 dark:hover:bg-white/[0.03]"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-full ${
                            esHoy
                              ? "bg-emerald-600 text-white dark:bg-indigo-500 font-semibold"
                              : "text-[#0F1F18] dark:text-[#FAFAFA]"
                          }`}
                        >
                          {diaNum}
                        </span>
                        {!soloLectura && seleccionado && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              abrirNuevo(celda.fecha);
                            }}
                            className="text-[10px] px-1 rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-indigo-500/20 dark:text-indigo-200"
                            title="Agendar en este día"
                          >
                            +
                          </button>
                        )}
                      </div>

                      <div className="space-y-0.5 overflow-hidden">
                        {items.slice(0, 3).map((it) => (
                          <div
                            key={`${celda.fecha}:${it.clave}`}
                            onPointerDown={(e) => {
                              if (soloLectura || !it.editable || !it.fuente_id || e.button !== 0) {
                                return;
                              }
                              e.stopPropagation();
                              setDragAgenda({
                                id: it.fuente_id,
                                titulo: it.titulo,
                                color: it.color,
                                fechaOrigen: it.fecha_inicio,
                                startX: e.clientX,
                                startY: e.clientY,
                                x: e.clientX,
                                y: e.clientY,
                                active: false,
                              });
                            }}
                            title={`${it.titulo}${it.editable ? " (arrastra para mover de día)" : ""}`}
                            className={`px-1.5 py-0.5 rounded border text-[10px] truncate select-none touch-none ${chipColorClass(
                              it.color
                            )} ${it.estado === "COMPLETADA" ? "line-through opacity-65" : ""} ${
                              !soloLectura && it.editable ? "cursor-grab active:cursor-grabbing" : ""
                            }`}
                          >
                            {!it.todo_el_dia && it.hora_inicio ? `${it.hora_inicio} ` : ""}
                            {it.titulo}
                          </div>
                        ))}
                        {items.length > 3 && (
                          <div className="text-[10px] text-[#52635B] dark:text-[#A1A1AA] px-1 font-medium">
                            +{items.length - 3} más
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {modo === "SEMANA" && (
            <div className="grid grid-cols-1 md:grid-cols-7 gap-2">
              {diasSemana.map((dia) => {
                const items = itemsPorDia.get(dia) ?? [];
                const dObj = parseIsoLocal(dia);
                const jsDay = dObj.getDay();
                const labelDia = DIAS_SEMANA[jsDay === 0 ? 6 : jsDay - 1];
                const esHoy = dia === hoyIso;
                const sel = dia === fechaSeleccionada;

                return (
                  <div
                    key={dia}
                    data-drop-agenda-fecha={dia}
                    onClick={() => setFechaSeleccionada(dia)}
                    className={cardClass(
                      `p-2.5 min-h-[260px] flex flex-col gap-2 cursor-pointer ${
                        sel ? "ring-2 ring-emerald-500 dark:ring-indigo-500" : ""
                      } ${dropTargetDia === dia ? "bg-emerald-50/70 dark:bg-indigo-500/20" : ""}`
                    )}
                  >
                    <div className="flex items-center justify-between border-b border-emerald-950/10 dark:border-white/10 pb-1.5">
                      <div>
                        <div className="text-[10px] uppercase text-[#52635B] dark:text-[#A1A1AA]">
                          {labelDia}
                        </div>
                        <div
                          className={`text-xs font-mono font-semibold tabular-nums ${
                            esHoy ? "text-emerald-700 dark:text-indigo-300" : ""
                          }`}
                        >
                          {dia.slice(5)}
                        </div>
                      </div>
                      {!soloLectura && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            abrirNuevo(dia);
                          }}
                          className={btnClass("ghost", "sm")}
                        >
                          +
                        </button>
                      )}
                    </div>

                    <div className="space-y-1.5 flex-1">
                      {items.length === 0 ? (
                        <div className="text-[11px] text-[#52635B]/60 dark:text-zinc-600 italic">
                          Sin eventos
                        </div>
                      ) : (
                        items.map((it) => (
                          <div
                            key={`${dia}:${it.clave}`}
                            onPointerDown={(e) => {
                              if (soloLectura || !it.editable || !it.fuente_id || e.button !== 0) {
                                return;
                              }
                              e.stopPropagation();
                              setDragAgenda({
                                id: it.fuente_id,
                                titulo: it.titulo,
                                color: it.color,
                                fechaOrigen: it.fecha_inicio,
                                startX: e.clientX,
                                startY: e.clientY,
                                x: e.clientX,
                                y: e.clientY,
                                active: false,
                              });
                            }}
                            className={`p-1.5 rounded border text-[11px] space-y-0.5 select-none touch-none ${chipColorClass(
                              it.color
                            )} ${
                              !soloLectura && it.editable ? "cursor-grab active:cursor-grabbing" : ""
                            }`}
                          >
                            <div className="font-medium leading-tight">{it.titulo}</div>
                            {!it.todo_el_dia && it.hora_inicio && (
                              <div className="text-[10px] opacity-80 font-mono">
                                {it.hora_inicio}
                                {it.hora_fin ? `–${it.hora_fin}` : ""}
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {modo === "LISTA" && (
            <div className={cardClass("p-4 space-y-2")}>
              <div className="flex items-center justify-between pb-2 border-b border-emerald-950/10 dark:border-white/10">
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <LayoutList className="w-4 h-4 text-emerald-600 dark:text-indigo-400" />
                  Cronograma del {rangoConsulta.desde} al {rangoConsulta.hasta}
                </div>
                <span className="text-xs text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                  {itemsFiltrados.length} elemento(s)
                </span>
              </div>

              {itemsFiltrados.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#52635B] dark:text-[#A1A1AA]">
                  No hay eventos ni recordatorios en este rango con los filtros actuales.
                </div>
              ) : (
                <div className="divide-y divide-emerald-950/8 dark:divide-white/[0.06]">
                  {itemsFiltrados.map((it) => (
                    <div
                      key={it.clave}
                      onClick={() => setFechaSeleccionada(it.fecha_inicio)}
                      className="py-2.5 flex flex-wrap items-center justify-between gap-2 cursor-pointer hover:bg-emerald-50/40 dark:hover:bg-white/[0.03] px-2 rounded"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                            {it.fecha_inicio}
                            {it.fecha_fin !== it.fecha_inicio ? ` → ${it.fecha_fin}` : ""}
                          </span>
                          <StatusBadge tone={tonoEstadoAgenda(it.estado)}>{it.estado}</StatusBadge>
                          <span className={`px-1.5 py-0.5 rounded border text-[10px] ${chipColorClass(it.color)}`}>
                            {it.categoria}
                          </span>
                        </div>
                        <div className="text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
                          {it.titulo}
                        </div>
                        {it.descripcion && (
                          <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                            {it.descripcion}
                          </div>
                        )}
                      </div>

                      {!soloLectura && it.editable && it.fuente_id && (
                        <div className="flex items-center gap-1">
                          {it.categoria === "MOVIMIENTO" &&
                            it.movimiento_ejecutado_id === null &&
                            it.empleado_id &&
                            it.sucursal_destino_id && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConfirmEjecutarItem(it);
                                }}
                                className={btnClass("primary", "sm")}
                              >
                                <Play className="w-3 h-3" />
                                Aplicar al Tablero
                              </button>
                            )}
                          {it.estado !== "COMPLETADA" && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleCambiarEstado(it.fuente_id!, "COMPLETADA");
                              }}
                              className={btnClass("secondary", "sm")}
                              title="Marcar completada"
                            >
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              abrirEditar(it);
                            }}
                            className={btnClass("ghost", "sm")}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Panel lateral del día seleccionado */}
        <div className="xl:col-span-4 space-y-3">
          <div className={cardClass("p-4 space-y-3")}>
            <div className="flex items-center justify-between border-b border-emerald-950/10 dark:border-white/10 pb-2.5">
              <div>
                <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                  Agenda del día
                </div>
                <div className="text-sm font-semibold font-mono tabular-nums text-[#0F1F18] dark:text-[#FAFAFA]">
                  {fechaSeleccionada}
                </div>
              </div>
              {!soloLectura && (
                <button
                  type="button"
                  onClick={() => abrirNuevo(fechaSeleccionada)}
                  className={btnClass("primary", "sm")}
                >
                  <CalendarPlus className="w-3.5 h-3.5" />
                  Agendar
                </button>
              )}
            </div>

            {itemsDiaSeleccionado.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#52635B] dark:text-[#A1A1AA] space-y-2">
                <p>No hay movimientos, vacaciones ni tareas programadas para este día.</p>
                {!soloLectura && (
                  <p className="text-[11px] opacity-80">
                    Tip: En vista Mes o Semana puedes arrastrar cualquier evento manual a otro día
                    para reprogramarlo al instante.
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[60vh] overflow-y-auto pr-1">
                {itemsDiaSeleccionado.map((it) => (
                  <div
                    key={it.clave}
                    className="rounded-lg border border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5]/60 dark:bg-[#18181B]/70 p-3 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`px-1.5 py-0.5 rounded border text-[10px] font-medium ${chipColorClass(it.color)}`}>
                            {it.fuente === "AGENDA_MANUAL" ? it.categoria : it.fuente}
                          </span>
                          <StatusBadge tone={tonoEstadoAgenda(it.estado)}>{it.estado}</StatusBadge>
                          {it.prioridad === "URGENTE" || it.prioridad === "ALTA" ? (
                            <StatusBadge tone={it.prioridad === "URGENTE" ? "red" : "amber"}>
                              {it.prioridad}
                            </StatusBadge>
                          ) : null}
                        </div>
                        <div className="text-xs font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                          {it.titulo}
                        </div>
                      </div>
                    </div>

                    {it.descripcion && (
                      <p className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                        {it.descripcion}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                      <span className="font-mono tabular-nums">
                        {it.fecha_inicio}
                        {it.fecha_fin !== it.fecha_inicio ? ` → ${it.fecha_fin}` : ""}
                      </span>
                      {!it.todo_el_dia && it.hora_inicio && (
                        <span className="inline-flex items-center gap-1 font-mono">
                          <Clock className="w-3 h-3" />
                          {it.hora_inicio}
                          {it.hora_fin ? `–${it.hora_fin}` : ""}
                        </span>
                      )}
                      {it.empleado_nombre && (
                        <span>
                          {it.numero_empleado} · {it.empleado_nombre}
                        </span>
                      )}
                      {it.sucursal_nombre && it.sucursal_destino_nombre && (
                        <span className="inline-flex items-center gap-1 font-medium">
                          {it.sucursal_nombre}
                          <ArrowRight className="w-3 h-3" />
                          {it.sucursal_destino_nombre}
                        </span>
                      )}
                    </div>

                    {it.notas && (
                      <div className="text-[11px] italic text-[#52635B] dark:text-zinc-400 border-t border-emerald-950/10 dark:border-white/10 pt-1.5">
                        {it.notas}
                      </div>
                    )}

                    {!soloLectura && it.editable && it.fuente_id && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-emerald-950/10 dark:border-white/10">
                        {it.categoria === "MOVIMIENTO" &&
                          it.movimiento_ejecutado_id === null &&
                          it.empleado_id &&
                          it.sucursal_destino_id && (
                            <button
                              type="button"
                              onClick={() => setConfirmEjecutarItem(it)}
                              className={btnClass("primary", "sm")}
                            >
                              <Play className="w-3 h-3" />
                              Aplicar al Tablero
                            </button>
                          )}
                        {it.estado !== "COMPLETADA" && (
                          <button
                            type="button"
                            onClick={() => void handleCambiarEstado(it.fuente_id!, "COMPLETADA")}
                            className={btnClass("secondary", "sm")}
                          >
                            <Check className="w-3 h-3 text-emerald-600" />
                            Completar
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => abrirEditar(it)}
                          className={btnClass("secondary", "sm")}
                        >
                          <Edit3 className="w-3 h-3" />
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmEliminarId(it.fuente_id!)}
                          className={btnClass("ghost", "sm")}
                          title="Eliminar evento"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modal Crear / Editar evento en Agenda */}
      {modalAbierto && (
        <div
          className="fixed inset-0 z-50 bg-emerald-950/30 dark:bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleGuardar(e)}
            className="w-full max-w-xl rounded-xl border border-emerald-950/15 dark:border-white/10 bg-white dark:bg-[#111114] shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5]/80 dark:bg-[#18181B]/70 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                {editId ? "Editar evento en agenda" : "Nuevo evento o movimiento planificado"}
              </h3>
              <button
                type="button"
                onClick={() => setModalAbierto(false)}
                className={btnClass("ghost", "sm")}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 max-h-[78vh] overflow-y-auto text-xs">
              <div>
                <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">Título *</label>
                <input
                  type="text"
                  required
                  value={formTitulo}
                  onChange={(e) => setFormTitulo(e.target.value)}
                  placeholder="Ej. Cobertura en Sucursal Norte / Renovación contrato..."
                  className={inputClass()}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">Categoría</label>
                  <select
                    value={formCategoria}
                    onChange={(e) => setFormCategoria(e.target.value as CategoriaAgenda)}
                    className={selectClass("w-full")}
                  >
                    {CATEGORIAS_AGENDA.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">Prioridad</label>
                  <select
                    value={formPrioridad}
                    onChange={(e) => setFormPrioridad(e.target.value as PrioridadAgenda)}
                    className={selectClass("w-full")}
                  >
                    {PRIORIDADES.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">Color</label>
                  <select
                    value={formColor}
                    onChange={(e) => setFormColor(e.target.value as ColorAgenda)}
                    className={selectClass("w-full")}
                  >
                    {COLORES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    Fecha inicio *
                  </label>
                  <input
                    type="date"
                    required
                    value={formFechaIni}
                    onChange={(e) => {
                      setFormFechaIni(e.target.value);
                      if (formFechaFin < e.target.value) setFormFechaFin(e.target.value);
                    }}
                    className={inputClass()}
                  />
                </div>
                <div>
                  <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    Fecha término
                  </label>
                  <input
                    type="date"
                    value={formFechaFin}
                    min={formFechaIni}
                    onChange={(e) => setFormFechaFin(e.target.value)}
                    className={inputClass()}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formTodoDia}
                    onChange={(e) => setFormTodoDia(e.target.checked)}
                    className="rounded border-emerald-950/20"
                  />
                  <span>Todo el día</span>
                </label>

                {!formTodoDia && (
                  <div className="flex items-center gap-2">
                    <input
                      type="time"
                      value={formHoraIni}
                      onChange={(e) => setFormHoraIni(e.target.value)}
                      className={inputClass("w-28")}
                    />
                    <span>a</span>
                    <input
                      type="time"
                      value={formHoraFin}
                      onChange={(e) => setFormHoraFin(e.target.value)}
                      className={inputClass("w-28")}
                    />
                  </div>
                )}

                {editId && (
                  <div className="ml-auto flex items-center gap-2">
                    <span className="text-[#52635B] dark:text-[#A1A1AA]">Estado:</span>
                    <select
                      value={formEstado}
                      onChange={(e) => setFormEstado(e.target.value as EstadoAgenda)}
                      className={selectClass()}
                    >
                      <option value="PENDIENTE">PENDIENTE</option>
                      <option value="EN_PROGRESO">EN_PROGRESO</option>
                      <option value="COMPLETADA">COMPLETADA</option>
                      <option value="CANCELADA">CANCELADA</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    Empleado relacionado {formCategoria === "MOVIMIENTO" ? "*" : "(opcional)"}
                  </label>
                  <select
                    required={formCategoria === "MOVIMIENTO"}
                    value={formEmpId}
                    onChange={(e) => {
                      const val = e.target.value ? Number(e.target.value) : "";
                      setFormEmpId(val);
                      if (val !== "") {
                        const emp = empleados.find((x) => x.id === val);
                        if (emp) setFormSucId(emp.sucursal_id);
                      }
                    }}
                    className={selectClass("w-full")}
                  >
                    <option value="">-- Sin empleado --</option>
                    {empleados
                      .filter((e) => e.estado === "ACTIVO")
                      .map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.numero_empleado} · {emp.nombre_completo} ({emp.sucursal_nombre})
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    Sucursal origen / sede (opcional)
                  </label>
                  <select
                    value={formSucId}
                    onChange={(e) => setFormSucId(e.target.value ? Number(e.target.value) : "")}
                    className={selectClass("w-full")}
                  >
                    <option value="">-- Sin sucursal --</option>
                    {sucursales.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.nombre}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {formCategoria === "MOVIMIENTO" && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 p-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-amber-900 dark:text-amber-200 mb-1 font-medium">
                      Tipo de movimiento planificado *
                    </label>
                    <select
                      value={formTipoMov}
                      onChange={(e) =>
                        setFormTipoMov(
                          e.target.value as "COBERTURA_TEMPORAL" | "TRANSFERENCIA_PERMANENTE"
                        )
                      }
                      className={selectClass("w-full")}
                    >
                      <option value="COBERTURA_TEMPORAL">Cobertura temporal (conserva adscripción)</option>
                      <option value="TRANSFERENCIA_PERMANENTE">
                        Transferencia permanente (cambia adscripción)
                      </option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-amber-900 dark:text-amber-200 mb-1 font-medium">
                      Sucursal destino *
                    </label>
                    <select
                      required
                      value={formSucDestId}
                      onChange={(e) =>
                        setFormSucDestId(e.target.value ? Number(e.target.value) : "")
                      }
                      className={selectClass("w-full")}
                    >
                      <option value="">-- Elegir destino --</option>
                      {sucursales
                        .filter((s) => s.activa && s.id !== formSucId)
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.nombre}
                          </option>
                        ))}
                    </select>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">Descripción</label>
                <textarea
                  rows={2}
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  className={inputClass("resize-none")}
                  placeholder="Detalle operativo o motivo..."
                />
              </div>

              <div>
                <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">Notas</label>
                <input
                  type="text"
                  value={formNotas}
                  onChange={(e) => setFormNotas(e.target.value)}
                  className={inputClass()}
                  placeholder="Observaciones adicionales..."
                />
              </div>
            </div>

            <div className="px-5 py-3 border-t border-emerald-950/10 dark:border-white/10 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalAbierto(false)}
                className={btnClass("secondary")}
              >
                Cancelar
              </button>
              <button type="submit" disabled={guardando} className={btnClass("primary")}>
                {guardando ? "Guardando..." : editId ? "Guardar cambios" : "Agendar"}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={confirmEliminarId !== null}
        title="Eliminar evento de agenda"
        description="¿Deseas eliminar permanentemente este evento de la agenda?"
        confirmLabel="Eliminar"
        tone="danger"
        onCancel={() => setConfirmEliminarId(null)}
        onConfirm={() => void handleEliminar()}
      />

      <ConfirmDialog
        open={confirmEjecutarItem !== null}
        title="Aplicar movimiento planificado al Tablero"
        description={
          confirmEjecutarItem
            ? `Se aplicará el movimiento "${confirmEjecutarItem.titulo}" (${
                confirmEjecutarItem.tipo_movimiento_plan === "TRANSFERENCIA_PERMANENTE"
                  ? "Transferencia permanente"
                  : "Cobertura temporal"
              } del ${confirmEjecutarItem.fecha_inicio} al ${
                confirmEjecutarItem.fecha_fin
              }) y se registrará automáticamente en el Expediente.`
            : ""
        }
        confirmLabel="Aplicar ahora"
        onCancel={() => setConfirmEjecutarItem(null)}
        onConfirm={() => void handleEjecutarMovimiento()}
      />

      {dragAgenda?.active && (
        <div
          className={`fixed pointer-events-none z-50 max-w-[220px] px-2.5 py-1.5 rounded-md border shadow-xl text-xs font-medium truncate ${chipColorClass(
            dragAgenda.color
          )}`}
          style={{
            left: dragAgenda.x + 12,
            top: dragAgenda.y + 12,
          }}
        >
          {dragAgenda.titulo}
        </div>
      )}
    </div>
  );
}
