import { useCallback, useEffect, useState } from "react";
import { api } from "./api/nucleo";
import { apiEtapa5 } from "./api/etapa5";
import { AnaliticaReportesView } from "./components/AnaliticaReportesView";
import { AuditorExcelView } from "./components/AuditorExcelView";
import { EmpleadosView } from "./components/EmpleadosView";
import { IncidenciasView } from "./components/IncidenciasView";
import { PrenominaView } from "./components/PrenominaView";
import { PrestamosView } from "./components/PrestamosView";
import { RecibosImpresionView } from "./components/RecibosImpresionView";
import { SeguridadView } from "./components/SeguridadView";
import { SucursalesView } from "./components/SucursalesView";
import { badgeClass, btnClass, inputClass } from "./components/ui/primitives";
import { useToast } from "./components/ui/ToastContext";
import type { SesionActual } from "./types/etapa5";
import type { Sucursal, SystemHealth } from "./types/nucleo";

export type ModuloActivo =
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
  grupo: "CATÁLOGOS" | "OPERACIÓN" | "DIRECCIÓN";
}

const NAV_ITEMS: NavItem[] = [
  { id: "EMPLEADOS", label: "Empleados y Salarios", shortcut: "Alt+1", grupo: "CATÁLOGOS" },
  { id: "SUCURSALES", label: "Sucursales", shortcut: "Alt+2", grupo: "CATÁLOGOS" },
  { id: "INCIDENCIAS", label: "Incidencias", shortcut: "Alt+3", grupo: "OPERACIÓN" },
  { id: "PRESTAMOS", label: "Préstamos y Vales", shortcut: "Alt+4", grupo: "OPERACIÓN" },
  { id: "PRENOMINA", label: "Pre-nómina", shortcut: "Alt+5", grupo: "OPERACIÓN" },
  { id: "AUDITOR", label: "Auditor Excel", shortcut: "Alt+6", grupo: "OPERACIÓN" },
  { id: "IMPRESION", label: "Recibos e Impresión", shortcut: "Alt+7", grupo: "OPERACIÓN" },
  { id: "ANALITICA", label: "Analítica y Excel", shortcut: "Alt+8", grupo: "DIRECCIÓN" },
  { id: "SEGURIDAD", label: "Seguridad y SQLite", shortcut: "Alt+9", grupo: "DIRECCIÓN" },
];

const TITULOS: Record<ModuloActivo, { titulo: string; subtitulo: string }> = {
  EMPLEADOS: {
    titulo: "Empleados, Salarios y Bajas",
    subtitulo: "Fichas de personal, esquema de pago, vigencias salariales y baja con propagación",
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
    titulo: "Analítica Local y Exportación Excel",
    subtitulo: "Indicadores offline por sucursal y exportación con fórmulas dinámicas",
  },
  SEGURIDAD: {
    titulo: "Seguridad Local, Respaldos y SQLite",
    subtitulo: "Roles de usuario, respaldo cifrado AES-256-GCM e integridad WAL",
  },
};

export function App() {
  const [modulo, setModulo] = useState<ModuloActivo>("EMPLEADOS");
  const [sidebarCompacta, setSidebarCompacta] = useState(false);
  const [sucursales, setSucursales] = useState<Sucursal[]>([]);
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [sesion, setSesion] = useState<SesionActual | null>(null);

  const [loginUser, setLoginUser] = useState("");
  const [loginPass, setLoginPass] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const { notifyError, notifySuccess } = useToast();

  const cargarSucursales = useCallback(async () => {
    try {
      const list = await api.listarSucursales();
      setSucursales(list);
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
        await cargarSucursales();
      }
    } catch (err) {
      notifyError(err);
    }
  }, [cargarSucursales, notifyError]);

  useEffect(() => {
    void cargarInicial();
  }, [cargarInicial]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      const map: Record<string, ModuloActivo> = {
        "1": "EMPLEADOS",
        "2": "SUCURSALES",
        "3": "INCIDENCIAS",
        "4": "PRESTAMOS",
        "5": "PRENOMINA",
        "6": "AUDITOR",
        "7": "IMPRESION",
        "8": "ANALITICA",
        "9": "SEGURIDAD",
      };
      const target = map[e.key];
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
      await cargarSucursales();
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

  if (sesion && sesion.usuarios_configurados && !sesion.autenticado) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-6">
        <form
          onSubmit={(e) => void handleLogin(e)}
          className="w-full max-w-sm rounded-lg border border-zinc-800 bg-zinc-900/80 p-6 space-y-4 shadow-2xl"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-400" />
              <h1 className="text-base font-semibold text-zinc-50">
                RH &amp; Pre-Nómina Offline
              </h1>
            </div>
            <span className={badgeClass("emerald")}>LOCAL</span>
          </div>
          <p className="text-xs text-zinc-400">
            Control de acceso local activado. Inicia sesión para continuar.
          </p>

          {loginError && (
            <div className="rounded border border-red-500/40 bg-red-950/50 p-2.5 text-xs text-red-200">
              {loginError}
            </div>
          )}

          <div>
            <label className="block text-xs text-zinc-400 mb-1">Usuario</label>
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
            <label className="block text-xs text-zinc-400 mb-1">Contraseña</label>
            <input
              type="password"
              required
              value={loginPass}
              onChange={(e) => setLoginPass(e.target.value)}
              className={inputClass()}
            />
          </div>

          <button
            type="submit"
            disabled={loggingIn}
            className={`${btnClass("primary")} w-full py-2`}
          >
            {loggingIn ? "Verificando..." : "Entrar"}
          </button>
        </form>
      </div>
    );
  }

  const infoModulo = TITULOS[modulo];
  const grupos: NavItem["grupo"][] = ["CATÁLOGOS", "OPERACIÓN", "DIRECCIÓN"];

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col lg:flex-row">
      {/* Barra lateral agrupada */}
      <aside
        className={`border-b lg:border-b-0 lg:border-r border-zinc-800 bg-zinc-950 flex flex-col justify-between shrink-0 transition-all ${
          sidebarCompacta ? "lg:w-16" : "lg:w-60"
        }`}
      >
        <div className="p-3 space-y-4">
          <div className="flex items-center justify-between gap-2 px-1">
            {!sidebarCompacta && (
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`inline-block h-2.5 w-2.5 rounded-full shrink-0 ${
                    walOk ? "bg-emerald-400" : "bg-amber-400"
                  }`}
                />
                <span className="font-semibold tracking-tight text-zinc-50 text-sm truncate">
                  RH &amp; Pre-Nómina
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => setSidebarCompacta((v) => !v)}
              className="hidden lg:inline-flex px-2 py-1 rounded text-[11px] font-mono text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 border border-zinc-800"
              title={sidebarCompacta ? "Expandir menú" : "Colapsar menú"}
            >
              {sidebarCompacta ? "»" : "«"}
            </button>
          </div>

          <nav className="flex lg:flex-col gap-3 overflow-x-auto lg:overflow-x-visible pb-1 lg:pb-0">
            {grupos.map((grupo) => (
              <div key={grupo} className="flex lg:flex-col gap-1 shrink-0">
                {!sidebarCompacta && (
                  <div className="hidden lg:block px-2 pt-1 pb-0.5 text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
                    {grupo}
                  </div>
                )}
                {NAV_ITEMS.filter((it) => it.grupo === grupo).map((it) => {
                  const active = modulo === it.id;
                  return (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => setModulo(it.id)}
                      title={`${it.label} (${it.shortcut})`}
                      className={`px-2.5 py-2 rounded-md text-xs font-medium transition flex items-center justify-between gap-2 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                        active
                          ? "bg-emerald-600 text-zinc-950 font-semibold"
                          : "text-zinc-300 hover:bg-zinc-900 border border-transparent hover:border-zinc-800"
                      }`}
                    >
                      <span className="truncate">
                        {sidebarCompacta ? it.shortcut.replace("Alt+", "") : it.label}
                      </span>
                      {!sidebarCompacta && (
                        <span
                          className={`hidden lg:inline font-mono text-[10px] px-1 rounded ${
                            active
                              ? "bg-emerald-700/40 text-zinc-950"
                              : "bg-zinc-900 text-zinc-500 border border-zinc-800"
                          }`}
                        >
                          {it.shortcut}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
        </div>

        {/* Pie estado del sistema y sesión */}
        <div className="hidden lg:block p-3 border-t border-zinc-900 space-y-2 text-[11px] font-mono">
          {!sidebarCompacta && (
            <div className="flex items-center justify-between text-zinc-400">
              <span>Motor SQLite</span>
              <span className={walOk ? "text-emerald-400" : "text-amber-400"}>
                {walOk ? "WAL · OK" : "REVISAR"}
              </span>
            </div>
          )}
          {sesion?.usuario && (
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="w-full px-2.5 py-1.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 text-left truncate"
              title="Bloquear sesión actual"
            >
              {sidebarCompacta
                ? "Lock"
                : `${sesion.usuario.username} (${sesion.usuario.rol}) · Bloquear`}
            </button>
          )}
        </div>
      </aside>

      {/* Contenido principal */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="border-b border-zinc-800/80 bg-zinc-950/80 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-semibold tracking-tight text-zinc-50">
              {infoModulo.titulo}
            </h1>
            <p className="text-xs text-zinc-400">{infoModulo.subtitulo}</p>
          </div>
          <div className="flex items-center gap-2">
            {sesion?.usuario && (
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="lg:hidden px-2.5 py-1 rounded bg-zinc-900 border border-zinc-700 text-xs font-mono text-zinc-200"
              >
                {sesion.usuario.username} · Bloquear
              </button>
            )}
            <span className={badgeClass(walOk ? "emerald" : "amber")}>
              {walOk ? "100% OFFLINE · CENTAVOS" : "OFFLINE"}
            </span>
          </div>
        </header>

        <main className="flex-1 px-5 py-5 max-w-[1400px] w-full mx-auto">
          {modulo === "EMPLEADOS" && (
            <EmpleadosView
              sucursales={sucursales}
              onRefreshSucursales={cargarSucursales}
              onIrSucursales={() => setModulo("SUCURSALES")}
            />
          )}
          {modulo === "SUCURSALES" && (
            <SucursalesView sucursales={sucursales} onRefresh={cargarSucursales} />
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
                void cargarSucursales();
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
