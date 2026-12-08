import {
  Building2,
  Calculator,
  CalendarClock,
  CalendarDays,
  Columns3,
  DownloadCloud,
  FileSpreadsheet,
  LayoutDashboard,
  Lock,
  Moon,
  Palmtree,
  PanelLeftClose,
  PanelLeftOpen,
  Printer,
  Search,
  ShieldCheck,
  Sun,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import { useCallback, useEffect, useState, type ComponentType } from "react";
import { api } from "./api/nucleo";
import { apiEtapa2 } from "./api/etapa2";
import { apiEtapa5 } from "./api/etapa5";
import { apiUpdater, type UpdateCheckResult } from "./api/updater";
import { AgendaView } from "./components/AgendaView";
import { AnaliticaReportesView } from "./components/AnaliticaReportesView";
import { AuditorExcelView } from "./components/AuditorExcelView";
import { DashboardView } from "./components/DashboardView";
import { EmpleadosView, type TabFicha } from "./components/EmpleadosView";
import { IncidenciasView } from "./components/IncidenciasView";
import { PrenominaView } from "./components/PrenominaView";
import { PrestamosView } from "./components/PrestamosView";
import { RecibosImpresionView } from "./components/RecibosImpresionView";
import { SeguridadView } from "./components/SeguridadView";
import { SolicitudesView } from "./components/SolicitudesView";
import { SucursalesView } from "./components/SucursalesView";
import { TableroPersonalView } from "./components/TableroPersonalView";
import { UpdaterModal } from "./components/UpdaterModal";
import { VacacionesView } from "./components/VacacionesView";
import { CommandPalette } from "./components/ui/CommandPalette";
import { btnClass, inputClass, selectClass, StatusBadge } from "./components/ui/primitives";
import { useTheme } from "./components/ui/ThemeContext";
import { useToast } from "./components/ui/ToastContext";
import type { Periodo } from "./types/etapa2";
import type { SesionActual } from "./types/etapa5";
import type { CandidatoPrefill } from "./types/etapa9";
import type { EmpleadoResumen, Sucursal, SystemHealth } from "./types/nucleo";

export type ModuloActivo =
  | "DASHBOARD"
  | "TABLERO"
  | "SOLICITUDES"
  | "AGENDA"
  | "VACACIONES"
  | "EMPLEADOS"
  | "SUCURSALES"
  | "INCIDENCIAS"
  | "PRESTAMOS"
  | "PRENOMINA"
  | "AUDITOR"
  | "IMPRESION"
  | "ANALITICA"
  | "SEGURIDAD";

interface NavItem {
  id: ModuloActivo;
  label: string;
  shortcut: string;
  grupo: "RESUMEN" | "CATÁLOGOS" | "OPERACIÓN" | "DIRECCIÓN";
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: "DASHBOARD", label: "Dashboard", shortcut: "Alt+1", grupo: "RESUMEN", icon: LayoutDashboard },
  { id: "TABLERO", label: "Tablero Personal", shortcut: "Alt+T", grupo: "CATÁLOGOS", icon: Columns3 },
  { id: "SOLICITUDES", label: "Solicitudes", shortcut: "Alt+S", grupo: "OPERACIÓN", icon: UserPlus },
  { id: "AGENDA", label: "Agenda Dinámica", shortcut: "Alt+A", grupo: "OPERACIÓN", icon: CalendarDays },
  { id: "VACACIONES", label: "Vacaciones", shortcut: "Alt+V", grupo: "OPERACIÓN", icon: Palmtree },
  { id: "EMPLEADOS", label: "Empleados", shortcut: "Alt+2", grupo: "CATÁLOGOS", icon: Users },
  { id: "SUCURSALES", label: "Sucursales", shortcut: "Alt+3", grupo: "CATÁLOGOS", icon: Building2 },
  { id: "INCIDENCIAS", label: "Incidencias", shortcut: "Alt+4", grupo: "OPERACIÓN", icon: CalendarClock },
  { id: "PRESTAMOS", label: "Préstamos", shortcut: "Alt+5", grupo: "OPERACIÓN", icon: Wallet },
  { id: "PRENOMINA", label: "Pre-nómina", shortcut: "Alt+6", grupo: "OPERACIÓN", icon: Calculator },
  { id: "AUDITOR", label: "Auditor Excel", shortcut: "Alt+7", grupo: "OPERACIÓN", icon: FileSpreadsheet },
  { id: "IMPRESION", label: "Recibos y Lote", shortcut: "Alt+8", grupo: "OPERACIÓN", icon: Printer },
  { id: "ANALITICA", label: "Analítica", shortcut: "Alt+9", grupo: "DIRECCIÓN", icon: FileSpreadsheet },
  { id: "SEGURIDAD", label: "Seguridad y SQLite", shortcut: "Alt+0", grupo: "DIRECCIÓN", icon: ShieldCheck },
];

const TITULOS: Record<ModuloActivo, { titulo: string; subtitulo: string }> = {
  DASHBOARD: {
    titulo: "Resumen Ejecutivo del Periodo",
    subtitulo: "Dispersión Efectivo vs. Tarjeta, tendencia de costo y alertas accionables",
  },
  TABLERO: {
    titulo: "Tablero Visual de Distribución de Personal",
    subtitulo: "Asigna coberturas temporales o movimientos permanentes por sucursal sin perder historial",
  },
  SOLICITUDES: {
    titulo: "Solicitudes de Empleo y Preselección",
    subtitulo: "Candidatos manuales, importador CSV/Excel de Google Forms, adjuntos y contratación rápida",
  },
  AGENDA: {
    titulo: "Agenda Dinámica Operativa",
    subtitulo: "Planifica movimientos, coberturas, tareas de RH y recordatorios con reprogramación directa",
  },
  VACACIONES: {
    titulo: "Planificación de Vacaciones y Saldos LFT",
    subtitulo: "Control de antigüedad, traslapes por sucursal, línea de tiempo y envío a Pre-nómina",
  },
  EMPLEADOS: {
    titulo: "Empleados, Salarios y Trayectoria",
    subtitulo: "Fichas de personal, esquema de pago, expediente cronológico, bajas y reingresos",
  },
  SUCURSALES: {
    titulo: "Catálogo de Sucursales",
    subtitulo: "Administra puntos operativos y asignaciones de personal",
  },
  INCIDENCIAS: {
    titulo: "Incidencias del Periodo",
    subtitulo: "Captura rápida o importación directa desde Excel (Ctrl+V)",
  },
  PRESTAMOS: {
    titulo: "Préstamos, Vales y Anticipos",
    subtitulo: "Descuentos periódicos automáticos, pausas y estados de cuenta",
  },
  PRENOMINA: {
    titulo: "Motor de Pre-nómina y Cierre",
    subtitulo: "Cálculo determinista en centavos, alertas matemáticas y congelamiento",
  },
  AUDITOR: {
    titulo: "Auditor de Excel de Contabilidad",
    subtitulo: "Detección de pagos dobles, cambios de sueldo y omisiones de préstamo",
  },
  IMPRESION: {
    titulo: "Revisión e Impresión de Recibos en Lote",
    subtitulo: "Vista previa, ajustes auditados, PDF media carta, 80mm ESC/POS y efectivo",
  },
  ANALITICA: {
    titulo: "Analítica Histórica y Exportación",
    subtitulo: "Indicadores por sucursal, ausentismo, rotación y Excel con fórmulas",
  },
  SEGURIDAD: {
    titulo: "Seguridad Local, Respaldos y SQLite",
    subtitulo: "Roles de usuario, respaldo cifrado AES-256-GCM e integridad WAL",
  },
};

export function App() {
  const [modulo, setModulo] = useState<ModuloActivo>("DASHBOARD");
  const [sidebarCompacta, setSidebarCompacta] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [updaterOpen, setUpdaterOpen] = useState(false);
  const [updateCheck, setUpdateCheck] = useState<UpdateCheckResult | null>(null);
  const [updaterConfigurado, setUpdaterConfigurado] = useState(false);

  const [sucursales, setSucursales] = useState<Sucursal[]>([]);
  const [empleadosGlobal, setEmpleadosGlobal] = useState<EmpleadoResumen[]>([]);
  const [focusEmpleadoId, setFocusEmpleadoId] = useState<number | null>(null);
  const [focusFichaTab, setFocusFichaTab] = useState<TabFicha | null>(null);
  const [prefillCandidato, setPrefillCandidato] = useState<CandidatoPrefill | null>(null);
  const [periodos, setPeriodos] = useState<Periodo[]>([]);
  const [periodoActivoId, setPeriodoActivoId] = useState<number | null>(null);

  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [sesion, setSesion] = useState<SesionActual | null>(null);

  const [loginUser, setLoginUser] = useState("");
  const [loginPass, setLoginPass] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const { isDark, toggleTheme } = useTheme();
  const { notifyError, notifySuccess } = useToast();

  const cargarDatosShell = useCallback(async () => {
    try {
      const [sucs, emps, pers] = await Promise.all([
        api.listarSucursales(),
        api.listarEmpleados(null, null),
        apiEtapa2.listarPeriodos(),
      ]);
      setSucursales(sucs);
      setEmpleadosGlobal(emps);
      setPeriodos(pers);
      setPeriodoActivoId((prev) => {
        if (prev !== null && pers.some((p) => p.id === prev)) return prev;
        return pers[0]?.id ?? null;
      });
    } catch {
      // Silenciado si aún falta login
    }
  }, []);

  const cargarInicial = useCallback(async () => {
    try {
      const [ses, h] = await Promise.all([
        apiEtapa5.estadoSesionActual(),
        api.healthCheck(),
      ]);
      setSesion(ses);
      setHealth(h);
      if (ses.autenticado) {
        await cargarDatosShell();
      }
    } catch (err) {
      notifyError(err);
    }
  }, [cargarDatosShell, notifyError]);

  useEffect(() => {
    void cargarInicial();
  }, [cargarInicial]);

  useEffect(() => {
    let cancelled = false;
    const checkGithubSilently = async () => {
      try {
        const cfg = await apiUpdater.obtenerConfigActualizador();
        if (cancelled) return;
        setUpdaterConfigurado(cfg.configurado);
        if (!cfg.configurado) return;
        const res = await apiUpdater.verificarActualizacionGithub();
        if (!cancelled) {
          setUpdateCheck(res);
        }
      } catch {
        // Silencioso en arranque offline-first
      }
    };
    void checkGithubSilently();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      if (!e.altKey) return;
      const map: Record<string, ModuloActivo> = {
        "1": "DASHBOARD",
        t: "TABLERO",
        s: "SOLICITUDES",
        a: "AGENDA",
        v: "VACACIONES",
        "2": "EMPLEADOS",
        "3": "SUCURSALES",
        "4": "INCIDENCIAS",
        "5": "PRESTAMOS",
        "6": "PRENOMINA",
        "7": "AUDITOR",
        "8": "IMPRESION",
        "9": "ANALITICA",
        "0": "SEGURIDAD",
      };
      const target = map[e.key.toLowerCase()];
      if (target) {
        e.preventDefault();
        setModulo(target);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoggingIn(true);
    try {
      const ses = await apiEtapa5.iniciarSesionLocal(loginUser, loginPass);
      setSesion(ses);
      setLoginPass("");
      await cargarDatosShell();
      notifySuccess(`Bienvenido, ${ses.usuario?.nombre_completo ?? loginUser}.`);
    } catch (err) {
      setLoginError(typeof err === "string" ? err : JSON.stringify(err));
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    const ses = await apiEtapa5.cerrarSesionLocal();
    setSesion(ses);
  };

  const walOk =
    health !== null &&
    health.integrity_ok &&
    health.journal_mode.toLowerCase() === "wal" &&
    health.foreign_keys_enabled;

  const hayNuevaVersion = Boolean(updateCheck?.disponible && updateCheck.version_nueva);

  if (sesion && sesion.usuarios_configurados && !sesion.autenticado) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-[#F7FCF9] via-white to-[#EBF7F0] dark:bg-none dark:bg-[#09090B] text-[#0F1F18] dark:text-[#FAFAFA] flex items-center justify-center p-6 transition-colors duration-200">
        <div className="fixed top-4 right-4 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setUpdaterOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-950/10 bg-white/90 hover:bg-emerald-50 text-xs text-[#52635B] hover:text-[#0F1F18] dark:border-white/10 dark:bg-[#111114] dark:hover:bg-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] shadow-sm transition-colors"
            title="Buscar e instalar actualizaciones desde GitHub"
          >
            <DownloadCloud className="w-4 h-4 text-emerald-600 dark:text-indigo-400" />
            <span>Actualizar</span>
            {hayNuevaVersion && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-emerald-600 text-white dark:bg-indigo-500">
                v{updateCheck?.version_nueva}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            className="p-2 rounded-lg border border-emerald-950/10 bg-white/90 hover:bg-emerald-50 text-[#52635B] hover:text-[#0F1F18] dark:border-white/10 dark:bg-[#111114] dark:hover:bg-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] shadow-sm transition-colors"
            title={isDark ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
            aria-label="Alternar tema"
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-emerald-700" />}
          </button>
        </div>

        <form
          onSubmit={(e) => void handleLogin(e)}
          className="w-full max-w-sm rounded-xl border border-emerald-950/10 dark:border-white/10 bg-gradient-to-b from-white to-[#FAFEFC] dark:bg-none dark:bg-[#111114] p-6 space-y-4 shadow-xl shadow-emerald-950/10 dark:shadow-2xl"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500 dark:bg-indigo-500" />
              <h1 className="text-base font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                RH &amp; Pre-Nómina Offline
              </h1>
            </div>
            <StatusBadge tone="indigo">LOCAL</StatusBadge>
          </div>
          <p className="text-xs text-[#52635B] dark:text-[#A1A1AA]">
            Control de acceso local activado. Inicia sesión para continuar.
          </p>

          {loginError && (
            <div className="rounded-lg border border-red-200 bg-red-50 text-red-700 dark:border-red-500/40 dark:bg-red-950/50 p-2.5 text-xs dark:text-red-200">
              {loginError}
            </div>
          )}

          <div>
            <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">Usuario</label>
            <input
              type="text"
              required
              autoFocus
              value={loginUser}
              onChange={(e) => setLoginUser(e.target.value)}
              className={inputClass("font-mono")}
            />
          </div>
          <div>
            <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
              Contraseña
            </label>
            <input
              type="password"
              required
              value={loginPass}
              onChange={(e) => setLoginPass(e.target.value)}
              className={inputClass()}
            />
          </div>

          <button type="submit" disabled={loggingIn} className={`${btnClass("primary")} w-full py-2`}>
            {loggingIn ? "Verificando..." : "Entrar"}
          </button>
        </form>

        <UpdaterModal
          open={updaterOpen}
          onClose={() => setUpdaterOpen(false)}
          initialCheck={updateCheck}
          onConfigChange={setUpdaterConfigurado}
          onUpdateCheck={(res) => {
            setUpdateCheck(res);
            if (res) setUpdaterConfigurado(true);
          }}
        />
      </div>
    );
  }

  const infoModulo = TITULOS[modulo];
  const grupos: NavItem["grupo"][] = ["RESUMEN", "CATÁLOGOS", "OPERACIÓN", "DIRECCIÓN"];

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#F7FCF9] via-white to-[#EBF7F0] dark:bg-none dark:bg-[#09090B] text-[#0F1F18] dark:text-[#FAFAFA] flex flex-col lg:flex-row transition-colors duration-200">
      {/* Sidebar izquierdo fijo y colapsable */}
      <aside
        className={`border-b lg:border-b-0 lg:border-r border-emerald-950/10 dark:border-white/[0.08] bg-gradient-to-b from-white to-[#F2FAF5] dark:bg-none dark:bg-[#0C0C0F] flex flex-col justify-between shrink-0 transition-all duration-150 ${
          sidebarCompacta ? "lg:w-[68px]" : "lg:w-60"
        }`}
      >
        <div className="p-3 space-y-4">
          <div className="flex items-center justify-between gap-2 px-1.5 pt-0.5">
            {!sidebarCompacta && (
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-6 w-6 rounded-md bg-gradient-to-br from-emerald-500 to-teal-600 dark:from-indigo-500/30 dark:to-indigo-500/20 border border-emerald-600/20 dark:border-indigo-500/40 flex items-center justify-center shrink-0">
                  <span className="h-2 w-2 rounded-full bg-white dark:bg-indigo-400" />
                </div>
                <span className="font-semibold tracking-tight text-[#0F1F18] dark:text-[#FAFAFA] text-sm truncate">
                  RH Pre-Nómina
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => setSidebarCompacta((v) => !v)}
              className="hidden lg:inline-flex p-1.5 rounded-lg text-[#52635B] hover:text-[#0F1F18] hover:bg-emerald-950/[0.05] border border-emerald-950/10 dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] dark:hover:bg-white/[0.06] dark:border-white/[0.08] transition-colors"
              title={sidebarCompacta ? "Expandir barra lateral" : "Colapsar barra lateral"}
            >
              {sidebarCompacta ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          </div>

          <nav className="flex lg:flex-col gap-3 overflow-x-auto lg:overflow-x-visible pb-1 lg:pb-0">
            {grupos.map((grupo) => (
              <div key={grupo} className="flex lg:flex-col gap-0.5 shrink-0">
                {!sidebarCompacta && (
                  <div className="hidden lg:block px-2.5 pt-1.5 pb-1 text-[10px] font-semibold tracking-wider text-[#52635B]/80 dark:text-zinc-500 uppercase">
                    {grupo}
                  </div>
                )}
                {NAV_ITEMS.filter((it) => it.grupo === grupo).map((it) => {
                  const active = modulo === it.id;
                  const Icon = it.icon;
                  return (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => setModulo(it.id)}
                      title={`${it.label} (${it.shortcut})`}
                      className={`px-2.5 py-2 rounded-lg text-xs font-medium transition-colors flex items-center justify-between gap-2 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:focus-visible:ring-indigo-400 ${
                        active
                          ? "bg-emerald-500/12 text-emerald-800 border border-emerald-500/20 font-semibold dark:bg-indigo-500/15 dark:text-[#FAFAFA] dark:border-indigo-500/30"
                          : "text-[#52635B] hover:text-[#0F1F18] hover:bg-emerald-950/[0.04] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] dark:hover:bg-white/[0.04] border border-transparent"
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active
                              ? "text-emerald-600 dark:text-indigo-400"
                              : "text-[#52635B] dark:text-[#A1A1AA]"
                          }`}
                          strokeWidth={1.75}
                        />
                        {!sidebarCompacta && <span className="truncate">{it.label}</span>}
                      </span>
                      {!sidebarCompacta && (
                        <span className="hidden lg:inline font-mono text-[10px] text-[#52635B]/75 dark:text-zinc-500 tabular-nums">
                          {it.shortcut.replace("Alt+", "⌥")}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
        </div>

        {/* Estado offline / respaldo en la parte inferior */}
        <div className="hidden lg:block p-3 border-t border-emerald-950/10 dark:border-white/[0.08] space-y-2 text-[11px]">
          {!sidebarCompacta && (
            <div className="rounded-lg border border-emerald-950/10 bg-white/80 dark:border-white/[0.08] dark:bg-[#111114] p-2.5 space-y-1 shadow-xs dark:shadow-none">
              <div className="flex items-center justify-between">
                <span className="text-[#52635B] dark:text-[#A1A1AA]">SQLite Offline</span>
                <StatusBadge tone={walOk ? "emerald" : "amber"}>
                  {walOk ? "WAL · OK" : "REVISAR"}
                </StatusBadge>
              </div>
              {health && (
                <div className="text-[10px] font-mono text-[#52635B] dark:text-zinc-500 tabular-nums">
                  {health.total_backups} respaldo(s) locales
                </div>
              )}
            </div>
          )}

          {sesion?.usuario && (
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="w-full px-2.5 py-1.5 rounded-lg bg-white hover:bg-emerald-50 border border-emerald-950/10 text-[#52635B] hover:text-[#0F1F18] dark:bg-[#18181B] dark:hover:bg-white/[0.08] dark:border-white/10 dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] flex items-center justify-center lg:justify-between gap-2 text-xs transition-colors"
              title="Bloquear sesión actual"
            >
              <span className="flex items-center gap-2 truncate">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                {!sidebarCompacta && (
                  <span className="truncate font-mono">
                    {sesion.usuario.username} ({sesion.usuario.rol})
                  </span>
                )}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setUpdaterOpen(true)}
            className={`w-full px-2.5 py-1.5 rounded-lg border flex items-center justify-center lg:justify-between gap-2 text-xs transition-colors ${
              hayNuevaVersion
                ? "bg-emerald-50 border-emerald-500/40 text-emerald-900 hover:bg-emerald-100 dark:bg-indigo-500/15 dark:border-indigo-400/40 dark:text-indigo-200 dark:hover:bg-indigo-500/25"
                : "bg-white hover:bg-emerald-50 border-emerald-950/10 text-[#52635B] hover:text-[#0F1F18] dark:bg-[#18181B] dark:hover:bg-white/[0.08] dark:border-white/10 dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]"
            }`}
            title="Buscar e instalar actualizaciones desde GitHub Releases"
          >
            <span className="flex items-center gap-2 truncate">
              <DownloadCloud className="w-3.5 h-3.5 text-emerald-600 dark:text-indigo-400 shrink-0" />
              {!sidebarCompacta && <span>Actualizar app</span>}
            </span>
            {!sidebarCompacta &&
              (hayNuevaVersion ? (
                <span className="px-1.5 py-0.5 rounded-full font-mono text-[10px] font-semibold bg-emerald-600 text-white dark:bg-indigo-500 tabular-nums">
                  v{updateCheck?.version_nueva}
                </span>
              ) : (
                health && (
                  <span className="font-mono text-[10px] opacity-75 tabular-nums">
                    v{health.app_version}
                  </span>
                )
              ))}
          </button>
        </div>
      </aside>

      {/* Área principal */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Barra superior limpia */}
        <header className="border-b border-emerald-950/10 dark:border-white/[0.08] bg-white/85 dark:bg-[#09090B]/95 backdrop-blur px-5 py-3 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-30 transition-colors">
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-semibold tracking-tight text-[#0F1F18] dark:text-[#FAFAFA] truncate">
              {infoModulo.titulo}
            </h1>
            <p className="text-xs text-[#52635B] dark:text-[#A1A1AA] truncate">
              {infoModulo.subtitulo}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {periodos.length > 0 && (
              <select
                value={periodoActivoId ?? ""}
                onChange={(e) =>
                  setPeriodoActivoId(e.target.value ? Number(e.target.value) : null)
                }
                className={selectClass("font-mono text-xs tabular-nums")}
                aria-label="Periodo activo"
              >
                {periodos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.codigo} · {p.nombre} [{p.estado}]
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-emerald-950/10 bg-white hover:bg-emerald-50/70 px-3 py-1.5 text-xs text-[#52635B] hover:text-[#0F1F18] shadow-xs dark:shadow-none dark:border-white/10 dark:bg-[#111114] dark:hover:bg-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] transition-colors"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Buscar empleado o ir a...</span>
              <kbd className="px-1.5 py-0.5 rounded bg-[#F2FAF5] border border-emerald-950/10 font-mono text-[10px] text-[#0F1F18] dark:bg-[#18181B] dark:border-white/10 dark:text-[#FAFAFA]">
                Ctrl+K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setUpdaterOpen(true)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs shadow-xs dark:shadow-none transition-colors ${
                hayNuevaVersion
                  ? "border-emerald-500/50 bg-emerald-50 text-emerald-900 hover:bg-emerald-100 dark:border-indigo-400/50 dark:bg-indigo-500/20 dark:text-indigo-100 dark:hover:bg-indigo-500/30"
                  : "border-emerald-950/10 bg-white hover:bg-emerald-50/80 text-[#52635B] hover:text-[#0F1F18] dark:border-white/10 dark:bg-[#111114] dark:hover:bg-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]"
              }`}
              title={
                hayNuevaVersion
                  ? `Nueva versión v${updateCheck?.version_nueva} disponible en GitHub`
                  : updaterConfigurado
                    ? "Buscar e instalar actualización desde GitHub"
                    : "Enlazar repositorio GitHub para actualizaciones"
              }
            >
              <DownloadCloud className="w-3.5 h-3.5 text-emerald-600 dark:text-indigo-400 shrink-0" />
              <span className="hidden sm:inline">Actualizar</span>
              {hayNuevaVersion && (
                <span className="px-1.5 py-0.5 rounded-full font-mono text-[10px] font-semibold bg-emerald-600 text-white dark:bg-indigo-500 tabular-nums">
                  v{updateCheck?.version_nueva}
                </span>
              )}
              {!hayNuevaVersion && !updaterConfigurado && (
                <span
                  className="h-1.5 w-1.5 rounded-full bg-amber-500"
                  aria-hidden="true"
                />
              )}
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center justify-center p-2 rounded-lg border border-emerald-950/10 bg-white hover:bg-emerald-50/80 text-[#52635B] hover:text-[#0F1F18] shadow-xs dark:shadow-none dark:border-white/10 dark:bg-[#111114] dark:hover:bg-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] transition-colors"
              title={isDark ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
              aria-label={isDark ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
            >
              {isDark ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-emerald-700" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setModulo(modulo === "PRENOMINA" ? "IMPRESION" : "PRENOMINA")}
              className={btnClass("primary")}
            >
              <Calculator className="w-3.5 h-3.5" />
              <span>{modulo === "PRENOMINA" ? "Imprimir Lote" : "Calcular Pre-nómina"}</span>
            </button>
          </div>
        </header>

        <main className="flex-1 px-5 py-5 max-w-[1440px] w-full mx-auto">
          {modulo === "DASHBOARD" && (
            <DashboardView
              periodos={periodos}
              periodoId={periodoActivoId}
              onNavigateModulo={(m) => setModulo(m)}
              onJumpToEmpleado={(eid) => {
                setFocusEmpleadoId(eid);
                setFocusFichaTab("DATOS");
                setModulo("EMPLEADOS");
              }}
            />
          )}
          {modulo === "TABLERO" && (
            <TableroPersonalView
              soloLectura={sesion?.usuario?.rol === "CONSULTA"}
              onRefreshShell={cargarDatosShell}
              onVerExpediente={(eid) => {
                setFocusEmpleadoId(eid);
                setFocusFichaTab("TRAYECTORIA");
                setModulo("EMPLEADOS");
              }}
            />
          )}
          {modulo === "SOLICITUDES" && (
            <SolicitudesView
              sucursales={sucursales}
              soloLectura={sesion?.usuario?.rol === "CONSULTA"}
              onContratarCandidato={(prefill) => {
                setPrefillCandidato(prefill);
                setModulo("EMPLEADOS");
              }}
              onVerEmpleado={(eid) => {
                setFocusEmpleadoId(eid);
                setFocusFichaTab("DATOS");
                setModulo("EMPLEADOS");
              }}
            />
          )}
          {modulo === "AGENDA" && (
            <AgendaView
              sucursales={sucursales}
              empleados={empleadosGlobal}
              soloLectura={sesion?.usuario?.rol === "CONSULTA"}
              onIrATablero={() => setModulo("TABLERO")}
              onIrAVacaciones={() => setModulo("VACACIONES")}
              onDataChanged={() => void cargarDatosShell()}
            />
          )}
          {modulo === "VACACIONES" && (
            <VacacionesView
              sucursales={sucursales}
              empleados={empleadosGlobal}
              periodos={periodos}
              soloLectura={sesion?.usuario?.rol === "CONSULTA"}
              onVerExpediente={(eid) => {
                setFocusEmpleadoId(eid);
                setFocusFichaTab("TRAYECTORIA");
                setModulo("EMPLEADOS");
              }}
              onDataChanged={() => void cargarDatosShell()}
            />
          )}
          {modulo === "EMPLEADOS" && (
            <EmpleadosView
              sucursales={sucursales}
              onRefreshSucursales={cargarDatosShell}
              onIrSucursales={() => setModulo("SUCURSALES")}
              focusEmpleadoId={focusEmpleadoId}
              focusTab={focusFichaTab}
              soloLectura={sesion?.usuario?.rol === "CONSULTA"}
              prefillCandidato={prefillCandidato}
              onClearPrefillCandidato={() => setPrefillCandidato(null)}
            />
          )}
          {modulo === "SUCURSALES" && (
            <SucursalesView sucursales={sucursales} onRefresh={cargarDatosShell} />
          )}
          {modulo === "INCIDENCIAS" && <IncidenciasView sucursales={sucursales} />}
          {modulo === "PRESTAMOS" && <PrestamosView />}
          {modulo === "PRENOMINA" && <PrenominaView sucursales={sucursales} />}
          {modulo === "AUDITOR" && <AuditorExcelView />}
          {modulo === "IMPRESION" && <RecibosImpresionView sucursales={sucursales} />}
          {modulo === "ANALITICA" && <AnaliticaReportesView />}
          {modulo === "SEGURIDAD" && (
            <SeguridadView
              sesion={sesion}
              onSesionChange={(s) => {
                setSesion(s);
                void cargarDatosShell();
              }}
            />
          )}
        </main>
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        screens={NAV_ITEMS.map((n) => ({
          id: n.id,
          label: n.label,
          shortcut: n.shortcut,
          grupo: n.grupo,
        }))}
        empleados={empleadosGlobal}
        onSelectScreen={(id) => setModulo(id as ModuloActivo)}
        onSelectEmpleado={(eid) => {
          setFocusEmpleadoId(eid);
          setModulo("EMPLEADOS");
        }}
      />

      <UpdaterModal
        open={updaterOpen}
        onClose={() => setUpdaterOpen(false)}
        initialCheck={updateCheck}
        onConfigChange={setUpdaterConfigurado}
        onUpdateCheck={(res) => {
          setUpdateCheck(res);
          if (res) setUpdaterConfigurado(true);
        }}
      />
    </div>
  );
}

export default App;
