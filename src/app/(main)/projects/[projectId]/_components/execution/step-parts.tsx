import type { ReactNode } from "react";

import { cn } from "cn";

/* The blocks the five steps are made of: the cards of the Design studio. */

export function Panel({
  title,
  note,
  aside,
  children,
  className,
}: {
  title?: ReactNode;
  note?: ReactNode;
  aside?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn("flex min-w-0 flex-col gap-4 rounded-2xl bg-card p-4 ring-1 ring-foreground/10 sm:p-5", className)}
    >
      {title && (
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-semibold text-sm">{title}</h3>
            {note && <p className="text-muted-foreground text-xs leading-relaxed">{note}</p>}
          </div>
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

/** Label and value pairs, as the data line of a design. */
export function Facts({ facts }: { facts: [label: string, value: ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {facts.map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-col rounded-xl bg-muted/50 px-3 py-2">
          <dd className="font-semibold text-sm tabular-nums">{value}</dd>
          <dt className="text-[11px] text-muted-foreground">{label}</dt>
        </div>
      ))}
    </dl>
  );
}

const TONE = {
  info: "bg-blue-500/8",
  quiet: "bg-muted/60",
  warn: "bg-amber-500/10 text-amber-900 dark:text-amber-200",
  bad: "bg-rose-500/10 text-rose-800 dark:text-rose-200",
  good: "bg-emerald-500/10 text-emerald-900 dark:text-emerald-200",
};

export function Note({ tone = "quiet", children }: { tone?: keyof typeof TONE; children: ReactNode }) {
  return <div className={cn("rounded-xl px-4 py-3 text-sm leading-relaxed", TONE[tone])}>{children}</div>;
}

const CHIP = {
  muted: "bg-muted text-foreground/80",
  sky: "bg-sky-500/15 text-sky-800 dark:text-sky-300",
  amber: "bg-amber-500/15 text-amber-900 dark:text-amber-200",
  emerald: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
  rose: "bg-rose-500/12 text-rose-800 dark:text-rose-300",
};

export function Chip({ tone = "muted", children }: { tone?: keyof typeof CHIP; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 font-medium text-xs",
        CHIP[tone],
      )}
    >
      {children}
    </span>
  );
}

export const when = (at: string | null | undefined) =>
  at
    ? new Date(at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
    : null;
