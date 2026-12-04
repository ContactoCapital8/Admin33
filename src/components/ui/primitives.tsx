import type { ReactNode } from "react";

export type BtnVariant = "primary" | "secondary" | "danger" | "warning" | "ghost";
export type BtnSize = "sm" | "md";

export function btnClass(variant: BtnVariant = "secondary", size: BtnSize = "md"): string {
  const base =
    "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:focus-visible:ring-indigo-400 focus-visible:ring-offset-1 focus-visible:ring-offset-white dark:focus-visible:ring-offset-[#09090B] disabled:opacity-40 disabled:cursor-not-allowed";
  const sizing = size === "sm" ? "px-2.5 py-1.5 text-xs" : "px-3.5 py-2 text-xs";
  const variants: Record<BtnVariant, string> = {
    primary:
      "bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-semibold shadow-sm shadow-emerald-950/10 dark:bg-none dark:bg-indigo-500 dark:hover:bg-indigo-400 dark:shadow-none",
    secondary:
      "bg-white hover:bg-emerald-50/80 text-[#0F1F18] border border-emerald-950/10 shadow-xs dark:bg-[#18181B] dark:hover:bg-white/[0.08] dark:text-[#FAFAFA] dark:border-white/10 dark:shadow-none",
    danger:
      "bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 font-semibold dark:bg-red-500/15 dark:hover:bg-red-500/25 dark:text-red-300 dark:border-red-500/30",
    warning:
      "bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-semibold dark:bg-amber-500/15 dark:hover:bg-amber-500/25 dark:text-amber-200 dark:border-amber-500/30",
    ghost:
      "bg-transparent hover:bg-emerald-950/[0.05] text-[#52635B] hover:text-[#0F1F18] border border-transparent dark:hover:bg-white/[0.06] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]",
  };
  return `${base} ${sizing} ${variants[variant]}`;
}

export function inputClass(extra = ""): string {
  return `w-full rounded-lg bg-white border border-emerald-950/15 px-3 py-1.5 text-sm text-[#0F1F18] placeholder:text-[#52635B]/60 transition-colors focus:outline-none focus:border-emerald-600 focus-visible:ring-1 focus-visible:ring-emerald-600 disabled:opacity-50 dark:bg-[#09090B] dark:border-white/10 dark:text-[#FAFAFA] dark:placeholder:text-zinc-500 dark:focus:border-indigo-500 dark:focus-visible:ring-indigo-500 ${extra}`.trim();
}

export function selectClass(extra = ""): string {
  return `rounded-lg bg-white border border-emerald-950/15 px-3 py-1.5 text-sm text-[#0F1F18] transition-colors focus:outline-none focus:border-emerald-600 focus-visible:ring-1 focus-visible:ring-emerald-600 disabled:opacity-50 dark:bg-[#09090B] dark:border-white/10 dark:text-[#FAFAFA] dark:focus:border-indigo-500 dark:focus-visible:ring-indigo-500 ${extra}`.trim();
}

export type BadgeTone = "emerald" | "amber" | "red" | "neutral" | "sky" | "indigo";

export function badgeClass(tone: BadgeTone = "neutral"): string {
  const map: Record<BadgeTone, string> = {
    emerald:
      "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/25",
    amber:
      "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/25",
    red: "bg-red-50 text-red-700 border-red-200 dark:bg-red-500/10 dark:text-red-300 dark:border-red-500/25",
    sky: "bg-teal-50 text-teal-800 border-teal-200 dark:bg-sky-500/10 dark:text-sky-300 dark:border-sky-500/25",
    indigo:
      "bg-teal-50 text-teal-800 border-teal-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30",
    neutral:
      "bg-emerald-950/[0.04] text-[#52635B] border-emerald-950/10 dark:bg-white/[0.04] dark:text-[#A1A1AA] dark:border-white/10",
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
    emerald: "bg-emerald-500 dark:bg-emerald-400",
    amber: "bg-amber-500 dark:bg-amber-400",
    red: "bg-red-500 dark:bg-red-400",
    sky: "bg-teal-500 dark:bg-sky-400",
    indigo: "bg-teal-500 dark:bg-indigo-400",
    neutral: "bg-[#52635B] dark:bg-zinc-400",
  };
  return (
    <span className={badgeClass(tone)}>
      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${dotMap[tone]}`} />
      <span>{children}</span>
    </span>
  );
}

export function cardClass(extra = ""): string {
  return `rounded-xl border border-emerald-950/[0.08] bg-gradient-to-b from-white to-[#FAFEFC] shadow-sm shadow-emerald-950/5 dark:border-white/10 dark:bg-none dark:bg-[#111114] dark:shadow-none ${extra}`.trim();
}

export function LoadingBlock({ text = "Cargando información..." }: { text?: string }) {
  return (
    <div
      className={cardClass(
        "p-8 flex items-center justify-center gap-3 text-xs text-[#52635B] dark:text-[#A1A1AA]"
      )}
    >
      <span className="h-4 w-4 rounded-full border-2 border-emerald-950/10 border-t-emerald-600 dark:border-white/10 dark:border-t-indigo-500 animate-spin" />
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
      <p className="text-sm font-medium text-[#0F1F18] dark:text-[#FAFAFA]">{title}</p>
      {description && (
        <p className="text-xs text-[#52635B] dark:text-[#A1A1AA] max-w-md mx-auto">
          {description}
        </p>
      )}
      {action && <div className="pt-2 flex justify-center gap-2">{action}</div>}
    </div>
  );
}

export function ShortcutBar({ items }: { items: { key: string; label: string }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#52635B] dark:text-[#A1A1AA] pt-1">
      {items.map((it) => (
        <span key={it.key + it.label} className="inline-flex items-center gap-1.5">
          <kbd className="px-1.5 py-0.5 rounded bg-white border border-emerald-950/15 font-mono text-[10px] text-[#0F1F18] shadow-xs dark:bg-[#18181B] dark:border-white/10 dark:text-[#FAFAFA] dark:shadow-none">
            {it.key}
          </kbd>
          <span>{it.label}</span>
        </span>
      ))}
    </div>
  );
}
