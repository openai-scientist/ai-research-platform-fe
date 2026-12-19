"use client";

import type { ReactNode } from "react";

import { cn } from "cn";
import { AlertCircle } from "lucide-react";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export const v2IntFmt = new Intl.NumberFormat("en-US");

export function formatMaybeInt(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? v2IntFmt.format(value) : "—";
}

export interface KpiBandItem {
  label: string;
  value: ReactNode;
  hint?: string | null;
}

/** Flat 4-tile KPI strip (responsive via @container so it stays crisp with or without the right agent rail). */
export function SceneKpiBand({ items, className }: { items: readonly KpiBandItem[]; className?: string }) {
  return (
    <div className={cn("grid grid-cols-2 gap-2.5 @2xl:grid-cols-4", className)}>
      {items.map((item, index) => (
        <div
          key={item.label}
          data-dsw-reveal={"metric-" + index}
          data-dsw-value={String(item.value)}
          className="flex min-w-0 flex-col gap-0.5 rounded-xl border border-border/80 bg-muted/25 px-3.5 py-3"
        >
          <span className="truncate font-mono font-semibold text-foreground text-lg leading-tight tabular-nums">
            <span className="sr-only">{item.value}</span>
            <span key={String(item.value)} data-dsw-number="" aria-hidden="true">
              {item.value}
            </span>
          </span>
          <span className="truncate text-muted-foreground text-xs">{item.label}</span>
          {item.hint && <span className="truncate text-[11px] text-muted-foreground/80">{item.hint}</span>}
        </div>
      ))}
    </div>
  );
}

/** Flat card shell for V2 scenes (no nested cards inside cards). */
export function SceneSectionBox({
  title,
  subtitle,
  action,
  footer,
  ariaLabel,
  className,
  bodyClassName,
  children,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  footer?: ReactNode;
  ariaLabel?: string;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={ariaLabel}
      data-dsw-reveal={ariaLabel}
      className={cn("relative overflow-hidden rounded-xl border border-border/80 bg-card", className)}
    >
      {(title || action) && (
        <header className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3.5">
          <div className="min-w-0 flex-1">
            {title && <h3 className="font-heading font-semibold text-foreground text-sm leading-snug">{title}</h3>}
            {subtitle && <p className="mt-0.5 text-muted-foreground text-xs leading-relaxed">{subtitle}</p>}
          </div>
          {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
        </header>
      )}
      <div className={cn("px-4 pb-4", !title && !action && "pt-4", bodyClassName)}>{children}</div>
      {footer && <div className="border-border/70 border-t bg-muted/25 px-4 py-3">{footer}</div>}
    </section>
  );
}

/** Subtle amber notice bar for stale findings, unverified clean-data rechecks, or scope caveats. */
export function SceneNotice({
  children,
  action,
  className,
}: {
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cn(
        "flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] px-3.5 py-2.5 text-amber-900 text-xs dark:border-amber-400/30 dark:text-amber-200",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <AlertCircle className="size-3.5 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden />
        <span className="min-w-0 leading-relaxed">{children}</span>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/** Compact horizontal bar row for check counts, limitation counts, and signed correlations. */
export function SceneBarRow({
  label,
  value,
  max,
  signed = false,
  formattedValue,
  tone = "teal",
}: {
  label: string;
  value: number;
  max: number;
  signed?: boolean;
  formattedValue?: string;
  tone?: "teal" | "amber" | "rose" | "sky";
}) {
  const safeMax = Math.max(max, 1e-6);
  const clamped = Math.min(Math.abs(value) / safeMax, 1);
  const barTone =
    signed && value < 0
      ? "bg-rose-500/80 dark:bg-rose-400/80"
      : tone === "amber"
        ? "bg-amber-500/80 dark:bg-amber-400/80"
        : tone === "rose"
          ? "bg-rose-500/80 dark:bg-rose-400/80"
          : tone === "sky"
            ? "bg-sky-500/80 dark:bg-sky-400/80"
            : "bg-teal-600/80 dark:bg-teal-400/80";

  return (
    <div className="grid grid-cols-[minmax(0,9.5rem)_1fr_3rem] items-center gap-2.5 text-xs">
      <span className="truncate text-foreground/90" title={label}>
        {label}
      </span>
      <div className="relative h-2 overflow-hidden rounded-full bg-muted">
        {signed ? (
          <>
            <span
              data-dsw-bar={value < 0 ? "right" : "left"}
              className={cn("absolute top-0 h-full rounded-full", barTone)}
              style={{
                left: `${50 + (value < 0 ? -clamped * 50 : 0)}%`,
                width: `${clamped * 50}%`,
              }}
            />
            <span aria-hidden className="absolute top-0 bottom-0 left-1/2 w-px bg-border" />
          </>
        ) : (
          <span
            data-dsw-bar="left"
            className={cn("block h-full rounded-full", barTone)}
            style={{ width: `${clamped * 100}%` }}
          />
        )}
      </div>
      <span className="text-right font-mono font-medium text-[11px] text-foreground tabular-nums">
        {formattedValue ?? (signed && value > 0 ? `+${value.toFixed(2)}` : String(value))}
      </span>
    </div>
  );
}

/** Shared accessible modal for inspecting full column/check/critique/step evidence without cluttering the canvas. */
export function SceneDetailDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  maxWidth = "sm:max-w-2xl",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  maxWidth?: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn("flex max-h-[85vh] flex-col gap-0 overflow-hidden p-0", maxWidth)}>
        <DialogHeader className="shrink-0 gap-1 border-b px-5 py-4 pr-12">
          <DialogTitle className="font-heading text-base text-foreground">{title}</DialogTitle>
          {description && <DialogDescription className="text-xs">{description}</DialogDescription>}
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t bg-muted/35 px-5 py-3">
            {footer}
          </footer>
        )}
      </DialogContent>
    </Dialog>
  );
}
