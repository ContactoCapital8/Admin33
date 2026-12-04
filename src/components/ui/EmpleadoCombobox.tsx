import { useEffect, useMemo, useRef, useState } from "react";
import type { EmpleadoResumen } from "../../types/nucleo";
import { inputClass } from "./primitives";

interface Props {
  empleados: EmpleadoResumen[];
  value: number;
  onChange: (empleadoId: number) => void;
  placeholder?: string;
  disabled?: boolean;
  inputRefExternal?: React.RefObject<HTMLInputElement | null>;
}

export function EmpleadoCombobox({
  empleados,
  value,
  onChange,
  placeholder = "Buscar empleado por número o nombre...",
  disabled = false,
  inputRefExternal,
}: Props) {
  const selected = empleados.find((e) => e.id === value) ?? null;
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const internalRef = useRef<HTMLInputElement>(null);
  const inputRef = inputRefExternal ?? internalRef;

  const filtrados = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return empleados.slice(0, 40);
    return empleados
      .filter(
        (e) =>
          e.numero_empleado.toLowerCase().includes(q) ||
          e.nombre_completo.toLowerCase().includes(q) ||
          e.puesto.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [empleados, query]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, open]);

  const selectItem = (emp: EmpleadoResumen) => {
    onChange(emp.id);
    setOpen(false);
    setQuery("");
  };

  const displayValue = open
    ? query
    : selected
    ? `${selected.numero_empleado} — ${selected.nombre_completo}`
    : "";

  return (
    <div ref={containerRef} className="relative">
      <input
        ref={inputRef}
        type="text"
        disabled={disabled}
        value={displayValue}
        placeholder={placeholder}
        onFocus={() => {
          setOpen(true);
          setQuery("");
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          if (!open) setOpen(true);
        }}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "Enter")) {
            setOpen(true);
            return;
          }
          if (!open) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActiveIdx((i) => Math.min(filtrados.length - 1, i + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActiveIdx((i) => Math.max(0, i - 1));
          } else if (e.key === "Enter") {
            if (filtrados[activeIdx]) {
              e.preventDefault();
              selectItem(filtrados[activeIdx]);
            }
          } else if (e.key === "Escape") {
            e.preventDefault();
            setOpen(false);
            setQuery("");
          }
        }}
        className={inputClass()}
        aria-expanded={open}
        aria-autocomplete="list"
      />

      {open && !disabled && (
        <div className="absolute z-40 mt-1 w-full rounded-md border border-zinc-700 bg-zinc-900 shadow-2xl max-h-56 overflow-y-auto divide-y divide-zinc-800/70">
          {filtrados.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-zinc-500">
              Sin coincidencias para &quot;{query}&quot;
            </div>
          ) : (
            filtrados.map((emp, idx) => (
              <button
                key={emp.id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  selectItem(emp);
                }}
                className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 ${
                  idx === activeIdx
                    ? "bg-emerald-500/20 text-emerald-100"
                    : emp.id === value
                    ? "bg-zinc-800/80 text-zinc-100"
                    : "hover:bg-zinc-800 text-zinc-200"
                }`}
              >
                <span className="truncate">
                  <span className="font-mono text-emerald-300 mr-1.5">{emp.numero_empleado}</span>
                  {emp.nombre_completo}
                </span>
                <span className="text-[11px] text-zinc-400 shrink-0">{emp.sucursal_nombre}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
