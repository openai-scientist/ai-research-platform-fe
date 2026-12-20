"use client";

import { useMemo, useState } from "react";

import { cn } from "cn";
import { ArrowRight, Check, ChevronRight, ExternalLink, GitCompareArrows } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { StudioSummaryTreatStep } from "@/lib/api/services/dsw";

import { WorkspaceAskButton } from "../../../workspace-ask";
import { stepKindLabel, stepStateMeta, versionLabel } from "../../workflow/phase-5-treat/treat-model";
import { DswLiveActionStrip, DswLiveScanBeam } from "../dsw-live-blueprints";
import type { LiveAgentChoreography } from "../live-agent-choreography";
import { StoryNarratorBar, StoryReplayButton, useGuidedStory } from "../result-story";
import type { DataSheetWorkspaceController } from "../use-data-sheet-workspace";
import { SceneDetailDialog, SceneNotice, SceneSectionBox } from "./scene-shared";

interface NormalizedTreatStep {
  id: string;
  order: number;
  kind: string;
  label: string;
  columns: string[];
  state: string;
  applied: boolean;
  shortReason: string | null;
  fullReason: string | null;
  alternative: string | null;
  notChosenBecause: string | null;
  reviewer: string | null;
  reviewReason: string | null;
  approvedBy: string | null;
  stale: boolean;
  findings: string[];
  params: Record<string, unknown> | null;
  stepClass: string | null;
  basis: string | null;
}

function normalizeStep(raw: StudioSummaryTreatStep, idx: number, hasCleanRevision: boolean): NormalizedTreatStep {
  const state = (raw.state ?? "proposed").toLowerCase();
  // Only mark "Applied" when there is concrete evidence it was approved and applied to a revision.
  const applied = state === "approved" && (hasCleanRevision || Boolean(raw.evidence) || Boolean(raw.approved_by));
  return {
    id: raw.id ?? `step-${idx + 1}`,
    order: idx + 1,
    kind: raw.kind ?? "transform",
    label: stepKindLabel(raw.kind ?? "transform"),
    columns: raw.columns ?? [],
    state,
    applied,
    shortReason: raw.display?.reason ?? raw.reason ?? null,
    fullReason: raw.reason ?? raw.display?.reason ?? null,
    alternative: raw.display?.alternative ?? null,
    notChosenBecause: raw.display?.not_chosen_because ?? null,
    reviewer: raw.reviewer ?? null,
    reviewReason: raw.review_reason ?? null,
    approvedBy: raw.approved_by ?? null,
    stale: Boolean(raw.stale),
    findings: raw.findings ?? [],
    params: raw.params ?? null,
    stepClass: raw.step_class ?? null,
    basis: typeof raw.basis === "string" ? raw.basis : null,
  };
}

type ChangeTier = "format" | "value_evidence" | "value_assumption" | "rows" | "other";

/** The tiers of change of spec 9.4, in the order a reviewer can approve them with least risk. */
const TIERS: { tier: ChangeTier; title: string; note: string; tone: "plain" | "caution" }[] = [
  { tier: "format", title: "Format", note: "Same meaning, another representation.", tone: "plain" },
  { tier: "value_evidence", title: "Values on evidence", note: "Each cites what justifies it.", tone: "plain" },
  {
    tier: "value_assumption",
    title: "Values on an assumption",
    note: "No cited evidence: each stays a limitation of the handoff.",
    tone: "caution",
  },
  {
    tier: "rows",
    title: "Rows dropped or merged",
    note: "Changes which units the study holds. Review each impact.",
    tone: "caution",
  },
  { tier: "other", title: "Other changes", note: "Code or outcome steps: review one by one.", tone: "caution" },
];

function tierOf(step: NormalizedTreatStep): ChangeTier {
  if (step.kind === "code") return "other";
  if (step.stepClass === "format") return "format";
  if (step.stepClass === "rows") return "rows";
  if (step.stepClass === "value") return step.basis === "assumption" ? "value_assumption" : "value_evidence";
  return "other";
}

/**
 * The steps waiting for approval, grouped by tier of change (spec 9.3 and 9.4): a reviewer can
 * approve a whole group of low-risk changes at once, while the groups that change values without
 * evidence or drop rows say so before their button.
 */
function PendingApprovals({
  steps,
  busy,
  onApprove,
  onOpen,
}: {
  steps: readonly NormalizedTreatStep[];
  busy: boolean;
  onApprove: (ids: string[]) => void;
  onOpen: (id: string) => void;
}) {
  const groups = TIERS.map((t) => ({ ...t, steps: steps.filter((s) => tierOf(s) === t.tier) })).filter(
    (g) => g.steps.length > 0,
  );
  if (groups.length === 0) return null;
  return (
    <section aria-label="Steps waiting for approval" className="mt-3 flex flex-col gap-2 border-t pt-3">
      <p className="text-muted-foreground text-xs">
        {steps.length} {steps.length === 1 ? "step waits" : "steps wait"} for approval, grouped by how far they change
        the data.
      </p>
      <ul className="flex flex-col divide-y overflow-hidden rounded-lg border">
        {groups.map((group) => (
          <li key={group.tier} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3 py-2.5">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="inline-flex items-center gap-1.5 font-medium text-sm">
                <span
                  aria-hidden
                  className={cn(
                    "size-1.5 rounded-full",
                    group.tone === "caution" ? "bg-amber-500" : "bg-teal-500 dark:bg-teal-400",
                  )}
                />
                {group.title}
                <span className="text-muted-foreground tabular-nums">{group.steps.length}</span>
              </span>
              <span className="text-muted-foreground text-xs">{group.note}</span>
              <div className="flex flex-wrap gap-1 pt-0.5">
                {group.steps.map((step) => (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => onOpen(step.id)}
                    className="cursor-pointer rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    S{step.order} · {step.label}
                  </button>
                ))}
              </div>
            </div>
            <Button
              type="button"
              size="xs"
              variant={group.tone === "caution" ? "outline" : "default"}
              className="h-7 shrink-0 gap-1"
              disabled={busy}
              onClick={() => onApprove(group.steps.map((s) => s.id))}
            >
              <Check data-icon="inline-start" className="size-3" />
              Approve {group.steps.length === 1 ? "step" : `${group.steps.length} steps`}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function formatTargetSummary(columns: readonly string[]): string {
  if (columns.length === 0) return "Entire table";
  if (columns.length === 1) return columns[0];
  if (columns.length === 2) return `${columns[0]}, ${columns[1]}`;
  return `${columns[0]}, ${columns[1]} +${columns.length - 2} more`;
}

function stepStatusBadge(step: NormalizedTreatStep): { label: string; className: string } {
  if (step.applied) {
    return {
      label: "Applied",
      className: "border-teal-600/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300",
    };
  }
  const meta = stepStateMeta(step.state as "proposed" | "approved" | "rejected" | "rolled_back");
  return {
    label: meta.label,
    className:
      step.state === "proposed"
        ? "border-amber-600/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300"
        : step.state === "rejected"
          ? "border-rose-600/30 bg-rose-500/10 text-rose-800 dark:border-rose-400/35 dark:text-rose-300"
          : "border-border bg-muted text-muted-foreground",
  };
}

export function TreatScene({
  controller,
  liveAgent,
  onInspectColumnInTable,
}: {
  controller: DataSheetWorkspaceController;
  liveAgent?: LiveAgentChoreography;
  onInspectColumnInTable: (column: string) => void;
}) {
  const [detailStepId, setDetailStepId] = useState<string | null>(null);

  const {
    studioSummary,
    sortedSteps,
    activeTreatStep,
    setSelectedStepId,
    treatDiff,
    versionsList,
    headVersion,
    canWrite,
    setInspector,
    onSelectPhase,
    handleApproveStepsBatch,
    treatBusy,
    verifyClean,
    progress,
    allFindings,
  } = controller;

  const hasCleanRevision = Boolean(
    progress.clean_version ||
      (studioSummary?.review.provenance.clean_version && studioSummary.review.provenance.clean_version > 0) ||
      versionsList.length > 1,
  );

  const steps = useMemo<NormalizedTreatStep[]>(() => {
    const summarySteps = studioSummary?.treat.steps;
    if (summarySteps && summarySteps.length > 0) {
      return summarySteps.map((s, idx) => normalizeStep(s, idx, hasCleanRevision));
    }
    return sortedSteps.map((s, idx) =>
      normalizeStep(
        {
          id: s.id,
          kind: s.kind,
          step_class: s.step_class,
          columns: s.columns,
          params: s.params,
          findings: s.findings,
          reason: s.reason,
          state: s.state,
          reviewer: s.reviewer,
          review_reason: s.review_reason,
          approved_by: null,
          stale: false,
          display: { reason: s.reason },
        },
        idx,
        hasCleanRevision,
      ),
    );
  }, [studioSummary?.treat.steps, sortedSteps, hasCleanRevision]);

  const approvedSteps = useMemo(() => steps.filter((s) => s.state === "approved"), [steps]);
  const proposedSteps = useMemo(() => steps.filter((s) => s.state === "proposed"), [steps]);

  const showTreatBlueprint = Boolean(liveAgent?.working && approvedSteps.length === 0 && proposedSteps.length === 0);

  const guided = useGuidedStory({
    scopeKey: `${controller.activeRunId ?? "run"}:treat`,
    total: steps.length,
    beatsPerItem: 2,
    beatMs: 620,
    isLive: Boolean(controller.story.live || liveAgent?.working) && steps.length > 0,
    reducedMotion: controller.reducedMotion,
    signature: `steps:${steps.length}:approved:${approvedSteps.length}`,
  });

  const activeGuidedStep = guided.playing ? (steps[guided.activeIndex] ?? null) : null;
  const selectedId = activeGuidedStep?.id ?? activeTreatStep?.id ?? steps[0]?.id ?? null;
  const selectedStep = steps.find((s) => s.id === selectedId) ?? steps[0] ?? null;
  const detailStep = detailStepId ? (steps.find((s) => s.id === detailStepId) ?? null) : null;

  const latestVersionLabel = headVersion
    ? versionLabel(headVersion)
    : studioSummary?.review.provenance.clean_version
      ? `v${studioSummary.review.provenance.clean_version}`
      : null;

  const diffPreviewEntries = useMemo(
    () => (treatDiff ? Array.from(treatDiff.changedCells.entries()).slice(0, 3) : []),
    [treatDiff],
  );

  const findingsTotal = studioSummary?.diagnose.total ?? allFindings.length;
  const verificationCounts = studioSummary?.review.verification.counts ?? null;
  const isVerifiedClean = Boolean(
    verifyClean ||
      studioSummary?.review.publication.published ||
      (studioSummary?.review.verification.available &&
        verificationCounts &&
        verificationCounts.passed > 0 &&
        verificationCounts.blocked === 0),
  );

  return (
    <div data-dsw-waiting={showTreatBlueprint} className="@container relative flex min-w-0 flex-col gap-4">
      {liveAgent?.working && <DswLiveActionStrip choreography={liveAgent} reducedMotion={controller.reducedMotion} />}

      {/* 1. Transformation Pipeline */}
      <SceneSectionBox
        ariaLabel="Transformation pipeline"
        title="Transformation pipeline"
        subtitle={
          approvedSteps.length > 0
            ? `${approvedSteps.length} approved ${approvedSteps.length === 1 ? "step" : "steps"}${proposedSteps.length > 0 ? ` · ${proposedSteps.length} pending approval` : ""}`
            : proposedSteps.length > 0
              ? `${proposedSteps.length} proposed ${proposedSteps.length === 1 ? "step" : "steps"} awaiting approval`
              : "No cleaning steps recorded yet."
        }
        className={cn(liveAgent?.working && "border-sky-500/40 ring-1 ring-sky-500/15")}
        action={
          <>
            <StoryReplayButton story={guided} label="Replay pipeline" />
            {versionsList.length > 1 && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="h-7 gap-1"
                onClick={() => setInspector({ kind: "compare_versions" })}
              >
                <GitCompareArrows data-icon="inline-start" className="size-3.5" />
                Compare versions
              </Button>
            )}
          </>
        }
      >
        {liveAgent?.working && <DswLiveScanBeam actor={liveAgent.actor} reducedMotion={controller.reducedMotion} />}
        {guided.playing && (
          <StoryNarratorBar story={guided} className="-mx-4 -mt-0.5 mb-3">
            {activeGuidedStep &&
              (guided.beat === 0 ? (
                <>
                  Applying{" "}
                  <strong>
                    S{activeGuidedStep.order} · {activeGuidedStep.label}
                  </strong>{" "}
                  on <span className="font-mono">{formatTargetSummary(activeGuidedStep.columns)}</span>…
                </>
              ) : (
                <>
                  Completed{" "}
                  <strong>
                    S{activeGuidedStep.order} · {activeGuidedStep.label}
                  </strong>
                  {activeGuidedStep.shortReason && (
                    <span className="ml-1 text-muted-foreground">— {activeGuidedStep.shortReason}</span>
                  )}
                </>
              ))}
          </StoryNarratorBar>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline" className="h-7 rounded-full px-2.5 font-mono text-[11px]">
            Raw v0
          </Badge>
          {steps.map((step, idx) => {
            const focused = selectedStep?.id === step.id;
            const gState = guided.itemState(idx);
            const isApplying = guided.playing && gState === "active" && guided.beat === 0;
            const isWaiting = guided.playing && gState === "waiting";
            return (
              <div
                key={step.id}
                data-dsw-reveal={step.id}
                className={cn(
                  "inline-flex items-center gap-1.5 transition-opacity duration-300",
                  isWaiting && "opacity-35",
                )}
              >
                <ChevronRight
                  className={cn(
                    "size-3.5 transition-colors",
                    gState === "done" || (gState === "active" && guided.beat === 1)
                      ? "text-teal-600 dark:text-teal-400"
                      : "text-muted-foreground",
                  )}
                  aria-hidden
                />
                <button
                  type="button"
                  onClick={() => {
                    if (guided.playing) guided.skip();
                    setSelectedStepId(step.id);
                  }}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 font-medium text-xs transition-all duration-300",
                    isApplying
                      ? "scale-[1.03] border-sky-500 bg-sky-500/12 text-sky-800 ring-2 ring-sky-500/25 dark:text-sky-200"
                      : step.applied
                        ? "border-teal-600/35 bg-teal-500/8 text-teal-800 hover:bg-teal-500/15 dark:border-teal-400/35 dark:text-teal-300"
                        : step.state === "proposed"
                          ? "border-amber-600/35 bg-amber-500/8 text-amber-800 hover:bg-amber-500/15 dark:border-amber-400/35 dark:text-amber-300"
                          : "border-border bg-muted/40 text-muted-foreground hover:bg-muted",
                    focused && !isApplying && "ring-1.5 ring-foreground ring-offset-1 ring-offset-card",
                  )}
                >
                  <span className="font-mono text-[10.5px] opacity-75">S{step.order}</span>
                  <span>{step.label}</span>
                  {step.applied && !isApplying && !isWaiting && <Check className="size-3" aria-hidden />}
                </button>
              </div>
            );
          })}
          {liveAgent?.working && (
            <div key={`ghost-pill-${steps.length}`} className="inline-flex items-center gap-1.5">
              <ChevronRight className="size-3.5 text-sky-500/70" aria-hidden />
              <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-sky-500/35 bg-sky-500/10 px-3 font-medium text-sky-800 text-xs dark:text-sky-300">
                <span
                  className={cn("size-1.5 rounded-full bg-sky-500", !controller.reducedMotion && "animate-pulse")}
                  aria-hidden
                />
                <span className="font-mono text-[10.5px]">S{steps.length + 1}</span>
                <span>Planning…</span>
              </span>
            </div>
          )}
          {latestVersionLabel && (
            <div
              className={cn(
                "inline-flex items-center gap-1.5 transition-opacity duration-300",
                guided.playing && "opacity-35",
              )}
            >
              <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden />
              <Badge
                variant="outline"
                className="h-7 rounded-full border-teal-600/30 bg-teal-500/10 px-2.5 font-mono text-[11px] text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
              >
                {latestVersionLabel}
              </Badge>
            </div>
          )}
        </div>
        {canWrite && proposedSteps.length > 0 && (
          <PendingApprovals
            steps={proposedSteps}
            busy={treatBusy}
            onApprove={(ids) => void handleApproveStepsBatch(ids)}
            onOpen={setDetailStepId}
          />
        )}
      </SceneSectionBox>

      {/* 2. Cleaning Recipe Table + Inline Step Diff Panel */}
      <SceneSectionBox
        ariaLabel="Cleaning recipe"
        title="Cleaning recipe"
        action={
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="h-7 gap-1 text-muted-foreground"
            onClick={() => onSelectPhase("diagnose")}
          >
            {findingsTotal} findings
            <ArrowRight data-icon="inline-end" className="size-3" />
          </Button>
        }
        bodyClassName="p-0"
        footer={
          selectedStep ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="font-semibold text-foreground text-xs">
                    Step {selectedStep.order} · {selectedStep.label}
                  </span>
                  <Badge
                    variant="outline"
                    title={selectedStep.columns.length > 0 ? selectedStep.columns.join(", ") : "Entire table"}
                    className="h-5 max-w-64 truncate px-1.5 font-mono text-[10.5px] font-normal text-muted-foreground"
                  >
                    {selectedStep.columns.length > 2
                      ? `${selectedStep.columns.length} columns`
                      : formatTargetSummary(selectedStep.columns)}
                  </Badge>
                  <WorkspaceAskButton
                    focus={{
                      kind: "recipe",
                      label: `Step ${selectedStep.order}: ${selectedStep.label}`,
                      detail: formatTargetSummary(selectedStep.columns),
                    }}
                  />
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  {selectedStep.columns.length === 1 && (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      className="h-7 gap-1 text-muted-foreground"
                      onClick={() => onInspectColumnInTable(selectedStep.columns[0])}
                    >
                      Table
                      <ExternalLink data-icon="inline-end" className="size-3" />
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="h-7 gap-1 bg-background"
                    onClick={() => setDetailStepId(selectedStep.id)}
                  >
                    Decision details
                    <ChevronRight data-icon="inline-end" className="size-3" />
                  </Button>
                </div>
              </div>

              {/* Before -> After diff preview when available from controller */}
              {treatDiff &&
                activeTreatStep?.id === selectedStep.id &&
                (diffPreviewEntries.length > 0 ||
                  treatDiff.droppedRows.size > 0 ||
                  treatDiff.addedColumns.length > 0) && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {diffPreviewEntries.map(([key, change]) => (
                      <span
                        key={key}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-background px-2 py-1 font-mono text-[11px]"
                      >
                        <span className="text-amber-800 dark:text-amber-300">{String(change.oldVal || "null")}</span>
                        <ArrowRight className="size-3 text-muted-foreground" aria-hidden />
                        <span className="text-teal-800 dark:text-teal-300">{String(change.newVal || "missing")}</span>
                      </span>
                    ))}
                    {treatDiff.changedCells.size > 0 && (
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        ({treatDiff.changedCells.size} {treatDiff.changedCells.size === 1 ? "cell" : "cells"} affected
                        in preview)
                      </span>
                    )}
                    {treatDiff.droppedRows.size > 0 && (
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        ({treatDiff.droppedRows.size} duplicate {treatDiff.droppedRows.size === 1 ? "row" : "rows"}{" "}
                        dropped in preview)
                      </span>
                    )}
                    {treatDiff.addedColumns.length > 0 && (
                      <span className="font-mono text-[11px] text-muted-foreground">
                        (adds {treatDiff.addedColumns.join(", ")})
                      </span>
                    )}
                  </div>
                )}

              {selectedStep.shortReason && (
                <p className="text-muted-foreground text-xs leading-relaxed">{selectedStep.shortReason}</p>
              )}
            </div>
          ) : undefined
        }
      >
        {steps.length === 0 && !liveAgent?.working ? (
          <div className="px-4 py-8 text-center text-muted-foreground text-xs">
            No cleaning steps have been proposed or applied in this run.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table className="w-full text-xs">
              <TableHeader>
                <TableRow className="border-border/70 bg-muted/25 hover:bg-muted/25">
                  <TableHead className="h-9 w-12 pl-4 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Step
                  </TableHead>
                  <TableHead className="h-9 w-44 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Operation
                  </TableHead>
                  <TableHead className="h-9 w-52 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Target
                  </TableHead>
                  <TableHead className="h-9 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Reason
                  </TableHead>
                  <TableHead className="h-9 w-24 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Status
                  </TableHead>
                  <TableHead className="h-9 w-24 pr-4 text-right font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Changes
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {steps.map((step, idx) => {
                  const status = stepStatusBadge(step);
                  const active = selectedStep?.id === step.id;
                  const gState = guided.itemState(idx);
                  const isGuidedActive = guided.playing && gState === "active";
                  const isGuidedWaiting = guided.playing && gState === "waiting";
                  const fullTarget = step.columns.length > 0 ? step.columns.join(", ") : "Entire table";
                  return (
                    <TableRow
                      key={step.id}
                      ref={guided.bindItem(idx)}
                      onClick={() => {
                        if (guided.playing) guided.skip();
                        setSelectedStepId(step.id);
                      }}
                      className={cn(
                        "cursor-pointer border-border/70 transition-all duration-300 hover:bg-muted/25",
                        isGuidedWaiting && "opacity-35",
                        isGuidedActive && "bg-sky-500/[0.06] shadow-[inset_3px_0_0_var(--color-sky-500)]",
                        !isGuidedActive && active && "bg-muted/40",
                      )}
                    >
                      <TableCell className="py-3 pl-4 font-mono text-[11px] text-muted-foreground">
                        S{step.order}
                      </TableCell>
                      <TableCell className="py-3 font-semibold text-foreground whitespace-nowrap">
                        {step.label}
                      </TableCell>
                      <TableCell className="max-w-52 py-3 font-mono text-[11px] text-foreground/90" title={fullTarget}>
                        <span className="block truncate">{formatTargetSummary(step.columns)}</span>
                      </TableCell>
                      <TableCell className="min-w-48 whitespace-normal py-3 text-muted-foreground">
                        <span className="line-clamp-2 leading-relaxed">{step.shortReason ?? "—"}</span>
                      </TableCell>
                      <TableCell className="py-3">
                        <Badge variant="outline" className={cn("h-5 px-1.5 text-[10.5px]", status.className)}>
                          {status.label}
                        </Badge>
                      </TableCell>
                      <TableCell className="py-3 pr-4 text-right">
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          className="h-7 gap-1 text-foreground"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedStepId(step.id);
                            setDetailStepId(step.id);
                          }}
                        >
                          Inspect
                          <ArrowRight data-icon="inline-end" className="size-3" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
                {liveAgent?.working && (
                  <TableRow
                    key={`ghost-step-${steps.length}`}
                    className="border-sky-500/20 bg-sky-500/[0.03] hover:bg-sky-500/[0.03]"
                  >
                    <TableCell className="py-3 pl-4 font-mono text-[11px] text-sky-700 dark:text-sky-300">
                      S{steps.length + 1}
                    </TableCell>
                    <TableCell className="py-3">
                      <Skeleton className="h-3.5 w-28 rounded" />
                    </TableCell>
                    <TableCell className="py-3">
                      <Skeleton className="h-3.5 w-24 rounded" />
                    </TableCell>
                    <TableCell className="py-3">
                      <Skeleton className="h-3.5 w-5/6 rounded" />
                    </TableCell>
                    <TableCell className="py-3">
                      <span className="inline-flex h-5 items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/10 px-2 font-medium text-[10.5px] text-sky-800 dark:text-sky-300">
                        <span
                          className={cn(
                            "size-1.5 rounded-full bg-sky-500",
                            !controller.reducedMotion && "animate-pulse",
                          )}
                          aria-hidden
                        />
                        Planning…
                      </span>
                    </TableCell>
                    <TableCell className="py-3 pr-4 text-right">
                      <Skeleton className="ml-auto h-6 w-12 rounded-md" />
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </SceneSectionBox>

      {/* Clean-data recheck warning if verification hasn't passed */}
      {!isVerifiedClean && approvedSteps.length > 0 && (
        <SceneNotice
          action={
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-7 gap-1 bg-background"
              onClick={() => onSelectPhase("verify")}
            >
              View verification
              <ArrowRight data-icon="inline-end" className="size-3" />
            </Button>
          }
        >
          Verification has not confirmed the clean dataset yet. Review Step 8 before publishing.
        </SceneNotice>
      )}

      {/* Full Step Decision Details Modal */}
      <SceneDetailDialog
        open={detailStep !== null}
        onOpenChange={(open) => {
          if (!open) setDetailStepId(null);
        }}
        title={detailStep ? `Step ${detailStep.order} · ${detailStep.label}` : "Decision details"}
        description={
          detailStep
            ? detailStep.columns.length > 2
              ? `${detailStep.columns.length} target columns`
              : formatTargetSummary(detailStep.columns)
            : undefined
        }
        footer={
          detailStep && (
            <>
              <Button type="button" size="sm" variant="outline" onClick={() => setDetailStepId(null)}>
                Close
              </Button>
              {canWrite && detailStep.state === "proposed" && (
                <Button
                  type="button"
                  size="sm"
                  disabled={treatBusy}
                  onClick={() => {
                    void handleApproveStepsBatch([detailStep.id]);
                    setDetailStepId(null);
                  }}
                >
                  <Check data-icon="inline-start" className="size-3.5" />
                  Approve step
                </Button>
              )}
            </>
          )
        }
      >
        {detailStep && (
          <div className="flex flex-col gap-3.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className={cn("h-5 px-2 text-[10.5px]", stepStatusBadge(detailStep).className)}>
                {stepStatusBadge(detailStep).label}
              </Badge>
              {detailStep.stale && (
                <Badge
                  variant="outline"
                  className="h-5 border-amber-500/35 bg-amber-500/10 px-2 text-[10.5px] text-amber-800 dark:text-amber-300"
                >
                  Stale
                </Badge>
              )}
            </div>

            {detailStep.columns.length > 0 && (
              <div>
                <div className="font-medium text-foreground">Target columns ({detailStep.columns.length})</div>
                <div className="mt-1.5 flex flex-wrap gap-1.5 font-mono text-[11px]">
                  {detailStep.columns.map((col) => (
                    <span key={col} className="rounded border bg-muted/40 px-2 py-0.5 text-foreground/90">
                      {col}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div className="font-medium text-foreground">Reason</div>
              <p className="mt-1 text-muted-foreground leading-relaxed">
                {detailStep.fullReason || "No rationale recorded."}
              </p>
            </div>

            {(detailStep.alternative || detailStep.notChosenBecause) && (
              <div className="grid grid-cols-1 gap-3 rounded-lg border bg-muted/25 p-3 sm:grid-cols-2">
                {detailStep.alternative && (
                  <div>
                    <div className="font-medium text-foreground">Alternative considered</div>
                    <p className="mt-0.5 text-muted-foreground">{detailStep.alternative}</p>
                  </div>
                )}
                {detailStep.notChosenBecause && (
                  <div>
                    <div className="font-medium text-foreground">Not chosen because</div>
                    <p className="mt-0.5 text-muted-foreground">{detailStep.notChosenBecause}</p>
                  </div>
                )}
              </div>
            )}

            {detailStep.reviewReason && (
              <div>
                <div className="font-medium text-foreground">Review note</div>
                <p className="mt-1 text-muted-foreground leading-relaxed">{detailStep.reviewReason}</p>
              </div>
            )}

            {detailStep.params && Object.keys(detailStep.params).length > 0 && (
              <div>
                <div className="font-medium text-foreground">Parameters</div>
                <div className="mt-1.5 flex flex-wrap gap-1.5 font-mono text-[11px]">
                  {Object.entries(detailStep.params).map(([k, v]) => (
                    <span key={k} className="rounded border bg-muted/40 px-2 py-0.5">
                      {k}: {typeof v === "object" ? JSON.stringify(v) : String(v)}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </SceneDetailDialog>
    </div>
  );
}
