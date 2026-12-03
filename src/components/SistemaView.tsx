import { useCallback, useEffect, useState } from "react";
import { api } from "../api/nucleo";
import type { SystemHealth } from "../types/nucleo";

export function SistemaView() {
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [backingUp, setBackingUp] = useState(false);

  const loadHealth = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.healthCheck();
      setHealth(data);
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const handleManualBackup = async () => {
    setBackingUp(true);
    setError(null);
    try {
      await api.createManualBackup();
      await loadHealth();
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    } finally {
      setBackingUp(false);
    }
  };

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  return (
    <div className="space-y-4 max-w-4xl">
      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-950/40 p-4 text-sm text-red-200">
          <p className="font-semibold">Error de conexión o base de datos</p>
          <p className="font-mono text-xs mt-1 break-all">{error}</p>
        </div>
      )}

      {loading && !health ? (
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-6 text-sm text-zinc-400">
          Verificando integridad SQLite y respaldos...
        </div>
      ) : health ? (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card
            label="Backend Rust / Tauri v2"
            value={`Conectado (v${health.app_version})`}
            ok={true}
            detail={health.offline_mode ? "100% Offline · Enteros en centavos" : "Desconocido"}
          />
          <Card
            label="Integridad SQLite"
            value={health.integrity_ok ? "OK — Base íntegra" : "FALLO DE INTEGRIDAD"}
            ok={health.integrity_ok}
            detail={`PRAGMA integrity_check: ${health.integrity_message}`}
          />
          <Card
            label="Journal & Llaves Foráneas"
            value={`WAL: ${health.journal_mode.toUpperCase()} · FK: ${health.foreign_keys_enabled ? "ON" : "OFF"}`}
            ok={health.journal_mode.toLowerCase() === "wal" && health.foreign_keys_enabled}
            detail={`Esquema v${health.schema_version} (${health.applied_migrations} migración)`}
          />
          <Card
            label="Respaldos Rotativos"
            value={`${health.total_backups} respaldo(s) en disco`}
            ok={health.total_backups > 0}
            detail={health.last_backup_path ?? "Sin respaldo"}
          />

          <div className="md:col-span-2 rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 space-y-1.5 text-xs font-mono">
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

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void loadHealth()}
          disabled={loading}
          className="px-4 py-2 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-sm font-medium border border-zinc-700 disabled:opacity-50"
        >
          Re-verificar integridad
        </button>
        <button
          type="button"
          onClick={() => void handleManualBackup()}
          disabled={backingUp || loading}
          className="px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-500 text-zinc-950 text-sm font-semibold disabled:opacity-50"
        >
          {backingUp ? "Respaldando..." : "Crear respaldo manual ahora"}
        </button>
      </div>
    </div>
  );
}

function Card({ label, value, ok, detail }: { label: string; value: string; ok: boolean; detail: string }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-4 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs uppercase tracking-wider text-zinc-400">{label}</span>
        <span
          className={`text-xs font-mono px-2 py-0.5 rounded border ${
            ok
              ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
              : "bg-red-500/15 text-red-300 border-red-500/30"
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
