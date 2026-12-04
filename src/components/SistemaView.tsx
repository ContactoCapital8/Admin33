import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Database,
  HardDrive,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { api } from "../api/nucleo";
import type { SystemHealth } from "../types/nucleo";
import { btnClass, cardClass, LoadingBlock, StatusBadge } from "./ui/primitives";
import { useToast } from "./ui/ToastContext";

export function SistemaView() {
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [loading, setLoading] = useState(true);
  const [backingUp, setBackingUp] = useState(false);
  const { notifyError, notifySuccess } = useToast();

  const loadHealth = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.healthCheck();
      setHealth(data);
    } catch (err) {
      notifyError(err);
    } finally {
      setLoading(false);
    }
  }, [notifyError]);

  const handleManualBackup = async () => {
    setBackingUp(true);
    try {
      const path = await api.createManualBackup();
      await loadHealth();
      notifySuccess(`Respaldo local creado: ${path}`);
    } catch (err) {
      notifyError(err);
    } finally {
      setBackingUp(false);
    }
  };

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  return (
    <div className="space-y-4 max-w-4xl">
      {loading && !health ? (
        <LoadingBlock text="Verificando integridad SQLite y respaldos..." />
      ) : health ? (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card
            label="Backend Rust / Tauri v2"
            value={`Conectado (v${health.app_version})`}
            ok={true}
            detail={health.offline_mode ? "100% Offline · Enteros en centavos" : "Desconocido"}
            icon={<ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
          />
          <Card
            label="Integridad SQLite"
            value={health.integrity_ok ? "OK — Base íntegra" : "FALLO DE INTEGRIDAD"}
            ok={health.integrity_ok}
            detail={`PRAGMA integrity_check: ${health.integrity_message}`}
            icon={<CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
          />
          <Card
            label="Journal & Llaves Foráneas"
            value={`WAL: ${health.journal_mode.toUpperCase()} · FK: ${health.foreign_keys_enabled ? "ON" : "OFF"}`}
            ok={health.journal_mode.toLowerCase() === "wal" && health.foreign_keys_enabled}
            detail={`Esquema v${health.schema_version} (${health.applied_migrations} migración)`}
            icon={<Database className="w-4 h-4 text-teal-600 dark:text-indigo-400" />}
          />
          <Card
            label="Respaldos Rotativos"
            value={`${health.total_backups} respaldo(s) en disco`}
            ok={health.total_backups > 0}
            detail={health.last_backup_path ?? "Sin respaldo"}
            icon={<HardDrive className="w-4 h-4 text-teal-600 dark:text-indigo-400" />}
          />

          <div className={`md:col-span-2 ${cardClass("p-4")} space-y-2 text-xs font-mono`}>
            <div className="flex flex-col sm:flex-row sm:justify-between gap-1">
              <span className="text-[#52635B] dark:text-[#A1A1AA]">Base de datos:</span>
              <span className="text-[#0F1F18] dark:text-[#FAFAFA] break-all">{health.db_path}</span>
            </div>
            <div className="flex flex-col sm:flex-row sm:justify-between gap-1">
              <span className="text-[#52635B] dark:text-[#A1A1AA]">Carpeta backups:</span>
              <span className="text-[#0F1F18] dark:text-[#FAFAFA] break-all">
                {health.backups_dir}
              </span>
            </div>
          </div>
        </section>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void loadHealth()}
          disabled={loading}
          className={btnClass("secondary")}
        >
          <RefreshCw className="w-4 h-4" />
          Re-verificar integridad
        </button>
        <button
          type="button"
          onClick={() => void handleManualBackup()}
          disabled={backingUp || loading}
          className={btnClass("primary")}
        >
          <HardDrive className="w-4 h-4" />
          {backingUp ? "Respaldando..." : "Crear respaldo manual ahora"}
        </button>
      </div>
    </div>
  );
}

function Card({
  label,
  value,
  ok,
  detail,
  icon,
}: {
  label: string;
  value: string;
  ok: boolean;
  detail: string;
  icon: React.ReactNode;
}) {
  return (
    <div className={`${cardClass("p-4")} space-y-2`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA] flex items-center gap-1.5">
          {icon}
          {label}
        </span>
        <StatusBadge tone={ok ? "emerald" : "red"}>{ok ? "OK" : "ALERTA"}</StatusBadge>
      </div>
      <p className="text-base font-semibold text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums">
        {value}
      </p>
      <p className="text-xs text-[#52635B] dark:text-[#A1A1AA] font-mono break-all">{detail}</p>
    </div>
  );
}
