"use client";

import { type ReactNode, useEffect, useState } from "react";

import { cn } from "cn";
import { Check, ChevronDown, FileText, Flag, Info, ShieldAlert, Sparkles } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Kbd } from "@/components/ui/kbd";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";

import { dswTone } from "../studio-tone";
import { summarizeQuestionRefs } from "../timeline-reducer";
import { ImpactView } from "../workflow/phase-5-treat/impact-view";
import {
  findingRefKey,
  formatCheckLabel,
  formatEvidenceType,
  formatExecutionMode,
  formatFindingKindLabel,
  formatStepTier,
  summarizeFindingChanges,
} from "../workflow/phase-5-treat/impact-view-helpers";
import { formatNumber, type ImpactSummary } from "../workflow/phase-5-treat/treat-model";
import {
  type ClassifiedMetric,
  classifyDecisionMetric,
  type DecisionConsequenceForecast,
  type DecisionEvidenceItem,
  type DecisionGovernanceMeta,
  type DecisionImpactMeta,
  deriveMetricConsequenceCallouts,
  formatDispositionLabel,
  isCleaningReviewContext,
  shouldExpandImpactByDefault,
} from "./decision-review-helpers";
import { dedupeDecisionContext, resolveDecisionKeyAction, type SheetHoverPreview } from "./sheet-model";

export interface DockedDecisionOption {
  id: string;
  label: string;
  consequence?: string;
  recommended?: boolean;
  disabled?: boolean;
  tone?: "default" | "destructive";
  hoverPreview?: SheetHoverPreview | null;
  minimizeOnPick?: boolean;
  /** A minimizing pick that answers the run: what is sent, asked about before the gate is put away. */
  sends?: string;
  onPick: () => void;
}

export interface DockedDecisionMetric {
  label: string;
  value: string;
}

export interface DockedDecisionSpec {
  onCustomAnswer?: (answer: string) => void;
  id: string;
  kicker: string;
  counter?: string;
  question: string;
  context?: string | null;
  metrics?: DockedDecisionMetric[];
  /** Optional evidence items supporting this proposal (kept separate from approval). */
  evidence?: readonly DecisionEvidenceItem[];
  /** Optional structured before/after impact payload when returned by the API. */
  impact?: ImpactSummary | null;
  /** Optional scope, labels, locality, or provenance metadata paired with `impact`. */
  impactMeta?: DecisionImpactMeta | null;
  /** Optional forecast of finding changes, assumptions, and limitations when provided by API. */
  consequences?: DecisionConsequenceForecast | null;
  /** Optional mode, change tier, disposition, and reversibility metadata when provided by API. */
  governance?: DecisionGovernanceMeta | null;
  options: DockedDecisionOption[];
  /** Optional input displayed as the final row of the options list. */
  optionInput?: ReactNode;
  hint?: string;
  submitting?: boolean;
  /** Optional extra slot above options (e.g. Guided prediction input, Explore note, Reject reason). */
  extraControls?: ReactNode;
  /** Optional quiet utility actions under options (e.g. "I don't know", "Later", "Preview impact"). */
  footerActions?: ReactNode;
}

function metricCardToneClass(tone: ClassifiedMetric["tone"]): string {
  if (tone === "attention") return "border-amber-500/35 bg-amber-500/[0.08]";
  if (tone === "complete") return "border-emerald-500/30 bg-emerald-500/[0.06]";
  return "border-border/70 bg-muted/45";
}

function formatShortcutHint(optionCount: number): string | null {
  if (optionCount > 1) return `Keys 1–${Math.min(optionCount, 9)}`;
  if (optionCount === 1) return "Key 1";
  return null;
}

function renderOptionIndexMarker(isPicked: boolean, submitting: boolean, idx: number, pickedId: string | null) {
  if (isPicked) {
    return submitting ? (
      <Spinner aria-label="Sending" className="size-3" />
    ) : (
      <Check className="size-3" aria-hidden="true" />
    );
  }
  if (submitting && idx === 0 && !pickedId) {
    return <Spinner className="size-3" />;
  }
  return idx + 1;
}

function optionButtonClass(
  opt: DockedDecisionOption,
  isPicked: boolean,
  canWrite: boolean,
  submitting: boolean,
): string {
  if (isPicked) {
    return "border border-emerald-500/60 bg-emerald-500/10 ring-1 ring-emerald-500/25 dark:border-emerald-400/50 dark:bg-emerald-400/12";
  }
  if (opt.disabled) {
    return "cursor-not-allowed border border-dashed border-border bg-muted/30 opacity-55";
  }
  if (!canWrite || submitting) {
    return "cursor-not-allowed border border-border/70 bg-muted/20 opacity-70";
  }
  if (opt.tone === "destructive") {
    return "cursor-pointer border border-destructive/30 bg-background hover:bg-destructive/10";
  }
  return "cursor-pointer border border-border/80 bg-background hover:border-amber-500/55 hover:bg-amber-500/[0.06]";
}

function GovernanceStrip({ governance }: { governance: DecisionGovernanceMeta }) {
  const modeLabel = formatExecutionMode(governance.mode);
  const tierLabel = formatStepTier(governance.changeTier);
  const dispositionLabel = formatDispositionLabel(governance.disposition);
  const hasAny = [
    modeLabel,
    tierLabel,
    dispositionLabel,
    governance.reversible != null,
    governance.actor,
    governance.requiresReason,
  ].some(Boolean);
  if (!hasAny) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {modeLabel && (
        <Badge variant="secondary" className="text-[10.5px]">
          Mode: {modeLabel}
        </Badge>
      )}
      {tierLabel && (
        <Badge
          variant="outline"
          className={cn(
            "text-[10.5px]",
            governance.changeTier === "rows" || governance.changeTier === "outcome"
              ? dswTone.attention
              : dswTone.analysis,
          )}
        >
          Tier: {tierLabel}
        </Badge>
      )}
      {dispositionLabel && (
        <Badge variant="outline" className={cn("text-[10.5px]", dswTone.data)}>
          {dispositionLabel}
        </Badge>
      )}
      {governance.reversible === true && (
        <Badge variant="outline" className={cn("text-[10.5px]", dswTone.complete)}>
          Reversible
        </Badge>
      )}
      {governance.reversible === false && (
        <Badge variant="outline" className={cn("text-[10.5px]", dswTone.attention)}>
          Irreversible
        </Badge>
      )}
      {governance.requiresReason && (
        <Badge variant="outline" className={cn("text-[10.5px]", dswTone.attention)}>
          Reason required
        </Badge>
      )}
      {governance.actor && <span className="font-mono text-[10.5px] text-muted-foreground">by {governance.actor}</span>}
    </div>
  );
}

function DecisionEvidenceBlock({ evidence }: { evidence: readonly DecisionEvidenceItem[] }) {
  if (evidence.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-border/80 bg-muted/35 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-medium text-foreground text-xs">
          <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          Evidence
        </span>
        <Badge variant="outline" className="font-mono text-[10px] text-muted-foreground tabular-nums">
          {evidence.length}
        </Badge>
      </div>
      <ul className="flex flex-col gap-1.5">
        {evidence.map((item) => {
          const typeLabel = formatEvidenceType(item.evidenceType);
          const sourceLabel = item.source ? (summarizeQuestionRefs([item.source])[0] ?? null) : null;
          return (
            <li
              key={item.id ?? `${item.source ?? "ev"}:${item.label ?? ""}:${item.summary}`}
              className="flex min-w-0 flex-col gap-0.5 rounded-lg bg-background/85 px-2.5 py-1.5 text-xs"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                {typeLabel && (
                  <Badge variant="outline" className={cn("text-[10px]", dswTone.data)}>
                    {typeLabel}
                  </Badge>
                )}
                {sourceLabel && (
                  <span className="break-all font-mono text-[10.5px] text-muted-foreground">{sourceLabel}</span>
                )}
                {item.label && <span className="font-medium text-foreground">{item.label}</span>}
              </div>
              <p className="break-words text-foreground/90 leading-snug">{item.summary}</p>
              {item.quote && (
                <blockquote className="border-border border-l-2 pl-2 text-[11px] text-muted-foreground italic">
                  “{item.quote}”
                </blockquote>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function DecisionMetricsGrid({ metrics }: { metrics: readonly DockedDecisionMetric[] }) {
  if (metrics.length === 0) return null;
  const classified = metrics.map(classifyDecisionMetric);
  return (
    <div className="grid grid-cols-1 gap-1.5 min-[360px]:grid-cols-2">
      {classified.map((metric) => (
        <div
          key={metric.label}
          className={cn(
            "flex min-w-0 flex-col gap-0.5 rounded-lg border px-2.5 py-1.5",
            metricCardToneClass(metric.tone),
            metric.wide && "min-[360px]:col-span-2",
          )}
        >
          <span className="text-[10.5px] text-muted-foreground leading-tight">{metric.label}</span>
          <span className="break-words font-mono font-semibold text-foreground text-xs tabular-nums leading-snug">
            {metric.value}
          </span>
        </div>
      ))}
    </div>
  );
}

function EmbeddedImpactPreview({
  impact,
  impactMeta,
}: {
  impact: ImpactSummary;
  impactMeta?: DecisionImpactMeta | null;
}) {
  const [open, setOpen] = useState(() => shouldExpandImpactByDefault(impact));
  const findingChanges = summarizeFindingChanges(impact.findingsGone, impact.findingsNew);

  const summaryBits: string[] = [];
  if (impact.rowsBefore !== null && impact.rowsAfter !== null) {
    summaryBits.push(`${formatNumber(impact.rowsBefore)} → ${formatNumber(impact.rowsAfter)} rows`);
  }
  if (impact.cellsChanged > 0) {
    summaryBits.push(`${formatNumber(impact.cellsChanged)} cells`);
  }
  if (findingChanges.resolvedCount > 0) {
    summaryBits.push(`${findingChanges.resolvedCount} resolved`);
  }
  if (findingChanges.predictedNewCount > 0) {
    summaryBits.push(`${findingChanges.predictedNewCount} predicted new`);
  }

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="flex min-w-0 flex-col gap-2 rounded-xl border border-border/80 bg-background/85 p-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="font-medium text-foreground text-xs">Before / After impact</span>
          {summaryBits.length > 0 && (
            <span className="break-words font-mono text-[11px] text-muted-foreground tabular-nums">
              {summaryBits.join(" · ")}
            </span>
          )}
        </div>
        <CollapsibleTrigger asChild>
          <Button type="button" variant="ghost" size="xs" className="shrink-0 text-muted-foreground">
            {open ? "Hide details" : "Inspect details"}
            <ChevronDown data-icon="inline-end" className={cn(open && "rotate-180")} />
          </Button>
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent className="min-w-0 pt-1">
        <ImpactView
          impact={impact}
          beforeLabel={impactMeta?.beforeLabel}
          afterLabel={impactMeta?.afterLabel}
          part={impactMeta?.part}
          locality={impactMeta?.locality}
          provenance={impactMeta?.provenance}
          compact
        />
      </CollapsibleContent>
    </Collapsible>
  );
}

function DecisionConsequencesBlock({
  consequences,
  metrics,
  hasEmbeddedImpact,
}: {
  consequences?: DecisionConsequenceForecast | null;
  metrics?: readonly DockedDecisionMetric[];
  hasEmbeddedImpact: boolean;
}) {
  const findingSummary =
    !hasEmbeddedImpact && consequences
      ? summarizeFindingChanges(consequences.resolved ?? [], consequences.predictedNew ?? [])
      : null;
  const limitations = consequences?.limitations?.filter((item) => item.trim().length > 0) ?? [];
  const rawNote = consequences?.note?.trim();
  const note = rawNote && rawNote.length > 0 ? rawNote : null;
  const assumptionBased = consequences?.assumptionBased === true;
  const metricCallouts = !hasEmbeddedImpact && !findingSummary?.hasAny ? deriveMetricConsequenceCallouts(metrics) : [];

  const hasContent = Boolean(
    [findingSummary?.hasAny, assumptionBased, limitations.length, note, metricCallouts.length].some(Boolean),
  );
  if (!hasContent) return null;

  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-amber-500/35 bg-amber-500/[0.06] p-2.5 text-xs">
      <div className="flex items-center gap-1.5 font-medium text-foreground">
        <Sparkles className={cn("size-3.5 shrink-0", dswTone.attentionIcon)} aria-hidden="true" />
        <span>Predicted consequences</span>
      </div>

      {assumptionBased && (
        <div className={cn("flex items-start gap-1.5 rounded-lg border px-2 py-1.5 text-[11px]", dswTone.attention)}>
          <ShieldAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span className="leading-snug">
            Assumption-based step: recorded with an assumption limitation for sensitivity review.
          </span>
        </div>
      )}

      {findingSummary?.hasAny && (
        <div className="flex min-w-0 flex-col gap-1.5">
          {findingSummary.gone.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[11px] text-muted-foreground">Resolves:</span>
              {findingSummary.gone.map((item) => (
                <Badge
                  key={findingRefKey(item)}
                  variant="outline"
                  className={cn("font-mono text-[10px]", dswTone.complete)}
                >
                  {formatFindingKindLabel(item.kind)} · {item.columns.length > 0 ? item.columns.join(", ") : "table"}
                </Badge>
              ))}
            </div>
          )}
          {findingSummary.predictedNew.length > 0 && (
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[11px] text-muted-foreground">Predicted new:</span>
                {findingSummary.predictedNew.map((item) => (
                  <Badge
                    key={findingRefKey(item)}
                    variant="outline"
                    className={cn("font-mono text-[10px]", dswTone.attention)}
                  >
                    {formatFindingKindLabel(item.kind)} · {item.columns.length > 0 ? item.columns.join(", ") : "table"}{" "}
                    ({formatCheckLabel(item.check)})
                  </Badge>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground leading-snug">
                Recorded as accepted consequences of this step if approved; unpredicted findings remain open.
              </p>
            </div>
          )}
        </div>
      )}

      {metricCallouts.length > 0 && (
        <ul className="flex flex-col gap-1">
          {metricCallouts.map((callout) => (
            <li key={callout.id} className="break-words text-[11.5px] text-foreground/90 leading-snug">
              {callout.text}
            </li>
          ))}
        </ul>
      )}

      {note && <p className="break-words text-[11.5px] text-foreground/90 leading-snug">{note}</p>}

      {limitations.length > 0 && (
        <ul className="flex list-disc flex-col gap-0.5 pl-4 text-[11px] text-muted-foreground">
          {limitations.map((item) => (
            <li key={item} className="break-words leading-snug">
              {item}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function DecisionReviewSections({
  decision,
  distinctContext,
  showContextCallout,
}: {
  decision: DockedDecisionSpec;
  distinctContext: string | null;
  showContextCallout: boolean;
}) {
  const hasImpact = Boolean(decision.impact);
  const hasEvidence = Boolean(decision.evidence && decision.evidence.length > 0);
  const hasGovernance = Boolean(decision.governance);
  const hasMetrics = Boolean(decision.metrics && decision.metrics.length > 0);
  const cleaningReview = isCleaningReviewContext(decision);
  const showSeparationNote =
    cleaningReview && (hasEvidence || hasImpact || hasGovernance || Boolean(decision.consequences));

  return (
    <>
      {decision.governance && <GovernanceStrip governance={decision.governance} />}

      {showContextCallout && distinctContext && (
        <div className="grid min-w-0 grid-cols-[auto_1fr] gap-2.5 rounded-xl bg-muted px-3 py-2.5 text-sm">
          <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <p className="min-w-0 break-words text-foreground/90 leading-relaxed">{distinctContext}</p>
        </div>
      )}

      {hasEvidence && decision.evidence && <DecisionEvidenceBlock evidence={decision.evidence} />}

      {decision.impact ? (
        <EmbeddedImpactPreview impact={decision.impact} impactMeta={decision.impactMeta} />
      ) : (
        hasMetrics && decision.metrics && <DecisionMetricsGrid metrics={decision.metrics} />
      )}

      <DecisionConsequencesBlock
        consequences={decision.consequences}
        metrics={decision.metrics}
        hasEmbeddedImpact={hasImpact}
      />

      {showSeparationNote && (
        <p className="text-[11px] text-muted-foreground leading-snug">
          Approval records authorization; it does not replace scientific evidence.
        </p>
      )}
    </>
  );
}

/**
 * AffectUI-style Decision Card docked directly above the composer in the right chat rail.
 * Hovering or focusing any option previews its effect live on the left Data Sheet;
 * keys 1–9 pick when focus is not inside a text field, and Escape clears hover preview.
 */
export function SheetDecisionPanel({
  decision,
  canWrite,
  onHoverPreview,
  docked = false,
  hideMinimize = false,
  expandedReview = false,
  reviewStep,
  pinOptions = false,
}: {
  decision: DockedDecisionSpec;
  canWrite: boolean;
  onHoverPreview: (preview: SheetHoverPreview | null) => void;
  /** When true, blends seamlessly into the top of the unified expanding composer dock. */
  docked?: boolean;
  hideMinimize?: boolean;
  expandedReview?: boolean;
  reviewStep?: string;
  pinOptions?: boolean;
}) {
  const { options, submitting = false } = decision;
  const reviewScroll = "flex min-h-0 flex-col gap-2.5 overflow-y-auto overscroll-contain px-3.5 py-3 [&>*]:shrink-0";
  const cleanTitle = formatGateTitle(decision.question);
  const cleanCounter = formatGateDetail(decision.counter);
  const distinctContext = dedupeDecisionContext(cleanTitle, decision.context);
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
      if (event.defaultPrevented || target?.closest('[role="dialog"]:not([data-workspace-gate])')) return;
      if (document.querySelector("[data-workspace-gate]") && !target?.closest("[data-workspace-gate]")) return;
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

  const shortcutHint = formatShortcutHint(options.length);

  return (
    <section
      aria-label="Your decision"
      className={cn(
        "flex min-w-0 flex-col [overflow-wrap:anywhere]",
        docked
          ? "min-h-0 bg-card"
          : "ds-land max-h-[55dvh] gap-2.5 overflow-y-auto overscroll-contain rounded-xl bg-card p-3 shadow-sm ring-1 ring-amber-500/55 dark:ring-amber-400/50",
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
          <span className="min-w-0 flex-1 truncate font-medium text-foreground">{cleanTitle}</span>
          {cleanCounter && (
            <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground tabular-nums">{cleanCounter}</span>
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
                expandedReview && "shrink-0 flex-wrap",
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
                {reviewStep && (
                  <Badge variant="secondary" className="text-[11px]">
                    {reviewStep}
                  </Badge>
                )}
                {cleanCounter &&
                  (expandedReview ? (
                    <Badge
                      variant="outline"
                      className="border-amber-500/30 bg-amber-500/10 text-[11px] text-amber-800 dark:text-amber-300"
                    >
                      {cleanCounter}
                    </Badge>
                  ) : (
                    <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">{cleanCounter}</span>
                  ))}
                {docked && !hideMinimize && (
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
                "flex min-w-0 flex-col gap-2.5",
                docked && !expandedReview && "max-h-[45dvh] overflow-y-auto overscroll-contain px-3.5 pt-2 pb-3",
                expandedReview && "min-h-0 gap-0 pb-2",
              )}
            >
              <div className={expandedReview && !pinOptions ? reviewScroll : "contents"}>
                <div className={expandedReview && pinOptions ? reviewScroll : "contents"}>
                  {/* Question + non-duplicate context */}
                  {(cleanTitle || distinctContext) && (
                    <div className="min-w-0">
                      {cleanTitle && (
                        <p className="break-words font-semibold text-[13.5px] text-foreground leading-snug tracking-[-0.01em]">
                          {cleanTitle}
                        </p>
                      )}
                      {distinctContext && (
                        <p
                          className={cn(
                            "break-words text-muted-foreground text-xs leading-relaxed",
                            cleanTitle && "mt-1",
                          )}
                        >
                          {distinctContext}
                        </p>
                      )}
                    </div>
                  )}

                  <DecisionReviewSections
                    decision={decision}
                    distinctContext={distinctContext}
                    showContextCallout={false}
                  />

                  {decision.extraControls}
                </div>

                {/* Keep approval actions reachable while reviewing a long question. */}
                {(options.length > 0 || decision.optionInput) && (
                  <div
                    className={cn(
                      "flex min-w-0 flex-col gap-1.5",
                      expandedReview && pinOptions && "grid shrink-0 border-t px-3.5 pt-2.5 sm:grid-cols-2",
                      expandedReview &&
                        !pinOptions &&
                        options.length === 2 &&
                        !decision.optionInput &&
                        "sm:grid sm:grid-cols-2",
                    )}
                  >
                    {options.map((opt, idx) => {
                      const isPicked = pickedId === opt.id;
                      const isDisabled = opt.disabled ? true : !canWrite || submitting;
                      return (
                        <motion.div
                          className={expandedReview ? "min-w-0" : undefined}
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
                              optionButtonClass(opt, isPicked, canWrite, submitting),
                            )}
                          >
                            <span
                              className={cn(
                                "mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border font-mono text-[11px] transition-colors",
                                isPicked ? dswTone.complete : dswTone.analysis,
                              )}
                            >
                              {renderOptionIndexMarker(isPicked, submitting, idx, pickedId)}
                            </span>
                            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                              <span className="flex flex-wrap items-center gap-1.5 font-medium text-[13px] text-foreground leading-tight">
                                <span className="break-words">{opt.label}</span>
                                {opt.recommended && (
                                  <Badge
                                    variant="outline"
                                    className="inline-flex h-4 shrink-0 items-center rounded-full border-emerald-600/30 bg-emerald-500/15 px-1.5 font-semibold text-[10px] text-emerald-700 dark:border-emerald-400/30 dark:text-emerald-300"
                                  >
                                    recommended
                                  </Badge>
                                )}
                              </span>
                              {opt.consequence && (
                                <span className="break-words text-[11.5px] text-muted-foreground leading-snug">
                                  {opt.consequence}
                                </span>
                              )}
                            </span>
                          </Button>
                        </motion.div>
                      );
                    })}
                    {decision.optionInput}
                  </div>
                )}
              </div>

              {/* Footer: read-only notice OR utility actions + subtle keyboard hint */}
              {!canWrite ? (
                <p className="text-[11.5px] text-muted-foreground">
                  Only the person who started this run or a Project Manager can make this decision.
                </p>
              ) : (
                [submitting, decision.footerActions, decision.hint, shortcutHint].some(Boolean) && (
                  <div
                    className={cn(
                      "flex flex-wrap items-center justify-between gap-2 pt-0.5",
                      expandedReview && "shrink-0 px-3.5 pt-2",
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">{decision.footerActions}</div>
                    {submitting ? (
                      <span
                        role="status"
                        className="ml-auto inline-flex items-center gap-1.5 font-medium text-foreground text-xs"
                      >
                        <Spinner aria-hidden="true" className="size-3" />
                        Answer sent. The agent is picking it up…
                      </span>
                    ) : (
                      (decision.hint ?? shortcutHint) && (
                        <span className="ml-auto whitespace-nowrap text-[10.5px] text-muted-foreground">
                          {decision.hint ?? shortcutHint}
                        </span>
                      )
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
 * structured evidence/impact/consequence sections when present, `RadioGroup` option rows,
 * and a sticky `border-t bg-popover` footer with explicit confirmation.
 */
export function SheetGateBody({
  selectedOptionId,
  onSelectOption,
  header,
  decision,
  canWrite,
  onHoverPreview,
}: {
  selectedOptionId?: string;
  onSelectOption?: (value: string) => void;
  header: ReactNode;
  decision: DockedDecisionSpec;
  canWrite: boolean;
  onHoverPreview: (preview: SheetHoverPreview | null) => void;
}) {
  const { submitting = false, onCustomAnswer } = decision;
  const [draft, setDraft] = useState({ id: decision.id, text: "" });
  const answer = draft.id === decision.id ? draft.text : "";
  const options: DockedDecisionOption[] = onCustomAnswer
    ? [
        ...decision.options,
        {
          id: "custom-answer",
          label: "Other",
          consequence: "Answer in your own words.",
          onPick: () => onCustomAnswer(answer.trim()),
        },
      ]
    : decision.options;
  const cleanTitle = formatGateTitle(decision.question);
  const distinctContext = dedupeDecisionContext(cleanTitle, decision.context);

  // only a recommended answer, or the only one there is, is picked for the person
  const open = options.filter((opt) => !opt.disabled);
  const defaultId = (open.find((opt) => opt.recommended) ?? (open.length === 1 ? open[0] : undefined))?.id ?? "";

  const [localSelection, setLocalSelection] = useState<string>();
  const picked = selectedOptionId ?? localSelection;
  const selectedId = options.some((option) => option.id === picked && !option.disabled) ? picked : defaultId;
  const setSelectedId = onSelectOption ?? setLocalSelection;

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
      if (event.defaultPrevented || target?.closest('[role="dialog"]:not([data-workspace-gate])')) return;
      if (document.querySelector("[data-workspace-gate]") && !target?.closest("[data-workspace-gate]")) return;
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
  }, [canWrite, onHoverPreview, options, submitting, setSelectedId]);

  const handleConfirm = () => {
    if (!canWrite || submitting || !selectedOption || selectedOption.disabled === true) return;
    onHoverPreview(null);
    selectedOption.onPick();
  };

  return (
    <>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain bg-card px-3.5 pt-3.5 pb-3.5 [overflow-wrap:anywhere] [&>*]:shrink-0 sm:gap-3.5 sm:px-5 sm:pt-4.5 sm:pb-4">
        {header}

        <DecisionReviewSections decision={decision} distinctContext={distinctContext} showContextCallout />

        {decision.extraControls}

        {options.length > 0 && (
          <RadioGroup
            value={selectedId}
            onValueChange={setSelectedId}
            className="gap-2"
            aria-labelledby="sheet-decision-title"
          >
            {options.map((opt, idx) => {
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
                  onFocus={() => {
                    if (!opt.disabled && opt.hoverPreview !== undefined) {
                      onHoverPreview(opt.hoverPreview);
                    }
                  }}
                  onBlur={() => onHoverPreview(null)}
                  className={cn(
                    "grid min-w-0 cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 gap-y-1 rounded-xl border bg-card px-3 py-2.5 transition-[background-color,border-color,box-shadow] hover:bg-muted/60 sm:px-3.5 sm:py-3",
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
                  <span className="flex min-w-0 flex-wrap items-center gap-1.5 font-semibold text-sm">
                    <span className="break-words">{opt.label}</span>
                    {opt.recommended && (
                      <Badge
                        variant="outline"
                        className="border-emerald-600/30 bg-emerald-500/15 font-semibold text-emerald-700 dark:border-emerald-400/30 dark:text-emerald-300"
                      >
                        recommended
                      </Badge>
                    )}
                  </span>
                  {options.length > 1 && canWrite && idx < 9 ? (
                    <Kbd className="row-span-2 hidden self-start sm:inline-flex">{idx + 1}</Kbd>
                  ) : (
                    <span className="row-span-2" aria-hidden="true" />
                  )}
                  {opt.consequence && (
                    <span className="col-start-2 min-w-0 break-words text-muted-foreground text-xs leading-snug">
                      {opt.consequence}
                    </span>
                  )}
                </label>
              );
            })}
          </RadioGroup>
        )}
        {selectedId === "custom-answer" && onCustomAnswer && (
          <Textarea
            aria-label="Your answer"
            placeholder="Enter your answer"
            value={answer}
            onChange={(event) => setDraft({ id: decision.id, text: event.target.value })}
            disabled={!canWrite || submitting}
            className="max-h-36 resize-none"
          />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2.5 border-t bg-card px-3.5 py-3 sm:gap-3 sm:px-5 sm:py-3.5">
        {!canWrite && (
          <span className="min-w-0 flex-1 text-muted-foreground text-xs">
            Only the person who started this run or a Project Manager can confirm this decision.
          </span>
        )}
        {canWrite && decision.footerActions && (
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">{decision.footerActions}</div>
        )}
        {canWrite && !decision.footerActions && (
          <span className="min-w-0 flex-1 text-muted-foreground text-xs">
            {decision.hint ?? "Nothing runs until you confirm."}
          </span>
        )}
        {options.length > 0 && (
          <Button
            type="button"
            variant={selectedOption?.tone === "destructive" ? "destructive" : "default"}
            disabled={[
              !canWrite,
              submitting === true,
              selectedOption ? selectedOption.disabled === true : true,
              selectedId === "custom-answer" && !answer.trim(),
            ].some(Boolean)}
            onClick={handleConfirm}
            className="w-full whitespace-nowrap sm:w-auto"
          >
            {submitting && <Spinner data-icon="inline-start" />}
            {submitting ? "Sending…" : "Confirm selection"}
          </Button>
        )}
      </div>
    </>
  );
}
