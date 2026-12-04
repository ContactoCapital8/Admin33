import { ArrowRight, Search, User } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatCentavos, type EmpleadoResumen } from "../../types/nucleo";
import { StatusBadge } from "./primitives";

export interface PaletteScreenItem {
  id: string;
  label: string;
  shortcut: string;
  grupo: string;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  screens: PaletteScreenItem[];
  empleados: EmpleadoResumen[];
  onSelectScreen: (screenId: string) => void;
  onSelectEmpleado: (empleadoId: number) => void;
}

type PaletteEntry =
  | { kind: "SCREEN"; screen: PaletteScreenItem }
  | { kind: "EMPLEADO"; empleado: EmpleadoResumen };

export function CommandPalette({
  open,
  onClose,
  screens,
  empleados,
  onSelectScreen,
  onSelectEmpleado,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIdx(0);
    const id = setTimeout(() => inputRef.current?.focus(), 10);
    return () => clearTimeout(id);
  }, [open]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const matchedScreens = screens
      .filter(
        (s) =>
          !q ||
          s.label.toLowerCase().includes(q) ||
          s.grupo.toLowerCase().includes(q) ||
          s.shortcut.toLowerCase().includes(q)
      )
      .map((screen): PaletteEntry => ({ kind: "SCREEN", screen }));

    const matchedEmps = empleados
      .filter(
        (e) =>
          !q ||
          e.nombre_completo.toLowerCase().includes(q) ||
          e.numero_empleado.toLowerCase().includes(q) ||
          e.puesto.toLowerCase().includes(q) ||
          e.sucursal_nombre.toLowerCase().includes(q)
      )
      .slice(0, q ? 12 : 5)
      .map((empleado): PaletteEntry => ({ kind: "EMPLEADO", empleado }));

    return q ? [...matchedEmps, ...matchedScreens] : [...matchedScreens, ...matchedEmps];
  }, [query, screens, empleados]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIdx((i) => Math.min(Math.max(0, entries.length - 1), i + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((i) => Math.max(0, i - 1));
      } else if (e.key === "Enter" && entries[activeIdx]) {
        e.preventDefault();
        const chosen = entries[activeIdx];
        if (chosen.kind === "SCREEN") {
          onSelectScreen(chosen.screen.id);
        } else {
          onSelectEmpleado(chosen.empleado.id);
        }
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, entries, activeIdx, onClose, onSelectScreen, onSelectEmpleado]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-emerald-950/25 dark:bg-black/70 backdrop-blur-[2px] flex items-start justify-center pt-[14vh] p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-xl border border-emerald-950/15 dark:border-white/15 bg-white dark:bg-[#111114] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-emerald-950/10 dark:border-white/10">
          <Search className="w-4 h-4 text-[#52635B] dark:text-[#A1A1AA] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar empleado, número, sucursal o ir a una pantalla..."
            className="w-full bg-transparent text-sm text-[#0F1F18] dark:text-[#FAFAFA] placeholder:text-[#52635B]/60 dark:placeholder:text-zinc-500 focus:outline-none"
          />
          <kbd className="px-1.5 py-0.5 rounded bg-[#F2FAF5] dark:bg-[#18181B] border border-emerald-950/15 dark:border-white/10 font-mono text-[10px] text-[#52635B] dark:text-[#A1A1AA]">
            Esc
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto divide-y divide-emerald-950/[0.06] dark:divide-white/[0.05]">
          {entries.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#52635B] dark:text-[#A1A1AA]">
              Sin resultados para &quot;{query}&quot;
            </div>
          ) : (
            entries.map((entry, idx) => {
              const active = idx === activeIdx;
              if (entry.kind === "SCREEN") {
                return (
                  <button
                    key={`screen-${entry.screen.id}`}
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => {
                      onSelectScreen(entry.screen.id);
                      onClose();
                    }}
                    className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-3 transition-colors ${
                      active
                        ? "bg-emerald-500/12 text-[#0F1F18] dark:bg-indigo-500/15 dark:text-[#FAFAFA]"
                        : "hover:bg-emerald-50/50 dark:hover:bg-white/[0.04]"
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <ArrowRight className="w-3.5 h-3.5 text-emerald-600 dark:text-indigo-400" />
                      <span className="text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
                        {entry.screen.label}
                      </span>
                      <span className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                        {entry.screen.grupo}
                      </span>
                    </div>
                    <kbd className="px-1.5 py-0.5 rounded bg-[#F2FAF5] dark:bg-[#18181B] border border-emerald-950/15 dark:border-white/10 font-mono text-[10px] text-[#52635B] dark:text-[#A1A1AA]">
                      {entry.screen.shortcut}
                    </kbd>
                  </button>
                );
              }
              const emp = entry.empleado;
              return (
                <button
                  key={`emp-${emp.id}`}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => {
                    onSelectEmpleado(emp.id);
                    onClose();
                  }}
                  className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-3 transition-colors ${
                    active
                      ? "bg-emerald-500/12 dark:bg-indigo-500/15"
                      : "hover:bg-emerald-50/50 dark:hover:bg-white/[0.04]"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <User className="w-3.5 h-3.5 text-[#52635B] dark:text-[#A1A1AA] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA] truncate">
                        <span className="font-mono text-emerald-700 dark:text-indigo-300 mr-1.5 tabular-nums">
                          {emp.numero_empleado}
                        </span>
                        {emp.nombre_completo}
                      </div>
                      <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA] truncate">
                        {emp.sucursal_nombre} · {emp.puesto}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-mono tabular-nums text-[#0F1F18] dark:text-[#FAFAFA]">
                      {formatCentavos(emp.sueldo_base_vigente_centavos)}
                    </span>
                    <StatusBadge
                      tone={
                        emp.esquema_pago === "EFECTIVO"
                          ? "amber"
                          : emp.esquema_pago === "TARJETA"
                          ? "emerald"
                          : "indigo"
                      }
                    >
                      {emp.esquema_pago}
                    </StatusBadge>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
