"use client";

import { type ReactNode, useEffect } from "react";

import { cn } from "cn";
import { Flag } from "lucide-react";

import { Spinner } from "@/components/ui/spinner";

import { resolveDecisionKeyAction, type SheetHoverPreview } from "./sheet-model";

export interface DockedDecisionOption {
  id: string;
  label: string;
  consequence?: string;
  recommended?: boolean;
  disabled?: boolean;
  tone?: "default" | "destructive";
  hoverPreview?: SheetHoverPreview | null;
  onPick: () => void;
}

export interface DockedDecisionMetric {
  label: string;
  value: string;
}

export interface DockedDecisionSpec {
  id: string;
  kicker: string;
  counter?: string;
  question: string;
  context?: string | null;
  metrics?: DockedDecisionMetric[];
  options: DockedDecisionOption[];
  hint?: string;
  submitting?: boolean;
  /** Optional extra slot above options (e.g. Guided prediction input, Explore note, Reject reason). */
  extraControls?: ReactNode;
  /** Optional quiet utility actions under options (e.g. "I don't know", "Later", "Preview impact"). */
  footerActions?: ReactNode;
}

/**
 * Frosted decision card docked at the bottom of the Data Sheet (Studio4 layout).
 * Supports hovering any option to preview its effect live on the sheet and pressing keys 1–3 to pick.
 */
export function SheetDecisionPanel({
  decision,
  canWrite,
  onHoverPreview,
}: {
  decision: DockedDecisionSpec;
  canWrite: boolean;
  onHoverPreview: (preview: SheetHoverPreview | null) => void;
}) {
  const { options, submitting = false } = decision;

  useEffect(() => {
    if (!canWrite || submitting || options.length === 0) return;

    const disabledSet = new Set<number>();
    options.forEach((opt, idx) => {
      if (opt.disabled) disabledSet.add(idx);
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const action = resolveDecisionKeyAction(
        {
          key: event.key,
          metaKey: event.metaKey,
          ctrlKey: event.ctrlKey,
          altKey: event.altKey,
          targetTagName: target?.tagName ?? null,
          isContentEditable: Boolean(target?.isContentEditable),
        },
        options.length,
        disabledSet,
      );
      if (!action) return;
      if (action.type === "clear_hover") {
        onHoverPreview(null);
      } else if (action.type === "pick") {
        event.preventDefault();
        onHoverPreview(null);
        options[action.index]?.onPick();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [canWrite, onHoverPreview, options, submitting]);

  const gridColsClass =
    options.length === 1
      ? "grid-cols-1"
      : options.length === 2
        ? "grid-cols-1 sm:grid-cols-2"
        : "grid-cols-1 sm:grid-cols-3";

  const defaultHint =
    options.length > 1 ? `hover to preview on the sheet · 1–${Math.min(options.length, 9)}` : "hover to preview";

  return (
    <div
      role="dialog"
      aria-label="Your decision"
      className="ds-land absolute inset-x-3 bottom-3 z-30 flex flex-col gap-2.5 rounded-2xl bg-card/95 p-3.5 shadow-xl ring-1 ring-amber-500/60 backdrop-blur-md sm:p-4 dark:bg-card/95 dark:ring-amber-400/55"
    >
      <div className="flex items-center justify-between gap-3 text-[11.5px] text-amber-800 dark:text-amber-300">
        <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold">
          <Flag className="size-3 shrink-0" aria-hidden="true" />
          <span className="truncate">{decision.kicker}</span>
        </span>
        {decision.counter && <span className="shrink-0 text-muted-foreground">{decision.counter}</span>}
      </div>

      <div className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-4">
        <div className="min-w-0">
          <p className="font-semibold text-[15px] text-foreground leading-snug tracking-[-0.01em]">
            {decision.question}
          </p>
          {decision.context && (
            <p className="mt-0.5 text-muted-foreground text-xs leading-relaxed">{decision.context}</p>
          )}
        </div>
        {canWrite && options.length > 0 && (
          <span className="hidden whitespace-nowrap text-[11px] text-muted-foreground sm:inline">
            {decision.hint ?? defaultHint}
          </span>
        )}
      </div>

      {decision.metrics && decision.metrics.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {decision.metrics.map((metric) => (
            <span
              key={metric.label}
              className="inline-flex items-center gap-1.5 rounded-md bg-muted/70 px-2 py-1 text-[11px] ring-1 ring-border/70"
            >
              <span className="text-muted-foreground">{metric.label}</span>
              <span className="font-mono font-semibold text-foreground tabular-nums">{metric.value}</span>
            </span>
          ))}
        </div>
      )}

      {decision.extraControls}

      {options.length > 0 && (
        <div className={cn("grid gap-2", gridColsClass)}>
          {options.map((opt, idx) => {
            const isDisabled = opt.disabled ? true : !canWrite || submitting;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={isDisabled}
                onClick={() => {
                  if (isDisabled) return;
                  onHoverPreview(null);
                  opt.onPick();
                }}
                onMouseEnter={() => {
                  if (!opt.disabled && opt.hoverPreview !== undefined) {
                    onHoverPreview(opt.hoverPreview);
                  }
                }}
                onMouseLeave={() => onHoverPreview(null)}
                onFocus={() => {
                  if (!opt.disabled && opt.hoverPreview !== undefined) {
                    onHoverPreview(opt.hoverPreview);
                  }
                }}
                onBlur={() => onHoverPreview(null)}
                className={cn(
                  "flex min-w-0 items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                  opt.disabled
                    ? "cursor-not-allowed border border-dashed border-border bg-muted/40 opacity-55"
                    : !canWrite || submitting
                      ? "cursor-not-allowed border border-border bg-background/80 opacity-70"
                      : opt.tone === "destructive"
                        ? "cursor-pointer border border-destructive/35 bg-background hover:bg-destructive/10"
                        : "cursor-pointer border border-border bg-background hover:border-amber-500/50 hover:bg-amber-500/[0.06]",
                )}
              >
                <span className="grid size-5 shrink-0 place-items-center rounded-md bg-muted font-mono text-[11px] text-muted-foreground">
                  {submitting && idx === 0 ? <Spinner className="size-3" /> : idx + 1}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex flex-wrap items-center gap-1.5 font-medium text-[13px] text-foreground leading-tight">
                    <span className="truncate">{opt.label}</span>
                    {opt.recommended && (
                      <span className="inline-flex h-4 shrink-0 items-center rounded-full bg-emerald-500/15 px-1.5 font-semibold text-[10px] text-emerald-700 dark:text-emerald-300">
                        recommended
                      </span>
                    )}
                  </span>
                  {opt.consequence && (
                    <span className="line-clamp-2 text-[11.5px] text-muted-foreground leading-snug">
                      {opt.consequence}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {!canWrite ? (
        <p className="text-[11.5px] text-muted-foreground">
          Read-only access: a project writer needs to make this decision.
        </p>
      ) : (
        decision.footerActions && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2">
            {decision.footerActions}
          </div>
        )
      )}
    </div>
  );
}
