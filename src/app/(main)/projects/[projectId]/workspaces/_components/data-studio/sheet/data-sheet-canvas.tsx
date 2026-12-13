"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "cn";
import {
  BarChart3,
  BookOpen,
  Check,
  Circle,
  Eye,
  FileSpreadsheet,
  GitCompareArrows,
  Layers,
  Lock,
  Play,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { scrollGridToColumn } from "../../../../_components/dataset-sheet-utils";
import { StudioErrorAlert } from "../studio-error-alert";
import type { TimelineItem } from "../timeline-reducer";
import { versionLabel } from "../workflow/phase-5-treat/treat-model";
import { ColumnReview } from "./column-review";
import { IntakeSplit } from "./intake-split";
import { SheetInspectorDialog } from "./sheet-inspectors";
import type { ColumnSparkline, OutcomeRelationHeaderInfo } from "./sheet-model";
import type { DataSheetWorkspaceController } from "./use-data-sheet-workspace";

const numFmt = new Intl.NumberFormat("en-US");

const ROLE_CHIP_STYLE: Record<string, string> = {
  outcome: "bg-violet-500/15 text-violet-800 dark:text-violet-200",
  measure: "bg-muted text-foreground/80",
  unit: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200",
  time: "bg-sky-500/15 text-sky-800 dark:text-sky-200",
  weight: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
  stratum: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
  cluster: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
  identifier: "bg-rose-500/12 text-rose-800 dark:text-rose-200",
  other: "bg-muted text-muted-foreground",
};

function MiniSparkline({ sparkline }: { sparkline: ColumnSparkline }) {
  if (sparkline.bars.length === 0) return null;
  return (
    <span aria-hidden="true" className="mt-1 inline-flex h-3.5 items-end gap-0.5">
      {sparkline.bars.map((h, i) => (
        <span
          key={i}
          className="w-1.5 rounded-t-[1px] bg-sky-500/65 dark:bg-sky-400/65"
          style={{ height: `${Math.round(h * 100)}%` }}
        />
      ))}
    </span>
  );
}

function OutcomeRelationBar({ relation, lookLabel }: { relation: OutcomeRelationHeaderInfo; lookLabel: string }) {
  const barColor = relation.aboveNoise
    ? relation.predicted
      ? "bg-emerald-500"
      : "bg-amber-500"
    : "bg-muted-foreground/40";
  return (
    <div
      className="mt-1 flex flex-col gap-0.5"
      title={`${lookLabel}${relation.pValueLabel ? ` · ${relation.pValueLabel}` : ""}`}
    >
      <div className="relative h-2 w-24 overflow-hidden rounded-full bg-muted">
        <span
          className={cn("block h-full rounded-full transition-all", barColor)}
          style={{ width: `${Math.round(relation.strength * 100)}%` }}
        />
        {/* Permutation noise bar marker at 35% */}
        <span aria-hidden="true" className="absolute inset-y-0 left-[35%] w-px bg-foreground/60" />
      </div>
      <span
        className={cn(
          "truncate font-mono text-[9.5px]",
          relation.aboveNoise
            ? relation.predicted
              ? "text-emerald-700 dark:text-emerald-300"
              : "text-amber-700 dark:text-amber-300"
            : "text-muted-foreground",
        )}
      >
        {relation.aboveNoise ? (relation.predicted ? "beat bar ✓" : "unexpected ↑") : "below noise"}
        {relation.pValueLabel ? ` · ${relation.pValueLabel}` : ""}
      </span>
    </div>
  );
}

/**
 * Shared Data Sheet Canvas powering Phases 02–09 (Intake through Handoff) + Checking.
 * Renders the compact scene line and masked preview data sheet with live column focus
 * and hover-preview marks driven by the Decision Card docked in the right chat rail.
 */
export function DataSheetCanvas({
  controller,
  source,
}: {
  source?: TimelineItem;
  controller: DataSheetWorkspaceController;
}) {
  const gridRef = useRef<HTMLDivElement>(null);
  const [showRows, setShowRows] = useState(false);

  const {
    projectId,
    workspaceId,
    canWrite,
    checked,
    sealed,
    exploratoryOnly,
    activePhase,
    isChecking,
    agentWorking,
    progress,
    handoff,
    handoffLoading,
    datasetInfo,
    schema,
    mode,
    eyebrow,
    title,
    stats,
    activeDatasetName,
    columns,
    previewRows,
    previewLoading,
    previewMaskingApplied,
    totalRows,
    recordedLooksCount,
    outcomeUnlocked,
    outcomeView,
    edaStory,
    edaRunning,
    verifyRunning,
    verifyVersionMode,
    setVerifyVersionMode,
    verifyView,
    verifyEarlier,
    verifyConditions,
    verifyResult,
    versionsList,
    headVersion,
    sortedSteps,
    activeTreatStep,
    setSelectedStepId,
    allFindings,
    activeProblemFindings,
    unclassifiedFindings,
    constraints,
    forbiddenColumns,
    dictionary,
    context,
    coverage,
    sheetData,
    focusedColumn,
    scanningColumnIndex,
    isScanningAnim,
    reducedMotion,
    replayScan,
    hoverPreview,
    dockedDecision,
    inspector,
    setInspector,
    actionError,
    setActionError,
    actionNotice,
    setActionNotice,
    handleHeaderClick,
    handleRunEda,
    handleRunVerify,
    onSelectPhase,
    onOpenAddData,
    onOpenSeal,
  } = controller;

  const reference =
    source?.kind === "tool_card"
      ? source.subtitle
      : source?.kind === "ask_question"
        ? source.question
        : source && "text" in source
          ? source.text
          : "";
  const words = new Set(reference.split(/[^\p{L}\p{N}_]+/u));
  const target = columns.find((name) => words.has(name)) ?? focusedColumn;
  // Smoothly scroll focused or scanning column into view
  useEffect(() => {
    if (target) {
      scrollGridToColumn(gridRef.current, target);
    }
  }, [target]);

  useEffect(() => {
    if (scanningColumnIndex !== null && columns[scanningColumnIndex]) {
      scrollGridToColumn(gridRef.current, columns[scanningColumnIndex]);
    }
  }, [columns, scanningColumnIndex]);

  // Seal counts bar (backend never exposes per-row seal mask, so show honest counts + split bar)
  const sealPreview = hoverPreview?.kind === "seal" ? hoverPreview : null;
  const sealedConstraint = constraints.find((c) => c.kind === "sealed_part");
  const showSealStrip = Boolean(sealPreview ?? (activePhase === "intake" && sealed));

  const candidateQuestions = handoff?.candidate_questions ?? [];
  const hasDecision = dockedDecision !== null;
  const liveWorking = isChecking || isScanningAnim || agentWorking || verifyRunning || edaRunning;
  const reviewing = activePhase === "understand" && !showRows && checked && !isChecking;
  const showSplit = activePhase === "intake" && checked && !isChecking && !hasDecision;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-muted/20">
      {/* ===== Compact Scene Line (Studio4) ===== */}
      <div className="flex shrink-0 flex-wrap items-end justify-between gap-4 px-4 pt-4 pb-3 sm:px-6">
        <div className="min-w-0 flex-1 basis-72">
          <p
            className={cn(
              "flex items-center gap-2 font-mono text-[11px] tracking-[0.14em] uppercase",
              hasDecision
                ? "text-amber-700 dark:text-amber-400"
                : activePhase === "verify" && (verifyView?.clean ?? verifyEarlier?.clean)
                  ? "text-emerald-700 dark:text-emerald-400"
                  : "text-sky-700 dark:text-sky-400",
            )}
          >
            {liveWorking && <span className="ds-pulse-dot size-1.5 rounded-full bg-sky-500" aria-hidden="true" />}
            <span className="truncate">{eyebrow}</span>
          </p>

          <h1 className="mt-1 font-semibold text-xl tracking-tight">{title}</h1>

          {/* Phase 08 Verify: 4 conditions tick right in the scene line */}
          {activePhase === "verify" && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {verifyConditions.map((cond) => (
                <Badge
                  variant="secondary"
                  key={cond.name}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] ring-1",
                    cond.holds
                      ? "bg-emerald-500/12 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300"
                      : "bg-muted text-muted-foreground ring-border",
                  )}
                >
                  {cond.holds ? (
                    <Check className="size-3" aria-hidden="true" />
                  ) : (
                    <Circle className="size-2.5" aria-hidden="true" />
                  )}
                  {cond.name}
                </Badge>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-4 pb-0.5 sm:gap-5">
          {stats.map((s) => (
            <span key={s.label} className="flex flex-col items-end">
              <b className="font-mono font-medium text-base text-foreground tabular-nums sm:text-[17px]">{s.value}</b>
              <span className="text-[11px] text-muted-foreground">{s.label}</span>
            </span>
          ))}
        </div>
      </div>

      {/* Phase 09 Handoff: short constraints & candidate questions list under scene line */}
      {activePhase === "handoff" && (constraints.length > 0 || candidateQuestions.length > 0) && (
        <div className="mx-4 mb-2.5 flex shrink-0 flex-wrap items-start gap-3 rounded-xl bg-card px-3.5 py-2.5 text-xs ring-1 ring-border sm:mx-6">
          {constraints.length > 0 && (
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
              <span className="font-medium text-muted-foreground">Constraints:</span>
              {constraints.slice(0, 5).map((c) => (
                <Badge key={`${c.kind}:${c.columns.join(",")}`} variant="outline" className="font-mono text-[10.5px]">
                  {c.kind.replaceAll("_", " ")}
                  {c.columns.length > 0 ? ` (${c.columns.join(", ")})` : ""}
                </Badge>
              ))}
              {constraints.length > 5 && <span className="text-muted-foreground">+{constraints.length - 5} more</span>}
            </div>
          )}
          {candidateQuestions.length > 0 && (
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="font-medium text-muted-foreground">Candidate questions:</span>
              <ul className="flex flex-col gap-0.5 text-foreground/90">
                {candidateQuestions.slice(0, 3).map((q) => (
                  <li key={q.text} className="truncate">
                    · {q.text}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Inline status / error feedback */}
      {(actionError ?? actionNotice) && (
        <div className="mx-4 mb-2 shrink-0 sm:mx-6">
          {actionError && (
            <StudioErrorAlert
              error={actionError}
              onAction={(act) => {
                setActionError(null);
                if (act.kind === "choose_data") onOpenAddData("library");
                else if (act.kind === "open_seal") onOpenSeal();
              }}
            />
          )}
          {actionNotice && !actionError && (
            <div
              role="status"
              className="flex items-center justify-between gap-2 rounded-lg bg-emerald-500/10 px-3 py-1.5 text-emerald-800 text-xs ring-1 ring-emerald-500/25 dark:text-emerald-200"
            >
              <span className="flex items-center gap-1.5">
                <Check className="size-3.5 shrink-0" aria-hidden="true" />
                {actionNotice}
              </span>
              <Button
                variant="ghost"
                size="sm"
                type="button"
                aria-label="Dismiss notice"
                onClick={() => setActionNotice(null)}
                className="h-auto justify-start whitespace-normal cursor-pointer rounded p-0.5 hover:bg-emerald-500/15"
              >
                <X className="size-3" />
              </Button>
            </div>
          )}
        </div>
      )}

      {/* ===== THE SHEET CARD ===== */}
      <div
        className={cn(
          "relative mx-4 mb-4 flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl bg-card shadow-2xs ring-1 ring-border sm:mx-6 sm:mb-5",
          (showSplit || reviewing) && "min-h-96",
        )}
      >
        {/* Sheet toolbar */}
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-3.5 py-2 text-xs text-muted-foreground">
          <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-foreground">
            <FileSpreadsheet className="size-3.5 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span className="truncate">{activeDatasetName}</span>
          </span>

          <span className="truncate font-mono text-[11px] tabular-nums">
            {reviewing ? (
              "Data dictionary"
            ) : (
              <>
                preview · {previewRows.length} of {numFmt.format(totalRows)} rows
                {previewMaskingApplied ? " · personal values masked" : ""}
              </>
            )}
          </span>

          <span className="flex-1" />

          {/* Phase-specific toolbar controls */}
          {activePhase === "intake" && !reducedMotion && previewRows.length > 0 && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={isScanningAnim}
              onClick={replayScan}
              className="h-6.5 whitespace-nowrap px-2 text-xs"
            >
              <Play data-icon="inline-start" className="size-3" />
              Replay scan
            </Button>
          )}

          {activePhase === "understand" && (
            <Button type="button" size="xs" variant="outline" onClick={() => setShowRows(!showRows)}>
              {showRows ? "View dictionary" : "Preview rows"}
            </Button>
          )}
          {activePhase === "understand" && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => setInspector({ kind: "documents_context" })}
              className="h-6.5 whitespace-nowrap px-2.5 text-xs"
            >
              <BookOpen data-icon="inline-start" className="size-3" />
              Codebook &amp; context
            </Button>
          )}

          {(activePhase === "survey" || activePhase === "diagnose") && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => setInspector({ kind: "coverage_sorted" })}
              className="h-6.5 whitespace-nowrap px-2.5 text-xs"
            >
              <Layers data-icon="inline-start" className="size-3" />
              Sorted ({activeProblemFindings.length - unclassifiedFindings.length}) &amp; coverage
            </Button>
          )}

          {activePhase === "treat" && sortedSteps.length > 1 && (
            <div className="inline-flex items-center gap-1">
              {sortedSteps.slice(0, 4).map((step, i) => (
                <Button
                  variant="ghost"
                  size="sm"
                  key={step.id}
                  type="button"
                  onClick={() => setSelectedStepId(step.id)}
                  className={cn(
                    "h-auto justify-start whitespace-normal h-6 cursor-pointer whitespace-nowrap rounded-md px-2 font-mono text-[11px] transition-colors",
                    activeTreatStep?.id === step.id
                      ? "bg-foreground text-background"
                      : "bg-muted text-muted-foreground hover:text-foreground",
                  )}
                >
                  Step {i + 1}
                </Button>
              ))}
            </div>
          )}

          {activePhase === "explore" && (
            <div className="flex items-center gap-1.5">
              {canWrite && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={edaRunning}
                  onClick={() => void handleRunEda()}
                  className="h-6.5 whitespace-nowrap px-2.5 text-xs"
                >
                  {edaRunning ? <Spinner data-icon="inline-start" /> : <BarChart3 data-icon="inline-start" />}
                  {edaStory ? "Re-run EDA" : "Run EDA"}
                </Button>
              )}
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => setInspector({ kind: "eda_features" })}
                className="h-6.5 whitespace-nowrap px-2 text-xs"
              >
                <Sparkles data-icon="inline-start" />
                Features &amp; patterns
              </Button>
            </div>
          )}

          {activePhase === "verify" && (
            <div className="flex items-center gap-1.5">
              <fieldset aria-label="Sheet version" className="inline-flex rounded-md border-0 bg-muted p-0.5">
                {(["v1", "v2"] as const).map((ver) => (
                  <Button
                    variant="ghost"
                    size="sm"
                    key={ver}
                    type="button"
                    aria-pressed={verifyVersionMode === ver}
                    onClick={() => setVerifyVersionMode(ver)}
                    className={cn(
                      "h-auto justify-start whitespace-normal h-5.5 cursor-pointer whitespace-nowrap rounded px-2 font-mono text-[11px] transition-colors",
                      verifyVersionMode === ver
                        ? "bg-background font-semibold text-foreground shadow-2xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {ver === "v2" && headVersion ? versionLabel(headVersion) : ver}
                  </Button>
                ))}
              </fieldset>
              {canWrite && (
                <Button
                  type="button"
                  size="xs"
                  disabled={verifyRunning}
                  onClick={() => void handleRunVerify()}
                  className="h-6.5 whitespace-nowrap px-2.5 text-xs"
                >
                  {verifyRunning ? <Spinner data-icon="inline-start" /> : <ShieldCheck data-icon="inline-start" />}
                  {verifyResult ? "Verify again" : "Verify"}
                </Button>
              )}
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => setInspector({ kind: "verify_details" })}
                className="h-6.5 whitespace-nowrap px-2 text-xs"
              >
                <GitCompareArrows data-icon="inline-start" />
                Critique &amp; compare
              </Button>
            </div>
          )}

          {activePhase === "handoff" && (
            <Button
              type="button"
              size="xs"
              onClick={() => setInspector({ kind: "handoff_publish" })}
              className="h-6.5 whitespace-nowrap px-2.5 text-xs"
            >
              <Send data-icon="inline-start" />
              Publish &amp; export
            </Button>
          )}

          {/* Compact legend */}
          <div className="hidden items-center gap-3 xl:flex">
            <span className="inline-flex items-center gap-1">
              <span className="size-2.5 rounded-[2px] bg-rose-500/25" aria-hidden="true" />
              empty
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="size-2.5 rounded-[2px] bg-amber-500/30" aria-hidden="true" />
              odd value
            </span>
            {activePhase === "treat" || (activePhase === "verify" && verifyVersionMode === "v2") ? (
              <span className="inline-flex items-center gap-1">
                <span className="size-2.5 rounded-[2px] bg-emerald-500/25" aria-hidden="true" />
                changed
              </span>
            ) : activePhase === "handoff" ? (
              <span className="inline-flex items-center gap-1">
                <span
                  className="ds-stripes-forbidden size-2.5 rounded-[2px] ring-1 ring-destructive/30"
                  aria-hidden="true"
                />
                forbidden
              </span>
            ) : (
              <span className="inline-flex items-center gap-1">
                <Lock className="size-2.5 text-muted-foreground" aria-hidden="true" />
                locked
              </span>
            )}
          </div>
        </div>

        {/* Seal counts strip (honest split counts — backend does not expose per-row seal mask) */}
        {showSealStrip && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b bg-sky-500/[0.04] px-3.5 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Lock className="size-3.5 text-sky-700 dark:text-sky-400" aria-hidden="true" />
              {sealPreview ? (
                <span className="font-medium text-foreground">
                  {sealPreview.method === "none"
                    ? `Preview: Explore only · all ${sealPreview.explorationRows !== null ? numFmt.format(sealPreview.explorationRows) : numFmt.format(totalRows)} rows readable`
                    : `Preview (${sealPreview.method}): ${sealPreview.explorationRows !== null ? numFmt.format(sealPreview.explorationRows) : "—"} exploration · ${sealPreview.confirmationRows !== null ? numFmt.format(sealPreview.confirmationRows) : "—"} sealed (${Math.round(sealPreview.fraction * 100)}%)`}
                </span>
              ) : (
                <span className="font-medium text-foreground">
                  {exploratoryOnly
                    ? `Exploratory only · all ${numFmt.format(totalRows)} rows readable (no confirmation holdout)`
                    : sealedConstraint?.rule ||
                      "Confirmation rows sealed by the platform (counts & hash stored; per-row mask stays hidden)"}
                </span>
              )}
            </div>
            {sealPreview && (
              <span aria-hidden="true" className="flex h-2 w-28 overflow-hidden rounded-full bg-muted">
                <span
                  className="bg-sky-500 transition-all"
                  style={{ width: `${Math.round((1 - sealPreview.fraction) * 100)}%` }}
                />
                <span
                  className="ds-stripes bg-muted-foreground/25 transition-all"
                  style={{ width: `${Math.round(sealPreview.fraction * 100)}%` }}
                />
              </span>
            )}
          </div>
        )}

        {/* Explore unlocked banner */}
        {activePhase === "explore" && outcomeUnlocked && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-sky-500/[0.05] px-3.5 py-1.5 text-xs">
            <span className="inline-flex items-center gap-1.5 text-sky-800 dark:text-sky-300">
              <Eye className="size-3.5" aria-hidden="true" />
              <b className="font-medium">hypothesis · recorded look #{Math.max(1, recordedLooksCount)}</b>
              <span className="text-muted-foreground">· click any column header to open its EDA chart</span>
            </span>
            {outcomeView && (
              <span className="font-mono text-[11px] text-muted-foreground">
                {outcomeView.against_prediction.beat_the_bar.length} expected &amp; beat bar ·{" "}
                {outcomeView.against_prediction.not_expected.length} unexpected
              </span>
            )}
          </div>
        )}

        {/* Scrollable Sheet Grid (no docked overlay or bottom spacer — decisions live in the right rail) */}
        <div className="flex flex-wrap gap-x-3 border-b px-3 py-1 text-muted-foreground text-xs">
          <span>+ Added</span>
          <span>Amber · Review</span>
          <span>Old → new · Edited</span>
          <span>Stripes · Restricted</span>
        </div>
        <div
          ref={gridRef}
          className="[&>[data-slot=table-container]]:overflow-visible min-h-0 flex-1 overflow-auto overscroll-contain"
        >
          {reviewing ? (
            <ColumnReview controller={controller} />
          ) : previewLoading && previewRows.length === 0 ? (
            <div className="flex flex-col gap-2.5 p-4" role="status" aria-label="Loading dataset preview">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-7 w-full" />
              <Skeleton className="h-7 w-full" />
              <Skeleton className="h-7 w-5/6" />
              <Skeleton className="h-7 w-4/5" />
            </div>
          ) : columns.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
              <p className="font-medium text-foreground text-sm">Schema preview unavailable</p>
              <p className="max-w-sm text-muted-foreground text-xs">
                {isChecking
                  ? "Reading columns and running deterministic intake checks…"
                  : "Run checks on a platform dataset version to inspect the masked sheet."}
              </p>
              {!isChecking && canWrite && (
                <Button type="button" size="xs" variant="outline" onClick={() => onOpenAddData("library")}>
                  <RefreshCw data-icon="inline-start" />
                  Choose dataset
                </Button>
              )}
            </div>
          ) : (
            <>
              <Table className="w-full border-separate border-spacing-0 text-[12.5px] tabular-nums">
                <TableHeader>
                  <TableRow>
                    <TableHead
                      scope="col"
                      className="sticky top-0 left-0 z-20 w-11 border-b bg-muted px-2 py-2 text-right align-top font-mono font-medium text-[11px] text-muted-foreground"
                    >
                      #
                    </TableHead>
                    {sheetData.headers.map((h) => {
                      const step = controller.sortedSteps.find(
                        (s) => s.columns.includes(h.name) && s.state !== "rejected",
                      );
                      const clickable = mode.columnClickAction !== "none";
                      const roleStyle = h.meaning?.role
                        ? (ROLE_CHIP_STYLE[h.meaning.role] ?? ROLE_CHIP_STYLE.other)
                        : null;
                      return (
                        <TableHead
                          key={h.name}
                          scope="col"
                          data-cursor={`col:${h.name}`}
                          onClick={clickable ? () => handleHeaderClick(h.name) : undefined}
                          title={h.meaning?.meaning ? `${h.name}: ${h.meaning.meaning}` : h.name}
                          className={cn(
                            "sticky top-0 z-10 min-w-32 border-b bg-muted px-3 py-2 text-left align-top font-semibold transition-colors",
                            clickable && "cursor-pointer hover:bg-accent",
                            h.name === target && "ring-2 ring-inset ring-amber-500",
                            h.highlight === "focus" && "bg-amber-500/12 shadow-[inset_0_-2px_0_var(--color-amber-500)]",
                            h.highlight === "scanning" && "bg-sky-500/12 shadow-[inset_0_-2px_0_var(--color-sky-500)]",
                            h.highlight === "added" &&
                              "bg-emerald-500/12 shadow-[inset_0_-2px_0_var(--color-emerald-500)]",
                            h.highlight === "removed" && "bg-rose-500/10 line-through opacity-75",
                            h.highlight === "forbidden" &&
                              "ds-stripes-forbidden shadow-[inset_0_-2px_0_var(--color-rose-500)]",
                            h.highlight === "predicted" && "bg-sky-500/12 shadow-[inset_0_-2px_0_var(--color-sky-500)]",
                          )}
                        >
                          <div className="flex items-center gap-1.5 whitespace-nowrap">
                            <span className="font-mono font-normal text-[10px] text-muted-foreground">{h.typeTag}</span>
                            <span className="truncate text-foreground">{h.name}</span>
                            {(h.highlight === "added" || step?.state === "proposed") && (
                              <Badge variant="outline">
                                {step?.state === "proposed" ? "Proposed" : "+ "} {step?.proposed_by ?? "Agent"}
                              </Badge>
                            )}
                            {h.highlight === "forbidden" && <Badge variant="outline">Locked</Badge>}
                            {h.locked && (
                              <Lock
                                className="size-3 shrink-0 text-muted-foreground"
                                aria-label="Locked until the outcome gate"
                              />
                            )}
                          </div>

                          <span
                            className={cn(
                              "mt-0.5 block truncate font-normal text-[11px]",
                              h.subTone === "amber" && "text-amber-700 dark:text-amber-400",
                              h.subTone === "sky" && "text-sky-700 dark:text-sky-400",
                              h.subTone === "rose" && "text-rose-700 dark:text-rose-400",
                              h.subTone === "emerald" && "text-emerald-700 dark:text-emerald-400",
                              h.subTone === "muted" && "text-muted-foreground",
                            )}
                          >
                            {h.subtext}
                          </span>

                          {/* 03 Understand & 09 Handoff: Dictionary / final role band */}
                          {(mode.headerBand === "dictionary" || mode.headerBand === "handoff_roles") && (
                            <div className="mt-1 flex flex-col gap-0.5 border-t border-border/60 pt-1 font-normal">
                              <div className="flex items-center gap-1">
                                {h.meaning ? (
                                  <Badge
                                    variant="secondary"
                                    className={cn(
                                      "inline-flex items-center gap-1 rounded px-1.5 py-px font-medium text-[10px] capitalize",
                                      roleStyle,
                                    )}
                                  >
                                    {h.meaning.confirmed_by && <Check className="size-2.5" aria-hidden="true" />}
                                    {h.meaning.role}
                                  </Badge>
                                ) : (
                                  <Badge
                                    variant="secondary"
                                    className="rounded bg-background/70 px-1.5 py-px text-[10px] text-muted-foreground"
                                  >
                                    unassigned
                                  </Badge>
                                )}
                                {h.meaning?.unit && (
                                  <span className="truncate font-mono text-[10px] text-muted-foreground">
                                    · {h.meaning.unit}
                                  </span>
                                )}
                              </div>
                              {mode.headerBand === "dictionary" && h.meaning?.meaning && (
                                <span className="max-w-44 truncate text-[10.5px] text-muted-foreground">
                                  {h.meaning.meaning}
                                </span>
                              )}
                            </div>
                          )}

                          {/* 04 Survey: Tiny distribution sparkline bars */}
                          {mode.headerBand === "sparkline" && h.sparkline && <MiniSparkline sparkline={h.sparkline} />}

                          {/* 07 Explore: Relation bar against permutation noise line once unlocked */}
                          {mode.headerBand === "outcome_gate" && h.outcomeRelation && (
                            <OutcomeRelationBar
                              relation={h.outcomeRelation}
                              lookLabel={`hypothesis · recorded look #${Math.max(1, recordedLooksCount)}`}
                            />
                          )}
                        </TableHead>
                      );
                    })}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sheetData.rows.map((row) => (
                    <TableRow
                      key={row.rowIndex}
                      className={cn(
                        "ds-land transition-colors",
                        row.cells.some((cell) => cell.tone === "focus_empty" || cell.tone === "odd") &&
                          "bg-amber-500/10",
                        row.dropped && "bg-rose-500/8 line-through opacity-55",
                      )}
                    >
                      <TableCell
                        className={cn(
                          "sticky left-0 z-10 border-b bg-card px-2 py-1.5 text-right font-mono text-[11px] text-muted-foreground",
                          sealed && exploratoryOnly && "shadow-[inset_3px_0_0_var(--color-sky-500)]",
                        )}
                      >
                        {row.rowNumber}
                      </TableCell>
                      {row.cells.map((cell) => (
                        <TableCell
                          key={cell.column}
                          title={cell.title}
                          className={cn(
                            "max-w-52 truncate whitespace-nowrap border-b px-3 py-1.5 transition-colors",
                            cell.column === target && "bg-amber-500/10",
                            cell.numeric ? "text-right font-mono" : "text-left",
                            cell.tone === "empty" && "bg-rose-500/12 text-rose-700 dark:text-rose-300",
                            cell.tone === "focus_empty" &&
                              "bg-amber-500/25 font-medium text-amber-900 dark:text-amber-200",
                            cell.tone === "odd" && "bg-amber-500/18 text-amber-900 dark:text-amber-200",
                            cell.tone === "focus" && "bg-amber-500/[0.05] text-foreground",
                            cell.tone === "scanning" && "bg-sky-500/10 text-foreground",
                            cell.tone === "locked" && "text-muted-foreground/70",
                            cell.tone === "diff_changed" && "bg-emerald-500/12 text-foreground",
                            cell.tone === "added" &&
                              "bg-emerald-500/12 font-mono text-emerald-700 dark:text-emerald-300",
                            cell.tone === "forbidden" && "ds-stripes-forbidden text-muted-foreground",
                            cell.outlined && "shadow-[inset_0_0_0_1.5px_var(--color-amber-500)]",
                          )}
                        >
                          {cell.tone === "diff_changed" && cell.oldValue !== undefined ? (
                            <span className="inline-flex items-center gap-1.5">
                              <del className="text-muted-foreground">{cell.oldValue}</del>
                              <span aria-hidden="true" className="text-muted-foreground">
                                →
                              </span>
                              <span className="font-medium text-emerald-700 dark:text-emerald-300">
                                {cell.displayValue}
                              </span>
                            </span>
                          ) : (
                            cell.displayValue
                          )}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              {previewRows.length === 0 && (
                <p className="px-4 py-6 text-center text-muted-foreground text-xs">
                  Preview rows are unavailable for this version; column metadata is shown in the headers above.
                </p>
              )}
            </>
          )}
        </div>
        {showSplit && <IntakeSplit key={datasetInfo?.versionId} controller={controller} />}
        {reviewing && progress.phases?.some((phase) => phase.key === "understand" && phase.state === "done") && (
          <div className="flex justify-end border-t p-3">
            <Button size="sm" onClick={() => onSelectPhase("survey")}>
              Continue to Survey
            </Button>
          </div>
        )}
      </div>

      {/* Secondary Inspector Dialog (per-column EDA chart, codebook/context, coverage, critique/compare, publish) */}
      <SheetInspectorDialog
        inspector={inspector}
        onClose={() => setInspector(null)}
        projectId={projectId}
        workspaceId={workspaceId}
        datasetId={datasetInfo?.datasetId}
        versionId={datasetInfo?.versionId}
        canWrite={canWrite}
        checked={checked}
        progress={progress}
        handoff={handoff}
        handoffLoading={handoffLoading}
        dictionary={dictionary}
        context={context}
        findings={allFindings}
        coverage={coverage}
        versions={versionsList}
        schemaColumns={schema?.columns ?? []}
        forbiddenColumns={forbiddenColumns}
        edaStory={edaStory}
        outcomeView={outcomeView}
        onSelectPhase={onSelectPhase}
        onRunEda={() => void handleRunEda()}
        edaRunning={edaRunning}
      />
    </div>
  );
}
