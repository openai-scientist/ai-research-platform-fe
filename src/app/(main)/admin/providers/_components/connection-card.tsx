"use client";

import { cn } from "cn";

export type ChipTone = "ok" | "warn" | "error" | "muted";

const chipTone: Record<ChipTone, { chip: string; dot: string }> = {
  ok: { chip: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300", dot: "bg-emerald-500" },
  warn: { chip: "bg-amber-500/10 text-amber-800 dark:text-amber-300", dot: "bg-amber-500" },
  error: { chip: "bg-destructive/10 text-destructive", dot: "bg-destructive" },
  muted: { chip: "bg-muted text-muted-foreground", dot: "bg-muted-foreground/60" },
};

/** A small status pill with a dot, as on the cards of the Connections tab. */
export function StatusChip({
  tone,
  children,
  dot = true,
}: {
  readonly tone: ChipTone;
  readonly children: React.ReactNode;
  readonly dot?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 font-medium text-[0.6875rem]",
        chipTone[tone].chip,
      )}
    >
      {dot && <span className={cn("size-1.5 rounded-full", chipTone[tone].dot)} aria-hidden="true" />}
      {children}
    </span>
  );
}

/** A section of the Connections tab: a heading with its actions, then a grid of cards. */
export function ConnectionSection({
  title,
  description,
  actions,
  children,
}: {
  readonly title: string;
  readonly description: string;
  readonly actions?: React.ReactNode;
  readonly children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3" aria-label={title}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="font-heading font-medium text-lg">{title}</h2>
          <p className="text-muted-foreground text-sm">{description}</p>
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{children}</div>
    </section>
  );
}

/** A connection as a card: its mark, its name and its state. The whole card opens its editor. */
export function ConnectionCard({
  mark,
  title,
  status,
  meta,
  actionLabel,
  onOpen,
}: {
  readonly mark: React.ReactNode;
  readonly title: string;
  readonly status: React.ReactNode;
  readonly meta?: React.ReactNode;
  readonly actionLabel: string;
  readonly onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={actionLabel}
      className="group flex min-w-0 items-center gap-3 rounded-xl border bg-card p-3.5 text-left shadow-xs outline-none transition-colors hover:border-foreground/20 hover:bg-muted/40 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      {mark}
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate font-medium">{title}</span>
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">{status}</span>
        {meta && <span className="truncate text-muted-foreground text-xs">{meta}</span>}
      </span>
    </button>
  );
}
