"use client";

import { type ReactNode, useEffect } from "react";

import { cn } from "cn";
import { Flag } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

import { dedupeDecisionContext, resolveDecisionKeyAction, type SheetHoverPreview } from "./sheet-model";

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
 * AffectUI-style Decision Card docked directly above the composer in the right chat rail.
 * Hovering or focusing any option previews its effect live on the left Data Sheet;
 * keys 1–3 pick when focus is not inside a text field, and Escape clears hover preview.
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
  const distinctContext = dedupeDecisionContext(decision.question, decision.context);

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

  const shortcutHint =
    options.length > 1
      ? `Keys 1–${Math.min(options.length, 9)} · hover to preview`
      : options.length === 1
        ? "Key 1 · hover to preview"
        : null;

  return (
    <section
      aria-label="Your decision"
      className="ds-land flex max-h-[55vh] flex-col gap-2.5 overflow-y-auto overscroll-contain rounded-xl bg-card p-3 shadow-sm ring-1 ring-amber-500/60 dark:ring-amber-400/55"
    >
      {/* Kicker row: ⚑ <agent> asks you · <phase> + n of N */}
      <div className="flex items-center justify-between gap-2 text-[11.5px] text-amber-800 dark:text-amber-300">
        <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold">
          <Flag className="size-3 shrink-0" aria-hidden="true" />
          <span className="truncate">{decision.kicker}</span>
        </span>
        {decision.counter && (
          <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground tabular-nums">
            {decision.counter}
          </span>
        )}
      </div>

      {/* Question + non-duplicate context */}
      <div className="min-w-0">
        <p className="font-semibold text-[13.5px] text-foreground leading-snug tracking-[-0.01em]">
          {decision.question}
        </p>
        {distinctContext && <p className="mt-1 text-muted-foreground text-xs leading-relaxed">{distinctContext}</p>}
      </div>

      {/* Optional impact metrics */}
      {decision.metrics && decision.metrics.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {decision.metrics.map((metric) => (
            <Badge
              variant="secondary"
              key={metric.label}
              className="inline-flex items-center gap-1.5 rounded-md bg-muted/70 px-2 py-0.5 text-[11px] ring-1 ring-border/70"
            >
              <span className="text-muted-foreground">{metric.label}</span>
              <span className="font-mono font-semibold text-foreground tabular-nums">{metric.value}</span>
            </Badge>
          ))}
        </div>
      )}

      {decision.extraControls}

      {/* Vertical numbered options list (1–3+) */}
      {options.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {options.map((opt, idx) => {
            const isDisabled = opt.disabled ? true : !canWrite || submitting;
            return (
              <Button
                variant="ghost"
                size="sm"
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
                  "h-auto justify-start whitespace-normal flex w-full min-w-0 items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                  opt.disabled
                    ? "cursor-not-allowed border border-dashed border-border bg-muted/40 opacity-55"
                    : !canWrite || submitting
                      ? "cursor-not-allowed border border-border bg-background/80 opacity-70"
                      : opt.tone === "destructive"
                        ? "cursor-pointer border border-destructive/35 bg-background hover:bg-destructive/10"
                        : "cursor-pointer border border-border bg-background hover:border-amber-500/50 hover:bg-amber-500/[0.06]",
                )}
              >
                <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded bg-muted font-mono text-[11px] text-muted-foreground">
                  {submitting && idx === 0 ? <Spinner className="size-3" /> : idx + 1}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex flex-wrap items-center gap-1.5 font-medium text-[13px] text-foreground leading-tight">
                    <span>{opt.label}</span>
                    {opt.recommended && (
                      <Badge
                        variant="secondary"
                        className="inline-flex h-4 shrink-0 items-center rounded-full bg-emerald-500/15 px-1.5 font-semibold text-[10px] text-emerald-700 dark:text-emerald-300"
                      >
                        recommended
                      </Badge>
                    )}
                  </span>
                  {opt.consequence && (
                    <span className="text-[11.5px] text-muted-foreground leading-snug">{opt.consequence}</span>
                  )}
                </span>
              </Button>
            );
          })}
        </div>
      )}

      {/* Footer: read-only notice OR utility actions + subtle keyboard hint */}
      {!canWrite ? (
        <p className="text-[11.5px] text-muted-foreground">
          Read-only access: a project writer needs to make this decision.
        </p>
      ) : (
        (decision.footerActions || shortcutHint) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2">
            <div className="flex flex-wrap items-center gap-1.5">{decision.footerActions}</div>
            {shortcutHint && (
              <span className="ml-auto whitespace-nowrap text-[10.5px] text-muted-foreground">
                {decision.hint ?? shortcutHint}
              </span>
            )}
          </div>
        )
      )}
    </section>
  );
}
