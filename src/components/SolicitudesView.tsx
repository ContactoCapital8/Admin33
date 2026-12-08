import {
  Briefcase,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  UserPlus,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiEtapa9 } from "../api/etapa9";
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
  type BadgeTone,
} from "./ui/primitives";
import { useToast } from "./ui/ToastContext";
import { hoyIso, type Sucursal } from "../types/nucleo";
import type {
  ArchivoSolicitudInput,
  CandidatoPrefill,
  EstatusSolicitud,
  FilaConfirmarGoogleForms,
  FuenteSolicitud,
  GoogleFormsImportPreview,
  SolicitudDetalle,
  SolicitudResumen,
  TableroSolicitudesResumen,
  TipoDocumentoSolicitud,
} from "../types/etapa9";

interface SolicitudesViewProps {
  sucursales: Sucursal[];
  soloLectura?: boolean;
  onContratarCandidato: (prefill: CandidatoPrefill) => void;
  onVerEmpleado?: (empleadoId: number) => void;
}

const ESTATUS_LIST: { value: EstatusSolicitud; label: string; tone: BadgeTone }[] = [
  { value: "NUEVO", label: "Nuevo", tone: "sky" },
  { value: "EN_PRESELECCION", label: "En preselección", tone: "amber" },
  { value: "ENTREVISTA", label: "Entrevista", tone: "indigo" },
  { value: "APROBADO", label: "Aprobado", tone: "emerald" },
  { value: "DESCARTADO", label: "Descartado", tone: "red" },
];

const FUENTES: { value: FuenteSolicitud; label: string }[] = [
  { value: "SOLICITUD_FISICA", label: "Solicitud física" },
  { value: "WHATSAPP", label: "WhatsApp" },
  { value: "GOOGLE_FORMS", label: "Google Forms" },
  { value: "OTRO", label: "Otro medio" },
];

function estatusMeta(estatus: string): { label: string; tone: BadgeTone } {
  return (
    ESTATUS_LIST.find((e) => e.value === estatus) ?? {
      label: estatus,
      tone: "neutral",
    }
  );
}

function fuenteLabel(fuente: string): string {
  return FUENTES.find((f) => f.value === fuente)?.label ?? fuente;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function SolicitudesView({
  sucursales,
  soloLectura = false,
  onContratarCandidato,
  onVerEmpleado,
}: SolicitudesViewProps) {
  const [resumen, setResumen] = useState<TableroSolicitudesResumen | null>(null);
  const [cargando, setCargando] = useState(false);

  const [estatusFiltro, setEstatusFiltro] = useState<string>("TODOS");
  const [puestoFiltro, setPuestoFiltro] = useState<string>("TODOS");
  const [busqueda, setBusqueda] = useState("");

  // Detalle en Drawer
  const [detalle, setDetalle] = useState<SolicitudDetalle | null>(null);
  const [tabDetalle, setTabDetalle] = useState<"DATOS" | "ENCUESTA">("DATOS");
  const [notasEdit, setNotasEdit] = useState("");
  const [estatusEdit, setEstatusEdit] = useState<EstatusSolicitud>("NUEVO");
  const [guardandoDetalle, setGuardandoDetalle] = useState(false);

  // Vista previa adjunto en memoria (Blob URL)
  const [previewDoc, setPreviewDoc] = useState<{
    nombre: string;
    mime: string;
    url: string;
  } | null>(null);
  const [confirmEliminarArchId, setConfirmEliminarArchId] = useState<number | null>(null);
  const [tipoDocSubir, setTipoDocSubir] = useState<TipoDocumentoSolicitud>("SOLICITUD");
  const adjuntoInputRef = useRef<HTMLInputElement>(null);

  // Modal Nueva / Editar Solicitud manual
  const [modalManualOpen, setModalManualOpen] = useState(false);
  const [editSolId, setEditSolId] = useState<number | null>(null);
  const [formFecha, setFormFecha] = useState(hoyIso());
  const [formNombre, setFormNombre] = useState("");
  const [formTelefono, setFormTelefono] = useState("");
  const [formCorreo, setFormCorreo] = useState("");
  const [formPuesto, setFormPuesto] = useState("");
  const [formSucId, setFormSucId] = useState<number | "">("");
  const [formFuente, setFormFuente] = useState<FuenteSolicitud>("SOLICITUD_FISICA");
  const [formEstatus, setFormEstatus] = useState<EstatusSolicitud>("NUEVO");
  const [formNotas, setFormNotas] = useState("");
  const [formArchivoInicial, setFormArchivoInicial] = useState<ArchivoSolicitudInput | null>(null);
  const [guardandoManual, setGuardandoManual] = useState(false);

  // Modal Importar Google Forms (CSV / XLSX)
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importPreview, setImportPreview] = useState<GoogleFormsImportPreview | null>(null);
  const [accionesFilas, setAccionesFilas] = useState<
    Record<
      number,
      {
        accion: "CREAR_NUEVO" | "VINCULAR_ENCUESTA" | "OMITIR";
        solicitudDestinoId: number | null;
        sucursalId: number | null;
      }
    >
  >({});
  const [procesandoArchivo, setProcesandoArchivo] = useState(false);
  const [confirmandoImport, setConfirmandoImport] = useState(false);
  const gfInputRef = useRef<HTMLInputElement>(null);

  const { notifyError, notifySuccess } = useToast();

  const cargarSolicitudes = useCallback(async () => {
    setCargando(true);
    try {
      const data = await apiEtapa9.listarSolicitudes(
        estatusFiltro,
        puestoFiltro,
        busqueda.trim() || null
      );
      setResumen(data);
    } catch (err) {
      notifyError(err);
    } finally {
      setCargando(false);
    }
  }, [estatusFiltro, puestoFiltro, busqueda, notifyError]);

  useEffect(() => {
    void cargarSolicitudes();
  }, [cargarSolicitudes]);

  useEffect(() => {
    return () => {
      if (previewDoc?.url) {
        URL.revokeObjectURL(previewDoc.url);
      }
    };
  }, [previewDoc]);

  const abrirDetalle = async (id: number, tabInicial: "DATOS" | "ENCUESTA" = "DATOS") => {
    try {
      const det = await apiEtapa9.obtenerSolicitudDetalle(id);
      setDetalle(det);
      setNotasEdit(det.solicitud.notas_reclutador);
      setEstatusEdit(det.solicitud.estatus as EstatusSolicitud);
      setTabDetalle(tabInicial);
    } catch (err) {
      notifyError(err);
    }
  };

  const abrirNuevaManual = () => {
    if (soloLectura) return;
    setEditSolId(null);
    setFormFecha(hoyIso());
    setFormNombre("");
    setFormTelefono("");
    setFormCorreo("");
    setFormPuesto("");
    setFormSucId("");
    setFormFuente("SOLICITUD_FISICA");
    setFormEstatus("NUEVO");
    setFormNotas("");
    setFormArchivoInicial(null);
    setModalManualOpen(true);
  };

  const abrirEditarManual = (s: SolicitudResumen) => {
    if (soloLectura) return;
    setEditSolId(s.id);
    setFormFecha(s.fecha_recepcion);
    setFormNombre(s.nombre_completo);
    setFormTelefono(s.telefono);
    setFormCorreo(s.correo);
    setFormPuesto(s.puesto_aplica);
    setFormSucId(s.sucursal_interes_id ?? "");
    setFormFuente((s.fuente as FuenteSolicitud) || "SOLICITUD_FISICA");
    setFormEstatus((s.estatus as EstatusSolicitud) || "NUEVO");
    setFormNotas(s.notas_reclutador);
    setFormArchivoInicial(null);
    setModalManualOpen(true);
  };

  const handleFileInicialChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    setFormArchivoInicial({
      nombre_archivo: file.name,
      bytes: Array.from(new Uint8Array(buf)),
      mime_type: file.type || null,
      tipo_documento: "SOLICITUD",
    });
  };

  const handleGuardarManual = async (e: React.FormEvent) => {
    e.preventDefault();
    setGuardandoManual(true);
    try {
      const saved = await apiEtapa9.guardarSolicitud({
        id: editSolId,
        fecha_recepcion: formFecha,
        nombre_completo: formNombre,
        telefono: formTelefono,
        correo: formCorreo,
        puesto_aplica: formPuesto,
        sucursal_interes_id: formSucId === "" ? null : Number(formSucId),
        fuente: formFuente,
        estatus: formEstatus,
        notas_reclutador: formNotas,
        archivo_inicial: formArchivoInicial,
      });
      setModalManualOpen(false);
      notifySuccess(
        editSolId
          ? "Datos del candidato actualizados."
          : "Solicitud de empleo registrada correctamente."
      );
      await cargarSolicitudes();
      if (detalle?.solicitud.id === saved.solicitud.id) {
        setDetalle(saved);
        setNotasEdit(saved.solicitud.notas_reclutador);
        setEstatusEdit(saved.solicitud.estatus as EstatusSolicitud);
      }
    } catch (err) {
      notifyError(err);
    } finally {
      setGuardandoManual(false);
    }
  };

  const handleGuardarDetalleEstatus = async () => {
    if (!detalle || soloLectura) return;
    setGuardandoDetalle(true);
    try {
      const updated = await apiEtapa9.cambiarEstatusSolicitud(
        detalle.solicitud.id,
        estatusEdit,
        notasEdit
      );
      setDetalle(updated);
      notifySuccess("Estatus y notas guardados.");
      await cargarSolicitudes();
    } catch (err) {
      notifyError(err);
    } finally {
      setGuardandoDetalle(false);
    }
  };

  const handleAdjuntarEnDetalle = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !detalle) return;
    try {
      const buf = await file.arrayBuffer();
      await apiEtapa9.adjuntarArchivoSolicitud(detalle.solicitud.id, {
        nombre_archivo: file.name,
        bytes: Array.from(new Uint8Array(buf)),
        mime_type: file.type || null,
        tipo_documento: tipoDocSubir,
      });
      notifySuccess(`Archivo "${file.name}" adjuntado.`);
      await abrirDetalle(detalle.solicitud.id, tabDetalle);
      await cargarSolicitudes();
    } catch (err) {
      notifyError(err);
    }
  };

  const handleVerODescargarArchivo = async (archivoId: number, modo: "VER" | "DESCARGAR") => {
    try {
      const res = await apiEtapa9.leerArchivoSolicitud(archivoId);
      const blob = new Blob([new Uint8Array(res.bytes)], { type: res.mime_type });
      const url = URL.createObjectURL(blob);
      if (modo === "DESCARGAR") {
        const a = document.createElement("a");
        a.href = url;
        a.download = res.nombre_archivo;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        return;
      }
      if (previewDoc?.url) URL.revokeObjectURL(previewDoc.url);
      setPreviewDoc({ nombre: res.nombre_archivo, mime: res.mime_type, url });
    } catch (err) {
      notifyError(err);
    }
  };

  const handleEliminarArchivo = async () => {
    if (confirmEliminarArchId === null || !detalle) return;
    try {
      await apiEtapa9.eliminarArchivoSolicitud(confirmEliminarArchId);
      setConfirmEliminarArchId(null);
      notifySuccess("Archivo eliminado.");
      await abrirDetalle(detalle.solicitud.id, tabDetalle);
      await cargarSolicitudes();
    } catch (err) {
      notifyError(err);
    }
  };

  const handleSeleccionarGoogleForms = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setProcesandoArchivo(true);
    try {
      const buf = await file.arrayBuffer();
      const prev = await apiEtapa9.previsualizarGoogleFormsArchivo(
        Array.from(new Uint8Array(buf)),
        file.name
      );
      setImportPreview(prev);
      const map: Record<
        number,
        {
          accion: "CREAR_NUEVO" | "VINCULAR_ENCUESTA" | "OMITIR";
          solicitudDestinoId: number | null;
          sucursalId: number | null;
        }
      > = {};
      for (const f of prev.filas) {
        map[f.fila_numero] = {
          accion:
            (f.accion_sugerida as "CREAR_NUEVO" | "VINCULAR_ENCUESTA" | "OMITIR") ||
            "OMITIR",
          solicitudDestinoId: f.solicitud_coincidente_id,
          sucursalId: f.sucursal_sugerida_id,
        };
      }
      setAccionesFilas(map);
    } catch (err) {
      notifyError(err);
    } finally {
      setProcesandoArchivo(false);
    }
  };

  const handleConfirmarGoogleForms = async () => {
    if (!importPreview) return;
    setConfirmandoImport(true);
    try {
      const filasPayload: FilaConfirmarGoogleForms[] = importPreview.filas.map((f) => {
        const cfg = accionesFilas[f.fila_numero];
        return {
          fecha_recepcion: f.fecha_recepcion,
          marca_temporal_raw: f.marca_temporal_raw,
          nombre_completo: f.nombre_completo,
          telefono: f.telefono,
          correo: f.correo,
          puesto_aplica: f.puesto_aplica,
          sucursal_interes_id: cfg?.sucursalId ?? f.sucursal_sugerida_id,
          accion: cfg?.accion ?? "OMITIR",
          solicitud_destino_id: cfg?.solicitudDestinoId ?? f.solicitud_coincidente_id,
          encuesta: f.encuesta,
        };
      });
      const res = await apiEtapa9.confirmarImportacionGoogleForms(filasPayload);
      setImportModalOpen(false);
      setImportPreview(null);
      notifySuccess(
        `Importación completa: ${res.creadas} nuevo(s), ${res.vinculadas} encuesta(s) vinculada(s), ${res.omitidas} omitido(s).`
      );
      await cargarSolicitudes();
    } catch (err) {
      notifyError(err);
    } finally {
      setConfirmandoImport(false);
    }
  };

  const solicitudesExistentesSinEncuesta = useMemo(
    () => (resumen?.solicitudes ?? []).filter((s) => !s.tiene_encuesta),
    [resumen]
  );

  const dispararContratacion = (s: SolicitudResumen) => {
    const partesContacto = [
      s.telefono ? `Tel: ${s.telefono}` : "",
      s.correo ? `Correo: ${s.correo}` : "",
      `Fuente: ${fuenteLabel(s.fuente)} (${s.fecha_recepcion})`,
      s.notas_reclutador ? `Notas reclutador: ${s.notas_reclutador}` : "",
    ].filter(Boolean);

    onContratarCandidato({
      solicitud_id: s.id,
      nombre_completo: s.nombre_completo,
      puesto: s.puesto_aplica,
      sucursal_id: s.sucursal_interes_id,
      notas: partesContacto.join(" | "),
    });
  };

  return (
    <div className="space-y-4">
      {/* KPIs clicables por estatus */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <button
          type="button"
          onClick={() => setEstatusFiltro("TODOS")}
          className={cardClass(
            `p-3 text-left transition-all ${
              estatusFiltro === "TODOS"
                ? "ring-2 ring-emerald-500 dark:ring-indigo-500"
                : "hover:border-emerald-500/30"
            }`
          )}
        >
          <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">Total solicitudes</div>
          <div className="text-lg font-semibold tabular-nums">{resumen?.total ?? 0}</div>
        </button>

        {ESTATUS_LIST.map((st) => {
          const count =
            st.value === "NUEVO"
              ? resumen?.nuevos ?? 0
              : st.value === "EN_PRESELECCION"
                ? resumen?.en_preseleccion ?? 0
                : st.value === "ENTREVISTA"
                  ? resumen?.entrevista ?? 0
                  : st.value === "APROBADO"
                    ? resumen?.aprobados ?? 0
                    : resumen?.descartados ?? 0;
          const active = estatusFiltro === st.value;
          return (
            <button
              key={st.value}
              type="button"
              onClick={() => setEstatusFiltro(active ? "TODOS" : st.value)}
              className={cardClass(
                `p-3 text-left transition-all ${
                  active
                    ? "ring-2 ring-emerald-500 dark:ring-indigo-500"
                    : "hover:border-emerald-500/30"
                }`
              )}
            >
              <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">{st.label}</div>
              <div className="text-lg font-semibold tabular-nums">{count}</div>
            </button>
          );
        })}
      </div>

      {/* Barra de acciones y filtros */}
      <div className={cardClass("p-3.5 space-y-3")}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#52635B] dark:text-zinc-500 absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar nombre, teléfono, puesto o nota..."
                className={inputClass("w-64 pl-8 text-xs")}
              />
            </div>

            <select
              value={estatusFiltro}
              onChange={(e) => setEstatusFiltro(e.target.value)}
              className={selectClass("text-xs")}
            >
              <option value="TODOS">Todos los estatus</option>
              {ESTATUS_LIST.map((st) => (
                <option key={st.value} value={st.value}>
                  {st.label}
                </option>
              ))}
            </select>

            <select
              value={puestoFiltro}
              onChange={(e) => setPuestoFiltro(e.target.value)}
              className={selectClass("text-xs")}
            >
              <option value="TODOS">Todos los puestos</option>
              {(resumen?.puestos_disponibles ?? []).map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void cargarSolicitudes()}
              className={btnClass("secondary", "sm")}
              title="Recargar lista"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${cargando ? "animate-spin" : ""}`} />
            </button>

            {!soloLectura && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setImportPreview(null);
                    setImportModalOpen(true);
                  }}
                  className={btnClass("secondary", "sm")}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-indigo-400" />
                  Importar Google Forms (CSV/Excel)
                </button>
                <button
                  type="button"
                  onClick={abrirNuevaManual}
                  className={btnClass("primary", "sm")}
                >
                  <Plus className="w-3.5 h-3.5" />
                  Nueva Solicitud
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Tabla / Lista principal */}
      {cargando && !resumen ? (
        <LoadingBlock text="Cargando solicitudes y candidatos..." />
      ) : (resumen?.solicitudes.length ?? 0) === 0 ? (
        <div className={cardClass()}>
          <EmptyState
            title="Sin solicitudes registradas"
            description="Captura una solicitud física/WhatsApp o importa las respuestas CSV/Excel de Google Forms."
            action={
              !soloLectura ? (
                <div className="flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setImportPreview(null);
                      setImportModalOpen(true);
                    }}
                    className={btnClass("secondary", "sm")}
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Importar Google Forms
                  </button>
                  <button
                    type="button"
                    onClick={abrirNuevaManual}
                    className={btnClass("primary", "sm")}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Nueva Solicitud
                  </button>
                </div>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className={cardClass("overflow-x-auto")}>
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-emerald-50/70 dark:bg-[#18181B] border-b border-emerald-950/10 dark:border-white/10 text-left text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                <th className="p-3">Fecha</th>
                <th className="p-3">Candidato</th>
                <th className="p-3">Contacto</th>
                <th className="p-3">Puesto / Sucursal</th>
                <th className="p-3">Fuente y Preselección</th>
                <th className="p-3">Estatus</th>
                <th className="p-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-emerald-950/8 dark:divide-white/[0.06]">
              {(resumen?.solicitudes ?? []).map((s) => {
                const est = estatusMeta(s.estatus);
                return (
                  <tr
                    key={s.id}
                    onClick={() => void abrirDetalle(s.id, "DATOS")}
                    className="hover:bg-emerald-50/40 dark:hover:bg-white/[0.03] cursor-pointer"
                  >
                    <td className="p-3 font-mono tabular-nums text-[11px] text-[#52635B] dark:text-[#A1A1AA] whitespace-nowrap">
                      {s.fecha_recepcion}
                    </td>
                    <td className="p-3">
                      <div className="font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                        {s.nombre_completo}
                      </div>
                      {s.notas_reclutador && (
                        <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA] truncate max-w-[230px]">
                          {s.notas_reclutador}
                        </div>
                      )}
                    </td>
                    <td className="p-3 text-[11px]">
                      <div className="font-mono tabular-nums text-[#0F1F18] dark:text-[#FAFAFA]">
                        {s.telefono || "—"}
                      </div>
                      <div className="text-[#52635B] dark:text-[#A1A1AA] truncate max-w-[180px]">
                        {s.correo || ""}
                      </div>
                    </td>
                    <td className="p-3">
                      <div className="font-medium text-[#0F1F18] dark:text-[#FAFAFA] flex items-center gap-1">
                        <Briefcase className="w-3 h-3 text-emerald-600 dark:text-indigo-400 shrink-0" />
                        {s.puesto_aplica}
                      </div>
                      <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                        {s.sucursal_interes_nombre ?? "Cualquier sucursal"}
                      </div>
                    </td>
                    <td className="p-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge tone="neutral">{fuenteLabel(s.fuente)}</StatusBadge>
                        {s.tiene_encuesta && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void abrirDetalle(s.id, "ENCUESTA");
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30"
                          >
                            <ClipboardList className="w-3 h-3" />
                            Encuesta ({s.total_respuestas_encuesta})
                          </button>
                        )}
                        {s.total_archivos > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                            <Paperclip className="w-3 h-3" />
                            {s.total_archivos}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-3">
                      <div className="flex flex-col items-start gap-1">
                        <StatusBadge tone={est.tone}>{est.label}</StatusBadge>
                        {s.empleado_contratado_id && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onVerEmpleado?.(s.empleado_contratado_id!);
                            }}
                            className="text-[10px] font-mono text-emerald-700 dark:text-emerald-300 underline"
                          >
                            Empleado {s.empleado_contratado_numero ?? `#${s.empleado_contratado_id}`}
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="p-3 text-right whitespace-nowrap">
                      <div
                        className="inline-flex items-center gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => void abrirDetalle(s.id, "DATOS")}
                          className={btnClass("secondary", "sm")}
                          title="Ver detalle, adjuntos y encuesta"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {!soloLectura && !s.empleado_contratado_id && s.estatus !== "DESCARTADO" && (
                          <button
                            type="button"
                            onClick={() => dispararContratacion(s)}
                            className={btnClass("primary", "sm")}
                            title="Contratar y precargar en Empleados"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            <span className="hidden xl:inline">Contratar</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* DRAWER DE DETALLE DEL CANDIDATO */}
      <SlideDrawer
        open={detalle !== null}
        title={detalle ? detalle.solicitud.nombre_completo : "Detalle de solicitud"}
        subtitle={
          detalle
            ? `${detalle.solicitud.puesto_aplica} · Recibida el ${detalle.solicitud.fecha_recepcion}`
            : undefined
        }
        onClose={() => {
          setDetalle(null);
          if (previewDoc?.url) {
            URL.revokeObjectURL(previewDoc.url);
            setPreviewDoc(null);
          }
        }}
      >
        {detalle && (
          <div className="space-y-4 text-xs">
            {/* Barra superior del candidato */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-emerald-950/10 dark:border-white/10">
              <div className="inline-flex rounded-lg border border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5] dark:bg-[#18181B] p-0.5">
                <button
                  type="button"
                  onClick={() => setTabDetalle("DATOS")}
                  className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                    tabDetalle === "DATOS"
                      ? "bg-white text-emerald-800 shadow-xs dark:bg-indigo-600 dark:text-white"
                      : "text-[#52635B] dark:text-[#A1A1AA]"
                  }`}
                >
                  Datos y Adjuntos ({detalle.archivos.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTabDetalle("ENCUESTA")}
                  className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                    tabDetalle === "ENCUESTA"
                      ? "bg-white text-emerald-800 shadow-xs dark:bg-indigo-600 dark:text-white"
                      : "text-[#52635B] dark:text-[#A1A1AA]"
                  }`}
                >
                  Encuesta Preselección ({detalle.encuesta.length})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {!soloLectura && (
                  <button
                    type="button"
                    onClick={() => abrirEditarManual(detalle.solicitud)}
                    className={btnClass("secondary", "sm")}
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Editar
                  </button>
                )}
                {!soloLectura && !detalle.solicitud.empleado_contratado_id && (
                  <button
                    type="button"
                    onClick={() => dispararContratacion(detalle.solicitud)}
                    className={btnClass("primary", "sm")}
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Contratar / Pasar a Empleados
                  </button>
                )}
                {detalle.solicitud.empleado_contratado_id && onVerEmpleado && (
                  <button
                    type="button"
                    onClick={() => onVerEmpleado(detalle.solicitud.empleado_contratado_id!)}
                    className={btnClass("secondary", "sm")}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    Ver empleado{" "}
                    {detalle.solicitud.empleado_contratado_numero ??
                      `#${detalle.solicitud.empleado_contratado_id}`}
                  </button>
                )}
              </div>
            </div>

            {tabDetalle === "DATOS" ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 rounded-lg border border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5]/60 dark:bg-[#18181B]/70 p-3.5">
                  <div>
                    <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">Teléfono</div>
                    <div className="font-mono font-medium">
                      {detalle.solicitud.telefono || "No capturado"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">Correo</div>
                    <div className="font-medium break-all">
                      {detalle.solicitud.correo || "No capturado"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                      Sucursal de interés
                    </div>
                    <div className="font-medium">
                      {detalle.solicitud.sucursal_interes_nombre ?? "Cualquier sucursal"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">Fuente</div>
                    <div className="font-medium">
                      {fuenteLabel(detalle.solicitud.fuente)}
                      {detalle.solicitud.marca_temporal_raw
                        ? ` · ${detalle.solicitud.marca_temporal_raw}`
                        : ""}
                    </div>
                  </div>
                </div>

                {/* Seguimiento estatus y notas */}
                <div className="rounded-lg border border-emerald-950/10 dark:border-white/10 p-3.5 space-y-2.5">
                  <div className="font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                    Seguimiento del proceso
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">
                        Estatus actual
                      </label>
                      <select
                        disabled={soloLectura}
                        value={estatusEdit}
                        onChange={(e) => setEstatusEdit(e.target.value as EstatusSolicitud)}
                        className={selectClass("w-full")}
                      >
                        {ESTATUS_LIST.map((st) => (
                          <option key={st.value} value={st.value}>
                            {st.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-end">
                      {!soloLectura && (
                        <button
                          type="button"
                          disabled={guardandoDetalle}
                          onClick={() => void handleGuardarDetalleEstatus()}
                          className={btnClass("primary", "sm")}
                        >
                          {guardandoDetalle ? "Guardando..." : "Guardar estatus y notas"}
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">
                      Notas internas del reclutador
                    </label>
                    <textarea
                      rows={3}
                      disabled={soloLectura}
                      value={notasEdit}
                      onChange={(e) => setNotasEdit(e.target.value)}
                      placeholder="Observaciones de entrevista, disponibilidad, sueldo pretendido..."
                      className={inputClass("resize-none")}
                    />
                  </div>
                </div>

                {/* Adjuntos locales (solicitud física / CV / foto) */}
                <div className="rounded-lg border border-emerald-950/10 dark:border-white/10 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-[#0F1F18] dark:text-[#FAFAFA] flex items-center gap-1.5">
                      <Paperclip className="w-3.5 h-3.5 text-emerald-600 dark:text-indigo-400" />
                      Archivos adjuntos (PDF / Imagen / CV)
                    </div>

                    {!soloLectura && (
                      <div className="flex items-center gap-1.5">
                        <select
                          value={tipoDocSubir}
                          onChange={(e) =>
                            setTipoDocSubir(e.target.value as TipoDocumentoSolicitud)
                          }
                          className={selectClass("text-[11px] py-1")}
                        >
                          <option value="SOLICITUD">Solicitud física</option>
                          <option value="CV">CV</option>
                          <option value="IDENTIFICACION">Identificación</option>
                          <option value="OTRO">Otro</option>
                        </select>
                        <input
                          ref={adjuntoInputRef}
                          type="file"
                          accept=".pdf,image/*,.png,.jpg,.jpeg,.webp"
                          onChange={(e) => void handleAdjuntarEnDetalle(e)}
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => adjuntoInputRef.current?.click()}
                          className={btnClass("secondary", "sm")}
                        >
                          <Upload className="w-3.5 h-3.5" />
                          Adjuntar
                        </button>
                      </div>
                    )}
                  </div>

                  {detalle.archivos.length === 0 ? (
                    <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA] italic">
                      Sin archivos adjuntos aún. Puedes subir foto o PDF de la solicitud física o CV.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {detalle.archivos.map((a) => (
                        <div
                          key={a.id}
                          className="rounded-md border border-emerald-950/10 dark:border-white/10 px-3 py-2 flex flex-wrap items-center justify-between gap-2 bg-white/80 dark:bg-[#09090B]/60"
                        >
                          <div className="min-w-0">
                            <div className="font-medium truncate flex items-center gap-1.5">
                              <FileText className="w-3.5 h-3.5 text-emerald-600 dark:text-indigo-400 shrink-0" />
                              {a.nombre_archivo}
                            </div>
                            <div className="text-[10px] text-[#52635B] dark:text-[#A1A1AA] font-mono">
                              {a.tipo_documento} · {formatBytes(a.tamano_bytes)}
                            </div>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleVerODescargarArchivo(a.id, "VER")}
                              className={btnClass("secondary", "sm")}
                            >
                              <Eye className="w-3 h-3" />
                              Ver
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleVerODescargarArchivo(a.id, "DESCARGAR")}
                              className={btnClass("secondary", "sm")}
                            >
                              <Download className="w-3 h-3" />
                            </button>
                            {!soloLectura && (
                              <button
                                type="button"
                                onClick={() => setConfirmEliminarArchId(a.id)}
                                className={btnClass("ghost", "sm")}
                              >
                                <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {previewDoc && (
                    <div className="rounded-lg border border-emerald-500/30 dark:border-indigo-500/30 overflow-hidden bg-white dark:bg-[#09090B]">
                      <div className="px-3 py-1.5 bg-[#F2FAF5] dark:bg-[#18181B] flex items-center justify-between border-b border-emerald-950/10 dark:border-white/10">
                        <span className="font-mono text-[11px] truncate">{previewDoc.nombre}</span>
                        <button
                          type="button"
                          onClick={() => {
                            URL.revokeObjectURL(previewDoc.url);
                            setPreviewDoc(null);
                          }}
                          className={btnClass("ghost", "sm")}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {previewDoc.mime.startsWith("image/") ? (
                        <img
                          src={previewDoc.url}
                          alt={previewDoc.nombre}
                          className="max-h-96 mx-auto object-contain p-2"
                        />
                      ) : previewDoc.mime === "application/pdf" ? (
                        <iframe
                          src={previewDoc.url}
                          title={previewDoc.nombre}
                          className="w-full h-96"
                        />
                      ) : (
                        <div className="p-4 text-center text-[#52635B] dark:text-[#A1A1AA]">
                          Vista previa directa no disponible para este formato; usa el botón de descarga.
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* PESTAÑA ENCUESTA DE PRESELECCIÓN */
              <div className="space-y-3">
                {detalle.encuesta.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-emerald-950/15 dark:border-white/10 p-6 text-center space-y-2">
                    <ClipboardList className="w-7 h-7 mx-auto text-emerald-600/60 dark:text-indigo-400/60" />
                    <div className="font-medium">Este candidato aún no tiene encuesta de Google Forms vinculada</div>
                    <p className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                      Si responde la encuesta después, importa el CSV/Excel de Google Forms y el sistema detectará automáticamente a {detalle.solicitud.nombre_completo} para vincularle sus respuestas.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {detalle.encuesta_vinculada_at && (
                      <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                        Respuestas completas de Google Forms (vinculado{" "}
                        {detalle.encuesta_vinculada_at.slice(0, 10)}):
                      </div>
                    )}
                    {detalle.encuesta.map((qa, idx) => (
                      <div
                        key={idx}
                        className="rounded-lg border border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5]/50 dark:bg-[#18181B]/70 p-3 space-y-1"
                      >
                        <div className="text-[11px] font-semibold text-emerald-900 dark:text-indigo-300">
                          {idx + 1}. {qa.pregunta}
                        </div>
                        <div className="text-xs text-[#0F1F18] dark:text-[#FAFAFA] whitespace-pre-wrap">
                          {qa.respuesta || <span className="italic opacity-60">(Sin respuesta)</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </SlideDrawer>

      {/* MODAL NUEVA / EDITAR SOLICITUD MANUAL */}
      {modalManualOpen && (
        <div
          className="fixed inset-0 z-50 bg-emerald-950/30 dark:bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleGuardarManual(e)}
            className="w-full max-w-lg rounded-xl border border-emerald-950/15 dark:border-white/10 bg-white dark:bg-[#111114] shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5]/80 dark:bg-[#18181B]/70 flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                {editSolId ? "Editar solicitud de empleo" : "Nueva solicitud de empleo"}
              </h3>
              <button
                type="button"
                onClick={() => setModalManualOpen(false)}
                className={btnClass("ghost", "sm")}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 max-h-[78vh] overflow-y-auto text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    Fecha de recepción *
                  </label>
                  <input
                    type="date"
                    required
                    value={formFecha}
                    onChange={(e) => setFormFecha(e.target.value)}
                    className={inputClass()}
                  />
                </div>
                <div>
                  <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">Fuente</label>
                  <select
                    value={formFuente}
                    onChange={(e) => setFormFuente(e.target.value as FuenteSolicitud)}
                    className={selectClass("w-full")}
                  >
                    {FUENTES.map((f) => (
                      <option key={f.value} value={f.value}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">
                  Nombre completo *
                </label>
                <input
                  type="text"
                  required
                  value={formNombre}
                  onChange={(e) => setFormNombre(e.target.value)}
                  placeholder="Nombre y apellidos del candidato"
                  className={inputClass()}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">Teléfono</label>
                  <input
                    type="text"
                    value={formTelefono}
                    onChange={(e) => setFormTelefono(e.target.value)}
                    placeholder="Ej. 667 123 4567"
                    className={inputClass("font-mono")}
                  />
                </div>
                <div>
                  <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">Correo</label>
                  <input
                    type="email"
                    value={formCorreo}
                    onChange={(e) => setFormCorreo(e.target.value)}
                    placeholder="correo@ejemplo.com"
                    className={inputClass()}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    Puesto al que aplica *
                  </label>
                  <input
                    type="text"
                    required
                    value={formPuesto}
                    onChange={(e) => setFormPuesto(e.target.value)}
                    placeholder="Ej. Cajera, Repartidor, Almacén..."
                    className={inputClass()}
                  />
                </div>
                <div>
                  <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    Sucursal de interés (opcional)
                  </label>
                  <select
                    value={formSucId}
                    onChange={(e) => setFormSucId(e.target.value ? Number(e.target.value) : "")}
                    className={selectClass("w-full")}
                  >
                    <option value="">Cualquier sucursal</option>
                    {sucursales.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.nombre}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">Estatus</label>
                <select
                  value={formEstatus}
                  onChange={(e) => setFormEstatus(e.target.value as EstatusSolicitud)}
                  className={selectClass("w-full")}
                >
                  {ESTATUS_LIST.map((st) => (
                    <option key={st.value} value={st.value}>
                      {st.label}
                    </option>
                  ))}
                </select>
              </div>

              {!editSolId && (
                <div>
                  <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    Adjuntar solicitud física o CV (PDF/Imagen, opcional)
                  </label>
                  <input
                    type="file"
                    accept=".pdf,image/*,.png,.jpg,.jpeg,.webp"
                    onChange={(e) => void handleFileInicialChange(e)}
                    className="block w-full text-xs text-[#52635B] file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-emerald-950/15 file:bg-emerald-50 file:text-emerald-800 hover:file:bg-emerald-100 dark:text-[#A1A1AA] dark:file:bg-[#18181B] dark:file:text-white dark:file:border-white/10"
                  />
                  {formArchivoInicial && (
                    <div className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-300">
                      Listo para guardar: {formArchivoInicial.nombre_archivo} (
                      {formatBytes(formArchivoInicial.bytes.length)})
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-[#52635B] dark:text-[#A1A1AA] mb-1">
                  Notas del reclutador
                </label>
                <textarea
                  rows={2}
                  value={formNotas}
                  onChange={(e) => setFormNotas(e.target.value)}
                  className={inputClass("resize-none")}
                />
              </div>
            </div>

            <div className="px-5 py-3 border-t border-emerald-950/10 dark:border-white/10 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalManualOpen(false)}
                className={btnClass("secondary")}
              >
                Cancelar
              </button>
              <button type="submit" disabled={guardandoManual} className={btnClass("primary")}>
                {guardandoManual ? "Guardando..." : editSolId ? "Guardar cambios" : "Registrar"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL IMPORTAR GOOGLE FORMS (CSV / EXCEL) CON VISTA PREVIA */}
      {importModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-emerald-950/30 dark:bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-4xl rounded-xl border border-emerald-950/15 dark:border-white/10 bg-white dark:bg-[#111114] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
            <div className="px-5 py-3.5 border-b border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5]/80 dark:bg-[#18181B]/70 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-indigo-400" />
                <div>
                  <h3 className="text-sm font-semibold">
                    Importar respuestas de Google Forms (CSV / Excel)
                  </h3>
                  <p className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                    100% offline: detecta columnas básicas, evita duplicados y vincula encuestas a
                    solicitudes manuales existentes.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className={btnClass("ghost", "sm")}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto flex-1 text-xs">
              <div className="rounded-lg border border-dashed border-emerald-500/40 dark:border-indigo-500/40 bg-[#F2FAF5]/60 dark:bg-[#18181B]/60 p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
                    Selecciona el archivo exportado desde Google Forms (.csv o .xlsx)
                  </div>
                  <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                    En Google Forms: Respuestas → Ver en Hojas de cálculo → Descargar como CSV o Excel (.xlsx).
                  </div>
                </div>
                <div>
                  <input
                    ref={gfInputRef}
                    type="file"
                    accept=".csv,.xlsx,.xls"
                    onChange={(e) => void handleSeleccionarGoogleForms(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={procesandoArchivo}
                    onClick={() => gfInputRef.current?.click()}
                    className={btnClass("primary", "sm")}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {procesandoArchivo ? "Analizando..." : "Elegir archivo CSV / Excel"}
                  </button>
                </div>
              </div>

              {importPreview && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className={cardClass("p-3")}>
                      <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">Nuevos</div>
                      <div className="text-lg font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                        {importPreview.nuevas_count}
                      </div>
                    </div>
                    <div className={cardClass("p-3")}>
                      <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                        Vincular a manual
                      </div>
                      <div className="text-lg font-semibold text-indigo-700 dark:text-indigo-300 tabular-nums">
                        {importPreview.coincidencias_manuales_count}
                      </div>
                    </div>
                    <div className={cardClass("p-3")}>
                      <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                        Duplicados omitidos
                      </div>
                      <div className="text-lg font-semibold text-amber-700 dark:text-amber-300 tabular-nums">
                        {importPreview.duplicadas_count}
                      </div>
                    </div>
                    <div className={cardClass("p-3")}>
                      <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                        Columnas detectadas
                      </div>
                      <div className="text-lg font-semibold tabular-nums">
                        {importPreview.columnas_detectadas.length}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {importPreview.columnas_detectadas.map((c) => (
                      <StatusBadge key={c} tone="emerald">
                        {c}
                      </StatusBadge>
                    ))}
                  </div>

                  <div className={cardClass("overflow-x-auto")}>
                    <table className="w-full text-[11px]">
                      <thead>
                        <tr className="bg-emerald-50/70 dark:bg-[#18181B] border-b border-emerald-950/10 dark:border-white/10 text-left">
                          <th className="p-2.5">#</th>
                          <th className="p-2.5">Candidato</th>
                          <th className="p-2.5">Puesto / Respuestas</th>
                          <th className="p-2.5">Detección</th>
                          <th className="p-2.5">Sucursal</th>
                          <th className="p-2.5">Acción al confirmar</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-emerald-950/8 dark:divide-white/[0.06]">
                        {importPreview.filas.map((f) => {
                          const cfg = accionesFilas[f.fila_numero];
                          const tone: BadgeTone =
                            f.estado_deteccion === "NUEVO"
                              ? "emerald"
                              : f.estado_deteccion === "COINCIDE_MANUAL"
                                ? "indigo"
                                : f.estado_deteccion === "DUPLICADO"
                                  ? "amber"
                                  : "red";
                          return (
                            <tr key={f.fila_numero}>
                              <td className="p-2.5 font-mono text-[#52635B] dark:text-[#A1A1AA]">
                                {f.fila_numero}
                              </td>
                              <td className="p-2.5">
                                <div className="font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                                  {f.nombre_completo}
                                </div>
                                <div className="font-mono text-[10px] text-[#52635B] dark:text-[#A1A1AA]">
                                  {f.fecha_recepcion} · {f.telefono || "Sin tel."}
                                </div>
                              </td>
                              <td className="p-2.5">
                                <div className="font-medium">{f.puesto_aplica}</div>
                                <div className="text-[10px] text-[#52635B] dark:text-[#A1A1AA]">
                                  {f.encuesta.length} pregunta(s) de encuesta
                                </div>
                              </td>
                              <td className="p-2.5">
                                <StatusBadge tone={tone}>{f.estado_deteccion}</StatusBadge>
                                <div className="text-[10px] text-[#52635B] dark:text-[#A1A1AA] mt-0.5 max-w-[200px]">
                                  {f.motivo_deteccion}
                                </div>
                              </td>
                              <td className="p-2.5">
                                <select
                                  disabled={cfg?.accion === "OMITIR"}
                                  value={cfg?.sucursalId ?? ""}
                                  onChange={(e) =>
                                    setAccionesFilas((prev) => ({
                                      ...prev,
                                      [f.fila_numero]: {
                                        ...prev[f.fila_numero],
                                        sucursalId: e.target.value ? Number(e.target.value) : null,
                                      },
                                    }))
                                  }
                                  className={selectClass("text-[11px] py-1")}
                                >
                                  <option value="">Sin especificar</option>
                                  {sucursales.map((s) => (
                                    <option key={s.id} value={s.id}>
                                      {s.nombre}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="p-2.5 space-y-1">
                                <select
                                  disabled={f.estado_deteccion === "INVALIDO"}
                                  value={cfg?.accion ?? "OMITIR"}
                                  onChange={(e) =>
                                    setAccionesFilas((prev) => ({
                                      ...prev,
                                      [f.fila_numero]: {
                                        ...prev[f.fila_numero],
                                        accion: e.target.value as
                                          | "CREAR_NUEVO"
                                          | "VINCULAR_ENCUESTA"
                                          | "OMITIR",
                                      },
                                    }))
                                  }
                                  className={selectClass("text-[11px] py-1 w-full")}
                                >
                                  <option value="CREAR_NUEVO">Crear candidato nuevo</option>
                                  <option value="VINCULAR_ENCUESTA">
                                    Vincular encuesta a existente
                                  </option>
                                  <option value="OMITIR">Omitir fila</option>
                                </select>

                                {cfg?.accion === "VINCULAR_ENCUESTA" && (
                                  <select
                                    value={cfg.solicitudDestinoId ?? ""}
                                    onChange={(e) =>
                                      setAccionesFilas((prev) => ({
                                        ...prev,
                                        [f.fila_numero]: {
                                          ...prev[f.fila_numero],
                                          solicitudDestinoId: e.target.value
                                            ? Number(e.target.value)
                                            : null,
                                        },
                                      }))
                                    }
                                    className={selectClass("text-[10px] py-1 w-full")}
                                  >
                                    <option value="">-- Elegir solicitud destino --</option>
                                    {(f.solicitud_coincidente_id
                                      ? [
                                          {
                                            id: f.solicitud_coincidente_id,
                                            nombre:
                                              f.solicitud_coincidente_nombre ??
                                              `#${f.solicitud_coincidente_id}`,
                                          },
                                          ...solicitudesExistentesSinEncuesta
                                            .filter((x) => x.id !== f.solicitud_coincidente_id)
                                            .map((x) => ({ id: x.id, nombre: x.nombre_completo })),
                                        ]
                                      : solicitudesExistentesSinEncuesta.map((x) => ({
                                          id: x.id,
                                          nombre: x.nombre_completo,
                                        }))
                                    ).map((opt) => (
                                      <option key={opt.id} value={opt.id}>
                                        #{opt.id} · {opt.nombre}
                                      </option>
                                    ))}
                                  </select>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>

            <div className="px-5 py-3 border-t border-emerald-950/10 dark:border-white/10 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className={btnClass("secondary")}
              >
                Cerrar
              </button>
              <button
                type="button"
                disabled={!importPreview || confirmandoImport}
                onClick={() => void handleConfirmarGoogleForms()}
                className={btnClass("primary")}
              >
                {confirmandoImport ? "Importando..." : "Confirmar importación"}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmEliminarArchId !== null}
        title="Eliminar archivo adjunto"
        description="Se eliminará permanentemente el archivo de la carpeta de solicitudes."
        confirmLabel="Eliminar"
        tone="danger"
        onCancel={() => setConfirmEliminarArchId(null)}
        onConfirm={() => void handleEliminarArchivo()}
      />
    </div>
  );
}
