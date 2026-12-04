import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

export type ToastTipo = "success" | "error" | "info";

interface ToastItem {
  id: number;
  tipo: ToastTipo;
  mensaje: string;
}

interface ToastContextValue {
  notify: (tipo: ToastTipo, mensaje: string) => void;
  notifySuccess: (mensaje: string) => void;
  notifyError: (err: unknown) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

let nextId = 1;

export function formatErrorMsg(err: unknown): string {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  try {
    return JSON.stringify(err);
  } catch {
    return "Error inesperado";
  }
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const remove = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (tipo: ToastTipo, mensaje: string) => {
      const id = nextId++;
      setToasts((prev) => [...prev.slice(-3), { id, tipo, mensaje }]);
      if (tipo !== "error") {
        setTimeout(() => remove(id), 4200);
      }
    },
    [remove]
  );

  const notifySuccess = useCallback(
    (mensaje: string) => notify("success", mensaje),
    [notify]
  );

  const notifyError = useCallback(
    (err: unknown) => notify("error", formatErrorMsg(err)),
    [notify]
  );

  return (
    <ToastContext.Provider value={{ notify, notifySuccess, notifyError }}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-md w-full pointer-events-none px-4 sm:px-0"
      >
        {toasts.map((t) => {
          const styles =
            t.tipo === "success"
              ? "border-emerald-500/50 bg-zinc-900/95 text-emerald-200"
              : t.tipo === "error"
              ? "border-red-500/60 bg-red-950/95 text-red-100"
              : "border-zinc-700 bg-zinc-900/95 text-zinc-100";
          const dot =
            t.tipo === "success"
              ? "bg-emerald-400"
              : t.tipo === "error"
              ? "bg-red-400"
              : "bg-sky-400";
          return (
            <div
              key={t.id}
              className={`pointer-events-auto rounded-lg border px-4 py-3 shadow-2xl backdrop-blur flex items-start justify-between gap-3 text-xs ${styles}`}
            >
              <div className="flex items-start gap-2.5">
                <span className={`mt-1 h-2 w-2 rounded-full shrink-0 ${dot}`} />
                <span className="leading-relaxed break-words">{t.mensaje}</span>
              </div>
              <button
                type="button"
                onClick={() => remove(t.id)}
                className="text-zinc-400 hover:text-zinc-100 px-1 shrink-0"
                aria-label="Cerrar notificación"
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast debe usarse dentro de ToastProvider");
  }
  return ctx;
}
