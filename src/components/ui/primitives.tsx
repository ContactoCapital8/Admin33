import type { ReactNode } from "react";

export type BtnVariant = "primary" | "secondary" | "danger" | "warning" | "ghost";
export type BtnSize = "sm" | "md";

export function btnClass(variant: BtnVariant = "secondary", size: BtnSize = "md"): string {
  const base =
    "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-1 focus-visible:ring-offset-[#09090B] disabled:opacity-40 disabled:cursor-not-allowed";
  const sizing = size === "sm" ? "px-2.5 py-1.5 text-xs" : "px-3.5 py-2 text-xs";
  const variants: Record<BtnVariant, string> = {
    primary: "bg-indigo-500 hover:bg-indigo-400 text-white font-semibold",
    secondary: "bg-[#18181B] hover:bg-white/[0.08] text-[#FAFAFA] border border-white/10",
    danger: "bg-red-500/15 hover:bg-red-500/25 text-red-300 border border-red-500/30 font-semibold",
    warning:
      "bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-500/30 font-semibold",
    ghost: "bg-transparent hover:bg-white/[0.06] text-[#A1A1AA] hover:text-[#FAFAFA] border border-transparent",
  };
  return `${base} ${sizing} ${variants[variant]}`;
}

export function inputClass(extra = ""): string {
  return `w-full rounded-lg bg-[#09090B] border border-white/10 px-3 py-1.5 text-sm text-[#FAFAFA] placeholder:text-zinc-500 transition-colors focus:outline-none focus:border-indigo-500 focus-visible:ring-1 focus-visible:ring-indigo-500 disabled:opacity-50 ${extra}`.trim();
}

export function selectClass(extra = ""): string {
  return `rounded-lg bg-[#09090B] border border-white/10 px-3 py-1.5 text-sm text-[#FAFAFA] transition-colors focus:outline-none focus:border-indigo-500 focus-visible:ring-1 focus-visible:ring-indigo-500 disabled:opacity-50 ${extra}`.trim();
}

export type BadgeTone = "emerald" | "amber" | "red" | "neutral" | "sky" | "indigo";

export function badgeClass(tone: BadgeTone = "neutral"): string {
  const map: Record<BadgeTone, string> = {
    emerald: "bg-emerald-500/10 text-emerald-300 border-emerald-500/25",
    amber: "bg-amber-500/10 text-amber-300 border-amber-500/25",
    red: "bg-red-500/10 text-red-300 border-red-500/25",
    sky: "bg-sky-500/10 text-sky-300 border-sky-500/25",
    indigo: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
    neutral: "bg-white/[0.04] text-[#A1A1AA] border-white/10",
  };
  return `inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full border tabular-nums ${map[tone]}`;
}

export function StatusBadge({
  tone = "neutral",
  children,
}: {
  tone?: BadgeTone;
  children: ReactNode;
}) {
  const dotMap: Record<BadgeTone, string> = {
    emerald: "bg-emerald-400",
    amber: "bg-amber-400",
    red: "bg-red-400",
    sky: "bg-sky-400",
    indigo: "bg-indigo-400",
    neutral: "bg-zinc-400",
  };
  return (
    <span className={badgeClass(tone)}>
      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${dotMap[tone]}`} />
      <span>{children}</span>
    </span>
  );
}

export function cardClass(extra = ""): string {
  return `rounded-xl border border-white/10 bg-[#111114] ${extra}`.trim();
}

export function LoadingBlock({ text = "Cargando información..." }: { text?: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-[#111114] p-8 flex items-center justify-center gap-3 text-xs text-[#A1A1AA]">
      <span className="h-4 w-4 rounded-full border-2 border-white/10 border-t-indigo-500 animate-spin" />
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
      <p className="text-sm font-medium text-[#FAFAFA]">{title}</p>
      {description && <p className="text-xs text-[#A1A1AA] max-w-md mx-auto">{description}</p>}
      {action && <div className="pt-2 flex justify-center gap-2">{action}</div>}
    </div>
  );
}

export function ShortcutBar({ items }: { items: { key: string; label: string }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#A1A1AA] pt-1">
      {items.map((it) => (
        <span key={it.key + it.label} className="inline-flex items-center gap-1.5">
          <kbd className="px-1.5 py-0.5 rounded bg-[#18181B] border border-white/10 font-mono text-[10px] text-[#FAFAFA]">
            {it.key}
          </kbd>
          <span>{it.label}</span>
        </span>
      ))}
    </div>
  );
}
