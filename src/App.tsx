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
import { SistemaView } from "./components/SistemaView";
import { SucursalesView } from "./components/SucursalesView";
import type { SesionActual } from "./types/etapa5";
import type { Sucursal, SystemHealth } from "./types/nucleo";

type ModuloActivo =
  | "EMPLEADOS"
  | "SUCURSALES"
  | "INCIDENCIAS"
  | "PRESTAMOS"
  | "PRENOMINA"
  | "AUDITOR"
  | "IMPRESION"
  | "ANALITICA"
  | "SEGURIDAD"
  | "SISTEMA";

export function App() {
  const [modulo, setModulo] = useState<ModuloActivo>("EMPLEADOS");
  const [sucursales, setSucursales] = useState<Sucursal[]>([]);
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [sesion, setSesion] = useState<SesionActual | null>(null);

  // Login local cuando hay usuarios configurados
  const [loginUser, setLoginUser] = useState("");
  const [loginPass, setLoginPass] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);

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
    } catch {
      // manejado por vistas
    }
  }, [cargarSucursales]);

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
        "0": "SISTEMA",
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
    try {
      const ses = await apiEtapa5.iniciarSesionLocal(loginUser, loginPass);
      setSesion(ses);
      setLoginPass("");
      await cargarSucursales();
    } catch (err) {
      setLoginError(typeof err === "string" ? err : JSON.stringify(err));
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

  // Pantalla de bloqueo local cuando existen usuarios configurados y no hay sesión activa
  if (sesion && sesion.usuarios_configurados && !sesion.autenticado) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-6">
        <form
          onSubmit={(e) => void handleLogin(e)}
          className="w-full max-w-sm rounded-lg border border-zinc-800 bg-zinc-900/80 p-6 space-y-4"
        >
          <div className="flex items-center gap-2.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-400" />
            <h1 className="text-base font-semibold text-zinc-50">
              RH &amp; Pre-Nómina Offline
            </h1>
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
              className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm font-mono text-zinc-100"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Contraseña</label>
            <input
              type="password"
              required
              value={loginPass}
              onChange={(e) => setLoginPass(e.target.value)}
              className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-zinc-100"
            />
          </div>

          <button
            type="submit"
            className="w-full py-2 rounded bg-emerald-600 hover:bg-emerald-500 text-zinc-950 text-sm font-semibold"
          >
            Entrar
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col">
      {/* Barra superior */}
      <header className="border-b border-zinc-800 bg-zinc-950/90 px-4 py-3">
        <div className="max-w-[1400px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <span
                className={`inline-block h-2.5 w-2.5 rounded-full ${
                  walOk ? "bg-emerald-400" : "bg-amber-400"
                }`}
              />
              <span className="font-semibold tracking-tight text-zinc-50 text-sm">
                RH &amp; Pre-Nómina
              </span>
            </div>

            <nav className="flex flex-wrap items-center gap-1">
              <NavTab active={modulo === "EMPLEADOS"} onClick={() => setModulo("EMPLEADOS")} label="Empleados" shortcut="Alt+1" />
              <NavTab active={modulo === "SUCURSALES"} onClick={() => setModulo("SUCURSALES")} label="Sucursales" shortcut="Alt+2" />
              <NavTab active={modulo === "INCIDENCIAS"} onClick={() => setModulo("INCIDENCIAS")} label="Incidencias" shortcut="Alt+3" />
              <NavTab active={modulo === "PRESTAMOS"} onClick={() => setModulo("PRESTAMOS")} label="Préstamos" shortcut="Alt+4" />
              <NavTab active={modulo === "PRENOMINA"} onClick={() => setModulo("PRENOMINA")} label="Pre-nómina" shortcut="Alt+5" />
              <NavTab active={modulo === "AUDITOR"} onClick={() => setModulo("AUDITOR")} label="Auditor Excel" shortcut="Alt+6" />
              <NavTab active={modulo === "IMPRESION"} onClick={() => setModulo("IMPRESION")} label="Recibos / Lote" shortcut="Alt+7" />
              <NavTab active={modulo === "ANALITICA"} onClick={() => setModulo("ANALITICA")} label="Analítica / Excel" shortcut="Alt+8" />
              <NavTab active={modulo === "SEGURIDAD"} onClick={() => setModulo("SEGURIDAD")} label="Seguridad" shortcut="Alt+9" />
              <NavTab active={modulo === "SISTEMA"} onClick={() => setModulo("SISTEMA")} label="SQLite" shortcut="Alt+0" />
            </nav>
          </div>

          <div className="flex items-center gap-2 text-xs font-mono">
            {sesion?.usuario && (
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="px-2.5 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200"
                title="Bloquear sesión"
              >
                {sesion.usuario.username} ({sesion.usuario.rol}) · Bloquear
              </button>
            )}
            <span className="px-2.5 py-1 rounded bg-zinc-900 border border-zinc-800 text-emerald-400">
              {walOk ? "OFFLINE · WAL OK" : "OFFLINE"}
            </span>
          </div>
        </div>
      </header>

      <main className="flex-1 px-4 py-5 max-w-[1400px] w-full mx-auto">
        {modulo === "EMPLEADOS" && (
          <EmpleadosView sucursales={sucursales} onRefreshSucursales={cargarSucursales} />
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
        {modulo === "SISTEMA" && <SistemaView />}
      </main>
    </div>
  );
}

function NavTab({
  active,
  onClick,
  label,
  shortcut,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  shortcut: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`px-2.5 py-1.5 rounded text-xs font-medium transition flex items-center gap-1.5 ${
        active
          ? "bg-emerald-600 text-zinc-950 font-semibold"
          : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800 border border-zinc-800"
      }`}
    >
      <span>{label}</span>
      <span
        className={`font-mono text-[10px] px-1 rounded ${
          active ? "bg-emerald-700/40 text-zinc-950" : "bg-zinc-800 text-zinc-400"
        }`}
      >
        {shortcut}
      </span>
    </button>
  );
}

export default App;
