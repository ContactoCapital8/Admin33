import type { ReactNode } from "react";

export type BtnVariant = "primary" | "secondary" | "danger" | "warning" | "ghost";
export type BtnSize = "sm" | "md";

export function btnClass(variant: BtnVariant = "secondary", size: BtnSize = "md"): string {
  const base =
    "inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-1 focus-visible:ring-offset-zinc-950 disabled:opacity-40 disabled:cursor-not-allowed";
  const sizing = size === "sm" ? "px-2.5 py-1 text-xs" : "px-3.5 py-1.5 text-xs";
  const variants: Record<BtnVariant, string> = {
    primary: "bg-emerald-600 hover:bg-emerald-500 text-zinc-950 font-semibold",
    secondary: "bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700",
    danger: "bg-red-600 hover:bg-red-500 text-white font-semibold",
    warning: "bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold",
    ghost: "bg-transparent hover:bg-zinc-800 text-zinc-300 border border-transparent",
  };
  return `${base} ${sizing} ${variants[variant]}`;
}

export function inputClass(extra = ""): string {
  return `w-full rounded-md bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500 focus-visible:ring-1 focus-visible:ring-emerald-500 disabled:opacity-50 ${extra}`.trim();
}

export function selectClass(extra = ""): string {
  return `rounded-md bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100 focus:outline-none focus:border-emerald-500 focus-visible:ring-1 focus-visible:ring-emerald-500 disabled:opacity-50 ${extra}`.trim();
}

export function badgeClass(
  tone: "emerald" | "amber" | "red" | "neutral" | "sky" = "neutral"
): string {
  const map = {
    emerald: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    amber: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    red: "bg-red-500/15 text-red-300 border-red-500/30",
    sky: "bg-sky-500/15 text-sky-300 border-sky-500/30",
    neutral: "bg-zinc-800 text-zinc-300 border-zinc-700",
  };
  return `inline-flex items-center text-[10px] font-mono px-2 py-0.5 rounded border ${map[tone]}`;
}

export function LoadingBlock({ text = "Cargando información..." }: { text?: string }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-8 flex items-center justify-center gap-3 text-xs text-zinc-400">
      <span className="h-4 w-4 rounded-full border-2 border-zinc-700 border-t-emerald-400 animate-spin" />
      <span>{text}</span>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="p-8 text-center space-y-2">
      <p className="text-sm font-medium text-zinc-300">{title}</p>
      {description && <p className="text-xs text-zinc-500 max-w-md mx-auto">{description}</p>}
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}

export function ShortcutBar({ items }: { items: { key: string; label: string }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-500 pt-1">
      {items.map((it) => (
        <span key={it.key + it.label} className="inline-flex items-center gap-1.5">
          <kbd className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 font-mono text-[10px] text-zinc-300">
            {it.key}
          </kbd>
          <span>{it.label}</span>
        </span>
      ))}
    </div>
  );
}
