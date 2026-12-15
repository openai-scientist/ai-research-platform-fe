"use client";

import { type ReactNode, useEffect, useState } from "react";

import { cn } from "cn";
import { Check, ChevronDown, Flag, Info } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Spinner } from "@/components/ui/spinner";

import { dswTone } from "../studio-tone";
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
  docked = false,
}: {
  decision: DockedDecisionSpec;
  canWrite: boolean;
  onHoverPreview: (preview: SheetHoverPreview | null) => void;
  /** When true, blends seamlessly into the top of the unified expanding composer dock. */
  docked?: boolean;
}) {
  const { options, submitting = false } = decision;
  const distinctContext = dedupeDecisionContext(decision.question, decision.context);
  const [minimized, setMinimized] = useState(false);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    void decision.id;
    setMinimized(false);
    setPickedId(null);
  }, [decision.id]);

  useEffect(() => {
    if (!canWrite || submitting || options.length === 0 || minimized) return;

    const disabledSet = new Set<number>();
    options.forEach((opt, idx) => {
      if (opt.disabled) disabledSet.add(idx);
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.defaultPrevented || target?.closest('[role="dialog"]')) return;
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
        const picked = options[action.index];
        if (picked) {
          setPickedId(picked.id);
          picked.onPick();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [canWrite, minimized, onHoverPreview, options, submitting]);

  const shortcutHint =
    options.length > 1 ? `Keys 1–${Math.min(options.length, 9)}` : options.length === 1 ? "Key 1" : null;

  return (
    <section
      aria-label="Your decision"
      className={cn(
        "flex flex-col",
        docked
          ? "min-w-0 bg-amber-500/[0.06] dark:bg-amber-400/[0.08]"
          : "ds-land max-h-[55vh] gap-2.5 overflow-y-auto overscroll-contain rounded-xl bg-amber-500/[0.06] p-3 shadow-sm ring-1 ring-amber-500/55 dark:bg-amber-400/[0.08] dark:ring-amber-400/50",
      )}
    >
      {docked && minimized ? (
        <button
          type="button"
          data-decision-toggle="true"
          aria-expanded={false}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setMinimized(false)}
          className="flex w-full cursor-pointer items-center gap-2 px-3.5 py-2.5 text-left text-xs transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring/50"
        >
          <span className="size-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate font-medium text-foreground">{decision.question}</span>
          {decision.counter && (
            <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground tabular-nums">
              {decision.counter}
            </span>
          )}
          <ChevronDown className="size-3.5 shrink-0 rotate-180 text-muted-foreground" aria-hidden="true" />
        </button>
      ) : (
        <>
          {/* Header strip (hidden when hosted inside Research-Run GateFrame which provides its own header) */}
          {decision.kicker && (
            <div
              className={cn(
                "flex items-center justify-between gap-2 text-[11.5px] text-amber-800 dark:text-amber-300",
                docked && "px-3.5 pt-3 pb-0",
              )}
            >
              <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold">
                {docked ? (
                  <span className="size-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
                ) : (
                  <Flag className="size-3 shrink-0" aria-hidden="true" />
                )}
                <span className="truncate">{decision.kicker}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                {decision.counter && (
                  <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">{decision.counter}</span>
                )}
                {docked && (
                  <button
                    type="button"
                    data-decision-toggle="true"
                    aria-expanded
                    aria-label="Minimize decision prompt"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => setMinimized(true)}
                    className="inline-flex size-5 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring/50"
                  >
                    <ChevronDown className="size-3.5" aria-hidden="true" />
                  </button>
                )}
              </span>
            </div>
          )}

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={decision.id}
              initial={reducedMotion ? false : { opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, x: -14 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className={cn(
                "flex flex-col gap-2.5",
                docked && decision.kicker && "max-h-[42vh] overflow-y-auto overscroll-contain px-3.5 pt-2 pb-3",
              )}
            >
              {/* Question + non-duplicate context */}
              {(decision.question || distinctContext) && (
                <div className="min-w-0">
                  {decision.question && (
                    <p className="font-semibold text-[13.5px] text-foreground leading-snug tracking-[-0.01em]">
                      {decision.question}
                    </p>
                  )}
                  {distinctContext && (
                    <p className={cn("text-muted-foreground text-xs leading-relaxed", decision.question && "mt-1")}>
                      {distinctContext}
                    </p>
                  )}
                </div>
              )}

              {/* Optional impact metrics */}
              {decision.metrics && decision.metrics.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {decision.metrics.map((metric) => (
                    <Badge
                      variant="secondary"
                      key={metric.label}
                      className="inline-flex items-center gap-1.5 rounded-md bg-muted/60 px-2 py-0.5 text-[11px]"
                    >
                      <span className="text-muted-foreground">{metric.label}</span>
                      <span className="font-mono font-semibold text-foreground tabular-nums">{metric.value}</span>
                    </Badge>
                  ))}
                </div>
              )}

              {decision.extraControls}

              {/* Vertical numbered options list */}
              {options.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  {options.map((opt, idx) => {
                    const isPicked = pickedId === opt.id;
                    const isDisabled = opt.disabled ? true : !canWrite || submitting;
                    return (
                      <motion.div
                        key={opt.id}
                        initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={
                          reducedMotion
                            ? { duration: 0 }
                            : { duration: 0.2, delay: idx * 0.035, ease: [0.16, 1, 0.3, 1] }
                        }
                        whileTap={reducedMotion || isDisabled ? undefined : { scale: 0.985 }}
                      >
                        <Button
                          variant="ghost"
                          size="sm"
                          type="button"
                          disabled={isDisabled}
                          onClick={() => {
                            if (isDisabled) return;
                            setPickedId(opt.id);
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
                            "flex h-auto w-full min-w-0 items-start justify-start gap-2.5 whitespace-normal rounded-xl px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring/60",
                            isPicked
                              ? "border border-emerald-500/60 bg-emerald-500/10 ring-1 ring-emerald-500/25 dark:border-emerald-400/50 dark:bg-emerald-400/12"
                              : opt.disabled
                                ? "cursor-not-allowed border border-dashed border-border bg-muted/30 opacity-55"
                                : !canWrite || submitting
                                  ? "cursor-not-allowed border border-border/70 bg-muted/20 opacity-70"
                                  : opt.tone === "destructive"
                                    ? "cursor-pointer border border-destructive/30 bg-background hover:bg-destructive/10"
                                    : "cursor-pointer border border-border/80 bg-background hover:border-amber-500/55 hover:bg-amber-500/[0.06]",
                          )}
                        >
                          <span
                            className={cn(
                              "mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border font-mono text-[11px] transition-colors",
                              isPicked ? dswTone.complete : dswTone.analysis,
                            )}
                          >
                            {isPicked ? (
                              submitting ? (
                                <Spinner className="size-3" />
                              ) : (
                                <Check className="size-3" aria-hidden="true" />
                              )
                            ) : submitting && idx === 0 && !pickedId ? (
                              <Spinner className="size-3" />
                            ) : (
                              idx + 1
                            )}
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
                              <span className="text-[11.5px] text-muted-foreground leading-snug">
                                {opt.consequence}
                              </span>
                            )}
                          </span>
                        </Button>
                      </motion.div>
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
                (decision.footerActions || decision.hint || shortcutHint) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">{decision.footerActions}</div>
                    {(decision.hint ?? shortcutHint) && (
                      <span className="ml-auto whitespace-nowrap text-[10.5px] text-muted-foreground">
                        {decision.hint ?? shortcutHint}
                      </span>
                    )}
                  </div>
                )
              )}
            </motion.div>
          </AnimatePresence>
        </>
      )}
    </section>
  );
}

/** Strip raw backend entity IDs (e.g. `finding-fc7e4c2a7176db7f`) from gate titles. */
export function formatGateTitle(raw: string): string {
  return raw
    .replace(/\bfinding-[0-9a-z~_-]{6,}\b/gi, "this finding")
    .replace(/\bstep-[0-9a-z~_-]{6,}\b/gi, "this step")
    .replace(/\bconstraint-[0-9a-z~_-]{6,}\b/gi, "this constraint")
    .replace(/\blook-[0-9a-z~_-]{6,}\b/gi, "this look")
    .replace(/\bversion-[0-9a-z~_-]{6,}\b/gi, "this version")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** Hide raw backend tool slugs (e.g. `data keep as is`, `propose_phase_change`) from the GateFrame header detail. */
export function formatGateDetail(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^(data|propose|critique|eda|recipe|handoff)[_ ]/i.test(trimmed)) return undefined;
  if (/^[a-z]+_[a-z0-9_]+$/.test(trimmed)) return undefined;
  return trimmed;
}

/**
 * Research-Run-style Gate body rendered inside `GateFrame`.
 * Matches `run-studio/gate-sheet.tsx`: clean `bg-popover` surface, muted `Info` context callout,
 * `RadioGroup` option rows, and a sticky `border-t bg-popover` footer with explicit confirmation.
 */
export function SheetGateBody({
  header,
  decision,
  canWrite,
  onHoverPreview,
}: {
  header: ReactNode;
  decision: DockedDecisionSpec;
  canWrite: boolean;
  onHoverPreview: (preview: SheetHoverPreview | null) => void;
}) {
  const { options, submitting = false } = decision;
  const cleanTitle = formatGateTitle(decision.question);
  const distinctContext = dedupeDecisionContext(cleanTitle, decision.context);

  const defaultId =
    options.find((opt) => opt.recommended && !opt.disabled)?.id ?? options.find((opt) => !opt.disabled)?.id ?? "";

  const [selectedId, setSelectedId] = useState(defaultId);

  useEffect(() => {
    setSelectedId(defaultId);
  }, [defaultId]);

  const selectedOption = options.find((opt) => opt.id === selectedId) ?? null;

  // Keys 1-9 select an option (never auto-submit, matching "Nothing runs until you confirm.")
  useEffect(() => {
    if (!canWrite || submitting || options.length <= 1) return;
    const disabledSet = new Set<number>();
    options.forEach((opt, idx) => {
      if (opt.disabled) disabledSet.add(idx);
    });
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.defaultPrevented || target?.closest('[role="dialog"]')) return;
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
        const picked = options[action.index];
        if (picked && !picked.disabled) {
          event.preventDefault();
          setSelectedId(picked.id);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [canWrite, onHoverPreview, options, submitting]);

  const handleConfirm = () => {
    if (!canWrite || submitting || !selectedOption || selectedOption.disabled === true) return;
    onHoverPreview(null);
    selectedOption.onPick();
  };

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-5 pt-4.5 pb-4">
        {header}

        {distinctContext && (
          <div className="grid grid-cols-[auto_1fr] gap-2.5 rounded-xl bg-muted px-3 py-2.5 text-sm">
            <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <p className="text-foreground/90 leading-relaxed">{distinctContext}</p>
          </div>
        )}

        {decision.metrics && decision.metrics.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {decision.metrics.map((metric) => (
              <Badge
                variant="secondary"
                key={metric.label}
                className="inline-flex items-center gap-1.5 rounded-md bg-muted/60 px-2 py-0.5 text-[11px]"
              >
                <span className="text-muted-foreground">{metric.label}</span>
                <span className="font-mono font-semibold text-foreground tabular-nums">{metric.value}</span>
              </Badge>
            ))}
          </div>
        )}

        {decision.extraControls}

        {options.length > 0 && (
          <RadioGroup
            value={selectedId}
            onValueChange={setSelectedId}
            className="gap-2"
            aria-labelledby="sheet-decision-title"
          >
            {options.map((opt) => {
              const isSelected = selectedId === opt.id;
              const isDisabled = Boolean(opt.disabled) || !canWrite || submitting;
              return (
                <label
                  key={opt.id}
                  htmlFor={`dsw-gate-${opt.id}`}
                  onMouseEnter={() => {
                    if (!opt.disabled && opt.hoverPreview !== undefined) {
                      onHoverPreview(opt.hoverPreview);
                    }
                  }}
                  onMouseLeave={() => onHoverPreview(null)}
                  className={cn(
                    "grid cursor-pointer grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-xl border px-3.5 py-3 transition-[background-color,border-color,box-shadow] hover:bg-muted/60",
                    isSelected &&
                      (opt.tone === "destructive"
                        ? "border-destructive ring-1 ring-destructive/70"
                        : "border-foreground ring-1 ring-foreground"),
                    isDisabled && "cursor-not-allowed opacity-50",
                  )}
                >
                  <RadioGroupItem
                    id={`dsw-gate-${opt.id}`}
                    value={opt.id}
                    disabled={isDisabled}
                    className="row-span-2 mt-0.5"
                  />
                  <span className="flex flex-wrap items-center gap-2 font-semibold text-sm">
                    {opt.label}
                    {opt.recommended && <Badge variant="secondary">recommended</Badge>}
                  </span>
                  {opt.consequence && <span className="text-muted-foreground text-xs">{opt.consequence}</span>}
                </label>
              );
            })}
          </RadioGroup>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t bg-popover px-5 py-3.5">
        {!canWrite ? (
          <span className="flex-1 text-muted-foreground text-xs">
            Read-only access: a project writer needs to confirm this decision.
          </span>
        ) : decision.footerActions ? (
          <div className="flex flex-1 flex-wrap items-center gap-1.5">{decision.footerActions}</div>
        ) : (
          <span className="flex-1 text-muted-foreground text-xs">
            {decision.hint ?? "Nothing runs until you confirm."}
          </span>
        )}
        {options.length > 0 && (
          <Button
            type="button"
            variant={selectedOption?.tone === "destructive" ? "destructive" : "default"}
            disabled={!canWrite || submitting === true || selectedOption === null || selectedOption.disabled === true}
            onClick={handleConfirm}
          >
            {submitting && <Spinner className="size-3.5" />}
            {submitting ? "Sending…" : "Confirm selection"}
          </Button>
        )}
      </div>
    </>
  );
}
