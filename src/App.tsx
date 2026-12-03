import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

interface SystemHealth {
  app_version: string;
  db_path: string;
  backups_dir: string;
  journal_mode: string;
  foreign_keys_enabled: boolean;
  integrity_ok: boolean;
  integrity_message: string;
  schema_version: number;
  applied_migrations: number;
  last_backup_path: string | null;
  total_backups: number;
  offline_mode: boolean;
}

export function App() {
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [backingUp, setBackingUp] = useState<boolean>(false);

  const loadHealth = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await invoke<SystemHealth>("health_check");
      setHealth(data);
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const handleManualBackup = useCallback(async () => {
    setBackingUp(true);
    setError(null);
    try {
      await invoke<string>("create_manual_backup");
      await loadHealth();
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    } finally {
      setBackingUp(false);
    }
  }, [loadHealth]);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F5") {
        e.preventDefault();
        void loadHealth();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [loadHealth]);

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100 p-6 flex flex-col justify-between">
      <div className="max-w-4xl w-full mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800 pb-4">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-400" />
              <h1 className="text-xl font-semibold tracking-tight text-zinc-50">
                RH &amp; Pre-Nómina — Motor Offline
              </h1>
            </div>
            <p className="text-sm text-zinc-400 mt-1">
              Etapa 0 (Cimiento): Verificación de Tauri v2, SQLite WAL, integridad y respaldos locales
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 text-xs font-mono rounded bg-zinc-900 border border-zinc-800 text-emerald-400">
              100% OFFLINE · ENTEROS EN CENTAVOS
            </span>
          </div>
        </header>

        {error && (
          <div className="rounded-lg border border-red-500/40 bg-red-950/40 p-4 text-sm text-red-200">
            <p className="font-semibold">Error de conexión o base de datos</p>
            <p className="font-mono text-xs mt-1 break-all">{error}</p>
          </div>
        )}

        {loading && !health ? (
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-6 text-sm text-zinc-400">
            Verificando conexión con backend Rust y SQLite...
          </div>
        ) : health ? (
          <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <StatusCard
              label="Estado Backend Rust / Tauri v2"
              value={`Conectado (v${health.app_version})`}
              ok={true}
              detail={health.offline_mode ? "Sin red · Cálculo determinista local" : "Modo desconocido"}
            />
            <StatusCard
              label="Integridad SQLite (PRAGMA integrity_check)"
              value={health.integrity_ok ? "OK — Base íntegra" : "FALLO DE INTEGRIDAD"}
              ok={health.integrity_ok}
              detail={`Respuesta motor: ${health.integrity_message}`}
            />
            <StatusCard
              label="Modo Journal & Llaves Foráneas"
              value={`WAL: ${health.journal_mode.toUpperCase()} · FK: ${health.foreign_keys_enabled ? "ON" : "OFF"}`}
              ok={health.journal_mode.toLowerCase() === "wal" && health.foreign_keys_enabled}
              detail={`Esquema v${health.schema_version} (${health.applied_migrations} migración aplicada)`}
            />
            <StatusCard
              label="Respaldos Rotativos Locales"
              value={`${health.total_backups} respaldo(s) en disco`}
              ok={health.total_backups > 0}
              detail={health.last_backup_path ?? "Sin respaldo reciente"}
            />

            <div className="md:col-span-2 rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 space-y-2 text-xs font-mono">
              <div className="flex flex-col sm:flex-row sm:justify-between gap-1">
                <span className="text-zinc-400">Base de datos:</span>
                <span className="text-zinc-200 break-all">{health.db_path}</span>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between gap-1">
                <span className="text-zinc-400">Carpeta backups:</span>
                <span className="text-zinc-200 break-all">{health.backups_dir}</span>
              </div>
            </div>
          </section>
        ) : null}

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => void loadHealth()}
            disabled={loading}
            className="px-4 py-2 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-sm font-medium border border-zinc-700 transition focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-50"
          >
            Re-verificar conexión (F5)
          </button>

          <button
            type="button"
            onClick={() => void handleManualBackup()}
            disabled={backingUp || loading}
            className="px-4 py-2 rounded-md bg-emerald-600 hover:bg-emerald-500 text-zinc-950 text-sm font-semibold transition focus:outline-none focus:ring-2 focus:ring-emerald-400 disabled:opacity-50"
          >
            {backingUp ? "Generando respaldo..." : "Crear respaldo manual ahora"}
          </button>
        </div>
      </div>

      <footer className="max-w-4xl w-full mx-auto pt-6 border-t border-zinc-900 flex justify-between text-xs text-zinc-500">
        <span>Cimiento Etapa 0 listo</span>
        <span>Atajo: F5 para re-verificar estado SQLite</span>
      </footer>
    </main>
  );
}

function StatusCard({
  label,
  value,
  ok,
  detail,
}: {
  label: string;
  value: string;
  ok: boolean;
  detail: string;
}) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-4 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs uppercase tracking-wider text-zinc-400">{label}</span>
        <span
          className={`text-xs font-mono px-2 py-0.5 rounded ${
            ok
              ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
              : "bg-red-500/15 text-red-300 border border-red-500/30"
          }`}
        >
          {ok ? "OK" : "ALERTA"}
        </span>
      </div>
      <p className="text-base font-semibold text-zinc-100">{value}</p>
      <p className="text-xs text-zinc-400 font-mono break-all">{detail}</p>
    </div>
  );
}

export default App;
