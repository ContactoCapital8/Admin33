import { X } from "lucide-react";
import { useEffect, type ReactNode } from "react";

interface SlideDrawerProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}

export function SlideDrawer({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
}: SlideDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-emerald-950/25 dark:bg-black/65 backdrop-blur-[2px]">
      <div className="flex-1" onClick={onClose} />
      <aside
        role="dialog"
        aria-modal="true"
        className="w-full max-w-lg h-full bg-white dark:bg-[#111114] border-l border-emerald-950/10 dark:border-white/10 flex flex-col shadow-2xl"
      >
        <div className="px-5 py-4 border-b border-emerald-950/10 dark:border-white/10 flex items-start justify-between gap-3 bg-[#F2FAF5]/80 dark:bg-[#141418]">
          <div>
            <h2 className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">{title}</h2>
            {subtitle && (
              <p className="text-xs text-[#52635B] dark:text-[#A1A1AA] mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#52635B] hover:text-[#0F1F18] hover:bg-emerald-950/[0.06] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] dark:hover:bg-white/[0.06] transition-colors"
            aria-label="Cerrar panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">{children}</div>

        {footer && (
          <div className="px-5 py-3.5 border-t border-emerald-950/10 dark:border-white/10 bg-[#F7FCF9] dark:bg-[#09090B]/60 flex justify-end gap-2">
            {footer}
          </div>
        )}
      </aside>
    </div>
  );
}
