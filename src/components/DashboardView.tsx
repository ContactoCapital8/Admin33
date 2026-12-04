import {
  AlertTriangle,
  ArrowUpRight,
  Banknote,
  CheckCircle2,
  CreditCard,
  Eye,
  FileSpreadsheet,
  Landmark,
  Printer,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiEtapa3 } from "../api/etapa3";
import { apiEtapa4 } from "../api/etapa4";
import { apiEtapa5 } from "../api/etapa5";
import type { Periodo } from "../types/etapa2";
import type { ConciliacionResultado, ResumenNominaPeriodo } from "../types/etapa3";
import type { ImpresionLote, ResumenEfectivoPeriodo } from "../types/etapa4";
import type { TableroAnalitica } from "../types/etapa5";
import { formatCentavos } from "../types/nucleo";
import { btnClass, cardClass, LoadingBlock, StatusBadge } from "./ui/primitives";
import { SlideDrawer } from "./ui/SlideDrawer";
import { useTheme } from "./ui/ThemeContext";
import { useToast } from "./ui/ToastContext";

interface DashboardViewProps {
  periodos: Periodo[];
  periodoId: number | null;
  onNavigateModulo: (
    modulo:
      | "EMPLEADOS"
      | "SUCURSALES"
      | "INCIDENCIAS"
      | "PRESTAMOS"
      | "PRENOMINA"
      | "AUDITOR"
      | "IMPRESION"
  ) => void;
  onJumpToEmpleado: (empleadoId: number) => void;
}

interface AlertaAccionable {
  id: string;
  origen: "NOMINA" | "AUDITOR";
  severidad: "CRITICA" | "ADVERTENCIA";
  titulo: string;
  detalle: string;
  empleadoNumero: string;
  empleadoId: number | null;
  destinoModulo: "PRENOMINA" | "AUDITOR" | "EMPLEADOS";
  montoCentavos?: number;
}

interface DemoSnapshot {
  periodoCodigo: string;
  periodoNombre: string;
  periodoEstado: "BORRADOR" | "CERRADO";
  totalNetoCentavos: number;
  totalPercepcionesCentavos: number;
  totalDeduccionesCentavos: number;
  totalEfectivoCentavos: number;
  totalTarjetaCentavos: number;
  totalSobres: number;
  carteraActivaCentavos: number;
  foliosActivos: number;
  totalRecibos: number;
  revisadosCount: number;
  impresosCount: number;
  sucursales: {
    nombre: string;
    efectivoCentavos: number;
    tarjetaCentavos: number;
    empleados: number;
  }[];
  evolucion: {
    codigo: string;
    netoCentavos: number;
    efectivoCentavos: number;
    tarjetaCentavos: number;
  }[];
  alertas: AlertaAccionable[];
}

const DEMO_SNAPSHOT: DemoSnapshot = {
  periodoCodigo: "2026-Q23",
  periodoNombre: "1ra Quincena Diciembre",
  periodoEstado: "BORRADOR",
  totalNetoCentavos: 24_865_000,
  totalPercepcionesCentavos: 27_410_000,
  totalDeduccionesCentavos: 2_545_000,
  totalEfectivoCentavos: 10_425_000,
  totalTarjetaCentavos: 14_440_000,
  totalSobres: 21,
  carteraActivaCentavos: 4_850_000,
  foliosActivos: 9,
  totalRecibos: 34,
  revisadosCount: 28,
  impresosCount: 16,
  sucursales: [
    {
      nombre: "Matriz Centro",
      efectivoCentavos: 4_250_000,
      tarjetaCentavos: 6_800_000,
      empleados: 14,
    },
    {
      nombre: "Sucursal Norte",
      efectivoCentavos: 2_915_000,
      tarjetaCentavos: 4_120_000,
      empleados: 10,
    },
    {
      nombre: "Sucursal Sur",
      efectivoCentavos: 1_960_000,
      tarjetaCentavos: 2_320_000,
      empleados: 6,
    },
    {
      nombre: "Bodega Poniente",
      efectivoCentavos: 1_300_000,
      tarjetaCentavos: 1_200_000,
      empleados: 4,
    },
  ],
  evolucion: [
    {
      codigo: "2026-Q19",
      netoCentavos: 22_910_000,
      efectivoCentavos: 9_800_000,
      tarjetaCentavos: 13_110_000,
    },
    {
      codigo: "2026-Q20",
      netoCentavos: 23_480_000,
      efectivoCentavos: 10_020_000,
      tarjetaCentavos: 13_460_000,
    },
    {
      codigo: "2026-Q21",
      netoCentavos: 23_150_000,
      efectivoCentavos: 9_910_000,
      tarjetaCentavos: 13_240_000,
    },
    {
      codigo: "2026-Q22",
      netoCentavos: 24_120_000,
      efectivoCentavos: 10_180_000,
      tarjetaCentavos: 13_940_000,
    },
    {
      codigo: "2026-Q23",
      netoCentavos: 24_865_000,
      efectivoCentavos: 10_425_000,
      tarjetaCentavos: 14_440_000,
    },
  ],
  alertas: [
    {
      id: "demo-1",
      origen: "AUDITOR",
      severidad: "CRITICA",
      titulo: "Pago doble detectado en Excel de Contabilidad",
      detalle: "EMP-014 aparece 2 veces en la hoja enviada por contabilidad (+$4,500.00).",
      empleadoNumero: "EMP-014",
      empleadoId: null,
      destinoModulo: "AUDITOR",
      montoCentavos: 450_000,
    },
    {
      id: "demo-2",
      origen: "NOMINA",
      severidad: "ADVERTENCIA",
      titulo: "Variación mayor al 20% vs. periodo anterior",
      detalle: "EMP-008 incrementó +28% por horas extra y bono de productividad.",
      empleadoNumero: "EMP-008",
      empleadoId: null,
      destinoModulo: "PRENOMINA",
      montoCentavos: 615_000,
    },
    {
      id: "demo-3",
      origen: "AUDITOR",
      severidad: "CRITICA",
      titulo: "Omisión de abono a préstamo en Excel",
      detalle: "EMP-022 tiene abono vigente de $500.00 pero contabilidad reportó $0.00.",
      empleadoNumero: "EMP-022",
      empleadoId: null,
      destinoModulo: "AUDITOR",
      montoCentavos: 50_000,
    },
  ],
};

export function DashboardView({
  periodos,
  periodoId,
  onNavigateModulo,
  onJumpToEmpleado,
}: DashboardViewProps) {
  const [resumen, setResumen] = useState<ResumenNominaPeriodo | null>(null);
  const [tablero, setTablero] = useState<TableroAnalitica | null>(null);
  const [efectivo, setEfectivo] = useState<ResumenEfectivoPeriodo | null>(null);
  const [lotes, setLotes] = useState<ImpresionLote[]>([]);
  const [ultimaConciliacion, setUltimaConciliacion] = useState<ConciliacionResultado | null>(null);

  const [loading, setLoading] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [drawerAlerta, setDrawerAlerta] = useState<AlertaAccionable | null>(null);
  const [exportando, setExportando] = useState(false);

  const { isDark } = useTheme();
  const { notifyError, notifySuccess } = useToast();

  // Paleta dinámica para Recharts (Claro: Esmeralda & Verde Azulado sobre blanco | Oscuro: Índigo & Esmeralda)
  const chartColors = useMemo(
    () =>
      isDark
        ? {
            grid: "rgba(255,255,255,0.06)",
            axis: "rgba(255,255,255,0.1)",
            tick: "#A1A1AA",
            cursor: "rgba(255,255,255,0.04)",
            tarjeta: "#6366F1",
            efectivo: "#10B981",
            trendStroke: "#6366F1",
            trendFill: "#6366F1",
          }
        : {
            grid: "rgba(15,31,24,0.08)",
            axis: "rgba(15,31,24,0.14)",
            tick: "#52635B",
            cursor: "rgba(16,185,129,0.06)",
            tarjeta: "#0D9488",
            efectivo: "#10B981",
            trendStroke: "#059669",
            trendFill: "#10B981",
          },
    [isDark]
  );

  const cargarDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const [tab, res, efe, lts, concs] = await Promise.all([
        apiEtapa5.obtenerTableroAnalitica(periodoId),
        periodoId !== null ? apiEtapa3.obtenerResumenNominaPeriodo(periodoId) : Promise.resolve(null),
        periodoId !== null
          ? apiEtapa4.obtenerResumenEfectivoSucursales(periodoId)
          : Promise.resolve(null),
        periodoId !== null ? apiEtapa4.listarLotesPeriodo(periodoId) : Promise.resolve([]),
        periodoId !== null ? apiEtapa3.listarConciliacionesPeriodo(periodoId) : Promise.resolve([]),
      ]);
      setTablero(tab);
      setResumen(res);
      setEfectivo(efe);
      setLotes(lts);

      if (concs.length > 0) {
        const concDet = await apiEtapa3.obtenerConciliacion(concs[0].id);
        setUltimaConciliacion(concDet);
      } else {
        setUltimaConciliacion(null);
      }
    } catch (err) {
      notifyError(err);
    } finally {
      setLoading(false);
    }
  }, [periodoId, notifyError]);

  useEffect(() => {
    void cargarDashboard();
  }, [cargarDashboard]);

  const periodoActual = periodos.find((p) => p.id === periodoId) ?? null;
  const hayDatosReales = (resumen?.total_recibos ?? 0) > 0;

  useEffect(() => {
    if (hayDatosReales && demoMode) {
      setDemoMode(false);
    }
  }, [hayDatosReales, demoMode]);

  const alertasReales = useMemo<AlertaAccionable[]>(() => {
    const out: AlertaAccionable[] = [];
    if (resumen) {
      for (const a of resumen.alertas.filter((x) => !x.resuelta)) {
        out.push({
          id: `nom-${a.id}`,
          origen: "NOMINA",
          severidad: a.severidad === "CRITICA" ? "CRITICA" : "ADVERTENCIA",
          titulo: a.codigo.replace(/_/g, " "),
          detalle: a.mensaje,
          empleadoNumero: a.numero_empleado,
          empleadoId: a.empleado_id,
          destinoModulo: "PRENOMINA",
        });
      }
    }
    if (ultimaConciliacion) {
      for (const h of ultimaConciliacion.hallazgos.filter((x) => !x.resuelto)) {
        out.push({
          id: `aud-${h.id}`,
          origen: "AUDITOR",
          severidad:
            h.tipo_hallazgo === "PAGO_DOBLE" || h.tipo_hallazgo === "CAMBIO_SUELDO_NO_AUTORIZADO"
              ? "CRITICA"
              : "ADVERTENCIA",
          titulo: h.tipo_hallazgo.replace(/_/g, " "),
          detalle: h.detalle,
          empleadoNumero: h.numero_empleado_raw,
          empleadoId: h.empleado_id,
          destinoModulo: "AUDITOR",
          montoCentavos: h.monto_excel_centavos - h.monto_sistema_centavos,
        });
      }
    }
    return out;
  }, [resumen, ultimaConciliacion]);

  const activeData = useMemo(() => {
    if (demoMode) {
      return {
        esDemo: true,
        periodoCodigo: DEMO_SNAPSHOT.periodoCodigo,
        periodoNombre: DEMO_SNAPSHOT.periodoNombre,
        periodoEstado: DEMO_SNAPSHOT.periodoEstado,
        totalNeto: DEMO_SNAPSHOT.totalNetoCentavos,
        totalPercepciones: DEMO_SNAPSHOT.totalPercepcionesCentavos,
        totalDeducciones: DEMO_SNAPSHOT.totalDeduccionesCentavos,
        totalEfectivo: DEMO_SNAPSHOT.totalEfectivoCentavos,
        totalTarjeta: DEMO_SNAPSHOT.totalTarjetaCentavos,
        totalSobres: DEMO_SNAPSHOT.totalSobres,
        carteraActiva: DEMO_SNAPSHOT.carteraActivaCentavos,
        foliosActivos: DEMO_SNAPSHOT.foliosActivos,
        totalRecibos: DEMO_SNAPSHOT.totalRecibos,
        revisadosCount: DEMO_SNAPSHOT.revisadosCount,
        impresosCount: DEMO_SNAPSHOT.impresosCount,
        sucursales: DEMO_SNAPSHOT.sucursales,
        evolucion: DEMO_SNAPSHOT.evolucion,
        alertas: DEMO_SNAPSHOT.alertas,
      };
    }

    const revisados =
      resumen?.recibos.filter((r) => r.congelado || r.estado_calculo === "REVISADO").length ?? 0;
    const impresosMax = lotes.reduce((m, l) => Math.max(m, l.ultimo_indice_impreso), 0);

    return {
      esDemo: false,
      periodoCodigo: periodoActual?.codigo ?? "SIN PERIODO",
      periodoNombre: periodoActual?.nombre ?? "Crea un periodo para comenzar",
      periodoEstado: periodoActual?.estado ?? "BORRADOR",
      totalNeto: resumen?.total_neto_centavos ?? 0,
      totalPercepciones: resumen?.total_percepciones_centavos ?? 0,
      totalDeducciones: resumen?.total_deducciones_centavos ?? 0,
      totalEfectivo: resumen?.total_efectivo_centavos ?? 0,
      totalTarjeta: resumen?.total_tarjeta_centavos ?? 0,
      totalSobres: efectivo?.total_sobres ?? 0,
      carteraActiva: tablero?.cartera_prestamos.saldo_activo_centavos ?? 0,
      foliosActivos: tablero?.cartera_prestamos.folios_activos ?? 0,
      totalRecibos: resumen?.total_recibos ?? 0,
      revisadosCount: revisados,
      impresosCount: impresosMax,
      sucursales: (tablero?.costo_por_sucursal ?? []).map((s) => ({
        nombre: s.sucursal_nombre,
        efectivoCentavos: s.total_efectivo_centavos,
        tarjetaCentavos: s.total_tarjeta_centavos,
        empleados: s.empleados_pagados,
      })),
      evolucion: (tablero?.evolucion_periodos ?? []).map((e) => ({
        codigo: e.codigo,
        netoCentavos: e.total_neto_centavos,
        efectivoCentavos: e.total_efectivo_centavos,
        tarjetaCentavos: e.total_tarjeta_centavos,
      })),
      alertas: alertasReales,
    };
  }, [demoMode, resumen, efectivo, tablero, lotes, periodoActual, alertasReales]);

  const branchChartData = useMemo(
    () =>
      activeData.sucursales.map((s) => ({
        nombre: s.nombre,
        efectivoPesos: s.efectivoCentavos / 100,
        tarjetaPesos: s.tarjetaCentavos / 100,
        efectivoCentavos: s.efectivoCentavos,
        tarjetaCentavos: s.tarjetaCentavos,
        empleados: s.empleados,
      })),
    [activeData.sucursales]
  );

  const trendChartData = useMemo(
    () =>
      activeData.evolucion.map((e) => ({
        codigo: e.codigo,
        netoPesos: e.netoCentavos / 100,
        netoCentavos: e.netoCentavos,
        efectivoCentavos: e.efectivoCentavos,
        tarjetaCentavos: e.tarjetaCentavos,
      })),
    [activeData.evolucion]
  );

  const handleExportarExcel = async () => {
    if (periodoId === null) return;
    setExportando(true);
    try {
      const info = await apiEtapa5.exportarNominaXlsx(periodoId);
      notifySuccess(`Excel con fórmulas exportado (${info.total_recibos} recibo(s)).`);
      await apiEtapa4.abrirPdfGenerado(info.ruta_archivo).catch(() => {});
    } catch (err) {
      notifyError(err);
    } finally {
      setExportando(false);
    }
  };

  if (loading && !tablero && !demoMode) {
    return <LoadingBlock text="Construyendo resumen ejecutivo del periodo..." />;
  }

  // Estado vacío accionable cuando aún no hay recibos calculados en SQLite ni modo demo
  if (!hayDatosReales && !demoMode) {
    return (
      <div className="space-y-4">
        <div className={cardClass("p-8 text-center space-y-4")}>
          <div className="mx-auto w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-600 dark:bg-indigo-500/15 dark:border-indigo-500/30 dark:text-indigo-400 flex items-center justify-center">
            <Sparkles className="w-5 h-5" />
          </div>
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h2 className="text-base font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
              Aún no hay recibos calculados en este periodo
            </h2>
            <p className="text-xs text-[#52635B] dark:text-[#A1A1AA] leading-relaxed">
              Cuando captures empleados, incidencias y ejecutes la pre-nómina verás aquí las
              gráficas de dispersión Efectivo vs. Tarjeta, tendencias, progreso de impresión y
              alertas de auditoría.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setDemoMode(true)}
              className={btnClass("primary")}
            >
              <Eye className="w-3.5 h-3.5" />
              Vista previa con datos de muestra
            </button>
            <button
              type="button"
              onClick={() => onNavigateModulo("EMPLEADOS")}
              className={btnClass("secondary")}
            >
              Ir a Empleados
            </button>
            <button
              type="button"
              onClick={() => onNavigateModulo("PRENOMINA")}
              className={btnClass("secondary")}
            >
              Ir a Pre-nómina
            </button>
          </div>
        </div>

        {tablero && tablero.cartera_prestamos.folios_activos > 0 && (
          <div className={cardClass("p-4 flex items-center justify-between")}>
            <div>
              <div className="text-xs text-[#52635B] dark:text-[#A1A1AA]">
                Cartera activa de préstamos
              </div>
              <div className="text-xl font-semibold tabular-nums text-[#0F1F18] dark:text-[#FAFAFA] mt-0.5">
                {formatCentavos(tablero.cartera_prestamos.saldo_activo_centavos)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigateModulo("PRESTAMOS")}
              className={btnClass("secondary", "sm")}
            >
              Ver Préstamos
            </button>
          </div>
        )}
      </div>
    );
  }

  const pctRevisados =
    activeData.totalRecibos > 0
      ? Math.round((activeData.revisadosCount * 100) / activeData.totalRecibos)
      : 0;
  const pctImpresos =
    activeData.totalRecibos > 0
      ? Math.round((activeData.impresosCount * 100) / activeData.totalRecibos)
      : 0;
  const criticasCount = activeData.alertas.filter((a) => a.severidad === "CRITICA").length;

  return (
    <div className="space-y-4">
      {/* Banner si está en modo vista previa demo */}
      {activeData.esDemo && (
        <div className="rounded-xl border border-emerald-300/70 bg-emerald-50/90 text-emerald-900 dark:border-indigo-500/35 dark:bg-indigo-500/10 dark:text-indigo-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-emerald-600 dark:text-indigo-400 shrink-0" />
            <span>
              <strong>MODO VISTA PREVIA</strong> — Datos simulados en memoria para inspección visual;
              tu base SQLite permanece intacta.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setDemoMode(false)}
            className={btnClass("secondary", "sm")}
          >
            Salir de vista previa
          </button>
        </div>
      )}

      {/* Cabecera contextual del periodo + acción rápida Excel */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="text-xs font-mono font-semibold text-emerald-700 dark:text-indigo-300 tabular-nums">
            {activeData.periodoCodigo}
          </span>
          <span className="text-sm font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
            {activeData.periodoNombre}
          </span>
          <StatusBadge tone={activeData.periodoEstado === "CERRADO" ? "amber" : "emerald"}>
            {activeData.periodoEstado}
          </StatusBadge>
        </div>

        {!activeData.esDemo && periodoId !== null && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={exportando}
              onClick={() => void handleExportarExcel()}
              className={btnClass("secondary", "sm")}
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              {exportando ? "Exportando..." : "Exportar Excel (.xlsx)"}
            </button>
            <button
              type="button"
              onClick={() => onNavigateModulo("IMPRESION")}
              className={btnClass("secondary", "sm")}
            >
              <Printer className="w-3.5 h-3.5 text-teal-600 dark:text-indigo-400" />
              Ir a Lote de Recibos
            </button>
          </div>
        )}
      </div>

      {/* Fila superior de 4 tarjetas KPI */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className={cardClass("p-4 space-y-2")}>
          <div className="flex items-center justify-between text-xs text-[#52635B] dark:text-[#A1A1AA]">
            <span>Total Neto del Periodo</span>
            <Landmark className="w-4 h-4 text-emerald-600 dark:text-indigo-400" />
          </div>
          <div className="text-2xl font-semibold tracking-tight text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums">
            {formatCentavos(activeData.totalNeto)}
          </div>
          <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA] tabular-nums flex justify-between pt-1.5 border-t border-emerald-950/[0.06] dark:border-white/[0.06]">
            <span>Percep: {formatCentavos(activeData.totalPercepciones)}</span>
            <span>Deduc: {formatCentavos(activeData.totalDeducciones)}</span>
          </div>
        </div>

        <div className={cardClass("p-4 space-y-2")}>
          <div className="flex items-center justify-between text-xs text-[#52635B] dark:text-[#A1A1AA]">
            <span>Efectivo para Sobres</span>
            <Banknote className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="text-2xl font-semibold tracking-tight text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums">
            {formatCentavos(activeData.totalEfectivo)}
          </div>
          <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA] tabular-nums flex items-center justify-between pt-1.5 border-t border-emerald-950/[0.06] dark:border-white/[0.06]">
            <span>{activeData.totalSobres} sobre(s) a armar</span>
            <span className="text-teal-700 dark:text-indigo-300 font-medium">
              Tarjeta: {formatCentavos(activeData.totalTarjeta)}
            </span>
          </div>
        </div>

        <div className={cardClass("p-4 space-y-2")}>
          <div className="flex items-center justify-between text-xs text-[#52635B] dark:text-[#A1A1AA]">
            <span>Dispersión Tarjeta / Cartera</span>
            <CreditCard className="w-4 h-4 text-teal-600 dark:text-indigo-400" />
          </div>
          <div className="text-2xl font-semibold tracking-tight text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums">
            {formatCentavos(activeData.totalTarjeta)}
          </div>
          <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA] tabular-nums flex items-center justify-between pt-1.5 border-t border-emerald-950/[0.06] dark:border-white/[0.06]">
            <span>Cartera préstamos: {formatCentavos(activeData.carteraActiva)}</span>
            <span>{activeData.foliosActivos} folios</span>
          </div>
        </div>

        <div className={cardClass("p-4 space-y-2")}>
          <div className="flex items-center justify-between text-xs text-[#52635B] dark:text-[#A1A1AA]">
            <span>Alertas de Auditoría</span>
            <ShieldAlert
              className={`w-4 h-4 ${
                criticasCount > 0
                  ? "text-red-500 dark:text-red-400"
                  : activeData.alertas.length > 0
                  ? "text-amber-500 dark:text-amber-400"
                  : "text-emerald-600 dark:text-emerald-400"
              }`}
            />
          </div>
          <div className="text-2xl font-semibold tracking-tight text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums">
            {activeData.alertas.length}
          </div>
          <div className="text-[11px] tabular-nums flex items-center justify-between pt-1.5 border-t border-emerald-950/[0.06] dark:border-white/[0.06]">
            <span
              className={
                criticasCount > 0
                  ? "text-red-600 dark:text-red-300 font-medium"
                  : "text-[#52635B] dark:text-[#A1A1AA]"
              }
            >
              {criticasCount} crítica(s)
            </span>
            <span className="text-[#52635B] dark:text-[#A1A1AA]">
              {activeData.alertas.length - criticasCount} advertencia(s)
            </span>
          </div>
        </div>
      </section>

      {/* Bento Grid principal */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Columna de Gráficas */}
        <div className="xl:col-span-8 space-y-4">
          {/* Barras apiladas por sucursal: Efectivo vs Tarjeta */}
          <div className={cardClass("p-5 space-y-4")}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                  Dispersión por Sucursal: Efectivo vs. Tarjeta
                </h3>
                <p className="text-xs text-[#52635B] dark:text-[#A1A1AA]">
                  Desglose exacto del neto a pagar por sucursal en pesos mexicanos
                </p>
              </div>
              <div className="flex items-center gap-3 text-xs text-[#52635B] dark:text-[#A1A1AA]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-teal-600 dark:bg-indigo-500" />
                  Tarjeta
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
                  Efectivo
                </span>
              </div>
            </div>

            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={branchChartData} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                  <CartesianGrid stroke={chartColors.grid} vertical={false} />
                  <XAxis
                    dataKey="nombre"
                    tick={{ fill: chartColors.tick, fontSize: 11 }}
                    axisLine={{ stroke: chartColors.axis }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: chartColors.tick, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(val: number) =>
                      val >= 1000 ? `$${Math.round(val / 1000)}k` : `$${val}`
                    }
                  />
                  <Tooltip
                    cursor={{ fill: chartColors.cursor }}
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const d = payload[0].payload as (typeof branchChartData)[number];
                      return (
                        <div className="rounded-lg border border-emerald-950/15 bg-white text-[#0F1F18] dark:border-white/15 dark:bg-[#18181B] dark:text-[#FAFAFA] px-3.5 py-2.5 shadow-xl text-xs space-y-1">
                          <div className="font-semibold">
                            {d.nombre} ({d.empleados} emp.)
                          </div>
                          <div className="flex justify-between gap-4 tabular-nums text-teal-700 dark:text-indigo-300">
                            <span>Tarjeta:</span>
                            <span>{formatCentavos(d.tarjetaCentavos)}</span>
                          </div>
                          <div className="flex justify-between gap-4 tabular-nums text-emerald-700 dark:text-emerald-300">
                            <span>Efectivo:</span>
                            <span>{formatCentavos(d.efectivoCentavos)}</span>
                          </div>
                          <div className="flex justify-between gap-4 tabular-nums font-semibold pt-1 border-t border-emerald-950/10 dark:border-white/10">
                            <span>Total:</span>
                            <span>{formatCentavos(d.tarjetaCentavos + d.efectivoCentavos)}</span>
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Bar
                    dataKey="tarjetaPesos"
                    stackId="a"
                    fill={chartColors.tarjeta}
                    radius={[0, 0, 0, 0]}
                  />
                  <Bar
                    dataKey="efectivoPesos"
                    stackId="a"
                    fill={chartColors.efectivo}
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Tendencia del costo de nómina */}
          <div className={cardClass("p-5 space-y-3")}>
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA] flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-indigo-400" />
                  Tendencia del Costo de Nómina
                </h3>
                <p className="text-xs text-[#52635B] dark:text-[#A1A1AA]">
                  Evolución del neto total en los últimos periodos registrados
                </p>
              </div>
            </div>

            <div className="h-[190px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendChartData} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                  <defs>
                    <linearGradient id="netoFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={chartColors.trendFill} stopOpacity={0.3} />
                      <stop offset="95%" stopColor={chartColors.trendFill} stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke={chartColors.grid} vertical={false} />
                  <XAxis
                    dataKey="codigo"
                    tick={{ fill: chartColors.tick, fontSize: 11 }}
                    axisLine={{ stroke: chartColors.axis }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: chartColors.tick, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(val: number) =>
                      val >= 1000 ? `$${Math.round(val / 1000)}k` : `$${val}`
                    }
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const d = payload[0].payload as (typeof trendChartData)[number];
                      return (
                        <div className="rounded-lg border border-emerald-950/15 bg-white text-[#0F1F18] dark:border-white/15 dark:bg-[#18181B] dark:text-[#FAFAFA] px-3 py-2 shadow-xl text-xs space-y-1">
                          <div className="font-mono font-semibold text-emerald-700 dark:text-indigo-300">
                            {d.codigo}
                          </div>
                          <div className="tabular-nums">Neto: {formatCentavos(d.netoCentavos)}</div>
                        </div>
                      );
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="netoPesos"
                    stroke={chartColors.trendStroke}
                    strokeWidth={2}
                    fill="url(#netoFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Columna derecha */}
        <div className="xl:col-span-4 space-y-4">
          {/* Progreso de revisión e impresión */}
          <div className={cardClass("p-5 space-y-4")}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                Estado de Revisión y Lote
              </h3>
              <button
                type="button"
                onClick={() => onNavigateModulo("IMPRESION")}
                className="text-xs text-emerald-700 hover:text-emerald-600 dark:text-indigo-400 dark:hover:text-indigo-300 inline-flex items-center gap-1 font-medium"
              >
                Abrir <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs tabular-nums">
                  <span className="text-[#52635B] dark:text-[#A1A1AA]">
                    Recibos revisados / congelados
                  </span>
                  <span className="font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
                    {activeData.revisadosCount} de {activeData.totalRecibos} ({pctRevisados}%)
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-emerald-950/[0.06] dark:bg-[#18181B] overflow-hidden">
                  <div
                    className="h-full bg-teal-600 dark:bg-indigo-500 transition-all"
                    style={{ width: `${pctRevisados}%` }}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs tabular-nums">
                  <span className="text-[#52635B] dark:text-[#A1A1AA]">Avance de lote impreso</span>
                  <span className="font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
                    {activeData.impresosCount} de {activeData.totalRecibos} ({pctImpresos}%)
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-emerald-950/[0.06] dark:bg-[#18181B] overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all"
                    style={{ width: `${pctImpresos}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Panel de alertas accionables */}
          <div className={cardClass("p-5 space-y-3")}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                Alertas Accionables
              </h3>
              <StatusBadge tone={activeData.alertas.length === 0 ? "emerald" : "amber"}>
                {activeData.alertas.length === 0
                  ? "Sin anomalías"
                  : `${activeData.alertas.length} pendiente(s)`}
              </StatusBadge>
            </div>

            {activeData.alertas.length === 0 ? (
              <div className="rounded-lg border border-emerald-950/[0.08] bg-[#F2FAF5]/70 dark:border-white/[0.06] dark:bg-[#09090B]/60 p-4 flex items-center gap-3 text-xs text-[#52635B] dark:text-[#A1A1AA]">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Sin pagos dobles, omisiones de préstamo ni variaciones críticas.</span>
              </div>
            ) : (
              <div className="space-y-2 max-h-[340px] overflow-y-auto pr-0.5">
                {activeData.alertas.map((al) => (
                  <button
                    key={al.id}
                    type="button"
                    onClick={() => setDrawerAlerta(al)}
                    className="w-full text-left rounded-lg border border-emerald-950/10 bg-[#F7FCF9] hover:bg-[#EBF7F0] hover:border-emerald-500/40 dark:border-white/[0.08] dark:bg-[#18181B]/70 dark:hover:bg-[#18181B] dark:hover:border-indigo-500/40 p-3 transition-colors space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <StatusBadge tone={al.severidad === "CRITICA" ? "red" : "amber"}>
                        {al.origen} · {al.severidad}
                      </StatusBadge>
                      <span className="font-mono text-[11px] text-emerald-700 dark:text-indigo-300 tabular-nums">
                        {al.empleadoNumero}
                      </span>
                    </div>
                    <div className="text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
                      {al.titulo}
                    </div>
                    <p className="text-[11px] text-[#52635B] dark:text-[#A1A1AA] line-clamp-2">
                      {al.detalle}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Drawer lateral deslizable */}
      <SlideDrawer
        open={drawerAlerta !== null}
        title={drawerAlerta?.titulo ?? "Detalle de alerta"}
        subtitle={
          drawerAlerta
            ? `${drawerAlerta.origen} · Empleado ${drawerAlerta.empleadoNumero}`
            : undefined
        }
        onClose={() => setDrawerAlerta(null)}
        footer={
          drawerAlerta && (
            <>
              {drawerAlerta.empleadoId !== null && (
                <button
                  type="button"
                  onClick={() => {
                    const eid = drawerAlerta.empleadoId!;
                    setDrawerAlerta(null);
                    onJumpToEmpleado(eid);
                  }}
                  className={btnClass("secondary")}
                >
                  Ver ficha de empleado
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const dest = drawerAlerta.destinoModulo;
                  setDrawerAlerta(null);
                  onNavigateModulo(dest);
                }}
                className={btnClass("primary")}
              >
                Ir a resolver en{" "}
                {drawerAlerta.destinoModulo === "AUDITOR" ? "Auditor Excel" : "Pre-nómina"}
              </button>
            </>
          )
        }
      >
        {drawerAlerta && (
          <div className="space-y-4 text-xs">
            <div className="rounded-lg border border-emerald-950/10 bg-[#F7FCF9] dark:border-white/10 dark:bg-[#09090B] p-4 space-y-2">
              <div className="flex items-center justify-between">
                <StatusBadge tone={drawerAlerta.severidad === "CRITICA" ? "red" : "amber"}>
                  {drawerAlerta.severidad}
                </StatusBadge>
                <span className="font-mono text-emerald-700 dark:text-indigo-300">
                  {drawerAlerta.empleadoNumero}
                </span>
              </div>
              <p className="text-sm text-[#0F1F18] dark:text-[#FAFAFA] leading-relaxed">
                {drawerAlerta.detalle}
              </p>
              {drawerAlerta.montoCentavos !== undefined && (
                <div className="pt-2 border-t border-emerald-950/10 dark:border-white/10 font-mono tabular-nums text-amber-700 dark:text-amber-300">
                  Monto involucrado: {formatCentavos(drawerAlerta.montoCentavos)}
                </div>
              )}
            </div>

            <div className="rounded-lg border border-emerald-950/10 bg-[#F2FAF5] dark:border-white/10 dark:bg-[#18181B]/60 p-3.5 flex items-start gap-2.5 text-[#52635B] dark:text-[#A1A1AA]">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <p>
                Ningún cálculo se modifica desde el tablero. Usa los botones inferiores para abrir
                directamente el módulo correspondiente y resolver o validar la anomalía con motivo
                auditado.
              </p>
            </div>
          </div>
        )}
      </SlideDrawer>
    </div>
  );
}
