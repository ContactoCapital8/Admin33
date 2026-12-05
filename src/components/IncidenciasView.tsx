import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CalendarPlus,
  ClipboardPaste,
  Clock,
  Lock,
  Plus,
  Trash2,
} from "lucide-react";
import { api } from "../api/nucleo";
import { apiEtapa2 } from "../api/etapa2";
import {
  formatCentesimas,
  type IncidenciaDetalle,
  type PegadoPreview,
  type Periodo,
  type ReciboDestino,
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

interface Props {
  sucursales: Sucursal[];
}

const TIPOS_INCIDENCIA: { value: TipoIncidencia; label: string }[] = [
  { value: "HORAS_TRABAJADAS", label: "Horas trabajadas (POR HORA)" },
  { value: "HORA_EXTRA_SEPARADA", label: "Horas extra (Vale separado)" },
  { value: "PRIMA_DOMINICAL", label: "Prima dominical (P. Dom)" },
  { value: "APOYO", label: "Apoyo ($)" },
  { value: "DESAYUNO", label: "Desayuno ($)" },
  { value: "VACACIONES", label: "Vacaciones" },
  { value: "BONO", label: "Bono ($)" },
  { value: "HORA_EXTRA", label: "Hora Extra (en nómina)" },
  { value: "FALTA", label: "Falta (-)" },
  { value: "RETARDO", label: "Retardo (-)" },
  { value: "INFONAVIT", label: "INFONAVIT (-$)" },
  { value: "FONACOT", label: "FONACOT (-$)" },
  { value: "TICKETS", label: "Tickets crédito (-$)" },
  { value: "FALTANTES", label: "Faltantes de caja (-$)" },
  { value: "DESCUENTO", label: "Otro descuento (-$)" },
  { value: "PERMISO_CON_GOCE", label: "Permiso con goce" },
  { value: "PERMISO_SIN_GOCE", label: "Permiso sin goce (-)" },
  { value: "INCAPACIDAD", label: "Incapacidad" },
];

function esTipoSoloMonto(tipo: string): boolean {
  return [
    "BONO",
    "DESCUENTO",
    "PRIMA_DOMINICAL",
    "APOYO",
    "DESAYUNO",
    "FONACOT",
    "INFONAVIT",
    "TICKETS",
    "FALTANTES",
  ].includes(tipo);
}

function incidenciaTone(tipo: string): "red" | "amber" | "indigo" | "emerald" | "neutral" {
  if (
    tipo === "FALTA" ||
    tipo === "DESCUENTO" ||
    tipo === "TICKETS" ||
    tipo === "FALTANTES" ||
    tipo === "INFONAVIT" ||
    tipo === "FONACOT"
  ) {
    return "red";
  }
  if (tipo === "RETARDO" || tipo === "PERMISO_SIN_GOCE" || tipo === "INCAPACIDAD") return "amber";
  if (
    tipo === "BONO" ||
    tipo === "PRIMA_DOMINICAL" ||
    tipo === "APOYO" ||
    tipo === "DESAYUNO" ||
    tipo === "HORAS_TRABAJADAS"
  ) {
    return "emerald";
  }
  if (tipo === "HORA_EXTRA" || tipo === "HORA_EXTRA_SEPARADA" || tipo === "VACACIONES") {
    return "indigo";
  }
  return "neutral";
}

export function IncidenciasView({ sucursales }: Props) {
  const [periodos, setPeriodos] = useState<Periodo[]>([]);
  const [periodoId, setPeriodoId] = useState<number | null>(null);
  const [empleados, setEmpleados] = useState<EmpleadoResumen[]>([]);
  const [filtroSucursal, setFiltroSucursal] = useState<number | "TODAS">("TODAS");
  const [incidencias, setIncidencias] = useState<IncidenciaDetalle[]>([]);
  const [loading, setLoading] = useState(false);

  const [modo, setModo] = useState<"MANUAL" | "EXCEL">("MANUAL");
  const [showNuevoPeriodo, setShowNuevoPeriodo] = useState(false);

  const [empleadoId, setEmpleadoId] = useState<number>(0);
  const [tipo, setTipo] = useState<TipoIncidencia>("FALTA");
  const [reciboDestino, setReciboDestino] = useState<ReciboDestino>("ORDINARIO");
  const [fecha, setFecha] = useState(hoyIso());
  const [cantidadStr, setCantidadStr] = useState("1");
  const [montoStr, setMontoStr] = useState("");
  const [descripcion, setDescripcion] = useState("");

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
      else if (i.tipo === "HORA_EXTRA" || i.tipo === "HORA_EXTRA_SEPARADA")
        horasExtra += i.cantidad_centesimas;
      else if (
        i.tipo === "BONO" ||
        i.tipo === "PRIMA_DOMINICAL" ||
        i.tipo === "APOYO" ||
        i.tipo === "DESAYUNO"
      )
        bonosCentavos += i.monto_centavos;
      else if (
        i.tipo === "DESCUENTO" ||
        i.tipo === "TICKETS" ||
        i.tipo === "FALTANTES" ||
        i.tipo === "INFONAVIT" ||
        i.tipo === "FONACOT"
      )
        descCentavos += i.monto_centavos;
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

    const soloMonto = esTipoSoloMonto(tipo);
    const cantidadCentesimas = soloMonto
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
        recibo_destino: tipo === "HORA_EXTRA_SEPARADA" ? "HORAS_EXTRA" : reciboDestino,
        fecha,
        cantidad_centesimas: cantidadCentesimas,
        monto_centavos: montoCentavos,
        descripcion,
      });
      setDescripcion("");
      setMontoStr("");
      setCantidadStr("1");
      setReciboDestino("ORDINARIO");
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
      <div className={`${cardClass("p-3.5")} flex flex-wrap items-center justify-between gap-3`}>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <span className="text-xs text-[#52635B] dark:text-[#A1A1AA]">Periodo:</span>
            <select
              value={periodoId ?? ""}
              onChange={(e) => setPeriodoId(e.target.value ? Number(e.target.value) : null)}
              className={selectClass("text-xs tabular-nums min-w-[260px]")}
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
            onClick={() => setShowNuevoPeriodo(true)}
            className={btnClass("secondary", "sm")}
          >
            <CalendarPlus className="w-3.5 h-3.5" />
            Nuevo Periodo
          </button>
        </div>

        <div className="inline-flex rounded-lg border border-emerald-950/10 bg-[#F2FAF5] dark:border-white/10 dark:bg-[#09090B] p-1 text-xs">
          <button
            type="button"
            onClick={() => setModo("MANUAL")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition ${
              modo === "MANUAL"
                ? "bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs dark:bg-none dark:bg-indigo-500 dark:shadow-none"
                : "text-[#52635B] hover:text-[#0F1F18] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]"
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            Captura Ágil
          </button>
          <button
            type="button"
            onClick={() => setModo("EXCEL")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition ${
              modo === "EXCEL"
                ? "bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs dark:bg-none dark:bg-indigo-500 dark:shadow-none"
                : "text-[#52635B] hover:text-[#0F1F18] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]"
            }`}
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            Pegar desde Excel (Ctrl+V)
          </button>
        </div>
      </div>

      {!periodoActual && (
        <div className={cardClass()}>
          <EmptyState
            title="No hay periodos de nómina creados"
            description="Crea tu primer periodo (semanal, quincenal o mensual) para empezar a capturar incidencias."
            action={
              <button
                type="button"
                onClick={() => setShowNuevoPeriodo(true)}
                className={btnClass("primary")}
              >
                <CalendarPlus className="w-4 h-4" />
                Crear primer periodo
              </button>
            }
          />
        </div>
      )}

      {periodoActual && esCerrado && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 p-3.5 flex items-center gap-2.5 text-xs dark:text-amber-200">
          <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>
            El periodo <span className="font-mono font-semibold">{periodoActual.codigo}</span> está
            CERRADO. Las incidencias están en modo solo lectura.
          </span>
        </div>
      )}

      {periodoActual && !esCerrado && modo === "MANUAL" && (
        <form
          onSubmit={(e) => void handleCrearManual(e)}
          className={`${cardClass("p-4")} space-y-3.5`}
        >
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-3 items-end">
            <div className="sm:col-span-2">
              <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                Empleado (buscar) *
              </label>
              <EmpleadoCombobox
                empleados={empleados}
                value={empleadoId}
                onChange={setEmpleadoId}
                inputRefExternal={empleadoInputRef}
              />
            </div>

            <div>
              <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                Tipo *
              </label>
              <select
                value={tipo}
                onChange={(e) => {
                  const nuevo = e.target.value as TipoIncidencia;
                  setTipo(nuevo);
                  if (nuevo === "HORA_EXTRA_SEPARADA") setReciboDestino("HORAS_EXTRA");
                  else setReciboDestino("ORDINARIO");
                }}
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
              <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                Fecha *
              </label>
              <input
                type="date"
                required
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
                className={inputClass(
                  `w-full font-mono tabular-nums ${
                    fechaFueraDePeriodo ? "border-amber-500/70" : ""
                  }`
                )}
              />
            </div>

            {!esTipoSoloMonto(tipo) ? (
              <div>
                <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                  Cantidad ({tipo === "HORAS_TRABAJADAS" || tipo.startsWith("HORA_EXTRA") ? "hrs" : "días/hrs"})
                </label>
                <input
                  type="text"
                  value={cantidadStr}
                  onChange={(e) => setCantidadStr(e.target.value)}
                  placeholder={tipo === "HORAS_TRABAJADAS" ? "48" : "1 o 1.5"}
                  className={inputClass("w-full font-mono tabular-nums")}
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs text-teal-700 dark:text-indigo-300 mb-1">
                  Monto ($) *
                </label>
                <input
                  type="text"
                  required
                  value={montoStr}
                  onChange={(e) => setMontoStr(e.target.value)}
                  placeholder="500.00"
                  className={inputClass(
                    "w-full font-mono tabular-nums border-emerald-500/50 dark:border-indigo-500/50"
                  )}
                />
              </div>
            )}

            <div>
              <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                {esTipoSoloMonto(tipo) ? "Descripción" : "Monto Fijo ($) opc."}
              </label>
              {esTipoSoloMonto(tipo) ? (
                <input
                  type="text"
                  value={descripcion}
                  onChange={(e) => setDescripcion(e.target.value)}
                  placeholder="Motivo..."
                  className={inputClass("w-full")}
                />
              ) : (
                <input
                  type="text"
                  value={montoStr}
                  onChange={(e) => setMontoStr(e.target.value)}
                  placeholder="0.00"
                  className={inputClass("w-full font-mono tabular-nums")}
                />
              )}
            </div>
          </div>

          {fechaFueraDePeriodo && (
            <p className="text-[11px] text-amber-700 dark:text-amber-300 flex items-center gap-1.5 tabular-nums">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              Advertencia: la fecha {fecha} está fuera del rango del periodo (
              {periodoActual.fecha_inicio} al {periodoActual.fecha_fin}).
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            {!esTipoSoloMonto(tipo) && (
              <input
                type="text"
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                placeholder="Descripción o nota opcional..."
                className={`flex-1 min-w-[220px] ${inputClass()}`}
              />
            )}
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">Destino recibo:</span>
              <select
                value={tipo === "HORA_EXTRA_SEPARADA" ? "HORAS_EXTRA" : reciboDestino}
                disabled={tipo === "HORA_EXTRA_SEPARADA"}
                onChange={(e) => setReciboDestino(e.target.value as ReciboDestino)}
                className={selectClass("text-xs")}
              >
                <option value="ORDINARIO">Nómina Ordinaria</option>
                <option value="HORAS_EXTRA">Vale Horas Extra Separado</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={saving || empleados.length === 0}
              className={`${btnClass("primary")} ml-auto`}
            >
              <Plus className="w-4 h-4" />
              {saving ? "Guardando..." : "Registrar Incidencia"}
            </button>
          </div>
        </form>
      )}

      {periodoActual && !esCerrado && modo === "EXCEL" && (
        <div className={`${cardClass("p-4")} space-y-3`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                Importar Tabla desde Excel (Ctrl+V)
              </h3>
              <p className="text-xs text-[#52635B] dark:text-[#A1A1AA]">
                Columnas esperadas (tabuladas):{" "}
                <span className="font-mono text-[#0F1F18] dark:text-[#FAFAFA]">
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
                <ClipboardPaste className="w-3.5 h-3.5" />
                Pegar desde portapapeles
              </button>
              {preview && (
                <>
                  <StatusBadge tone="emerald">
                    <span className="tabular-nums">{preview.total_validas} válida(s)</span>
                  </StatusBadge>
                  {preview.total_errores > 0 && (
                    <StatusBadge tone="red">
                      <span className="tabular-nums">{preview.total_errores} con error</span>
                    </StatusBadge>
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
            className={inputClass("w-full font-mono text-xs p-3 tabular-nums")}
          />

          {preview && preview.filas.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-emerald-950/10 dark:border-white/10 max-h-60 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-emerald-50/90 dark:bg-[#09090B] text-[#52635B] dark:text-[#A1A1AA] uppercase border-b border-emerald-950/10 dark:border-white/10 text-[11px] tracking-wider backdrop-blur">
                  <tr>
                    <th className="px-3.5 py-2">Línea</th>
                    <th className="px-3.5 py-2">Empleado</th>
                    <th className="px-3.5 py-2">Tipo</th>
                    <th className="px-3.5 py-2">Fecha</th>
                    <th className="px-3.5 py-2 text-right">Cant.</th>
                    <th className="px-3.5 py-2 text-right">Monto</th>
                    <th className="px-3.5 py-2">Validación</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-emerald-950/[0.06] dark:divide-white/5">
                  {preview.filas.map((f) => (
                    <tr key={f.linea} className={f.valida ? "" : "bg-red-50 dark:bg-red-500/10"}>
                      <td className="px-3.5 py-2 font-mono text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                        {f.linea}
                      </td>
                      <td className="px-3.5 py-2">
                        <span className="font-mono text-emerald-700 dark:text-indigo-400 mr-1.5 tabular-nums">
                          {f.numero_empleado}
                        </span>
                        <span className="text-[#0F1F18] dark:text-[#FAFAFA]">
                          {f.nombre_empleado ?? ""}
                        </span>
                      </td>
                      <td className="px-3.5 py-2 font-mono">{f.tipo}</td>
                      <td className="px-3.5 py-2 font-mono tabular-nums">{f.fecha}</td>
                      <td className="px-3.5 py-2 text-right tabular-nums">
                        {formatCentesimas(f.cantidad_centesimas)}
                      </td>
                      <td className="px-3.5 py-2 text-right tabular-nums">
                        {formatCentavos(f.monto_centavos)}
                      </td>
                      <td className="px-3.5 py-2">
                        {f.valida ? (
                          <StatusBadge tone="emerald">OK</StatusBadge>
                        ) : (
                          <span className="text-red-600 dark:text-red-300">{f.error}</span>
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

      {periodoActual && (
        <section className={cardClass("overflow-hidden")}>
          <div className="px-4 py-3 border-b border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5]/70 dark:bg-[#18181B]/60 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
              Incidencias registradas en{" "}
              <strong className="text-[#0F1F18] dark:text-[#FAFAFA] font-mono">
                {periodoActual.codigo}
              </strong>{" "}
              ({incidencias.length})
            </span>
            {incidencias.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                <StatusBadge tone="red">
                  Faltas/PSG: {formatCentesimas(resumenChips.faltas)} d
                </StatusBadge>
                <StatusBadge tone="amber">Retardos: {resumenChips.retardos}</StatusBadge>
                <StatusBadge tone="indigo">
                  H. Extra: {formatCentesimas(resumenChips.horasExtra)} h
                </StatusBadge>
                <StatusBadge tone="emerald">
                  Bonos: {formatCentavos(resumenChips.bonosCentavos)}
                </StatusBadge>
                <StatusBadge tone="neutral">
                  Desc.: {formatCentavos(resumenChips.descCentavos)}
                </StatusBadge>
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
            <div className="overflow-x-auto max-h-[54vh] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-emerald-50/90 dark:bg-[#09090B] text-[#52635B] dark:text-[#A1A1AA] uppercase border-b border-emerald-950/10 dark:border-white/10 text-[11px] tracking-wider backdrop-blur">
                  <tr>
                    <th className="px-3.5 py-2.5">Fecha</th>
                    <th className="px-3.5 py-2.5">Empleado</th>
                    <th className="px-3.5 py-2.5">Sucursal</th>
                    <th className="px-3.5 py-2.5">Tipo</th>
                    <th className="px-3.5 py-2.5 text-right">Cantidad</th>
                    <th className="px-3.5 py-2.5 text-right">Monto</th>
                    <th className="px-3.5 py-2.5">Descripción</th>
                    <th className="px-3.5 py-2.5">Origen</th>
                    <th className="px-3.5 py-2.5 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-emerald-950/[0.06] dark:divide-white/5">
                  {incidencias.map((inc) => (
                    <tr
                      key={inc.id}
                      className="hover:bg-emerald-50/40 dark:hover:bg-[#18181B]/60"
                    >
                      <td className="px-3.5 py-2.5 font-mono text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums">
                        {inc.fecha}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <span className="font-mono text-emerald-700 dark:text-indigo-400 mr-1.5 tabular-nums">
                          {inc.numero_empleado}
                        </span>
                        <span className="text-[#0F1F18] dark:text-[#FAFAFA]">
                          {inc.nombre_completo}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-[#52635B] dark:text-[#A1A1AA]">
                        {inc.sucursal_nombre}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="flex flex-wrap items-center gap-1">
                          <StatusBadge tone={incidenciaTone(inc.tipo)}>{inc.tipo}</StatusBadge>
                          {inc.recibo_destino === "HORAS_EXTRA" && (
                            <StatusBadge tone="indigo">VALE H. EXTRA</StatusBadge>
                          )}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 text-right text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums">
                        {formatCentesimas(inc.cantidad_centesimas)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums">
                        {inc.monto_centavos > 0 ? formatCentavos(inc.monto_centavos) : "—"}
                      </td>
                      <td className="px-3.5 py-2.5 text-[#52635B] dark:text-[#A1A1AA]">
                        {inc.descripcion || "—"}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-[10px] text-[#52635B] dark:text-[#A1A1AA]">
                        {inc.origen}
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        {!esCerrado && (
                          <button
                            type="button"
                            onClick={() => setEliminarTarget(inc)}
                            className={btnClass("danger", "sm")}
                            title="Eliminar incidencia"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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

      <SlideDrawer
        open={showNuevoPeriodo}
        title="Nuevo Periodo de Nómina"
        subtitle="Se creará en estado BORRADOR para capturar incidencias y calcular pre-nómina."
        onClose={() => setShowNuevoPeriodo(false)}
      >
        <NuevoPeriodoForm
          onCancel={() => setShowNuevoPeriodo(false)}
          onCreated={async (p) => {
            setShowNuevoPeriodo(false);
            await cargarCatalogos();
            setPeriodoId(p.id);
            setFecha(p.fecha_inicio);
            notifySuccess(`Periodo ${p.codigo} creado en BORRADOR.`);
          }}
        />
      </SlideDrawer>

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

function NuevoPeriodoForm({
  onCancel,
  onCreated,
}: {
  onCancel: () => void;
  onCreated: (p: Periodo) => Promise<void>;
}) {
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
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA]">Código *</label>
          <input
            type="text"
            required
            value={codigo}
            onChange={(e) => setCodigo(e.target.value)}
            placeholder="2026-Q23"
            className={inputClass("w-full font-mono uppercase text-xs")}
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA]">Tipo *</label>
          <select
            value={tipoPeriodo}
            onChange={(e) => {
              const tp = e.target.value as TipoPeriodo;
              setTipoPeriodo(tp);
              setDiasPeriodo(tp === "SEMANAL" ? "7" : tp === "MENSUAL" ? "30" : "15");
            }}
            className={selectClass("w-full font-mono text-xs")}
          >
            <option value="SEMANAL">SEMANAL</option>
            <option value="QUINCENAL">QUINCENAL</option>
            <option value="MENSUAL">MENSUAL</option>
            <option value="ESPECIAL">ESPECIAL</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="col-span-2 space-y-1.5">
          <label className="text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
            Nombre del periodo *
          </label>
          <input
            type="text"
            required
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="1ra Quincena Dic"
            className={inputClass("w-full")}
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA]">Días *</label>
          <input
            type="number"
            min={1}
            required
            value={diasPeriodo}
            onChange={(e) => setDiasPeriodo(e.target.value)}
            className={inputClass("w-full font-mono text-xs tabular-nums")}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA]">Inicio *</label>
          <input
            type="date"
            required
            value={fechaInicio}
            onChange={(e) => setFechaInicio(e.target.value)}
            className={inputClass("w-full font-mono text-xs tabular-nums")}
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA]">Fin *</label>
          <input
            type="date"
            required
            value={fechaFin}
            onChange={(e) => setFechaFin(e.target.value)}
            className={inputClass("w-full font-mono text-xs tabular-nums")}
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
            Fecha Pago *
          </label>
          <input
            type="date"
            required
            value={fechaPago}
            onChange={(e) => setFechaPago(e.target.value)}
            className={inputClass("w-full font-mono text-xs tabular-nums")}
          />
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 pt-3 border-t border-emerald-950/10 dark:border-white/10">
        <button type="button" onClick={onCancel} className={btnClass("secondary")}>
          Cancelar
        </button>
        <button type="submit" disabled={saving} className={btnClass("primary")}>
          {saving ? "Creando..." : "Crear Periodo"}
        </button>
      </div>
    </form>
  );
}
