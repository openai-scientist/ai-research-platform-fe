import type { ReactNode } from "react";

import { cn } from "cn";
import { AlertCircle, CheckCircle2, Info, Lock, ShieldCheck, TriangleAlert } from "lucide-react";

import { Badge } from "@/components/ui/badge";

import type { KeptAside } from "./execution-model";

/* Shared primitives for the five Execution steps — aligned with HSW V2 flat cards and typography. */

export function Panel({
  title,
  note,
  aside,
  footer,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode;
  note?: ReactNode;
  aside?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section
      className={cn(
        "relative flex min-w-0 flex-col overflow-hidden rounded-xl border border-border/80 bg-card",
        className,
      )}
    >
      {(title || aside) && (
        <header className="flex flex-wrap items-start justify-between gap-2.5 px-4 py-3.5">
          <div className="min-w-0 flex-1 basis-52">
            {title && <h3 className="font-heading font-semibold text-foreground text-sm leading-snug">{title}</h3>}
            {note && <p className="mt-0.5 text-muted-foreground text-xs leading-relaxed">{note}</p>}
          </div>
          {aside && <div className="flex shrink-0 flex-wrap items-center gap-2">{aside}</div>}
        </header>
      )}
      <div className={cn("flex min-w-0 flex-col gap-3.5 px-4 pb-4", !title && !aside && "pt-4", bodyClassName)}>
        {children}
      </div>
      {footer && <div className="border-border/70 border-t bg-muted/25 px-4 py-3">{footer}</div>}
    </section>
  );
}

/** Label and value pairs in the HSW Facts Band style (mono micro-label over tabular value). */
export function Facts({ facts }: { facts: [label: string, value: ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {facts.map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-col gap-1 rounded-xl border border-border/80 bg-card px-3.5 py-3">
          <dt className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">{label}</dt>
          <dd className="truncate font-heading font-semibold text-base text-foreground tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const TONE = {
  info: {
    box: "border-sky-500/30 bg-sky-500/[0.07] text-sky-950 dark:border-sky-400/30 dark:text-sky-200",
    icon: "text-sky-700 dark:text-sky-300",
    Icon: Info,
  },
  quiet: {
    box: "border-border/80 bg-muted/35 text-foreground/85",
    icon: "text-muted-foreground",
    Icon: Info,
  },
  warn: {
    box: "border-amber-500/35 bg-amber-500/[0.07] text-amber-950 dark:border-amber-400/35 dark:text-amber-200",
    icon: "text-amber-700 dark:text-amber-300",
    Icon: AlertCircle,
  },
  bad: {
    box: "border-rose-500/35 bg-rose-500/[0.07] text-rose-950 dark:border-rose-400/35 dark:text-rose-200",
    icon: "text-rose-700 dark:text-rose-300",
    Icon: TriangleAlert,
  },
  good: {
    box: "border-teal-600/30 bg-teal-500/[0.07] text-teal-950 dark:border-teal-400/30 dark:text-teal-200",
    icon: "text-teal-700 dark:text-teal-300",
    Icon: CheckCircle2,
  },
} as const;

/** A small heading over a part of a card. */
export const Eyebrow = ({ children }: { children: ReactNode }) => (
  <h4 className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">{children}</h4>
);

export function Note({
  tone = "quiet",
  hideIcon = false,
  className,
  children,
}: {
  tone?: keyof typeof TONE;
  hideIcon?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const { box, icon, Icon } = TONE[tone];
  return (
    <div
      className={cn("flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed", box, className)}
    >
      {!hideIcon && <Icon className={cn("mt-0.5 size-3.5 shrink-0", icon)} aria-hidden />}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

const CHIP = {
  muted: "border-border bg-muted/50 text-foreground/80",
  sky: "border-sky-600/30 bg-sky-500/10 text-sky-800 dark:border-sky-400/35 dark:text-sky-300",
  amber: "border-amber-600/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
  emerald: "border-teal-600/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300",
  rose: "border-rose-600/30 bg-rose-500/10 text-rose-800 dark:border-rose-400/35 dark:text-rose-300",
} as const;

export type ChipTone = keyof typeof CHIP;

/** A tone as the colour of a text. */
export const INK: Record<ChipTone, string> = {
  emerald: "text-teal-800 dark:text-teal-300",
  sky: "text-sky-800 dark:text-sky-300",
  amber: "text-amber-800 dark:text-amber-300",
  rose: "text-rose-800 dark:text-rose-300",
  muted: "text-foreground",
};

export function Chip({
  tone = "muted",
  className,
  children,
}: {
  tone?: ChipTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-5.5 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 font-medium text-[11px]",
        CHIP[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

function scopeLabelOf(kept: KeptAside | undefined): { label: string; confirmatory: boolean } {
  if (kept?.planned && !kept.openedBefore) return { label: "Confirmatory holdout", confirmatory: true };
  if (kept?.planned && kept.openedBefore) return { label: "Holdout opened before", confirmatory: false };
  return { label: "Lead only", confirmatory: false };
}

/** Persistent slim context strip displayed across all 5 Execution steps (matches HswHeaderStrip). */
export function ExecutionContextStrip({
  hypothesesCount,
  rows,
  outcome,
  kept,
  finished,
}: {
  hypothesesCount: number;
  rows: number | undefined;
  outcome: string | null | undefined;
  kept: KeptAside | undefined;
  finished: boolean;
}) {
  const sealedRows = kept?.rows ?? 0;
  const devRows = typeof rows === "number" ? Math.max(0, rows - sealedRows) : null;
  const scope = scopeLabelOf(kept);

  const rowSummary = [
    devRows !== null ? `${devRows.toLocaleString("en-US")} dev` : null,
    sealedRows > 0 ? `${sealedRows.toLocaleString("en-US")} kept aside` : null,
    outcome ? `outcome ${outcome}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-border/70 border-b pb-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <Badge
          variant="outline"
          className="h-6 gap-1.5 border-teal-600/30 bg-teal-500/[0.08] px-2.5 text-[11px] text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
        >
          <Lock className="size-3 shrink-0" aria-hidden />
          <span>
            Locked plan · {hypothesesCount} {hypothesesCount === 1 ? "hypothesis" : "hypotheses"}
          </span>
        </Badge>

        <Badge
          variant="outline"
          className={cn(
            "h-6 gap-1 px-2.5 text-[11px]",
            scope.confirmatory
              ? "border-sky-600/25 bg-sky-500/[0.07] text-sky-800 dark:border-sky-400/30 dark:text-sky-300"
              : "border-amber-500/30 bg-amber-500/[0.07] text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
          )}
        >
          <ShieldCheck className="size-3 shrink-0" aria-hidden />
          <span>{scope.label}</span>
        </Badge>

        {finished && (
          <Badge variant="outline" className="h-6 px-2.5 text-[11px] text-muted-foreground">
            Read-only · Run finished
          </Badge>
        )}
      </div>

      {rowSummary && <span className="font-mono text-[11px] text-muted-foreground tabular-nums">{rowSummary}</span>}
    </div>
  );
}

/** Crisp SVG radial progress ring summary banner (matches HswRingCard). */
export function ExecutionRingCard({
  passed,
  total,
  centerLabel,
  title,
  subtitle,
  tone = "teal",
  action,
  className,
}: {
  passed: number;
  total: number;
  centerLabel?: string;
  title: ReactNode;
  subtitle?: ReactNode;
  tone?: "teal" | "sky" | "amber" | "rose";
  action?: ReactNode;
  className?: string;
}) {
  const radius = 24;
  const circumference = 2 * Math.PI * radius;
  const ratio = total > 0 ? Math.min(1, Math.max(0, passed / total)) : 0;
  const dash = circumference * ratio;
  const strokeClass = {
    teal: "stroke-teal-600 dark:stroke-teal-400",
    sky: "stroke-sky-600 dark:stroke-sky-400",
    amber: "stroke-amber-500 dark:stroke-amber-400",
    rose: "stroke-rose-600 dark:stroke-rose-400",
  }[tone];

  return (
    <div
      className={cn(
        "relative flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-xl border border-border/80 bg-card px-4 py-3.5",
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-3.5">
        <div className="relative grid size-14 shrink-0 place-items-center">
          <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden="true">
            <circle cx="28" cy="28" r={radius} fill="none" strokeWidth="5" className="stroke-muted" />
            {total > 0 && (
              <circle
                cx="28"
                cy="28"
                r={radius}
                fill="none"
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={`${dash} ${circumference}`}
                transform="rotate(-90 28 28)"
                className={cn("transition-[stroke-dasharray] duration-500", strokeClass)}
              />
            )}
          </svg>
          <span className="absolute font-mono font-semibold text-foreground text-xs tabular-nums">
            {centerLabel ?? (total > 0 ? `${passed}/${total}` : "—")}
          </span>
        </div>

        <div className="min-w-0">
          <h3 className="font-heading font-semibold text-foreground text-sm leading-snug">{title}</h3>
          {subtitle && <p className="mt-0.5 text-muted-foreground text-xs leading-relaxed">{subtitle}</p>}
        </div>
      </div>

      {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
    </div>
  );
}

/** Semantic verdict badge metadata for a backend decision conclusion. */
export function verdictMeta(conclusion: string | undefined): {
  label: string;
  tone: ChipTone;
  plotTone: "good" | "bad" | "warn" | "neutral";
} {
  switch (conclusion) {
    case "better_meaningful":
      return { label: "Better · Meaningful", tone: "emerald", plotTone: "good" };
    case "better_size_unclear":
      return { label: "Better · Size unclear", tone: "sky", plotTone: "good" };
    case "worse":
      return { label: "Worse", tone: "rose", plotTone: "bad" };
    case "equivalent":
      return { label: "Equivalent", tone: "muted", plotTone: "neutral" };
    case "inconclusive":
      return { label: "Inconclusive", tone: "amber", plotTone: "warn" };
    default:
      return { label: "No conclusion", tone: "muted", plotTone: "neutral" };
  }
}

export const when = (at: string | null | undefined) =>
  at
    ? new Date(at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
    : null;
