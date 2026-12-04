import { useCallback, useEffect, useState } from "react";
import { api } from "./api/nucleo";
import { AuditorExcelView } from "./components/AuditorExcelView";
import { EmpleadosView } from "./components/EmpleadosView";
import { IncidenciasView } from "./components/IncidenciasView";
import { PrenominaView } from "./components/PrenominaView";
import { PrestamosView } from "./components/PrestamosView";
import { RecibosImpresionView } from "./components/RecibosImpresionView";
import { SistemaView } from "./components/SistemaView";
import { SucursalesView } from "./components/SucursalesView";
import type { Sucursal, SystemHealth } from "./types/nucleo";

type ModuloActivo =
  | "EMPLEADOS"
  | "SUCURSALES"
  | "INCIDENCIAS"
  | "PRESTAMOS"
  | "PRENOMINA"
  | "AUDITOR"
  | "IMPRESION"
  | "SISTEMA";

export function App() {
  const [modulo, setModulo] = useState<ModuloActivo>("EMPLEADOS");
  const [sucursales, setSucursales] = useState<Sucursal[]>([]);
  const [health, setHealth] = useState<SystemHealth | null>(null);

  const cargarSucursales = useCallback(async () => {
    try {
      const list = await api.listarSucursales();
      setSucursales(list);
    } catch {
      // El error detallado se muestra en vistas individuales o SistemaView
    }
  }, []);

  useEffect(() => {
    void cargarSucursales();
    void api.healthCheck().then(setHealth).catch(() => {});
  }, [cargarSucursales]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key === "1") {
        e.preventDefault();
        setModulo("EMPLEADOS");
      } else if (e.altKey && e.key === "2") {
        e.preventDefault();
        setModulo("SUCURSALES");
      } else if (e.altKey && e.key === "3") {
        e.preventDefault();
        setModulo("INCIDENCIAS");
      } else if (e.altKey && e.key === "4") {
        e.preventDefault();
        setModulo("PRESTAMOS");
      } else if (e.altKey && e.key === "5") {
        e.preventDefault();
        setModulo("PRENOMINA");
      } else if (e.altKey && e.key === "6") {
        e.preventDefault();
        setModulo("AUDITOR");
      } else if (e.altKey && e.key === "7") {
        e.preventDefault();
        setModulo("IMPRESION");
      } else if (e.altKey && e.key === "8") {
        e.preventDefault();
        setModulo("SISTEMA");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const walOk =
    health !== null &&
    health.integrity_ok &&
    health.journal_mode.toLowerCase() === "wal" &&
    health.foreign_keys_enabled;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col">
      {/* Barra superior */}
      <header className="border-b border-zinc-800 bg-zinc-950/90 px-5 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2.5">
              <span
                className={`inline-block h-2.5 w-2.5 rounded-full ${
                  walOk ? "bg-emerald-400" : "bg-amber-400"
                }`}
              />
              <span className="font-semibold tracking-tight text-zinc-50 text-base">
                RH &amp; Pre-Nómina Offline
              </span>
            </div>

            <nav className="flex flex-wrap items-center gap-1.5">
              <NavTab
                active={modulo === "EMPLEADOS"}
                onClick={() => setModulo("EMPLEADOS")}
                label="Empleados"
                shortcut="Alt+1"
              />
              <NavTab
                active={modulo === "SUCURSALES"}
                onClick={() => setModulo("SUCURSALES")}
                label="Sucursales"
                shortcut="Alt+2"
              />
              <NavTab
                active={modulo === "INCIDENCIAS"}
                onClick={() => setModulo("INCIDENCIAS")}
                label="Incidencias"
                shortcut="Alt+3"
              />
              <NavTab
                active={modulo === "PRESTAMOS"}
                onClick={() => setModulo("PRESTAMOS")}
                label="Préstamos"
                shortcut="Alt+4"
              />
              <NavTab
                active={modulo === "PRENOMINA"}
                onClick={() => setModulo("PRENOMINA")}
                label="Pre-nómina"
                shortcut="Alt+5"
              />
              <NavTab
                active={modulo === "AUDITOR"}
                onClick={() => setModulo("AUDITOR")}
                label="Auditor Excel"
                shortcut="Alt+6"
              />
              <NavTab
                active={modulo === "IMPRESION"}
                onClick={() => setModulo("IMPRESION")}
                label="Recibos / Lote"
                shortcut="Alt+7"
              />
              <NavTab
                active={modulo === "SISTEMA"}
                onClick={() => setModulo("SISTEMA")}
                label="SQLite"
                shortcut="Alt+8"
              />
            </nav>
          </div>

          <div className="flex items-center gap-2 text-xs font-mono">
            <span className="px-2.5 py-1 rounded bg-zinc-900 border border-zinc-800 text-emerald-400">
              {walOk ? "OFFLINE · WAL OK" : "OFFLINE · VERIFICANDO"}
            </span>
          </div>
        </div>
      </header>

      <main className="flex-1 px-5 py-5 max-w-7xl w-full mx-auto">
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
      className={`px-3 py-1.5 rounded text-xs font-medium transition flex items-center gap-2 ${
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
