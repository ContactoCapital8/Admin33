import { listen } from "@tauri-apps/api/event";
import {
  CheckCircle2,
  DownloadCloud,
  GitBranch,
  KeyRound,
  RefreshCw,
  Settings2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  apiUpdater,
  type UpdateCheckResult,
  type UpdateProgressEvent,
  type UpdaterConfigResponse,
} from "../api/updater";
import { btnClass, inputClass, StatusBadge } from "./ui/primitives";
import { useToast } from "./ui/ToastContext";

interface UpdaterModalProps {
  open: boolean;
  onClose: () => void;
  initialCheck?: UpdateCheckResult | null;
  onUpdateCheck?: (res: UpdateCheckResult | null) => void;
  onConfigChange?: (configurado: boolean) => void;
}

export function UpdaterModal({
  open,
  onClose,
  initialCheck = null,
  onUpdateCheck,
  onConfigChange,
}: UpdaterModalProps) {
  const [config, setConfig] = useState<UpdaterConfigResponse | null>(null);
  const [repoInput, setRepoInput] = useState("");
  const [pubkeyInput, setPubkeyInput] = useState("");
  const [showConfig, setShowConfig] = useState(false);

  const [checking, setChecking] = useState(false);
  const [savingCfg, setSavingCfg] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [result, setResult] = useState<UpdateCheckResult | null>(initialCheck);
  const [downloadedBytes, setDownloadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState<number | null>(null);

  const { notifyError, notifySuccess } = useToast();

  const buscarActualizacion = useCallback(
    async (silencioso = false) => {
      setChecking(true);
      try {
        const res = await apiUpdater.verificarActualizacionGithub();
        setResult(res);
        onUpdateCheck?.(res);
        if (!res.disponible && !silencioso) {
          notifySuccess(`Ya tienes la última versión (v${res.version_actual}).`);
        }
      } catch (err) {
        if (!silencioso) {
          notifyError(err);
        }
      } finally {
        setChecking(false);
      }
    },
    [notifyError, notifySuccess, onUpdateCheck]
  );

  const cargarConfig = useCallback(async () => {
    try {
      const cfg = await apiUpdater.obtenerConfigActualizador();
      setConfig(cfg);
      setRepoInput(cfg.github_repo);
      setPubkeyInput(cfg.pubkey);
      setShowConfig(!cfg.configurado);
      if (cfg.configurado) {
        void buscarActualizacion(true);
      }
    } catch (err) {
      notifyError(err);
    }
  }, [buscarActualizacion, notifyError]);

  useEffect(() => {
    if (!open) return;
    setResult(initialCheck);
    setDownloadedBytes(0);
    setTotalBytes(null);
    void cargarConfig();
  }, [open, initialCheck, cargarConfig]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !installing) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, installing, onClose]);

  useEffect(() => {
    if (!installing) return;
    let unlisten: (() => void) | undefined;
    void listen<UpdateProgressEvent>("updater-progress", (event) => {
      setDownloadedBytes((prev) => prev + event.payload.downloaded);
      if (event.payload.total !== null) {
        setTotalBytes(event.payload.total);
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [installing]);

  if (!open) return null;

  const handleGuardarConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCfg(true);
    try {
      const updated = await apiUpdater.guardarConfigActualizador(repoInput, pubkeyInput);
      setConfig(updated);
      onConfigChange?.(updated.configurado);
      setShowConfig(false);
      notifySuccess("Repositorio GitHub y clave pública guardados.");
      if (updated.configurado) {
        void buscarActualizacion(true);
      }
    } catch (err) {
      notifyError(err);
    } finally {
      setSavingCfg(false);
    }
  };

  const handleBuscarActualizacion = async () => {
    setResult(null);
    await buscarActualizacion(false);
  };

  const handleInstalar = async () => {
    setInstalling(true);
    setDownloadedBytes(0);
    setTotalBytes(null);
    try {
      await apiUpdater.instalarActualizacionGithub();
    } catch (err) {
      notifyError(err);
      setInstalling(false);
    }
  };

  const pct =
    totalBytes && totalBytes > 0
      ? Math.min(100, Math.round((downloadedBytes * 100) / totalBytes))
      : null;

  return (
    <div
      className="fixed inset-0 z-50 bg-emerald-950/30 dark:bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-xl rounded-xl border border-emerald-950/15 dark:border-white/10 bg-white dark:bg-[#111114] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5]/80 dark:bg-[#18181B]/70 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 rounded-lg bg-white border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 flex items-center justify-center text-emerald-600 dark:text-indigo-400">
              <GitBranch className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                Actualizaciones por GitHub Releases
              </h2>
              <p className="text-xs text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                Versión instalada:{" "}
                <span className="font-mono text-[#0F1F18] dark:text-[#FAFAFA]">
                  v{config?.version_actual ?? "0.1.0"}
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={installing}
            onClick={onClose}
            className={btnClass("ghost", "sm")}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto text-xs">
          {/* Estado y acción principal */}
          <div className="rounded-lg border border-emerald-950/10 bg-[#F2FAF5]/70 dark:border-white/10 dark:bg-[#18181B]/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div className="font-medium text-[#0F1F18] dark:text-[#FAFAFA] flex items-center gap-2">
                  <span>Canal oficial de GitHub</span>
                  <StatusBadge tone={config?.configurado ? "emerald" : "amber"}>
                    {config?.configurado ? "Configurado" : "Falta configurar"}
                  </StatusBadge>
                </div>
                <p className="font-mono text-[11px] text-[#52635B] dark:text-[#A1A1AA] truncate max-w-md">
                  {config?.endpoint_url ?? "Sin repositorio GitHub enlazado aún"}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowConfig((v) => !v)}
                  className={btnClass("secondary", "sm")}
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  {showConfig ? "Ocultar ajustes" : "Configurar"}
                </button>
                <button
                  type="button"
                  disabled={!config?.configurado || checking || installing}
                  onClick={() => void handleBuscarActualizacion()}
                  className={btnClass("primary", "sm")}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checking ? "animate-spin" : ""}`} />
                  {checking ? "Consultando..." : "Buscar actualización"}
                </button>
              </div>
            </div>

            {result && !result.disponible && (
              <div className="rounded-md border border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200 p-3 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>
                  El sistema ya se encuentra actualizado en la versión{" "}
                  <strong className="font-mono">v{result.version_actual}</strong>.
                </span>
              </div>
            )}

            {result?.disponible && (
              <div className="rounded-lg border border-emerald-300 bg-white dark:border-indigo-500/40 dark:bg-[#111114] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-[11px] uppercase tracking-wider text-emerald-700 dark:text-indigo-300 font-semibold">
                      Nueva versión disponible
                    </span>
                    <div className="text-base font-semibold text-[#0F1F18] dark:text-[#FAFAFA] font-mono tabular-nums">
                      v{result.version_nueva}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={installing}
                    onClick={() => void handleInstalar()}
                    className={btnClass("primary")}
                  >
                    <DownloadCloud className="w-4 h-4" />
                    {installing ? "Descargando e instalando..." : "Instalar y reiniciar"}
                  </button>
                </div>

                {result.notas && (
                  <p className="text-[#52635B] dark:text-[#A1A1AA] whitespace-pre-wrap border-t border-emerald-950/10 dark:border-white/10 pt-2">
                    {result.notas}
                  </p>
                )}

                {installing && (
                  <div className="space-y-1.5 pt-1">
                    <div className="flex justify-between text-[11px] text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                      <span>Descargando paquete firmado...</span>
                      <span>
                        {pct !== null
                          ? `${pct}%`
                          : `${Math.round(downloadedBytes / 1024)} KB`}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-emerald-950/[0.06] dark:bg-[#18181B] overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-emerald-600 to-teal-500 dark:bg-none dark:bg-indigo-500 transition-all"
                        style={{ width: `${pct ?? 45}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Formulario de configuración */}
          {showConfig && (
            <form
              onSubmit={(e) => void handleGuardarConfig(e)}
              className="rounded-lg border border-emerald-950/10 dark:border-white/10 p-4 space-y-3"
            >
              <div className="font-semibold text-[#0F1F18] dark:text-[#FAFAFA] flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-emerald-600 dark:text-indigo-400" />
                Enlazar repositorio GitHub y firma Ed25519
              </div>

              <div className="space-y-1">
                <label className="block text-[#52635B] dark:text-[#A1A1AA]">
                  Repositorio GitHub (usuario/repositorio o URL completa) *
                </label>
                <input
                  type="text"
                  required
                  value={repoInput}
                  onChange={(e) => setRepoInput(e.target.value)}
                  placeholder="ejemplo: aris-empresa/rh-prenomina"
                  className={inputClass("w-full font-mono text-xs")}
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[#52635B] dark:text-[#A1A1AA]">
                  Clave pública del actualizador (pubkey de <code>tauri signer generate</code>) *
                </label>
                <textarea
                  rows={2}
                  required
                  value={pubkeyInput}
                  onChange={(e) => setPubkeyInput(e.target.value)}
                  placeholder="dW50cnVzdGVkIGNvbW1lbnQ6..."
                  className={inputClass("w-full font-mono text-[11px] resize-none")}
                />
              </div>

              <div className="rounded-md bg-[#F2FAF5] border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 p-3 text-[11px] text-[#52635B] dark:text-[#A1A1AA] space-y-1">
                <div className="font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                  Pasos rápidos (una sola vez):
                </div>
                <p>
                  1. Genera tu par de llaves: <code>npx tauri signer generate -w .tauri-key</code>
                </p>
                <p>
                  2. En tu repo GitHub agrega los Secrets <code>TAURI_SIGNING_PRIVATE_KEY</code> y{" "}
                  <code>TAURI_SIGNING_PRIVATE_KEY_PASSWORD</code> (el workflow ya está listo en{" "}
                  <code>.github/workflows/release.yml</code>).
                </p>
                <p>
                  3. Publica una versión con <code>git tag v0.2.0 && git push --tags</code> y pega
                  aquí arriba tu repo y clave <code>.pub</code>.
                </p>
              </div>

              <div className="flex justify-end gap-2">
                <button type="submit" disabled={savingCfg} className={btnClass("primary", "sm")}>
                  {savingCfg ? "Guardando..." : "Guardar enlace GitHub"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
