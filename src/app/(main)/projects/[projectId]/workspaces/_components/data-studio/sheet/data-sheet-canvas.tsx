"use client";

import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import {
  BarChart3,
  BookOpen,
  Check,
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
import { motion } from "motion/react";
import { toast } from "sonner";

import { SegmentedControl } from "@/components/affectui/segmented-control-clean";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cleanResourceStem, STACK_SOURCE_COLUMN } from "@/lib/api/services/dataset-package-schemas";
import { projectRefOf } from "@/lib/projects/project-ref";
import { projectUrl } from "@/lib/projects/project-url";

import { scrollGridToColumn } from "../../../../_components/dataset-sheet-utils";
import { AnimatedNumber } from "../../../../_components/run-studio/animated-number";
import { dataSteps, StudioStepPage } from "../../studio-steps";
import { addedColumns } from "../card-schema";
import { dswTone } from "../studio-tone";
import type { LiveThinkingStep, TimelineActor, TimelineItem } from "../timeline-reducer";
import { stepProposer, versionLabel } from "../workflow/phase-5-treat/treat-model";
import type { DerivedPhaseState, WorkflowPhaseKey } from "../workflow/types";
import { type DswCollectionPart, shortPartName } from "./collection-provenance";
import { ColumnReview } from "./column-review";
import { buildSourceAccentMap, DswCollectionBuiltFromStrip, DswRawResourcePreview } from "./dsw-collection-parts";
import {
  AgentSpotlightBadge,
  deriveLiveChoreography,
  FollowAgentBanner,
  LiveWorkstreamBanner,
  useChangedKeys,
} from "./live-agent-choreography";
import { isExploratoryLook } from "./outcome-intent";
import { PhaseSceneView } from "./phase-scene-view";
import { SheetInspectorDialog } from "./sheet-inspectors";
import type { ColumnSparkline, OutcomeRelationHeaderInfo } from "./sheet-model";
import type { DataSheetWorkspaceController } from "./use-data-sheet-workspace";

const numFmt = new Intl.NumberFormat("en-US");

const PHASE_META: Record<string, { purpose: string; orb: string }> = {
  choose: {
    purpose: "Pick the project dataset version this workspace will analyze.",
    orb: "sources",
  },
  intake: {
    purpose: "Run baseline quality checks and seal a holdout split before inspecting patterns.",
    orb: "split",
  },
  understand: {
    purpose:
      "Confirm what each column means, its unit, and which column is the outcome. Click any column header to edit.",
    orb: "roles",
  },
  survey: {
    purpose: "Inspect value distributions, missingness, and automated quality findings across every column.",
    orb: "profile",
  },
  diagnose: {
    purpose: "Separate real domain signals from data errors that need cleaning.",
    orb: "screening",
  },
  treat: {
    purpose: "Review proposed cleaning steps and preview cell diffs before creating a clean version.",
    orb: "repairs",
  },
  explore: {
    purpose: "Examine correlations, distributions, and predictors against the outcome.",
    orb: "searching",
  },
  verify: {
    purpose: "Review the cleaning results and see how you can use this dataset.",
    orb: "check",
  },
  handoff: {
    purpose: "Review which data you can use, what stays reserved and what to share with the Hypothesis stage.",
    orb: "card",
  },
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

function OutcomeRelationLabel({ relation, lookLabel }: { relation: OutcomeRelationHeaderInfo; lookLabel: string }) {
  let label = "Below noise";
  if (relation.aboveNoise) label = relation.unexpected ? "Unexpected · above noise" : "Above noise";
  if (relation.predicted) label = "Predicted · " + label;
  return (
    <span className="mt-1 block font-mono text-[10px] text-muted-foreground" title={lookLabel}>
      {label}
      {relation.pValueLabel && " · " + relation.pValueLabel}
    </span>
  );
}

/**
 * Shared Data Sheet Canvas powering Phases 02–09 (Intake through Handoff) + Checking.
 * Renders the compact scene line and masked preview data sheet with live column focus
 * and hover-preview marks driven by the Decision Card docked in the right chat rail.
 */
export function DataSheetCanvas({
  phaseStates,
  controller,
  source,
  activeActor = null,
  activeLiveStep = null,
  liveSteps,
  independentReview = false,
  workingPhase = null,
  pausedBanner = null,
  onFollowAgent,
}: {
  phaseStates: readonly DerivedPhaseState[];
  source?: TimelineItem;
  activeActor?: TimelineActor | null;
  activeLiveStep?: LiveThinkingStep | null;
  liveSteps?: readonly LiveThinkingStep[];
  independentReview?: boolean;
  workingPhase?: WorkflowPhaseKey | null;
  pausedBanner?: ReactNode;
  onFollowAgent?: (targetPhase?: WorkflowPhaseKey) => void;
  controller: DataSheetWorkspaceController;
}) {
  const gridRef = useRef<HTMLDivElement>(null);
  const tableStageRef = useRef<HTMLDivElement>(null);
  const [manualPhase, setManualPhase] = useState<WorkflowPhaseKey | null>(null);
  const [centerView, setCenterView] = useState<"scene" | "table">(() =>
    (controller.activePhase === "understand" && (controller.dictionary?.columns.length ?? 0) === 0) ||
    controller.activePhase === "treat"
      ? "table"
      : "scene",
  );
  const [sourceFileFilter, setSourceFileFilter] = useState<string>("__all__");
  const [sweepIdx, setSweepIdx] = useState<number | null>(null);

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
    datasetInfo,
    collectionProvenance,
    mode,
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
    verifyResult,
    versionsList,
    headVersion,
    sortedSteps,
    activeTreatStep,
    treatDiff,
    setSelectedStepId,
    allFindings,
    evaluatedFindings,
    activeProblemFindings,
    unclassifiedFindings,
    constraints,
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

  // A flag column changes no existing cell, so the summary names it.
  const newStepColumns = activeTreatStep
    ? addedColumns(controller.schema, [{ state: "approved", columns: activeTreatStep.columns }])
    : [];
  const reference =
    source?.kind === "tool_card"
      ? source.subtitle
      : source?.kind === "ask_question"
        ? source.question
        : source && "text" in source
          ? source.text
          : "";
  const words = new Set(reference.split(/[^\p{L}\p{N}_]+/u));
  const [inspectedColumn, setInspectedColumn] = useState<string | null>(null);
  const target = inspectedColumn ?? columns.find((name) => words.has(name)) ?? focusedColumn;
  const decisionText = [dockedDecision?.question, dockedDecision?.context].join(" ");
  const affected = dockedDecision
    ? columns.filter((name) => name === focusedColumn || (name.length > 2 && decisionText.includes(name)))
    : [];
  const inspectColumn = (name: string) => {
    setManualPhase(activePhase);
    setInspectedColumn(name);
    setCenterView("table");
    requestAnimationFrame(() => scrollGridToColumn(gridRef.current, name));
  };

  useEffect(() => {
    if (!actionError) return;
    const action = actionError.actions.find((entry) => entry.kind === "choose_data" || entry.kind === "open_seal");
    toast.error(actionError.message || actionError.title, {
      action: action && {
        label: action.label,
        onClick: () => (action.kind === "choose_data" ? onOpenAddData("library") : onOpenSeal()),
      },
    });
    setActionError(null);
  }, [actionError, setActionError, onOpenAddData, onOpenSeal]);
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

  const hasDecision = dockedDecision !== null;
  const liveWorking = isChecking || isScanningAnim || agentWorking || verifyRunning || edaRunning || independentReview;
  const isViewingWorkingPhase = Boolean(liveWorking && (!workingPhase || workingPhase === activePhase));
  const workingPhaseState = workingPhase ? phaseStates.find((p) => p.key === workingPhase) : null;
  const workingPhaseLabel = workingPhaseState
    ? `${String(workingPhaseState.phase).padStart(2, "0")} · ${workingPhaseState.title}`
    : "active step";
  const liveChoreography = useMemo(
    () =>
      deriveLiveChoreography({
        activePhase: workingPhase ?? activePhase,
        working: liveWorking,
        activeLiveStep,
        liveSteps,
        activeActor,
        fallbackAction: independentReview
          ? "Checking the dataset independently"
          : isChecking
            ? "Running dataset checks"
            : edaRunning
              ? "Computing exploratory analysis"
              : verifyRunning
                ? "Verifying clean dataset version"
                : "Working on this phase",
        columns,
      }),
    [
      activeActor,
      activeLiveStep,
      liveSteps,
      activePhase,
      columns,
      edaRunning,
      independentReview,
      isChecking,
      liveWorking,
      verifyRunning,
      workingPhase,
    ],
  );
  const dictChangeEntries = useMemo(
    () =>
      (dictionary?.columns ?? []).map((entry) => ({
        key: entry.column,
        sig: `${entry.role ?? ""}:${entry.meaning ?? ""}:${entry.unit ?? ""}:${entry.confirmed_by ?? ""}`,
      })),
    [dictionary?.columns],
  );
  const recentlyUpdatedColumns = useChangedKeys(dictChangeEntries, 1800);
  const archivedHandoff = activePhase === "handoff" && controller.studioSummary?.review?.publication.published;
  const hasPhaseScene =
    activePhase !== "intake" && activePhase !== "choose" && (checked || archivedHandoff) && !isChecking;
  const reviewing = activePhase === "understand" && centerView === "scene" && checked && !isChecking;
  const showingScene = hasPhaseScene && centerView === "scene";
  const showingTable = !showingScene;
  const liveStepCol = activeLiveStep
    ? (columns.find(
        (name) => activeLiveStep.label.includes(name) || (activeLiveStep.detail?.includes(name) ?? false),
      ) ?? null)
    : null;

  const [scanAnchor, setScanAnchor] = useState<string | null>(null);
  const sweepDoneRef = useRef<string | null>(null);
  // Single-pass column highlight sweep while the agent works on the CSV table (runs ONCE per phase, never loops)
  const sweepKey = `${workspaceId}:${activePhase}`;
  const shouldSweep =
    liveWorking &&
    showingTable &&
    !reducedMotion &&
    !isScanningAnim &&
    !liveStepCol &&
    columns.length > 0 &&
    sweepDoneRef.current !== sweepKey;
  useEffect(() => {
    if (!shouldSweep) {
      setSweepIdx(null);
      return;
    }
    let idx = 0;
    setSweepIdx(0);
    const timer = window.setInterval(() => {
      idx += 1;
      if (idx >= columns.length) {
        sweepDoneRef.current = sweepKey;
        setSweepIdx(null);
        window.clearInterval(timer);
        return;
      }
      setSweepIdx(idx);
    }, 650);
    return () => window.clearInterval(timer);
  }, [shouldSweep, columns.length, sweepKey]);

  const activeScanCol =
    showingTable && !reducedMotion
      ? isScanningAnim && scanningColumnIndex !== null
        ? (columns[scanningColumnIndex] ?? null)
        : liveWorking
          ? (liveStepCol ?? (sweepIdx !== null ? (columns[sweepIdx] ?? null) : null))
          : null
      : null;

  const { reviewTarget, setReviewTarget } = controller;
  useEffect(() => {
    if (!reviewTarget) return;
    if (activePhase !== "verify") {
      setReviewTarget(null);
      return;
    }
    if (centerView !== "scene") {
      setCenterView("scene");
      return;
    }
    const frame = requestAnimationFrame(() => {
      const grid = gridRef.current;
      const target =
        grid?.querySelector<HTMLElement>('[data-review-index="' + reviewTarget.index + '"]') ??
        grid?.querySelector<HTMLElement>("[data-agent-debate]");
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "center", behavior: reducedMotion ? "instant" : "smooth" });
      setReviewTarget(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [activePhase, centerView, reducedMotion, reviewTarget, setReviewTarget]);

  const describedCount = dictionary?.columns.length ?? 0;
  const hasDictionary = describedCount > 0;
  const dictionaryReady = hasDictionary && (columns.length === 0 || describedCount >= columns.length);
  const hasDictionaryRef = useRef(hasDictionary);
  hasDictionaryRef.current = hasDictionary;

  const phaseMeta = PHASE_META[activePhase] ?? PHASE_META.understand;
  useEffect(() => {
    setScanAnchor(null);
    setManualPhase(null);
    setInspectedColumn(null);
    setSourceFileFilter("__all__");
    setCenterView(
      (activePhase === "understand" && !hasDictionaryRef.current) || activePhase === "treat" ? "table" : "scene",
    );
  }, [activePhase]);

  useEffect(() => {
    if (activePhase !== "understand" || manualPhase === activePhase || isScanningAnim || centerView !== "table") return;
    if (dictionaryReady || (hasDictionary && !liveWorking)) {
      setScanAnchor(activeScanCol);
      sweepDoneRef.current = sweepKey;
      setCenterView("scene");
    }
  }, [
    activePhase,
    activeScanCol,
    centerView,
    dictionaryReady,
    hasDictionary,
    isScanningAnim,
    liveWorking,
    manualPhase,
    sweepKey,
  ]);

  // ---- Treat column-by-column sweep (Red error highlight -> Green fix transition) ----
  const treatUnfixedErrors = useMemo(
    () => evaluatedFindings.filter((item) => item.disposition.kind === "error_unfixed"),
    [evaluatedFindings],
  );
  const { treatErrorCols, treatTableWideErrors } = useMemo(() => {
    const threshold = Math.max(8, columns.length > 0 ? columns.length - 1 : 8);
    const colSet = new Set<string>();
    const tableWide: typeof treatUnfixedErrors = [];
    for (const item of treatUnfixedErrors) {
      const cols = item.finding.columns;
      if (cols.length === 0 || (columns.length > 0 && cols.length >= threshold)) {
        tableWide.push(item);
      } else {
        for (const c of cols) colSet.add(c);
      }
    }
    return {
      treatErrorCols: columns.filter((c) => colSet.has(c)),
      treatTableWideErrors: tableWide,
    };
  }, [treatUnfixedErrors, columns]);

  const treatDiffCols = useMemo(() => {
    if (!treatDiff?.hasSimulatedDiff) return [];
    const changedSet = new Set<string>();
    for (const row of sheetData.rows) {
      for (const cell of row.cells) {
        if (cell.tone === "diff_changed" || cell.tone === "added") {
          changedSet.add(cell.column);
        }
      }
    }
    for (const col of treatDiff.affectedColumns.keys()) {
      changedSet.add(col);
    }
    for (const col of activeTreatStep?.columns ?? []) {
      changedSet.add(col);
    }
    return sheetData.headers.map((h) => h.name).filter((name) => changedSet.has(name));
  }, [treatDiff, sheetData.rows, sheetData.headers, activeTreatStep]);

  const treatSweepMode: "fix" | "scan" = treatDiff?.hasSimulatedDiff ? "fix" : "scan";
  const treatAllCols = useMemo(() => sheetData.headers.map((h) => h.name), [sheetData.headers]);
  const treatTargetSet = useMemo(
    () => new Set(treatSweepMode === "fix" ? treatDiffCols : treatErrorCols),
    [treatSweepMode, treatDiffCols, treatErrorCols],
  );

  const [treatSweep, setTreatSweep] = useState<{
    mode: "fix" | "scan";
    cols: string[];
    colIdx: number;
    stage: "scanning" | "red" | "green";
    durationMs: number;
  } | null>(null);
  // Smoothly keep the actively scanned column in horizontal view (yield to manual Treat sweep)
  useEffect(() => {
    if (activeScanCol && showingTable && !treatSweep) {
      scrollGridToColumn(gridRef.current, activeScanCol);
    }
  }, [activeScanCol, showingTable, treatSweep]);
  const [laserRect, setLaserRect] = useState<{
    left: number;
    width: number;
    top: number;
    height: number;
  } | null>(null);
  const [treatSweepNonce, setTreatSweepNonce] = useState(0);
  const treatAutoSweptRef = useRef<string | null>(null);
  const treatLastNonceRef = useRef(0);
  const treatTimersRef = useRef<number[]>([]);

  const stopTreatSweep = () => {
    for (const id of treatTimersRef.current) window.clearTimeout(id);
    treatTimersRef.current = [];
    setTreatSweep(null);
  };

  const treatSweepAutoKey =
    activePhase === "treat" && showingTable && treatAllCols.length > 0
      ? `${workspaceId}:${activeTreatStep?.id ?? "none"}:${treatSweepMode}:${treatAllCols.join(",")}`
      : null;

  useEffect(() => {
    if (!treatSweepAutoKey || reducedMotion || treatAllCols.length === 0) {
      for (const id of treatTimersRef.current) window.clearTimeout(id);
      treatTimersRef.current = [];
      setTreatSweep(null);
      return;
    }
    const isManualReplay = treatSweepNonce !== treatLastNonceRef.current;
    // Only sweep the table when the user explicitly clicks "Replay fix" / "Scan table".
    // Never auto-hijack horizontal scroll when reopening or refreshing (F5) a workspace.
    if (!isManualReplay) {
      return;
    }
    treatAutoSweptRef.current = treatSweepAutoKey;
    treatLastNonceRef.current = treatSweepNonce;

    let cancelled = false;
    for (const id of treatTimersRef.current) window.clearTimeout(id);
    treatTimersRef.current = [];
    const colsSnapshot = [...treatAllCols];
    const targetSnapshot = new Set(treatTargetSet);
    const modeSnapshot = treatSweepMode;

    const schedule = (fn: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        if (!cancelled) fn();
      }, ms);
      treatTimersRef.current.push(id);
    };

    const runStep = (idx: number) => {
      if (cancelled) return;
      if (idx >= colsSnapshot.length) {
        setTreatSweep(null);
        return;
      }
      const col = colsSnapshot[idx];
      const isTarget = col ? targetSnapshot.has(col) : false;
      if (col) scrollGridToColumn(gridRef.current, col);

      if (!isTarget) {
        setTreatSweep({ mode: modeSnapshot, cols: colsSnapshot, colIdx: idx, stage: "scanning", durationMs: 1150 });
        schedule(() => runStep(idx + 1), 1250);
        return;
      }

      if (modeSnapshot === "fix") {
        setTreatSweep({ mode: "fix", cols: colsSnapshot, colIdx: idx, stage: "red", durationMs: 1550 });
        schedule(() => {
          setTreatSweep({ mode: "fix", cols: colsSnapshot, colIdx: idx, stage: "green", durationMs: 1850 });
          schedule(() => runStep(idx + 1), 2150);
        }, 1750);
      } else {
        setTreatSweep({ mode: "scan", cols: colsSnapshot, colIdx: idx, stage: "red", durationMs: 1800 });
        schedule(() => runStep(idx + 1), 2100);
      }
    };

    schedule(() => runStep(0), 220);

    return () => {
      cancelled = true;
      for (const id of treatTimersRef.current) window.clearTimeout(id);
      treatTimersRef.current = [];
    };
  }, [treatSweepAutoKey, treatSweepNonce, treatAllCols, treatTargetSet, treatSweepMode, reducedMotion]);

  // Measure the active column's exact visible bounds for the top-to-bottom laser scan overlay
  const activeLaserCol = treatSweep ? (treatSweep.cols[treatSweep.colIdx] ?? null) : null;
  useLayoutEffect(() => {
    if (!activeLaserCol || !gridRef.current || !tableStageRef.current) {
      setLaserRect(null);
      return;
    }
    const scroller = gridRef.current;
    const stage = tableStageRef.current;
    const headerCell = stage.querySelector<HTMLElement>(`th[data-cursor="col:${CSS.escape(activeLaserCol)}"]`);
    if (!headerCell) {
      setLaserRect(null);
      return;
    }
    const stageRect = stage.getBoundingClientRect();
    const cellRect = headerCell.getBoundingClientRect();
    const thead = stage.querySelector<HTMLElement>("thead");
    const headerHeight = thead?.offsetHeight ?? headerCell.offsetHeight;
    const bodyTop = headerHeight + scroller.scrollTop;
    const maxBodyHeight = Math.max(0, stage.offsetHeight - bodyTop);
    const visibleBodyHeight = Math.min(maxBodyHeight, Math.max(120, scroller.clientHeight - headerHeight));

    setLaserRect({
      left: cellRect.left - stageRect.left,
      width: cellRect.width,
      top: bodyTop,
      height: visibleBodyHeight,
    });
  }, [activeLaserCol]);

  // Collection provenance helpers for source chips highlight, raw-file preview, and stacked-file row filtering
  const provenanceScopeKey = collectionProvenance?.versionId ?? "";
  const [sourceHighlightState, setSourceHighlightState] = useState<{ scope: string; resource: string | null }>({
    scope: "",
    resource: null,
  });
  const [previewPartState, setPreviewPartState] = useState<{ scope: string; part: DswCollectionPart | null }>({
    scope: "",
    part: null,
  });
  const highlightedSourcePart =
    sourceHighlightState.scope === provenanceScopeKey ? sourceHighlightState.resource : null;
  const previewingPart = previewPartState.scope === provenanceScopeKey ? previewPartState.part : null;
  const setPreviewingPart = (part: DswCollectionPart | null) =>
    setPreviewPartState({ scope: provenanceScopeKey, part });

  const sourceAccentMap = useMemo(() => buildSourceAccentMap(collectionProvenance), [collectionProvenance]);
  const primaryResourceName = useMemo(
    () => collectionProvenance?.parts.find((part) => part.role === "primary")?.resourceName ?? null,
    [collectionProvenance],
  );
  const mainPartLabel = useMemo(() => {
    const main = collectionProvenance?.parts.find((part) => part.role === "primary");
    return main ? shortPartName(main.label) : "the main table";
  }, [collectionProvenance]);

  const columnResourceOf = (columnName: string): string | null => {
    if (!collectionProvenance) return null;
    return collectionProvenance.columnProvenance.get(columnName)?.resourceName ?? primaryResourceName;
  };

  const handleToggleSourcePart = (resourceName: string | null) => {
    setSourceHighlightState({ scope: provenanceScopeKey, resource: resourceName });
    if (!resourceName || !gridRef.current) return;
    const firstMatch = sheetData.headers.find((h) => columnResourceOf(h.name) === resourceName);
    if (firstMatch) {
      scrollGridToColumn(gridRef.current, firstMatch.name);
    }
  };

  const sourceFileColIdx = useMemo(() => columns.indexOf(STACK_SOURCE_COLUMN), [columns]);
  const stackFilterOptions = useMemo(() => {
    if (!collectionProvenance?.hasStackParts || sourceFileColIdx < 0) return [];
    const counts = new Map<string, number>();
    for (const row of previewRows) {
      const val = String(row[sourceFileColIdx] ?? "").trim();
      if (!val) continue;
      counts.set(val, (counts.get(val) ?? 0) + 1);
    }
    return collectionProvenance.parts
      .filter((p) => p.role === "primary" || p.role === "stack")
      .map((part) => {
        const previewCount =
          counts.get(part.resourceName) ?? counts.get(part.label) ?? counts.get(cleanResourceStem(part.label)) ?? 0;
        return {
          resourceName: part.resourceName,
          label: part.label,
          previewCount,
        };
      });
  }, [collectionProvenance, previewRows, sourceFileColIdx]);

  const filteredSheetRows = useMemo(() => {
    if (sourceFileFilter === "__all__" || sourceFileColIdx < 0 || !collectionProvenance?.hasStackParts) {
      return sheetData.rows;
    }
    const chosen = stackFilterOptions.find((opt) => opt.resourceName === sourceFileFilter);
    const accepted = new Set<string>([sourceFileFilter]);
    if (chosen) {
      accepted.add(chosen.label);
      accepted.add(cleanResourceStem(chosen.label));
    }
    return sheetData.rows.filter((row) => {
      const rawCell = previewRows[row.rowIndex]?.[sourceFileColIdx] ?? row.cells[sourceFileColIdx]?.displayValue;
      const raw = String(rawCell ?? "").trim();
      return accepted.has(raw);
    });
  }, [
    collectionProvenance?.hasStackParts,
    previewRows,
    sheetData.rows,
    sourceFileColIdx,
    sourceFileFilter,
    stackFilterOptions,
  ]);

  const activeFilterOption =
    sourceFileFilter !== "__all__"
      ? (stackFilterOptions.find((opt) => opt.resourceName === sourceFileFilter) ?? null)
      : null;

  const phaseSceneOptions = useMemo((): { value: "scene" | "table"; label: string }[] => {
    const base: { value: "scene" | "table"; label: string }[] =
      activePhase === "understand"
        ? [
            { value: "scene", label: "Dictionary" },
            { value: "table", label: "Data table" },
          ]
        : activePhase === "treat"
          ? [
              { value: "table", label: "Data table" },
              { value: "scene", label: "Recipe" },
            ]
          : activePhase === "handoff"
            ? [
                { value: "scene", label: "Datasheet" },
                { value: "table", label: "Data table" },
              ]
            : [
                { value: "scene", label: "Phase view" },
                { value: "table", label: "Data table" },
              ];
    return base;
  }, [activePhase]);

  return (
    <div className="@container relative flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <StudioStepPage
        onSelect={onSelectPhase}
        steps={dataSteps(phaseStates)}
        active={activePhase}
        title={title}
        purpose={phaseMeta.purpose}
        detail={activeDatasetName}
        actions={
          <>
            {activePhase === "understand" && (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => setInspector({ kind: "documents_context" })}
                className="h-7 whitespace-nowrap px-2 text-muted-foreground text-xs hover:text-foreground"
              >
                <BookOpen data-icon="inline-start" className="size-3" />
                Codebook
              </Button>
            )}
            {hasPhaseScene ? (
              <SegmentedControl<"scene" | "table">
                aria-label="Center workspace view"
                size="sm"
                value={showingTable ? "table" : "scene"}
                onChange={(next) => {
                  setManualPhase(activePhase);
                  setCenterView(next);
                }}
                options={phaseSceneOptions}
              />
            ) : null}
          </>
        }
      >
        {activePhase === "treat" && activeTreatStep && controller.activePreview && (
          <section
            data-dsw-reveal={"impact-" + activeTreatStep.id}
            aria-label="Proposed change impact"
            className="min-w-0 rounded-2xl border p-4"
          >
            <h3 className="mb-3 font-semibold text-sm">
              Before and after · {activeTreatStep.label || activeTreatStep.kind}
            </h3>
            <p className="text-muted-foreground text-sm">
              {controller.activePreview.part === "exploration" ? "Exploration rows" : "All rows"} ·{" "}
              {controller.activePreview.impact.rowsBefore ?? "—"} → {controller.activePreview.impact.rowsAfter ?? "—"}{" "}
              rows · {controller.activePreview.impact.cellsChanged} existing cells changed
              {newStepColumns.length > 0 &&
                ` · adds ${newStepColumns.length} ${newStepColumns.length === 1 ? "column" : "columns"}: ${newStepColumns.join(", ")}`}
            </p>
            <p className="mt-1 text-sm">
              {controller.activePreview.impact.findingsGone.length} findings expected to resolve ·{" "}
              {controller.activePreview.impact.findingsNew.length} new findings expected
            </p>
          </section>
        )}
        {liveWorking ? (
          isViewingWorkingPhase ? (
            <LiveWorkstreamBanner
              choreography={liveChoreography}
              onSelectColumn={inspectColumn}
              reducedMotion={reducedMotion}
            />
          ) : (
            <FollowAgentBanner
              choreography={liveChoreography}
              workingPhaseLabel={workingPhaseLabel}
              onFollow={() => {
                if (onFollowAgent) onFollowAgent(workingPhase ?? undefined);
                else if (workingPhase) onSelectPhase(workingPhase);
              }}
              reducedMotion={reducedMotion}
            />
          )
        ) : (
          pausedBanner
        )}
        {stats.length > 0 &&
          showingTable &&
          activePhase !== "treat" &&
          activePhase !== "intake" &&
          activePhase !== "understand" && (
            <dl className="grid w-full grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-2">
              {stats.map((s) => {
                const numeric = /^\d[\d,]*$/.test(s.value.trim()) ? Number(s.value.replaceAll(",", "")) : null;
                return (
                  <div
                    key={s.label}
                    className="flex flex-col rounded-xl border border-border/70 bg-secondary/50 px-3 py-2"
                  >
                    <dd className="font-mono font-semibold text-base text-foreground tabular-nums leading-tight">
                      {numeric !== null ? <AnimatedNumber value={numeric} duration={550} /> : s.value}
                    </dd>
                    <dt className="text-[11px] text-muted-foreground">{s.label}</dt>
                  </div>
                );
              })}
            </dl>
          )}

        {((affected.length > 0 && activePhase !== "treat" && !(showingScene && activePhase === "explore")) ||
          ((activePhase === "intake" || activePhase === "understand") && showingTable && checked)) && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-[11.5px]">
            {affected.length > 0 && activePhase !== "treat" && !(showingScene && activePhase === "explore") && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-muted-foreground">Related columns</span>
                {affected.map((name) => (
                  <Button
                    key={name}
                    size="xs"
                    variant={target === name && showingTable ? "secondary" : "ghost"}
                    className="h-6 max-w-full rounded-full border border-border bg-secondary/75 px-2.5 font-mono text-[11px] text-foreground hover:bg-secondary"
                    onClick={() => inspectColumn(name)}
                  >
                    <span className="truncate">{name}</span>
                  </Button>
                ))}
              </div>
            )}
            {(activePhase === "intake" || activePhase === "understand") && showingTable && checked && (
              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
                {[
                  { label: `${numFmt.format(totalRows)} rows`, done: totalRows > 0 },
                  { label: `${columns.length} cols`, done: columns.length > 0 },
                  {
                    label: sealed ? (exploratoryOnly ? "Explore only" : "Holdout sealed") : "Not sealed",
                    done: sealed,
                  },
                  {
                    label: `${activeProblemFindings.length} ${activeProblemFindings.length === 1 ? "finding" : "findings"}`,
                    done: checked,
                  },
                  {
                    label: `${dictionary?.columns.length ?? 0}/${columns.length} described`,
                    done: (dictionary?.columns.length ?? 0) > 0,
                  },
                ].map((item) => (
                  <span
                    key={item.label}
                    className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground tabular-nums"
                  >
                    {item.done ? (
                      <Check className="size-3 text-teal-700 dark:text-teal-400" aria-hidden="true" />
                    ) : (
                      <span className="size-1.5 rounded-full bg-muted-foreground/40" aria-hidden="true" />
                    )}
                    <span className={item.done ? "text-foreground/85" : undefined}>{item.label}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
        {actionNotice && (
          <div className="shrink-0">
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
                  className="h-auto cursor-pointer justify-start whitespace-normal rounded p-0.5 hover:bg-emerald-500/15"
                >
                  <X className="size-3" />
                </Button>
              </div>
            )}
          </div>
        )}

        {/* ===== MAIN CONTENT (clean paper surface, hairline rules instead of nested cards) ===== */}
        <div
          data-dsw-manual={manualPhase === activePhase}
          key={`${activePhase}-${showingScene ? "scene" : "grid"}`}
          className={cn(
            showingScene
              ? "relative flex flex-col"
              : "relative flex h-[68dvh] min-h-80 flex-col overflow-hidden rounded-2xl bg-card ring-1 ring-foreground/10",
          )}
        >
          {/* Compact 1-row Source Chips Strip + Popover for multi-file Data Package collections */}
          {showingTable && collectionProvenance && (
            <DswCollectionBuiltFromStrip
              provenance={collectionProvenance}
              totalRows={totalRows}
              totalColumns={columns.length}
              datasetHref={
                collectionProvenance.datasetId
                  ? projectUrl(projectRefOf(projectId), `/datasets/${collectionProvenance.datasetId}`)
                  : null
              }
              highlightedSource={previewingPart ? null : highlightedSourcePart}
              previewingPart={previewingPart}
              onToggleSource={handleToggleSourcePart}
              onPreviewPart={setPreviewingPart}
            />
          )}

          {/* Slim toolbar (only shown when viewing raw Data table or Intake/Choose, hidden during raw unjoined file preview) */}
          {showingTable && !previewingPart && (
            <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-3.5 py-2 text-xs text-muted-foreground">
              {!collectionProvenance && (
                <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-foreground">
                  <FileSpreadsheet className="size-3.5 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                  <span className="truncate">{activeDatasetName}</span>
                </span>
              )}

              <span className="truncate font-mono text-[11px] tabular-nums">
                {sourceFileFilter !== "__all__"
                  ? `${filteredSheetRows.length} of ${previewRows.length} preview rows`
                  : `${previewRows.length} of ${numFmt.format(totalRows)} rows`}
                {previewMaskingApplied ? " · masked" : ""}
              </span>

              {collectionProvenance?.hasStackParts && stackFilterOptions.length > 0 && (
                <div className="inline-flex items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground whitespace-nowrap">Rows from</span>
                  <Select value={sourceFileFilter} onValueChange={setSourceFileFilter}>
                    <SelectTrigger size="sm" aria-label="Filter rows by source file" className="h-6.5 text-xs">
                      <SelectValue placeholder="All files" />
                    </SelectTrigger>
                    <SelectContent position="popper">
                      <SelectGroup>
                        <SelectItem value="__all__">All files ({previewRows.length})</SelectItem>
                        {stackFilterOptions.map((opt) => (
                          <SelectItem key={opt.resourceName} value={opt.resourceName}>
                            {opt.label} ({opt.previewCount})
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
              )}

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

              {activePhase === "treat" && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {treatSweep ? (
                    <div className="inline-flex items-center gap-1">
                      <span
                        role="status"
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] transition-colors",
                          treatSweep.stage === "green"
                            ? "border-emerald-600/35 bg-emerald-500/12 text-emerald-800 dark:border-emerald-400/35 dark:text-emerald-300"
                            : treatSweep.stage === "red"
                              ? "border-rose-700/30 bg-rose-500/12 text-rose-800 dark:border-rose-400/35 dark:text-rose-300"
                              : "border-border bg-secondary/80 text-foreground/85",
                        )}
                      >
                        <span
                          className={cn(
                            "size-1.5 animate-pulse rounded-full",
                            treatSweep.stage === "green"
                              ? "bg-emerald-600 dark:bg-emerald-400"
                              : treatSweep.stage === "red"
                                ? "bg-rose-600 dark:bg-rose-400"
                                : "bg-sky-600 dark:bg-sky-400",
                          )}
                          aria-hidden="true"
                        />
                        <span>
                          {treatSweep.stage === "green"
                            ? "Fixing"
                            : treatSweep.stage === "red"
                              ? treatSweep.mode === "fix"
                                ? "Spotted"
                                : "Issue"
                              : "Scanning"}{" "}
                          {treatSweep.colIdx + 1}/{treatSweep.cols.length} · {treatSweep.cols[treatSweep.colIdx]}
                        </span>
                      </span>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={stopTreatSweep}
                        className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
                      >
                        Stop
                      </Button>
                    </div>
                  ) : (
                    <>
                      {sortedSteps.length === 0 && treatUnfixedErrors.length > 0 && (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-700/25 bg-rose-500/8 px-2 py-0.5 font-mono text-[10.5px] text-rose-800 dark:border-rose-400/30 dark:text-rose-300">
                          <span className="size-1.5 rounded-full bg-rose-700/80 dark:bg-rose-400" aria-hidden="true" />
                          {treatUnfixedErrors.length} {treatUnfixedErrors.length === 1 ? "error" : "errors"} queued
                        </span>
                      )}
                      {sortedSteps.length === 0 && treatTableWideErrors.length > 0 && (
                        <span className="inline-flex items-center rounded-full border border-border bg-secondary/75 px-2 py-0.5 text-[10.5px] text-foreground/80">
                          Table-wide: {treatTableWideErrors.map((e) => e.kindLabel).join(", ")}
                        </span>
                      )}
                      {!reducedMotion && treatAllCols.length > 0 && (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => setTreatSweepNonce((n) => n + 1)}
                          className="h-6.5 whitespace-nowrap px-2 text-xs"
                        >
                          <Play data-icon="inline-start" className="size-3" />
                          {treatSweepMode === "fix" ? "Replay fix" : "Scan table"}
                        </Button>
                      )}
                    </>
                  )}
                  {sortedSteps.length > 1 && (
                    <div className="inline-flex items-center gap-1">
                      {sortedSteps.slice(0, 4).map((step, i) => (
                        <Button
                          variant="ghost"
                          size="sm"
                          key={step.id}
                          data-dsw-reveal={step.id}
                          type="button"
                          onClick={() => setSelectedStepId(step.id)}
                          className={cn(
                            "h-6 cursor-pointer whitespace-nowrap rounded-md px-2 font-mono text-[11px] transition-colors",
                            activeTreatStep?.id === step.id
                              ? dswTone.selected
                              : "bg-muted text-muted-foreground hover:text-foreground",
                          )}
                        >
                          Step {i + 1}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {!showingScene && activePhase === "explore" && (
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

              {!showingScene && activePhase === "verify" && (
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
                          verifyVersionMode === ver ? dswTone.selected : "text-muted-foreground hover:text-foreground",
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

              {!showingScene && activePhase === "handoff" && (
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

              {/* Compact legend (only when viewing the raw Data table) */}
              {!showingScene && (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <span className="size-2.5 rounded-[2px] bg-rose-500/25" aria-hidden="true" />
                    missing
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="size-2.5 rounded-[2px] bg-amber-500/30" aria-hidden="true" />
                    odd value
                  </span>
                  {previewMaskingApplied && <span>[REDACTED] · masked</span>}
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
              )}
            </div>
          )}

          {/* Seal counts strip (honest split counts — backend does not expose per-row seal mask) */}
          {showingTable && showSealStrip && (
            <div
              data-dsw-reveal="seal"
              className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b bg-sky-500/[0.04] px-3.5 py-2 text-xs"
            >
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
                <span
                  data-dsw-bar="left"
                  aria-hidden="true"
                  className="flex h-2 w-28 overflow-hidden rounded-full bg-muted"
                >
                  <span
                    className="bg-teal-500/80 transition-all"
                    style={{ width: `${Math.round((1 - sealPreview.fraction) * 100)}%` }}
                  />
                  <span
                    className="ds-stripes bg-amber-500/45 transition-all"
                    style={{ width: `${Math.round(sealPreview.fraction * 100)}%` }}
                  />
                </span>
              )}
            </div>
          )}

          {/* Explore unlocked banner (table mode only) */}
          {showingTable && activePhase === "explore" && outcomeUnlocked && (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-sky-500/[0.05] px-3.5 py-1.5 text-xs">
              <span className="inline-flex items-center gap-1.5 text-sky-800 dark:text-sky-300">
                <Eye className="size-3.5" aria-hidden="true" />
                <b className="font-medium">Exploration · recorded look #{Math.max(1, recordedLooksCount)}</b>
                <span className="text-muted-foreground">· click any column header to open its EDA chart</span>
              </span>
              {outcomeView?.against_prediction && !isExploratoryLook(outcomeView.prediction) && (
                <span className="font-mono text-[11px] text-muted-foreground">
                  {outcomeView.against_prediction.beat_the_bar.length} expected &amp; beat bar ·{" "}
                  {outcomeView.against_prediction.not_expected.length} unexpected
                </span>
              )}
            </div>
          )}

          {/* Inline Read-only Preview for an unjoined file from the Sources popover */}
          {showingTable && previewingPart && collectionProvenance?.datasetId && collectionProvenance.versionId ? (
            <DswRawResourcePreview
              projectId={projectId}
              datasetId={collectionProvenance.datasetId}
              versionId={collectionProvenance.versionId}
              part={previewingPart}
              mainLabel={mainPartLabel}
              datasetHref={projectUrl(projectRefOf(projectId), `/datasets/${collectionProvenance.datasetId}`)}
              onBack={() => setPreviewingPart(null)}
            />
          ) : (
            <div
              ref={gridRef}
              className={cn(
                showingScene
                  ? "flex flex-col"
                  : "[&_[data-slot=table-container]]:overflow-visible min-h-0 flex-1 overflow-auto overscroll-contain",
              )}
            >
              {reviewing ? (
                <ColumnReview
                  controller={controller}
                  scanAnchor={scanAnchor}
                  liveAgent={isViewingWorkingPhase ? liveChoreography : undefined}
                />
              ) : showingScene ? (
                <PhaseSceneView
                  controller={controller}
                  liveAgent={isViewingWorkingPhase ? liveChoreography : undefined}
                  onInspectColumnInTable={inspectColumn}
                />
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
                <div
                  ref={tableStageRef}
                  data-dsw-reveal={activePhase === "intake" && previewRows.length ? "preview" : undefined}
                  className="relative w-max min-w-full"
                >
                  {/* Vertical top-to-bottom Laser Scan Beam overlay synced to the active column */}
                  {treatSweep && laserRect && laserRect.height > 0 && (
                    <div
                      aria-hidden="true"
                      style={{
                        left: laserRect.left,
                        width: laserRect.width,
                        top: laserRect.top,
                        height: laserRect.height,
                      }}
                      className="pointer-events-none absolute z-[5] overflow-hidden"
                    >
                      <motion.div
                        key={`${treatSweep.colIdx}-${treatSweep.stage}-${treatSweepNonce}`}
                        initial={{ y: -48, opacity: 0.95 }}
                        animate={{ y: laserRect.height, opacity: [0.95, 1, 1, 0] }}
                        transition={{
                          duration: treatSweep.durationMs / 1000,
                          ease: "linear",
                          times: [0, 0.08, 0.88, 1],
                        }}
                        className="absolute inset-x-0 top-0 h-12"
                      >
                        {/* Soft luminous trail behind the laser edge */}
                        <div
                          className={cn(
                            "h-full w-full bg-gradient-to-b from-transparent",
                            treatSweep.stage === "red"
                              ? "via-rose-500/14 to-rose-500/32"
                              : treatSweep.stage === "green"
                                ? "via-emerald-500/14 to-emerald-500/32"
                                : "via-sky-500/12 to-sky-500/28",
                          )}
                        />
                        {/* Razor-sharp laser line at the leading edge */}
                        <div
                          className={cn(
                            "h-[2px] w-full",
                            treatSweep.stage === "red"
                              ? "bg-rose-500 shadow-[0_0_10px_2px_rgba(225,29,72,0.55)]"
                              : treatSweep.stage === "green"
                                ? "bg-emerald-500 shadow-[0_0_10px_2px_rgba(16,185,129,0.55)]"
                                : "bg-sky-500 shadow-[0_0_10px_2px_rgba(14,165,233,0.5)]",
                          )}
                        />
                      </motion.div>
                    </div>
                  )}

                  <Table className="w-full border-separate border-spacing-0 text-[12.5px] tabular-nums">
                    <TableHeader>
                      <TableRow>
                        <TableHead
                          scope="col"
                          className="sticky top-0 left-0 z-30 w-11 border-b bg-muted px-2 py-2 text-right align-top font-mono font-medium text-[11px] text-muted-foreground"
                        >
                          #
                        </TableHead>
                        {sheetData.headers.map((h) => {
                          const colOrigin = collectionProvenance?.columnProvenance.get(h.name) ?? null;
                          const colResource = columnResourceOf(h.name);
                          const sourceAccent =
                            collectionProvenance?.hasLookupParts && colResource
                              ? (sourceAccentMap.get(colResource) ?? null)
                              : null;
                          const isSourceMatched =
                            highlightedSourcePart !== null && colResource === highlightedSourcePart;
                          const isSourceDimmed =
                            highlightedSourcePart !== null && colResource !== highlightedSourcePart;
                          const step = controller.sortedSteps.find(
                            (s) => s.columns.includes(h.name) && s.state !== "rejected",
                          );
                          const clickable = mode.columnClickAction !== "none";
                          const sweepPos = treatSweep ? treatSweep.cols.indexOf(h.name) : -1;
                          const isSweepActive = treatSweep !== null && sweepPos === treatSweep.colIdx;
                          const isSweepScanning = isSweepActive && treatSweep.stage === "scanning";
                          const isSweepRed = isSweepActive && treatSweep.stage === "red";
                          const isSweepGreen = isSweepActive && treatSweep.stage === "green";
                          const isSweepDoneFix =
                            treatSweep !== null &&
                            treatSweep.mode === "fix" &&
                            treatTargetSet.has(h.name) &&
                            sweepPos >= 0 &&
                            sweepPos < treatSweep.colIdx;
                          const isAgentSpotlit =
                            treatSweep === null &&
                            isViewingWorkingPhase &&
                            (liveChoreography.focusedColumns.includes(h.name) || h.name === activeScanCol);
                          const isRecentlyStamped = recentlyUpdatedColumns.has(h.name);
                          return (
                            <TableHead
                              key={h.name}
                              scope="col"
                              data-cursor={`col:${h.name}`}
                              tabIndex={clickable ? 0 : undefined}
                              onKeyDown={(event) => {
                                if (
                                  clickable &&
                                  event.target === event.currentTarget &&
                                  (event.key === "Enter" || event.key === " ")
                                ) {
                                  event.preventDefault();
                                  setInspectedColumn(h.name);
                                  handleHeaderClick(h.name);
                                }
                              }}
                              onClick={
                                clickable
                                  ? () => {
                                      setInspectedColumn(h.name);
                                      handleHeaderClick(h.name);
                                    }
                                  : undefined
                              }
                              title={[
                                h.meaning?.meaning
                                  ? `${h.name}${h.meaning.unit ? ` (${h.meaning.unit})` : ""}: ${h.meaning.meaning}`
                                  : h.name,
                                colOrigin?.tooltip,
                              ]
                                .filter(Boolean)
                                .join("\n")}
                              className={cn(
                                "sticky top-0 z-20 min-w-32 border-b bg-muted px-3 py-2 text-left align-top font-semibold transition-all duration-300",
                                sourceAccent?.topBorder,
                                isSourceMatched && sourceAccent?.headerBg,
                                isSourceDimmed && "[&>*]:opacity-35",
                                colOrigin && "border-l border-l-blue-500/20",
                                clickable && "cursor-pointer hover:bg-teal-100 dark:hover:bg-teal-950",
                                h.name === target && "ring-2 ring-inset ring-amber-500",
                                h.highlight === "focus" &&
                                  "bg-amber-50 shadow-[inset_0_-2px_0_var(--color-amber-500)] dark:bg-amber-950",
                                (h.highlight === "scanning" || isAgentSpotlit || isSweepScanning) &&
                                  (liveChoreography.actor === "critic" && isAgentSpotlit
                                    ? "bg-violet-50 shadow-[inset_0_-2px_0_var(--color-violet-500)] dark:bg-violet-950"
                                    : "bg-sky-50 shadow-[inset_0_-2px_0_var(--color-sky-500)] dark:bg-sky-950"),
                                isRecentlyStamped &&
                                  !isAgentSpotlit &&
                                  "bg-emerald-50 shadow-[inset_0_-2px_0_var(--color-emerald-500)] dark:bg-emerald-950",
                                isSweepRed &&
                                  "bg-rose-50 shadow-[inset_0_-2px_0_var(--color-rose-600)] dark:bg-rose-950",
                                isSweepGreen &&
                                  "bg-emerald-50 shadow-[inset_0_-2px_0_var(--color-emerald-600)] dark:bg-emerald-950",
                                isSweepDoneFix && "shadow-[inset_0_-2px_0_var(--color-emerald-500)]",
                                h.highlight === "added" &&
                                  "bg-emerald-50 shadow-[inset_0_-2px_0_var(--color-emerald-500)] dark:bg-emerald-950",
                                h.highlight === "removed" &&
                                  "bg-rose-50 text-muted-foreground line-through dark:bg-rose-950",
                                h.highlight === "forbidden" &&
                                  "ds-stripes-forbidden bg-muted shadow-[inset_0_-2px_0_var(--color-rose-500)]",
                                h.highlight === "predicted" &&
                                  "bg-sky-50 shadow-[inset_0_-2px_0_var(--color-sky-500)] dark:bg-sky-950",
                              )}
                            >
                              <div className="flex items-center gap-1.5 whitespace-nowrap">
                                <span className="font-mono font-normal text-[10px] text-muted-foreground">
                                  {h.typeTag}
                                </span>
                                <span className="truncate text-foreground">{h.name}</span>
                                {/* A column joined in from another file says which one. */}
                                {colOrigin && (
                                  <span className="shrink-0 rounded border border-border/70 bg-background/70 px-1 font-normal text-[9.5px] text-muted-foreground">
                                    from {shortPartName(colOrigin.partLabel)}
                                  </span>
                                )}
                                {isAgentSpotlit && <AgentSpotlightBadge actor={liveChoreography.actor} compact />}
                                {isRecentlyStamped && !isAgentSpotlit && (
                                  <Badge variant="outline" className={cn("h-4 px-1 text-[9px]", dswTone.complete)}>
                                    Updated
                                  </Badge>
                                )}
                                {(h.highlight === "added" || step?.state === "proposed") && (
                                  <Badge
                                    variant="outline"
                                    className={step?.state === "proposed" ? dswTone.attention : dswTone.complete}
                                  >
                                    {step?.state === "proposed" ? "Proposed" : "Added"} by{" "}
                                    {stepProposer(step?.proposed_by)}
                                  </Badge>
                                )}
                                {h.highlight === "forbidden" && (
                                  <Badge variant="outline" className={dswTone.rejected}>
                                    Locked
                                  </Badge>
                                )}
                                {h.locked && (
                                  <Lock
                                    className="size-3 shrink-0 text-muted-foreground"
                                    aria-label="Locked until the outcome gate"
                                  />
                                )}
                              </div>

                              {mode.headerBand === "dictionary" || mode.headerBand === "handoff_roles" ? (
                                <div className="mt-1 flex items-center gap-1 font-normal">
                                  {h.meaning ? (
                                    <span
                                      className={cn(
                                        "inline-flex items-center gap-1 font-mono text-[10.5px] lowercase",
                                        h.meaning.role === "outcome"
                                          ? "font-semibold text-slate-900 underline decoration-slate-400 underline-offset-2 dark:text-slate-100"
                                          : "text-muted-foreground",
                                      )}
                                    >
                                      {h.meaning.confirmed_by && (
                                        <Check
                                          className="size-2.5 text-teal-700 dark:text-teal-400"
                                          aria-hidden="true"
                                        />
                                      )}
                                      {h.meaning.role}
                                    </span>
                                  ) : (
                                    <span className="font-mono text-[10.5px] text-muted-foreground/70">unassigned</span>
                                  )}
                                </div>
                              ) : (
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
                              )}

                              {/* 04 Survey: Tiny distribution sparkline bars */}
                              {mode.headerBand === "sparkline" && h.sparkline && (
                                <MiniSparkline sparkline={h.sparkline} />
                              )}

                              {/* 07 Explore: Relation bar against permutation noise line once unlocked */}
                              {mode.headerBand === "outcome_gate" && h.outcomeRelation && (
                                <OutcomeRelationLabel
                                  relation={h.outcomeRelation}
                                  lookLabel={`Exploration · recorded look #${Math.max(1, recordedLooksCount)}`}
                                />
                              )}

                              {/* Live column scan underline sweep */}
                              {(h.highlight === "scanning" ||
                                (treatSweep === null && h.name === activeScanCol) ||
                                isSweepActive) && (
                                <span
                                  aria-hidden="true"
                                  className={cn(
                                    "pointer-events-none absolute inset-x-0 bottom-0 h-0.5",
                                    isSweepRed
                                      ? "bg-rose-600 dark:bg-rose-400"
                                      : isSweepGreen
                                        ? "bg-emerald-600 dark:bg-emerald-400"
                                        : "ds-scan-bar",
                                  )}
                                />
                              )}
                            </TableHead>
                          );
                        })}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredSheetRows.map((row) => (
                        <TableRow
                          key={row.rowIndex}
                          className={cn(
                            "transition-colors hover:bg-muted/30",
                            row.dropped && "bg-rose-500/8 line-through opacity-55",
                          )}
                        >
                          <TableCell
                            className={cn(
                              "sticky left-0 z-10 border-b bg-background px-2 py-1.5 text-right font-mono text-[11px] text-muted-foreground",
                              sealed && exploratoryOnly && "shadow-[inset_2px_0_0_var(--color-slate-400)]",
                            )}
                          >
                            {row.rowNumber}
                          </TableCell>
                          {row.cells.map((cell) => {
                            const cellResource = columnResourceOf(cell.column);
                            const cellSourceAccent =
                              collectionProvenance?.hasLookupParts && cellResource
                                ? (sourceAccentMap.get(cellResource) ?? null)
                                : null;
                            const isCellSourceMatched =
                              highlightedSourcePart !== null && cellResource === highlightedSourcePart;
                            const isCellSourceDimmed =
                              highlightedSourcePart !== null && cellResource !== highlightedSourcePart;
                            const isColScanning = treatSweep === null && cell.column === activeScanCol;
                            const cellSweepPos = treatSweep ? treatSweep.cols.indexOf(cell.column) : -1;
                            const isCellSweepActive = treatSweep !== null && cellSweepPos === treatSweep.colIdx;
                            const isCellSweepScanning = isCellSweepActive && treatSweep.stage === "scanning";
                            const isCellSweepPending = treatSweep !== null && cellSweepPos > treatSweep.colIdx;
                            const isFixRedPhase =
                              treatSweep?.mode === "fix" &&
                              cell.tone === "diff_changed" &&
                              (isCellSweepPending ||
                                (isCellSweepActive && (treatSweep.stage === "scanning" || treatSweep.stage === "red")));
                            const isFixGreenFlash =
                              treatSweep?.mode === "fix" &&
                              cell.tone === "diff_changed" &&
                              isCellSweepActive &&
                              treatSweep.stage === "green";
                            const isScanRedCol = isCellSweepActive && treatSweep.stage === "red";
                            const isScanDirtyCell =
                              isScanRedCol &&
                              (cell.tone === "odd" || cell.tone === "empty" || cell.tone === "focus_empty");
                            const staggerDelay =
                              isColScanning || isCellSweepActive
                                ? {
                                    transitionDelay: `${Math.round(
                                      (Math.min(row.rowIndex, 16) / 16) * ((treatSweep?.durationMs ?? 550) * 0.78),
                                    )}ms`,
                                  }
                                : undefined;

                            return (
                              <TableCell
                                key={cell.column}
                                title={cell.title}
                                style={staggerDelay}
                                className={cn(
                                  "max-w-52 truncate whitespace-nowrap border-b px-3 py-1.5 transition-all",
                                  isCellSweepActive ? "duration-500" : "duration-300",
                                  isCellSourceMatched && cellSourceAccent?.cellBg,
                                  isCellSourceDimmed && "opacity-35",
                                  cell.displayValue === "[REDACTED]" && "font-mono text-muted-foreground italic",
                                  cell.column === target && "bg-muted/50",
                                  (isColScanning || isCellSweepScanning) &&
                                    "border-x border-sky-500/20 bg-sky-500/[0.05] text-foreground",
                                  isScanRedCol && "border-x border-rose-500/20 bg-rose-500/[0.05]",
                                  isCellSweepActive &&
                                    treatSweep?.stage === "green" &&
                                    "border-x border-emerald-500/20 bg-emerald-500/[0.04]",
                                  cell.numeric ? "text-right font-mono" : "text-left",
                                  cell.tone === "empty" && "bg-rose-500/8 text-rose-700 dark:text-rose-300",
                                  cell.tone === "focus_empty" &&
                                    "bg-rose-500/15 font-medium text-rose-900 dark:text-rose-200",
                                  cell.tone === "odd" &&
                                    "underline decoration-amber-600/60 decoration-dotted underline-offset-2",
                                  isScanDirtyCell &&
                                    "bg-rose-500/20 font-medium text-rose-900 no-underline ring-1 ring-inset ring-rose-500/35 dark:bg-rose-500/25 dark:text-rose-200",
                                  cell.tone === "focus" && "bg-muted/35 text-foreground",
                                  cell.tone === "scanning" && "bg-slate-500/8 text-foreground",
                                  cell.tone === "locked" && "text-muted-foreground/70",
                                  cell.tone === "diff_changed" &&
                                    (isFixRedPhase
                                      ? "bg-rose-500/20 text-rose-900 ring-1 ring-inset ring-rose-500/35 dark:bg-rose-500/25 dark:text-rose-200"
                                      : isFixGreenFlash
                                        ? "bg-emerald-500/22 text-emerald-950 ring-1 ring-inset ring-emerald-500/40 dark:bg-emerald-500/25 dark:text-emerald-100"
                                        : "bg-emerald-500/12 text-foreground"),
                                  cell.tone === "added" && "bg-teal-500/10 font-mono text-teal-800 dark:text-teal-300",
                                  cell.tone === "forbidden" && "ds-stripes-forbidden text-muted-foreground",
                                  cell.outlined && "shadow-[inset_0_0_0_1.5px_var(--color-slate-600)]",
                                )}
                              >
                                {cell.tone === "diff_changed" && cell.oldValue !== undefined ? (
                                  isFixRedPhase ? (
                                    <del className="font-medium decoration-rose-600/70">{cell.oldValue}</del>
                                  ) : (
                                    <span className="inline-flex items-center gap-1.5">
                                      <del className="text-rose-700/75 dark:text-rose-300/75">{cell.oldValue}</del>
                                      <span aria-hidden="true" className="text-muted-foreground">
                                        →
                                      </span>
                                      <span className="font-medium text-emerald-700 dark:text-emerald-300">
                                        {cell.displayValue}
                                      </span>
                                    </span>
                                  )
                                ) : (
                                  cell.displayValue
                                )}
                              </TableCell>
                            );
                          })}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>

                  {previewRows.length === 0 ? (
                    <p className="sticky left-0 w-fit max-w-full px-4 py-6 text-muted-foreground text-xs">
                      Preview rows are unavailable for this version; column metadata is shown in the headers above.
                    </p>
                  ) : filteredSheetRows.length === 0 && activeFilterOption ? (
                    <div className="sticky left-0 flex w-fit max-w-full flex-wrap items-center gap-2.5 px-4 py-6 text-muted-foreground text-xs">
                      <span>
                        No rows from <strong className="font-medium text-foreground">{activeFilterOption.label}</strong>{" "}
                        appear in the first {previewRows.length} preview rows.
                      </span>
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          )}
        </div>
      </StudioStepPage>
      {/* Secondary Inspector Dialog (per-column EDA chart, codebook/context, coverage, critique/compare, publish) */}
      <SheetInspectorDialog
        inspector={inspector}
        onClose={() => setInspector(null)}
        projectId={projectId}
        workspaceId={workspaceId}
        datasetId={datasetInfo?.datasetId}
        versionId={datasetInfo?.versionId}
        datasetName={activeDatasetName}
        canWrite={canWrite}
        checked={checked}
        progress={progress}
        handoff={handoff}
        dictionary={dictionary}
        context={context}
        findings={allFindings}
        coverage={coverage}
        versions={versionsList}
        edaStory={edaStory}
        outcomeView={outcomeView}
        onRunEda={() => void handleRunEda()}
        edaRunning={edaRunning}
      />
    </div>
  );
}
