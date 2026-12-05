import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowRightLeft,
  BadgeDollarSign,
  CalendarClock,
  Download,
  FileText,
  Lock,
  Paperclip,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { apiEtapa7 } from "../api/etapa7";
import type {
  AcontecimientoDetalle,
  CategoriaAcontecimiento,
  ExpedienteEmpleado,
} from "../types/etapa7";
import { hoyIso } from "../types/nucleo";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import { SlideDrawer } from "./ui/SlideDrawer";
import {
  btnClass,
  EmptyState,
  inputClass,
  LoadingBlock,
  selectClass,
  StatusBadge,
} from "./ui/primitives";
import { useToast } from "./ui/ToastContext";

interface Props {
  empleadoId: number;
  soloLectura: boolean;
}

const CATEGORIAS_OPCIONES: { value: CategoriaAcontecimiento; label: string }[] = [
  { value: "SITUACION_ADMINISTRATIVA", label: "Situación administrativa" },
  { value: "MOVIMIENTO_LABORAL", label: "Movimiento laboral" },
  { value: "INCIDENCIA_LABORAL", label: "Incidencia laboral" },
  { value: "INFORMACION_ECONOMICA", label: "Información económica" },
  { value: "OTRO", label: "Otro acontecimiento" },
];

const SUBTIPOS_SUGERIDOS: Record<CategoriaAcontecimiento, { value: string; label: string }[]> = {
  SITUACION_ADMINISTRATIVA: [
    { value: "CONFLICTO_CLIENTE", label: "Conflicto con cliente (Sensible)" },
    { value: "REPORTE_INTERNO", label: "Reporte interno (Sensible)" },
    { value: "QUEJA", label: "Queja recibida (Sensible)" },
    { value: "AMONESTACION", label: "Amonestación (Sensible)" },
    { value: "SEGUIMIENTO_ADMIN", label: "Seguimiento administrativo" },
    { value: "RECONOCIMIENTO", label: "Reconocimiento / Felicitación" },
  ],
  MOVIMIENTO_LABORAL: [
    { value: "CAMBIO_PUESTO", label: "Cambio de puesto" },
    { value: "CAMBIO_SUCURSAL", label: "Cambio de sucursal" },
    { value: "COBERTURA_TEMPORAL", label: "Cobertura temporal" },
    { value: "OTRO_MOVIMIENTO", label: "Otro movimiento" },
  ],
  INCIDENCIA_LABORAL: [
    { value: "SITUACION_MEDICA", label: "Situación médica / justificante (Sensible)" },
    { value: "PERMISO_ESPECIAL", label: "Permiso especial" },
    { value: "CAPACITACION", label: "Capacitación" },
  ],
  INFORMACION_ECONOMICA: [
    { value: "ACUERDO_ECONOMICO", label: "Acuerdo económico" },
    { value: "BONO_ESPECIAL", label: "Compensación extraordinaria" },
  ],
  OTRO: [{ value: "OTRO", label: "Acontecimiento personalizado" }],
};

function categoriaVisual(cat: CategoriaAcontecimiento): {
  label: string;
  tone: "indigo" | "amber" | "red" | "emerald" | "neutral";
  dotClass: string;
  Icon: typeof ArrowRightLeft;
} {
  switch (cat) {
    case "MOVIMIENTO_LABORAL":
      return {
        label: "Movimiento Laboral",
        tone: "indigo",
        dotClass: "bg-teal-600 dark:bg-indigo-500",
        Icon: ArrowRightLeft,
      };
    case "INCIDENCIA_LABORAL":
      return {
        label: "Incidencia Laboral",
        tone: "amber",
        dotClass: "bg-amber-500",
        Icon: CalendarClock,
      };
    case "SITUACION_ADMINISTRATIVA":
      return {
        label: "Situación Admin.",
        tone: "red",
        dotClass: "bg-rose-500",
        Icon: AlertTriangle,
      };
    case "INFORMACION_ECONOMICA":
      return {
        label: "Info. Económica",
        tone: "emerald",
        dotClass: "bg-emerald-600",
        Icon: BadgeDollarSign,
      };
    default:
      return {
        label: "Otro",
        tone: "neutral",
        dotClass: "bg-zinc-500",
        Icon: Sparkles,
      };
  }
}

export function ExpedienteTimelinePanel({ empleadoId, soloLectura }: Props) {
  const [expediente, setExpediente] = useState<ExpedienteEmpleado | null>(null);
  const [loading, setLoading] = useState(false);
  const [ordenAsc, setOrdenAsc] = useState(false);
  const [filtroCategoria, setFiltroCategoria] = useState<string>("TODAS");
  const [filtroOrigen, setFiltroOrigen] = useState<"TODOS" | "AUTOMATICO" | "MANUAL">("TODOS");
  const [busqueda, setBusqueda] = useState("");
  const [vistaMovimientos, setVistaMovimientos] = useState(false);

  // Alta manual en SlideDrawer
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [fechaEv, setFechaEv] = useState(hoyIso());
  const [categoria, setCategoria] = useState<CategoriaAcontecimiento>("SITUACION_ADMINISTRATIVA");
  const [subtipo, setSubtipo] = useState("CONFLICTO_CLIENTE");
  const [titulo, setTitulo] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [motivo, setMotivo] = useState("");
  const [observaciones, setObservaciones] = useState("");
  const [esSensible, setEsSensible] = useState(false);
  const [docNombre, setDocNombre] = useState<string | null>(null);
  const [docBytes, setDocBytes] = useState<number[] | null>(null);
  const [docMime, setDocMime] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [eliminarTarget, setEliminarTarget] = useState<AcontecimientoDetalle | null>(null);

  const { notifyError, notifySuccess } = useToast();

  const cargarExpediente = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiEtapa7.obtenerExpedienteEmpleado(empleadoId, ordenAsc);
      setExpediente(data);
    } catch (err) {
      notifyError(err);
    } finally {
      setLoading(false);
    }
  }, [empleadoId, ordenAsc, notifyError]);

  useEffect(() => {
    void cargarExpediente();
  }, [cargarExpediente]);

  const acontecimientosFiltrados = useMemo(() => {
    if (!expediente) return [];
    const q = busqueda.trim().toLowerCase();
    return expediente.acontecimientos.filter((a) => {
      if (filtroCategoria !== "TODAS" && a.categoria !== filtroCategoria) return false;
      if (filtroOrigen !== "TODOS" && a.origen !== filtroOrigen) return false;
      if (
        q &&
        !a.titulo.toLowerCase().includes(q) &&
        !a.descripcion.toLowerCase().includes(q) &&
        !a.motivo.toLowerCase().includes(q) &&
        !a.subtipo.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [expediente, filtroCategoria, filtroOrigen, busqueda]);

  const handleSeleccionarArchivo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    setDocNombre(file.name);
    setDocBytes(Array.from(new Uint8Array(buffer)));
    setDocMime(file.type || "application/octet-stream");
    e.target.value = "";
  };

  const handleAdjuntarExtra = async (
    acontecimientoId: number,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      await apiEtapa7.adjuntarDocumentoAcontecimiento(acontecimientoId, {
        nombre_archivo: file.name,
        bytes: Array.from(new Uint8Array(buffer)),
        mime_type: file.type || "application/octet-stream",
      });
      notifySuccess(`Documento "${file.name}" adjuntado.`);
      await cargarExpediente();
    } catch (err) {
      notifyError(err);
    } finally {
      e.target.value = "";
    }
  };

  const handleDescargarDocumento = async (docId: number) => {
    try {
      const res = await apiEtapa7.leerDocumentoAcontecimiento(docId);
      const blob = new Blob([new Uint8Array(res.bytes)], { type: res.mime_type });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = res.nombre_archivo;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      notifyError(err);
    }
  };

  const handleGuardarManual = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiEtapa7.crearAcontecimientoManual({
        empleado_id: empleadoId,
        fecha_acontecimiento: fechaEv,
        categoria,
        subtipo,
        titulo,
        descripcion,
        motivo,
        observaciones,
        es_sensible: esSensible,
        documento:
          docNombre && docBytes
            ? { nombre_archivo: docNombre, bytes: docBytes, mime_type: docMime }
            : null,
      });
      notifySuccess("Acontecimiento registrado en el expediente.");
      setDrawerOpen(false);
      setTitulo("");
      setDescripcion("");
      setMotivo("");
      setObservaciones("");
      setEsSensible(false);
      setDocNombre(null);
      setDocBytes(null);
      setDocMime(null);
      await cargarExpediente();
    } catch (err) {
      notifyError(err);
    } finally {
      setSaving(false);
    }
  };

  const ejecutarEliminarManual = async (mot: string) => {
    if (!eliminarTarget) return;
    setSaving(true);
    try {
      await apiEtapa7.eliminarAcontecimientoManual(eliminarTarget.id, mot);
      notifySuccess("Acontecimiento manual eliminado y auditado.");
      setEliminarTarget(null);
      await cargarExpediente();
    } catch (err) {
      notifyError(err);
    } finally {
      setSaving(false);
    }
  };

  if (loading && !expediente) {
    return <LoadingBlock text="Cargando línea de tiempo del expediente..." />;
  }

  return (
    <div className="space-y-4">
      {/* Resumen y controles */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <StatusBadge tone="emerald">
            Automáticos: {expediente?.total_automaticos ?? 0}
          </StatusBadge>
          <StatusBadge tone="indigo">Manuales: {expediente?.total_manuales ?? 0}</StatusBadge>
          {expediente?.cobertura_activa && (
            <StatusBadge tone="amber">
              Cobertura activa en {expediente.cobertura_activa.sucursal_destino_nombre}
            </StatusBadge>
          )}
          {(expediente?.total_sensibles_ocultos ?? 0) > 0 && (
            <StatusBadge tone="red">
              {expediente?.total_sensibles_ocultos} sensible(s) protegido(s)
            </StatusBadge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setVistaMovimientos((v) => !v)}
            className={btnClass(vistaMovimientos ? "primary" : "secondary", "sm")}
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            {vistaMovimientos
              ? "Ver Línea de Tiempo"
              : `Movimientos Formales (${expediente?.movimientos.length ?? 0})`}
          </button>

          {!soloLectura && (
            <button
              type="button"
              onClick={() => {
                setFechaEv(hoyIso());
                setDrawerOpen(true);
              }}
              className={btnClass("primary", "sm")}
            >
              <Plus className="w-3.5 h-3.5" />
              Agregar acontecimiento
            </button>
          )}
        </div>
      </div>

      {/* Filtros del Timeline */}
      {!vistaMovimientos && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-950/10 bg-[#F7FCF9] dark:border-white/10 dark:bg-[#18181B]/70 p-2.5">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-[#52635B] dark:text-[#A1A1AA] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar acontecimiento, motivo o descripción..."
              className={inputClass("w-full pl-8 text-xs")}
            />
          </div>

          <select
            value={filtroCategoria}
            onChange={(e) => setFiltroCategoria(e.target.value)}
            className={selectClass("text-xs")}
          >
            <option value="TODAS">Todas las categorías</option>
            {CATEGORIAS_OPCIONES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>

          <select
            value={filtroOrigen}
            onChange={(e) =>
              setFiltroOrigen(e.target.value as "TODOS" | "AUTOMATICO" | "MANUAL")
            }
            className={selectClass("text-xs")}
          >
            <option value="TODOS">Todos los orígenes</option>
            <option value="AUTOMATICO">Automáticos</option>
            <option value="MANUAL">Manuales</option>
          </select>

          <button
            type="button"
            onClick={() => setOrdenAsc((v) => !v)}
            className={btnClass("secondary", "sm")}
            title="Cambiar orden cronológico"
          >
            <ArrowDownUp className="w-3.5 h-3.5" />
            {ordenAsc ? "Más antiguo primero" : "Más reciente primero"}
          </button>
        </div>
      )}

      {vistaMovimientos ? (
        !expediente || expediente.movimientos.length === 0 ? (
          <EmptyState
            title="Sin movimientos formales registrados"
            description="Los traslados de sucursal, cambios de puesto, altas, bajas y reingresos aparecen aquí automáticamente."
          />
        ) : (
          <div className="space-y-2.5 max-h-[46vh] overflow-y-auto pr-1">
            {expediente.movimientos.map((m) => (
              <div
                key={m.id}
                className="rounded-lg border border-emerald-950/10 bg-white dark:border-white/10 dark:bg-[#18181B]/70 p-3.5 text-xs space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <StatusBadge tone="indigo">{m.tipo_movimiento}</StatusBadge>
                    <span className="font-mono text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums">
                      {m.fecha_movimiento}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-[#52635B] dark:text-[#A1A1AA]">
                    {m.usuario_responsable}
                  </span>
                </div>
                <div className="text-[#0F1F18] dark:text-[#FAFAFA]">
                  {m.sucursal_origen_nombre && m.sucursal_destino_nombre && (
                    <span>
                      Sucursal: <strong>{m.sucursal_origen_nombre}</strong> →{" "}
                      <strong className="text-emerald-700 dark:text-indigo-300">
                        {m.sucursal_destino_nombre}
                      </strong>
                      {" · "}
                    </span>
                  )}
                  {m.puesto_anterior && m.puesto_nuevo && (
                    <span>
                      Puesto: <strong>{m.puesto_anterior}</strong> →{" "}
                      <strong>{m.puesto_nuevo}</strong>
                      {" · "}
                    </span>
                  )}
                  {m.patron_anterior && m.patron_nuevo && (
                    <span>
                      Patrón: <strong>{m.patron_anterior}</strong> →{" "}
                      <strong>{m.patron_nuevo}</strong>
                    </span>
                  )}
                </div>
                <div className="text-[#52635B] dark:text-[#A1A1AA]">
                  Motivo: {m.motivo}
                  {m.observaciones ? ` — ${m.observaciones}` : ""}
                </div>
              </div>
            ))}
          </div>
        )
      ) : acontecimientosFiltrados.length === 0 ? (
        <EmptyState
          title="Sin acontecimientos registrados en este filtro"
          description="Los acontecimientos se generan automáticamente al operar o puedes agregar registros manuales."
        />
      ) : (
        /* Línea de tiempo vertical */
        <div className="relative pl-6 space-y-3 max-h-[50vh] overflow-y-auto pr-1 before:content-[''] before:absolute before:left-[11px] before:top-2 before:bottom-2 before:w-px before:bg-emerald-950/15 dark:before:bg-white/15">
          {acontecimientosFiltrados.map((ev) => {
            const vis = categoriaVisual(ev.categoria);
            const Icon = vis.Icon;
            return (
              <div key={ev.id} className="relative">
                <div
                  className={`absolute -left-6 top-3 w-[22px] h-[22px] rounded-full ${vis.dotClass} text-white flex items-center justify-center ring-4 ring-white dark:ring-[#111114]`}
                >
                  <Icon className="w-3 h-3" />
                </div>

                <div className="rounded-lg border border-emerald-950/10 bg-white dark:border-white/10 dark:bg-[#18181B]/70 p-3.5 text-xs space-y-2 shadow-2xs">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-semibold text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums">
                        {ev.fecha_acontecimiento}
                      </span>
                      <StatusBadge tone={vis.tone}>{vis.label}</StatusBadge>
                      <StatusBadge tone={ev.origen === "AUTOMATICO" ? "neutral" : "indigo"}>
                        {ev.origen}
                      </StatusBadge>
                      {ev.es_sensible && (
                        <StatusBadge tone="red">
                          <span className="inline-flex items-center gap-1">
                            <Lock className="w-2.5 h-2.5" /> Sensible
                          </span>
                        </StatusBadge>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-mono text-[#52635B] dark:text-[#A1A1AA]">
                        {ev.usuario_responsable}
                      </span>
                      {!soloLectura && ev.origen === "MANUAL" && (
                        <button
                          type="button"
                          onClick={() => setEliminarTarget(ev)}
                          className={btnClass("ghost", "sm")}
                          title="Eliminar registro manual"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-red-500" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <div className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                      {ev.titulo}
                    </div>
                    {ev.descripcion && (
                      <p className="text-[#52635B] dark:text-[#A1A1AA] mt-0.5">
                        {ev.descripcion}
                      </p>
                    )}
                  </div>

                  {(ev.motivo || ev.observaciones) && !ev.protegido_sensible && (
                    <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA] bg-[#F7FCF9] dark:bg-[#09090B]/50 rounded px-2.5 py-1.5 space-y-0.5">
                      {ev.motivo && (
                        <div>
                          <strong>Motivo:</strong> {ev.motivo}
                        </div>
                      )}
                      {ev.observaciones && (
                        <div>
                          <strong>Observaciones:</strong> {ev.observaciones}
                        </div>
                      )}
                    </div>
                  )}

                  {!ev.protegido_sensible && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {ev.documentos.map((doc) => (
                          <button
                            key={doc.id}
                            type="button"
                            onClick={() => void handleDescargarDocumento(doc.id)}
                            className="inline-flex items-center gap-1 rounded border border-emerald-950/15 bg-[#F2FAF5] hover:bg-emerald-100/80 dark:border-white/10 dark:bg-[#09090B] dark:hover:bg-white/10 px-2 py-1 text-[11px] text-[#0F1F18] dark:text-[#FAFAFA] transition"
                          >
                            <FileText className="w-3 h-3 text-emerald-600 dark:text-indigo-400" />
                            <span>{doc.nombre_archivo}</span>
                            <Download className="w-3 h-3 opacity-70" />
                          </button>
                        ))}
                      </div>

                      {!soloLectura && (
                        <label className="cursor-pointer inline-flex items-center gap-1 text-[11px] text-emerald-700 hover:underline dark:text-indigo-300">
                          <Paperclip className="w-3 h-3" />
                          Adjuntar documento
                          <input
                            type="file"
                            className="hidden"
                            onChange={(e) => void handleAdjuntarExtra(ev.id, e)}
                          />
                        </label>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Drawer de nuevo acontecimiento manual */}
      <SlideDrawer
        open={drawerOpen}
        title="Agregar Acontecimiento al Expediente"
        subtitle={
          expediente
            ? `${expediente.numero_empleado} — ${expediente.nombre_completo}`
            : undefined
        }
        onClose={() => !saving && setDrawerOpen(false)}
      >
        <form onSubmit={(e) => void handleGuardarManual(e)} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                Categoría *
              </label>
              <select
                value={categoria}
                onChange={(e) => {
                  const cat = e.target.value as CategoriaAcontecimiento;
                  setCategoria(cat);
                  const first = SUBTIPOS_SUGERIDOS[cat][0]?.value ?? "OTRO";
                  setSubtipo(first);
                }}
                className={`${selectClass()} w-full`}
              >
                {CATEGORIAS_OPCIONES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                Tipo / Subcategoría *
              </label>
              <select
                value={subtipo}
                onChange={(e) => setSubtipo(e.target.value)}
                className={`${selectClass()} w-full`}
              >
                {SUBTIPOS_SUGERIDOS[categoria].map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                Fecha *
              </label>
              <input
                type="date"
                required
                value={fechaEv}
                onChange={(e) => setFechaEv(e.target.value)}
                className={inputClass("w-full font-mono tabular-nums")}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                Título del acontecimiento *
              </label>
              <input
                type="text"
                required
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                placeholder="Ej. Conflicto en mostrador / Reconocimiento puntualidad..."
                className={inputClass("w-full")}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
              Descripción detallada
            </label>
            <textarea
              rows={3}
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              placeholder="Qué ocurrió, contexto y participantes..."
              className={inputClass("w-full")}
            />
          </div>

          <div>
            <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
              Motivo / Fuente del reporte *
            </label>
            <input
              type="text"
              required
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ej. Reporte de encargado de sucursal"
              className={inputClass("w-full")}
            />
          </div>

          <div>
            <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
              Observaciones / Acuerdos
            </label>
            <input
              type="text"
              value={observaciones}
              onChange={(e) => setObservaciones(e.target.value)}
              placeholder="Seguimiento acordado..."
              className={inputClass("w-full")}
            />
          </div>

          <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-950/10 bg-[#F7FCF9] dark:border-white/10 dark:bg-[#18181B] p-3 text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer text-[#0F1F18] dark:text-[#FAFAFA]">
              <input
                type="checkbox"
                checked={esSensible}
                onChange={(e) => setEsSensible(e.target.checked)}
              />
              <span>
                Marcar como confidencial / sensible (restringido para rol CONSULTA)
              </span>
            </label>
          </div>

          <div>
            <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
              Documento adjunto opcional (PDF, imagen, acta...)
            </label>
            <div className="flex items-center gap-2">
              <label className={`cursor-pointer ${btnClass("secondary", "sm")}`}>
                <Paperclip className="w-3.5 h-3.5" />
                {docNombre ? "Cambiar archivo" : "Seleccionar archivo"}
                <input
                  type="file"
                  className="hidden"
                  onChange={(e) => void handleSeleccionarArchivo(e)}
                />
              </label>
              {docNombre && (
                <span className="text-xs font-mono text-emerald-700 dark:text-indigo-300 truncate">
                  {docNombre}
                </span>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-emerald-950/10 dark:border-white/10">
            <button
              type="button"
              disabled={saving}
              onClick={() => setDrawerOpen(false)}
              className={btnClass("secondary")}
            >
              Cancelar
            </button>
            <button type="submit" disabled={saving} className={btnClass("primary")}>
              <Plus className="w-4 h-4" />
              {saving ? "Guardando..." : "Guardar en Expediente"}
            </button>
          </div>
        </form>
      </SlideDrawer>

      <ConfirmDialog
        open={eliminarTarget !== null}
        title="Eliminar acontecimiento manual"
        tone="danger"
        confirmLabel="Eliminar registro"
        requireMotivo
        motivoLabel="Motivo de eliminación"
        motivoPlaceholder="Ej. Registro capturado en el empleado equivocado..."
        busy={saving}
        description={
          eliminarTarget
            ? `Se eliminará "${eliminarTarget.titulo}" (${eliminarTarget.fecha_acontecimiento}). Quedará constancia en audit_log.`
            : ""
        }
        onCancel={() => setEliminarTarget(null)}
        onConfirm={(m) => void ejecutarEliminarManual(m)}
      />
    </div>
  );
}
