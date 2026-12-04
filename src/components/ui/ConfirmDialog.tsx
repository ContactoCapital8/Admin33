import { useEffect, useRef, useState, type ReactNode } from "react";
import { btnClass, inputClass } from "./primitives";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "warning" | "primary";
  requireMotivo?: boolean;
  motivoLabel?: string;
  motivoPlaceholder?: string;
  initialMotivo?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (motivo: string) => void | Promise<void>;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  tone = "primary",
  requireMotivo = false,
  motivoLabel = "Motivo obligatorio",
  motivoPlaceholder = "Describe la razón para la bitácora...",
  initialMotivo = "",
  busy = false,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  const [motivo, setMotivo] = useState(initialMotivo);
  const [localError, setLocalError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const confirmBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    setMotivo(initialMotivo);
    setLocalError(null);
    const id = setTimeout(() => {
      if (requireMotivo) {
        inputRef.current?.focus();
        inputRef.current?.select();
      } else {
        confirmBtnRef.current?.focus();
      }
    }, 10);
    return () => clearTimeout(id);
  }, [open, initialMotivo, requireMotivo]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (requireMotivo && !motivo.trim()) {
      setLocalError("Este campo es obligatorio para registrar la operación.");
      inputRef.current?.focus();
      return;
    }
    setLocalError(null);
    await onConfirm(motivo.trim());
  };

  const confirmVariant =
    tone === "danger" ? "danger" : tone === "warning" ? "warning" : "primary";

  return (
    <div
      className="fixed inset-0 z-50 bg-emerald-950/30 dark:bg-black/75 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-md rounded-xl border border-emerald-950/15 dark:border-white/15 bg-white dark:bg-[#111114] shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5]/80 dark:bg-[#18181B]/70 flex items-center justify-between">
          <h3
            id="confirm-dialog-title"
            className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA]"
          >
            {title}
          </h3>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="text-xs text-[#52635B] hover:text-[#0F1F18] dark:text-zinc-400 dark:hover:text-zinc-200 px-1.5 py-0.5 rounded"
          >
            Esc
          </button>
        </div>

        <div className="p-5 space-y-3.5 text-xs text-[#52635B] dark:text-zinc-300">
          {description && <div className="leading-relaxed">{description}</div>}

          {requireMotivo && (
            <div>
              <label className="block text-xs text-[#52635B] dark:text-zinc-400 mb-1.5">
                {motivoLabel} *
              </label>
              <input
                ref={inputRef}
                type="text"
                value={motivo}
                onChange={(e) => {
                  setMotivo(e.target.value);
                  if (localError) setLocalError(null);
                }}
                placeholder={motivoPlaceholder}
                className={inputClass()}
              />
              {localError && (
                <p className="text-red-600 dark:text-red-300 text-[11px] mt-1">{localError}</p>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-emerald-950/10 dark:border-white/10 bg-[#F7FCF9] dark:bg-[#09090B]/60 flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className={btnClass("secondary")}
          >
            {cancelLabel}
          </button>
          <button
            ref={confirmBtnRef}
            type="submit"
            disabled={busy}
            className={btnClass(confirmVariant)}
          >
            {busy ? "Procesando..." : confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
}
