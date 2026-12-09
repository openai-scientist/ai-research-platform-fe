"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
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
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useApiQuery } from "@/hooks/use-api";
import type { WorkspaceDatasetInfo } from "@/hooks/use-data-studio";
import { useDswJob } from "@/hooks/use-dsw-job";
import {
  dswCardsKey,
  dswCoverageKey,
  dswTimingQuestionsKey,
  invalidateDswWorkspace,
  useDswContextQuery,
  useDswDictionaryQuery,
  useDswFindingsQuery,
} from "@/hooks/use-dsw-workflow";
import {
  type ChecksJobResult,
  COLUMN_ROLES,
  type ColumnRole,
  type DataHandoffDocument,
  type DataProgressResponse,
  dswDictionaryContextDocuments,
  dswEdaFeaturesPatternsOutcome,
  dswFindingsCoverageCardsCritique,
  dswHandoff,
  dswProgressPhase,
  dswStepsParamsVersions,
  dswVerifyCompare,
  type EdaStoryResult,
  type FindingStatus,
  type OutcomeViewResponse,
  type SealMethod,
  type StepPreviewResult,
  type VerificationResult,
  type VersionSchema,
} from "@/lib/api/services/dsw";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";

import {
  MAX_PREVIEW_ROWS,
  scrollGridToColumn,
  useDatasetVersionPreview,
} from "../../../../_components/dataset-sheet-utils";
import type { AddDataTab } from "../add-data-dialog";
import type { StudioInlineError } from "../data-studio-errors";
import { StudioErrorAlert } from "../studio-error-alert";
import type { ApprovalRequestItem, AskQuestionItem } from "../timeline-reducer";
import { formatFindingKind, isProblemFinding } from "../workflow/phase-4-diagnose/diagnose-model";
import { describeTreatError } from "../workflow/phase-5-treat/treat-errors";
import {
  currentVersionId,
  type PreviewSummary,
  parsePreview,
  sortSteps,
  stepKindLabel,
  versionLabel,
  withLatestRevision,
} from "../workflow/phase-5-treat/treat-model";
import { useTreatStepsQuery, useTreatVersionsQuery } from "../workflow/phase-5-treat/treat-queries";
import {
  describeEdaError,
  readCachedEdaStory,
  readCachedOutcomeView,
  writeCachedEdaStory,
  writeCachedOutcomeView,
} from "../workflow/phase-6-eda/eda-spec-parser";
import { englishVerdict, viewVerification } from "../workflow/phase-7-verify/verify-model";
import { describeHandoffError, partitionConstraints } from "../workflow/phase-8-handoff/handoff-helpers";
import type { WorkflowPhaseKey } from "../workflow/types";
import { describeDswError } from "../workflow/workflow-errors";
import {
  type DockedDecisionMetric,
  type DockedDecisionOption,
  type DockedDecisionSpec,
  SheetDecisionPanel,
} from "./sheet-decision-panel";
import { type ActiveSheetInspector, SheetInspectorDialog } from "./sheet-inspectors";
import {
  type ColumnSparkline,
  computeTreatDiff,
  deriveDiagnoseHoverPreview,
  deriveHoverPreviewFromAskOption,
  deriveSealHoverPreview,
  deriveSheetCells,
  deriveSheetMode,
  detectQuestionColumn,
  type OutcomeRelationHeaderInfo,
  type SheetHoverPreview,
} from "./sheet-model";

const numFmt = new Intl.NumberFormat("en-US");
const SILENT_CODES = ["DATA_REFUSED", "NOT_SEALED", "DATASET_FILE_MISSING", "PARENT_UNREADABLE", "NOT_FOUND"] as const;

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

export interface DataSheetCanvasProps {
  project: ProjectItem;
  workspace: ProjectWorkspace;
  canWrite: boolean;
  activePhase: WorkflowPhaseKey;
  isChecking: boolean;
  agentWorking: boolean;
  progress: DataProgressResponse;
  handoff: DataHandoffDocument | undefined;
  handoffLoading: boolean;
  datasetInfo: WorkspaceDatasetInfo | undefined;
  schema: VersionSchema | undefined;
  openAsk: AskQuestionItem | null;
  openApproval: ApprovalRequestItem | null;
  submittingCallId: string | null;
  onAnswerAsk: (
    callId: string,
    payload: { response: "choose" | "answer" | "clarify"; answer: string } | { response: "delegate" | "defer" },
  ) => void;
  onDecideApproval: (input: { callId: string; approve: boolean; prediction?: string; rejectReason?: string }) => void;
  onSelectPhase: (phase: WorkflowPhaseKey) => void;
  onOpenAddData: (tab?: AddDataTab) => void;
  onOpenSeal: () => void;
}

/**
 * Shared Data Sheet Canvas powering Phases 02–09 (Intake through Handoff) + Checking.
 * Follows the approved Studio4 layout:
 * - Compact scene line (mono eyebrow, serif Lora title, big mono stats on right)
 * - Masked preview data sheet with sticky typed headers, phase-adapted overlays, and live cell marks
 * - Frosted decision panel docked at the bottom of the sheet with hover preview + keys 1–3
 */
export function DataSheetCanvas({
  project,
  workspace,
  canWrite,
  activePhase,
  isChecking,
  agentWorking,
  progress,
  handoff,
  handoffLoading,
  datasetInfo,
  schema,
  openAsk,
  openApproval,
  submittingCallId,
  onAnswerAsk,
  onDecideApproval,
  onSelectPhase,
  onOpenAddData,
  onOpenSeal,
}: DataSheetCanvasProps) {
  const projectId = project.id;
  const workspaceId = workspace.id;
  const queryClient = useQueryClient();
  const gridRef = useRef<HTMLDivElement>(null);

  const checked = Boolean(progress.clean_version);
  const intakeItem = progress.phases.find((p) => p.key === "intake");
  const understandItem = progress.phases.find((p) => p.key === "understand");
  const exploreItem = progress.phases.find((p) => p.key === "explore");
  const sealed =
    intakeItem?.sealed === true || (intakeItem?.exit?.some((e) => e.key === "seal_decided" && e.met) ?? false);
  const exploratoryOnly = progress.constraints.some((c) => c.kind === "exploratory_only");
  const declaredOutcome =
    handoff?.outcome ??
    (typeof understandItem?.outcome === "string" && understandItem.outcome ? understandItem.outcome : null);
  const recordedLooksCount = typeof exploreItem?.outcome_looks === "number" ? exploreItem.outcome_looks : 0;

  const mode = useMemo(() => deriveSheetMode(activePhase, { checking: isChecking }), [activePhase, isChecking]);

  // Masked preview rows via shared dataset preview API (never reveals personal values, max 40 rows)
  const preview = useDatasetVersionPreview(
    projectId,
    datasetInfo?.datasetId,
    datasetInfo?.versionId,
    Boolean(datasetInfo?.datasetId && datasetInfo?.versionId),
  );

  // Core DSW phase data queries
  const dictionaryQuery = useDswDictionaryQuery(
    projectId,
    workspaceId,
    checked && (activePhase === "understand" || activePhase === "survey" || activePhase === "handoff"),
  );
  const contextQuery = useDswContextQuery(projectId, workspaceId, checked && activePhase === "understand");
  const findingsQuery = useDswFindingsQuery(
    projectId,
    workspaceId,
    checked &&
      (activePhase === "intake" || activePhase === "survey" || activePhase === "diagnose" || activePhase === "verify"),
  );
  const cardsQuery = useApiQuery(
    dswCardsKey(projectId, workspaceId),
    async (signal) => (await dswFindingsCoverageCardsCritique.getCards(projectId, workspaceId, signal)).data,
    {
      enabled: checked && (activePhase === "survey" || activePhase === "diagnose"),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );
  const coverageQuery = useApiQuery(
    dswCoverageKey(projectId, workspaceId),
    async (signal) => (await dswFindingsCoverageCardsCritique.getCoverage(projectId, workspaceId, signal)).data,
    {
      enabled: checked && (activePhase === "survey" || activePhase === "diagnose"),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );
  const stepsQuery = useTreatStepsQuery(
    projectId,
    workspaceId,
    checked && (activePhase === "treat" || activePhase === "verify"),
  );
  const versionsQuery = useTreatVersionsQuery(
    projectId,
    workspaceId,
    checked && (activePhase === "treat" || activePhase === "verify"),
  );
  const timingQuery = useApiQuery(
    dswTimingQuestionsKey(projectId, workspaceId),
    async (signal) => (await dswHandoff.getTimingQuestions(projectId, workspaceId, signal)).data,
    {
      enabled: checked && activePhase === "handoff",
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );

  // Reduced motion check
  const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Columns & masked preview rows (capped at MAX_PREVIEW_ROWS)
  const columns = useMemo(() => {
    if (preview.data?.columns?.length) return preview.data.columns;
    return (schema?.columns ?? []).map((c) => c.name);
  }, [preview.data?.columns, schema?.columns]);

  const previewRows = useMemo(() => (preview.data?.rows ?? []).slice(0, MAX_PREVIEW_ROWS), [preview.data?.rows]);

  const schemaTypes = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const c of schema?.columns ?? []) map.set(c.name, c.type);
    return map;
  }, [schema?.columns]);

  // Row landing & column scanning animation while checking or replaying Intake
  const [replayNonce, setReplayNonce] = useState(0);
  const [scanTick, setScanTick] = useState(999);
  const totalCols = columns.length;
  const totalPreviewRows = previewRows.length;
  const scanTarget = totalPreviewRows + totalCols;

  useEffect(() => {
    if (reducedMotion || (!isChecking && replayNonce === 0)) {
      setScanTick(999);
      return;
    }
    setScanTick(0);
    const id = window.setInterval(() => {
      setScanTick((prev) => {
        if (prev >= scanTarget + 2) {
          window.clearInterval(id);
          return prev;
        }
        return prev + 1;
      });
    }, 180);
    return () => window.clearInterval(id);
  }, [isChecking, reducedMotion, replayNonce, scanTarget]);

  const isScanningAnim = !reducedMotion && (isChecking || replayNonce > 0) && scanTick < scanTarget;
  const landedRows = isScanningAnim ? Math.min(totalPreviewRows, Math.max(1, scanTick + 1)) : totalPreviewRows;
  const scannedColumns = isScanningAnim
    ? Math.max(0, Math.min(totalCols, scanTick - Math.min(totalPreviewRows, 10)))
    : totalCols;
  const scanningColumnIndex =
    isScanningAnim && scannedColumns < totalCols && scanTick >= Math.min(totalPreviewRows, 10) ? scannedColumns : null;

  // Interactive UI states across phases
  const [hoverPreview, setHoverPreview] = useState<SheetHoverPreview | null>(null);
  const [inspector, setInspector] = useState<ActiveSheetInspector>(null);
  const [actionError, setActionError] = useState<StudioInlineError | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  // Seal state (Phase 02)
  const sealJob = useDswJob<ChecksJobResult>(projectId, workspaceId, { label: "Seal" });
  const [sealOutcomePick, setSealOutcomePick] = useState("");
  const [sealingBusy, setSealingBusy] = useState(false);

  // Understand column selection state (Phase 03)
  const [selectedUnderstandCol, setSelectedUnderstandCol] = useState<string | null>(null);
  const [understandBusy, setUnderstandBusy] = useState(false);

  // Diagnose state (Phase 05)
  const [diagnoseBusy, setDiagnoseBusy] = useState(false);
  const [localDiagnoseAnswers, setLocalDiagnoseAnswers] = useState<Map<string, FindingStatus>>(() => new Map());
  const [manualDiagnoseFindingId, setManualDiagnoseFindingId] = useState<string | null>(null);

  // Treat state (Phase 06)
  const revisionRef = useRef(1);
  const previewStepJob = useDswJob<StepPreviewResult>(projectId, workspaceId, { label: "Preview" });
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [stepPreviews, setStepPreviews] = useState<Record<string, PreviewSummary>>({});
  const [treatBusy, setTreatBusy] = useState(false);
  const [rejectingStep, setRejectingStep] = useState(false);
  const [rejectStepReason, setRejectStepReason] = useState("");

  // Explore state (Phase 07)
  const edaJob = useDswJob<EdaStoryResult>(projectId, workspaceId, { label: "EDA" });
  const [edaStory, setEdaStory] = useState<EdaStoryResult | null>(() =>
    readCachedEdaStory(workspaceId, progress.clean_version),
  );
  const [outcomeView, setOutcomeView] = useState<OutcomeViewResponse | null>(() =>
    readCachedOutcomeView(workspaceId, progress.clean_version),
  );
  const [predictedCols, setPredictedCols] = useState<Set<string>>(() => new Set());
  const [predictionNote, setPredictionNote] = useState("");
  const [openingOutcome, setOpeningOutcome] = useState(false);

  // Verify state (Phase 08)
  const verifyJob = useDswJob<VerificationResult>(projectId, workspaceId, { label: "Verification" });
  const [verifyVersionMode, setVerifyVersionMode] = useState<"v1" | "v2">("v2");
  const [verifyResult, setVerifyResult] = useState<VerificationResult | null>(null);

  // Handoff timing state (Phase 09)
  const [timingBusy, setTimingBusy] = useState(false);

  // Guided-mode prediction & reject inputs for agent approval_request
  const [approvalPrediction, setApprovalPrediction] = useState("");
  const [approvalRejecting, setApprovalRejecting] = useState(false);
  const [approvalRejectReason, setApprovalRejectReason] = useState("");

  useEffect(() => {
    setEdaStory(readCachedEdaStory(workspaceId, progress.clean_version));
    setOutcomeView(readCachedOutcomeView(workspaceId, progress.clean_version));
  }, [workspaceId, progress.clean_version]);

  // Clear transient hover/errors when switching phases or open decisions
  const resetContextKey = `${activePhase}:${openAsk?.callId ?? ""}:${openApproval?.callId ?? ""}`;
  useEffect(() => {
    void resetContextKey;
    setHoverPreview(null);
    setActionError(null);
    setActionNotice(null);
    setRejectingStep(false);
    setRejectStepReason("");
    setApprovalRejecting(false);
    setApprovalRejectReason("");
    setApprovalPrediction("");
  }, [resetContextKey]);

  const totalRows = schema?.rows ?? datasetInfo?.rows ?? handoff?.dataset_version.rows ?? previewRows.length;
  const totalColumnsCount =
    schema?.column_count ?? datasetInfo?.columns ?? handoff?.dataset_version.columns ?? columns.length;
  const outcomeUnlocked = recordedLooksCount > 0 || outcomeView !== null;

  const allFindings = findingsQuery.data ?? [];
  const activeProblemFindings = useMemo(
    () => allFindings.filter((f) => isProblemFinding(f) && f.source !== "rejected"),
    [allFindings],
  );
  const unclassifiedFindings = useMemo(
    () => activeProblemFindings.filter((f) => f.status === "unknown"),
    [activeProblemFindings],
  );

  // Build columnAnswers map from classified findings + local answers
  const columnAnswers = useMemo(() => {
    const map = new Map<string, FindingStatus>();
    for (const f of activeProblemFindings) {
      if (f.status !== "unknown") {
        for (const col of f.columns) {
          if (!map.has(col)) map.set(col, f.status);
        }
      }
    }
    for (const [col, status] of localDiagnoseAnswers) {
      map.set(col, status);
    }
    return map;
  }, [activeProblemFindings, localDiagnoseAnswers]);

  const sortedSteps = useMemo(() => sortSteps(stepsQuery.data ?? []), [stepsQuery.data]);
  const pendingSteps = useMemo(() => sortedSteps.filter((s) => s.state === "proposed"), [sortedSteps]);
  const approvedSteps = useMemo(() => sortedSteps.filter((s) => s.state === "approved"), [sortedSteps]);
  const activeTreatStep = useMemo(() => {
    if (selectedStepId) {
      const hit = sortedSteps.find((s) => s.id === selectedStepId);
      if (hit) return hit;
    }
    return pendingSteps[0] ?? sortedSteps[0] ?? null;
  }, [pendingSteps, selectedStepId, sortedSteps]);

  const treatDiff = useMemo(() => {
    if (activePhase === "treat") {
      const stepsToDiff = activeTreatStep ? [activeTreatStep] : approvedSteps;
      const previewSummary = activeTreatStep ? stepPreviews[activeTreatStep.id] : null;
      return computeTreatDiff(columns, previewRows, stepsToDiff, previewSummary?.impact ?? null);
    }
    if (activePhase === "verify" && verifyVersionMode === "v2") {
      return computeTreatDiff(columns, previewRows, approvedSteps);
    }
    return null;
  }, [activePhase, activeTreatStep, approvedSteps, columns, previewRows, stepPreviews, verifyVersionMode]);

  // Open timing question for Handoff
  const openTimingQuestions = useMemo(
    () => (timingQuery.data ?? []).filter((q) => !q.withheld && q.answer === null && q.column),
    [timingQuery.data],
  );
  const activeTimingQuestion = openTimingQuestions[0] ?? null;

  // Active Diagnose finding
  const activeDiagnoseFinding = useMemo(() => {
    if (manualDiagnoseFindingId) {
      const found = unclassifiedFindings.find((f) => f.id === manualDiagnoseFindingId);
      if (found) return found;
    }
    return unclassifiedFindings[0] ?? null;
  }, [manualDiagnoseFindingId, unclassifiedFindings]);

  // Detect focused column (priority: open agent decision -> phase-native active decision -> user selection)
  const agentAskColumn = useMemo(
    () => (openAsk ? detectQuestionColumn(openAsk.question, openAsk.contextSeen, columns) : null),
    [columns, openAsk],
  );
  const agentApprovalColumn = useMemo(
    () => (openApproval ? detectQuestionColumn(openApproval.title, openApproval.why, columns) : null),
    [columns, openApproval],
  );

  const focusedColumn = useMemo(() => {
    if (agentAskColumn) return agentAskColumn;
    if (agentApprovalColumn) return agentApprovalColumn;
    if (activePhase === "diagnose" && activeDiagnoseFinding?.columns[0]) return activeDiagnoseFinding.columns[0];
    if (activePhase === "understand" && selectedUnderstandCol) return selectedUnderstandCol;
    if (activePhase === "treat" && activeTreatStep?.columns[0]) return activeTreatStep.columns[0];
    if (activePhase === "handoff" && activeTimingQuestion?.column) return activeTimingQuestion.column;
    return null;
  }, [
    activeDiagnoseFinding,
    activePhase,
    activeTimingQuestion,
    activeTreatStep,
    agentApprovalColumn,
    agentAskColumn,
    selectedUnderstandCol,
  ]);

  // Smoothly scroll focused or scanning column into view
  useEffect(() => {
    if (focusedColumn) {
      scrollGridToColumn(gridRef.current, focusedColumn);
    }
  }, [focusedColumn]);

  useEffect(() => {
    if (scanningColumnIndex !== null && columns[scanningColumnIndex]) {
      scrollGridToColumn(gridRef.current, columns[scanningColumnIndex]);
    }
  }, [columns, scanningColumnIndex]);

  // Derive every header & cell through the pure sheet model
  const constraints = handoff?.constraints ?? progress.constraints;
  const { forbiddenColumns } = useMemo(() => partitionConstraints(constraints), [constraints]);

  const sheetData = useMemo(
    () =>
      deriveSheetCells({
        columns,
        schemaTypes,
        rows: previewRows,
        mode,
        declaredOutcome,
        outcomeUnlocked,
        findings: allFindings,
        dictionary: dictionaryQuery.data?.columns ?? [],
        constraints,
        scannedColumns,
        scanningColumnIndex,
        landedRows,
        focusedColumn,
        hoverPreview,
        columnAnswers,
        treatDiff,
        predictedColumns: predictedCols,
        outcomeView,
      }),
    [
      allFindings,
      columnAnswers,
      columns,
      constraints,
      declaredOutcome,
      dictionaryQuery.data?.columns,
      focusedColumn,
      hoverPreview,
      landedRows,
      mode,
      outcomeUnlocked,
      outcomeView,
      predictedCols,
      previewRows,
      scannedColumns,
      scanningColumnIndex,
      schemaTypes,
      treatDiff,
    ],
  );

  // ---- Action handlers (all guarded by canWrite, surfacing errors inline via StudioErrorAlert) ----

  const handleRunSeal = useCallback(
    async (method: SealMethod, fraction: number) => {
      if (!canWrite || sealingBusy || sealJob.isRunning) return;
      const targetOutcome = declaredOutcome ?? (sealOutcomePick || null);
      if (!targetOutcome) {
        onOpenSeal();
        return;
      }
      setSealingBusy(true);
      setActionError(null);
      setActionNotice(null);
      try {
        if (!declaredOutcome) {
          await dswProgressPhase.declareOutcome(projectId, workspaceId, targetOutcome);
        }
        const timeCols = columns.filter((c) => schemaTypes.get(c) === "datetime");
        await sealJob.start(() =>
          dswProgressPhase.seal(projectId, workspaceId, {
            method,
            fraction: method === "none" ? 0 : fraction,
            columns: method === "by_time" && timeCols[0] ? [timeCols[0]] : [],
          }),
        );
        setActionNotice(
          method === "none"
            ? "Exploratory-only recorded · all rows readable."
            : `Confirmation rows sealed (${Math.round(fraction * 100)}%).`,
        );
        await invalidateDswWorkspace(queryClient, projectId, workspaceId);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setActionError(describeDswError(err, { area: "seal", projectId, datasetId: datasetInfo?.datasetId }));
      } finally {
        setSealingBusy(false);
      }
    },
    [
      canWrite,
      columns,
      datasetInfo?.datasetId,
      declaredOutcome,
      onOpenSeal,
      projectId,
      queryClient,
      schemaTypes,
      sealJob,
      sealOutcomePick,
      sealingBusy,
      workspaceId,
    ],
  );

  const handleDeclareOutcomeFromHeader = useCallback(
    async (column: string) => {
      if (!canWrite || understandBusy) return;
      setUnderstandBusy(true);
      setActionError(null);
      setActionNotice(null);
      try {
        await dswProgressPhase.declareOutcome(projectId, workspaceId, column);
        setActionNotice(`Outcome column declared: ${column}.`);
        setSelectedUnderstandCol(null);
        await invalidateDswWorkspace(queryClient, projectId, workspaceId);
      } catch (err) {
        setActionError(describeDswError(err, { area: "outcome", projectId, datasetId: datasetInfo?.datasetId }));
      } finally {
        setUnderstandBusy(false);
      }
    },
    [canWrite, datasetInfo?.datasetId, projectId, queryClient, understandBusy, workspaceId],
  );

  const handleConfirmRole = useCallback(
    async (column: string, role: ColumnRole) => {
      if (!canWrite || understandBusy) return;
      setUnderstandBusy(true);
      setActionError(null);
      setActionNotice(null);
      try {
        const res = await dswDictionaryContextDocuments.confirmColumnRole(projectId, workspaceId, column, role);
        setActionNotice(`Confirmed ${column} as ${res.data.role}.`);
        setSelectedUnderstandCol(null);
        await invalidateDswWorkspace(queryClient, projectId, workspaceId);
      } catch (err) {
        setActionError(describeDswError(err, { area: "dictionary", projectId, datasetId: datasetInfo?.datasetId }));
      } finally {
        setUnderstandBusy(false);
      }
    },
    [canWrite, datasetInfo?.datasetId, projectId, queryClient, understandBusy, workspaceId],
  );

  const handleClassifyFinding = useCallback(
    async (findingId: string, column: string | null, status: FindingStatus, reason: string) => {
      if (!canWrite || diagnoseBusy) return;
      setDiagnoseBusy(true);
      setActionError(null);
      setActionNotice(null);
      try {
        await dswFindingsCoverageCardsCritique.classifyFinding(projectId, workspaceId, findingId, {
          status,
          reason,
        });
        if (column) {
          setLocalDiagnoseAnswers((prev) => {
            const next = new Map(prev);
            next.set(column, status);
            return next;
          });
        }
        setManualDiagnoseFindingId(null);
        setActionNotice(
          column
            ? `${column} marked as ${status === "error" ? "error · fix in Treat" : status === "signal" ? "signal · kept" : "limitation"}.`
            : `Finding classified as ${status}.`,
        );
        await invalidateDswWorkspace(queryClient, projectId, workspaceId);
      } catch (err) {
        setActionError(describeDswError(err, { area: "checks", projectId, datasetId: datasetInfo?.datasetId }));
      } finally {
        setDiagnoseBusy(false);
      }
    },
    [canWrite, datasetInfo?.datasetId, diagnoseBusy, projectId, queryClient, workspaceId],
  );

  const handlePreviewStep = useCallback(
    async (stepId: string) => {
      if (!canWrite || previewStepJob.isRunning) return;
      setActionError(null);
      try {
        const result = await previewStepJob.start(() =>
          dswStepsParamsVersions.previewStep(projectId, workspaceId, stepId),
        );
        setStepPreviews((prev) => ({ ...prev, [stepId]: parsePreview(result) }));
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setActionError(describeTreatError(err, { area: "preview", projectId, datasetId: datasetInfo?.datasetId }));
      }
    },
    [canWrite, datasetInfo?.datasetId, previewStepJob, projectId, workspaceId],
  );

  const handleDecideStep = useCallback(
    async (stepId: string, decision: "approve" | "reject", reason: string) => {
      if (!canWrite || treatBusy) return;
      setTreatBusy(true);
      setActionError(null);
      setActionNotice(null);
      try {
        const revision = await withLatestRevision(revisionRef.current, (number) =>
          decision === "approve"
            ? dswStepsParamsVersions
                .approveRevisionStep(projectId, workspaceId, number, stepId, { reason: reason || null })
                .then((res) => res.data)
            : dswStepsParamsVersions
                .rejectRevisionStep(projectId, workspaceId, number, stepId, {
                  reason: reason.trim() || "Rejected from data sheet review.",
                })
                .then((res) => res.data),
        );
        revisionRef.current = revision.number;
        setRejectingStep(false);
        setRejectStepReason("");
        setActionNotice(
          decision === "approve" ? "Step approved · clean version rebuilt." : "Step rejected and recorded.",
        );
        await invalidateDswWorkspace(queryClient, projectId, workspaceId);
      } catch (err) {
        setActionError(describeTreatError(err, { area: decision, projectId, datasetId: datasetInfo?.datasetId }));
      } finally {
        setTreatBusy(false);
      }
    },
    [canWrite, datasetInfo?.datasetId, projectId, queryClient, treatBusy, workspaceId],
  );

  const handleRunEda = useCallback(async () => {
    if (!canWrite || !checked || edaJob.isRunning) return;
    setActionError(null);
    try {
      const result = await edaJob.start(() => dswEdaFeaturesPatternsOutcome.runEda(projectId, workspaceId));
      setEdaStory(result);
      writeCachedEdaStory(workspaceId, progress.clean_version, result);
      await invalidateDswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setActionError(describeEdaError(err, { area: "eda", projectId, datasetId: datasetInfo?.datasetId }));
    }
  }, [canWrite, checked, datasetInfo?.datasetId, edaJob, progress.clean_version, projectId, queryClient, workspaceId]);

  const handleOpenOutcomeGate = useCallback(async () => {
    if (!canWrite || !checked || openingOutcome) return;
    const expected = [...predictedCols];
    if (expected.length === 0 && !predictionNote.trim()) return;
    setOpeningOutcome(true);
    setActionError(null);
    try {
      const res = await dswEdaFeaturesPatternsOutcome.showOutcome(projectId, workspaceId, {
        expected,
        note: predictionNote.trim() || null,
      });
      setOutcomeView(res.data);
      writeCachedOutcomeView(workspaceId, progress.clean_version, res.data);
      setActionNotice(`Outcome unlocked · recorded look ${res.data.look}.`);
      await invalidateDswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      setActionError(describeEdaError(err, { area: "outcome", projectId, datasetId: datasetInfo?.datasetId }));
    } finally {
      setOpeningOutcome(false);
    }
  }, [
    canWrite,
    checked,
    datasetInfo?.datasetId,
    openingOutcome,
    predictedCols,
    predictionNote,
    progress.clean_version,
    projectId,
    queryClient,
    workspaceId,
  ]);

  const handleRunVerify = useCallback(async () => {
    if (!canWrite || verifyJob.isRunning) return;
    setActionError(null);
    try {
      const done = await verifyJob.start(() => dswVerifyCompare.verify(projectId, workspaceId, {}));
      setVerifyResult(done);
      await invalidateDswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setActionError(describeTreatError(err, { area: "verify", projectId, datasetId: datasetInfo?.datasetId }));
    }
  }, [canWrite, datasetInfo?.datasetId, projectId, queryClient, verifyJob, workspaceId]);

  const handleAnswerTiming = useCallback(
    async (column: string, knownBefore: boolean) => {
      if (!canWrite || timingBusy) return;
      setTimingBusy(true);
      setActionError(null);
      try {
        await dswHandoff.answerTiming(projectId, workspaceId, {
          column,
          known_before: knownBefore,
          reason: knownBefore
            ? "Confirmed known before the outcome is observed."
            : "Observed after the outcome; forbidden as a predictor.",
        });
        setActionNotice(
          knownBefore ? `${column} confirmed known before outcome.` : `${column} marked forbidden (post-outcome).`,
        );
        await invalidateDswWorkspace(queryClient, projectId, workspaceId);
      } catch (err) {
        setActionError(describeHandoffError(err, { area: "answer", projectId, datasetId: datasetInfo?.datasetId }));
      } finally {
        setTimingBusy(false);
      }
    },
    [canWrite, datasetInfo?.datasetId, projectId, queryClient, timingBusy, workspaceId],
  );

  // ---- Build Docked Decision Panel (priority: open agent decision -> phase-native decision) ----
  const dockedDecision = useMemo<DockedDecisionSpec | null>(() => {
    // 1. Open agent `ask_researcher` question (writes via existing /sessions/{sid}/approvals)
    if (openAsk) {
      const actorName = openAsk.actor === "steward" ? "Steward" : openAsk.actor === "critic" ? "Critic" : "Data agent";
      const phaseLabel = activePhase.charAt(0).toUpperCase() + activePhase.slice(1);
      const opts: DockedDecisionOption[] = openAsk.options.slice(0, 4).map((opt, idx) => ({
        id: `ask-opt-${idx}`,
        label: opt.label,
        consequence: opt.consequence,
        recommended: opt.recommended,
        hoverPreview: deriveHoverPreviewFromAskOption({
          optionLabel: opt.label,
          optionConsequence: opt.consequence,
          targetColumn: agentAskColumn,
          phase: activePhase,
          totalRows,
        }),
        onPick: () => onAnswerAsk(openAsk.callId, { response: "choose", answer: opt.label }),
      }));

      const allowsDelegate = openAsk.responses.includes("delegate");
      const allowsDefer = openAsk.responses.includes("defer");

      return {
        id: openAsk.callId,
        kicker: `${actorName} asks you · ${phaseLabel}`,
        counter: openAsk.questionKind ? openAsk.questionKind.replaceAll("_", " ") : undefined,
        question: openAsk.question,
        context: openAsk.contextSeen ?? openAsk.explanation,
        options: opts,
        submitting: submittingCallId === openAsk.callId,
        footerActions:
          allowsDelegate || allowsDefer ? (
            <div className="flex flex-wrap items-center gap-2">
              {allowsDelegate && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={submittingCallId === openAsk.callId}
                  onClick={() => onAnswerAsk(openAsk.callId, { response: "delegate" })}
                >
                  I don&apos;t know (safe default)
                </Button>
              )}
              {allowsDefer && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={submittingCallId === openAsk.callId}
                  onClick={() => onAnswerAsk(openAsk.callId, { response: "defer" })}
                >
                  Later
                </Button>
              )}
              <span className="text-[11px] text-muted-foreground">Or type your own answer in the chat composer →</span>
            </div>
          ) : (
            <span className="text-[11px] text-muted-foreground">
              Or answer in your own words in the chat composer →
            </span>
          ),
      };
    }

    // 2. Open agent `approval_request` (writes via existing /sessions/{sid}/approvals)
    if (openApproval) {
      const actorName =
        openApproval.actor === "steward" ? "Steward" : openApproval.actor === "critic" ? "Critic" : "Data agent";
      const isBudget = openApproval.reason === "budget";
      const approveDisabled = openApproval.needsPrediction && !approvalPrediction.trim();
      const metrics: DockedDecisionMetric[] = openApproval.preview?.metrics ?? [];

      const opts: DockedDecisionOption[] = [
        {
          id: "approve",
          label: isBudget ? "Continue" : "Approve",
          consequence: isBudget ? "Resume the agent turn" : "Apply this change and record it in the recipe",
          recommended: true,
          disabled: approveDisabled,
          hoverPreview: activeTreatStep ? { kind: "treat", stepId: activeTreatStep.id, action: "approve" } : null,
          onPick: () =>
            onDecideApproval({
              callId: openApproval.callId,
              approve: true,
              prediction: approvalPrediction.trim() || undefined,
            }),
        },
        {
          id: "reject",
          label: approvalRejecting ? "Confirm reject" : "Reject",
          consequence: approvalRejecting ? "Reject and tell the agent why" : "Keep the table unchanged",
          tone: "destructive",
          hoverPreview: activeTreatStep ? { kind: "treat", stepId: activeTreatStep.id, action: "reject" } : null,
          onPick: () => {
            if (!approvalRejecting) {
              setApprovalRejecting(true);
              return;
            }
            onDecideApproval({
              callId: openApproval.callId,
              approve: false,
              rejectReason: approvalRejectReason.trim() || undefined,
            });
          },
        },
      ];

      return {
        id: openApproval.callId,
        kicker: `${actorName} asks for approval`,
        counter: isBudget ? "budget pause" : openApproval.tool.replaceAll("_", " "),
        question: isBudget ? "Turn paused: project budget reached" : openApproval.title,
        context: openApproval.why,
        metrics,
        options: opts,
        submitting: submittingCallId === openApproval.callId,
        extraControls:
          openApproval.needsPrediction || approvalRejecting ? (
            <div className="flex flex-col gap-2">
              {openApproval.needsPrediction && (
                <Input
                  value={approvalPrediction}
                  onChange={(e) => setApprovalPrediction(e.target.value)}
                  placeholder="Guided mode: state what you expect to happen before approving…"
                  aria-label="Prediction before approving"
                  className="h-8 bg-background text-xs"
                />
              )}
              {approvalRejecting && (
                <Input
                  value={approvalRejectReason}
                  onChange={(e) => setApprovalRejectReason(e.target.value)}
                  placeholder="Optional reason for rejecting…"
                  aria-label="Reason for rejecting"
                  className="h-8 bg-background text-xs"
                />
              )}
            </div>
          ) : undefined,
      };
    }

    if (isChecking || !checked) return null;

    // 3. Phase 02 Intake: Seal decision on the sheet when unsealed
    if (activePhase === "intake" && !sealed) {
      const hasTimeCol = columns.some((c) => schemaTypes.get(c) === "datetime");
      const randomCounts = deriveSealHoverPreview(totalRows, "random", 0.3);
      const timeCounts = deriveSealHoverPreview(totalRows, "by_time", 0.3);
      const noneCounts = deriveSealHoverPreview(totalRows, "none", 0);
      const needOutcomePick = !declaredOutcome;

      return {
        id: "phase-intake-seal",
        kicker: "Steward asks you · Intake",
        counter: "once, before the first look",
        question: "Keep some rows aside before anyone looks?",
        context:
          "Sealed rows stay hidden until a locked test plan asks for them. Hover an option to preview the split counts above.",
        submitting: sealingBusy || sealJob.isRunning,
        extraControls: needOutcomePick ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground text-xs">Outcome column (needed to seal):</span>
            <Select value={sealOutcomePick} onValueChange={setSealOutcomePick}>
              <SelectTrigger size="sm" aria-label="Choose outcome column for seal" className="h-7.5 w-52 text-xs">
                <SelectValue placeholder="Choose outcome column…" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {columns.map((c) => (
                    <SelectItem key={c} value={c} className="font-mono text-xs">
                      {c}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        ) : undefined,
        options: [
          {
            id: "seal-random",
            label: "Seal 30% at random",
            consequence:
              randomCounts.explorationRows !== null && randomCounts.confirmationRows !== null
                ? `${numFmt.format(randomCounts.explorationRows)} explore · ${numFmt.format(randomCounts.confirmationRows)} sealed`
                : "30% held back for confirmation",
            recommended: true,
            disabled: needOutcomePick && !sealOutcomePick,
            hoverPreview: randomCounts,
            onPick: () => void handleRunSeal("random", 0.3),
          },
          {
            id: "seal-time",
            label: "Seal the latest rows",
            consequence: hasTimeCol ? "Hold back the most recent 30% by time" : "No datetime column in this data",
            disabled: !hasTimeCol || (needOutcomePick && !sealOutcomePick),
            hoverPreview: hasTimeCol ? timeCounts : null,
            onPick: () => void handleRunSeal("by_time", 0.3),
          },
          {
            id: "seal-none",
            label: "Explore only",
            consequence:
              noneCounts.explorationRows !== null
                ? `All ${numFmt.format(noneCounts.explorationRows)} rows readable · results stay exploratory`
                : "All rows readable · results stay exploratory",
            disabled: needOutcomePick && !sealOutcomePick,
            hoverPreview: noneCounts,
            onPick: () => void handleRunSeal("none", 0),
          },
        ],
        footerActions: (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={onOpenSeal}
            className="text-muted-foreground text-xs"
          >
            Custom fraction or group split…
          </Button>
        ),
      };
    }

    // 4. Phase 03 Understand: Outcome / Role confirmation on clicked header
    if (activePhase === "understand" && selectedUnderstandCol) {
      const meaning = dictionaryQuery.data?.columns.find((m) => m.column === selectedUnderstandCol) ?? null;
      const isCurrentOutcome = declaredOutcome === selectedUnderstandCol;
      const roleOptions: DockedDecisionOption[] = [];

      if (!declaredOutcome) {
        roleOptions.push({
          id: "set-outcome",
          label: `Set ${selectedUnderstandCol} as outcome`,
          consequence: "Locks this column until the Explore outcome gate",
          recommended: true,
          hoverPreview: { kind: "role", column: selectedUnderstandCol, role: "outcome" },
          onPick: () => void handleDeclareOutcomeFromHeader(selectedUnderstandCol),
        });
      }

      if (meaning) {
        const candidateRoles: ColumnRole[] = ["measure", "time", "unit"].filter(
          (r) => r !== meaning.role,
        ) as ColumnRole[];
        roleOptions.push({
          id: `confirm-${meaning.role}`,
          label: `Confirm as ${meaning.role}`,
          consequence: meaning.confirmed_by ? "Already confirmed" : "Accept the agent-proposed role",
          recommended: Boolean(declaredOutcome && !meaning.confirmed_by),
          hoverPreview: { kind: "role", column: selectedUnderstandCol, role: meaning.role },
          onPick: () => void handleConfirmRole(selectedUnderstandCol, meaning.role as ColumnRole),
        });
        const alt = candidateRoles[0];
        if (alt) {
          roleOptions.push({
            id: `role-${alt}`,
            label: `Change role to ${alt}`,
            consequence: "Re-runs affected structural checks",
            hoverPreview: { kind: "role", column: selectedUnderstandCol, role: alt },
            onPick: () => void handleConfirmRole(selectedUnderstandCol, alt),
          });
        }
      }

      return {
        id: `understand-${selectedUnderstandCol}`,
        kicker: `Understand · ${selectedUnderstandCol}`,
        counter: isCurrentOutcome ? "declared outcome" : meaning?.confirmed_by ? "confirmed" : "proposed",
        question: meaning?.meaning || `What role does ${selectedUnderstandCol} play in this study?`,
        context: meaning?.unit ? `Unit: ${meaning.unit}` : "Click any column header to inspect or choose the outcome.",
        options: roleOptions.slice(0, 3),
        submitting: understandBusy,
        extraControls: meaning ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground text-xs">Or pick any role:</span>
            <Select
              value={meaning.role}
              disabled={!canWrite || understandBusy}
              onValueChange={(value) => void handleConfirmRole(selectedUnderstandCol, value as ColumnRole)}
            >
              <SelectTrigger
                size="sm"
                aria-label={`Role for ${selectedUnderstandCol}`}
                className="h-7 w-36 text-xs capitalize"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {COLUMN_ROLES.map((r) => (
                    <SelectItem key={r} value={r} className="text-xs capitalize">
                      {r}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        ) : undefined,
        footerActions: (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => setSelectedUnderstandCol(null)}
            className="text-muted-foreground text-xs"
          >
            Close column panel
          </Button>
        ),
      };
    }

    // 5. Phase 05 Diagnose: One unclassified finding at a time, Studio4 style
    if (activePhase === "diagnose" && activeDiagnoseFinding) {
      const col = activeDiagnoseFinding.columns[0] ?? null;
      const card = cardsQuery.data?.findings.find((c) => c.id === activeDiagnoseFinding.id) ?? null;
      const idx = unclassifiedFindings.findIndex((f) => f.id === activeDiagnoseFinding.id);
      const kindLabel = formatFindingKind(activeDiagnoseFinding.kind);

      return {
        id: `diagnose-${activeDiagnoseFinding.id}`,
        kicker: "Data agent asks you · Diagnose",
        counter: `${Math.max(1, idx + 1)} of ${unclassifiedFindings.length}`,
        question: card?.observed || `${col ? `${col}: ` : ""}${kindLabel} — how should this be treated?`,
        context:
          card?.explanation.short || "Only you know how the data was collected. Your answer decides what Treat does.",
        submitting: diagnoseBusy,
        options: [
          {
            id: "diag-error",
            label: "An error",
            consequence: "fix it in Treat",
            hoverPreview: col ? deriveDiagnoseHoverPreview(col, "error") : null,
            onPick: () =>
              void handleClassifyFinding(
                activeDiagnoseFinding.id,
                col,
                "error",
                "Classified as data error from the sheet review.",
              ),
          },
          {
            id: "diag-signal",
            label: "It means something",
            consequence: "keep the gap as a signal",
            hoverPreview: col ? deriveDiagnoseHoverPreview(col, "signal") : null,
            onPick: () =>
              void handleClassifyFinding(
                activeDiagnoseFinding.id,
                col,
                "signal",
                "Classified as real signal from the sheet review.",
              ),
          },
          {
            id: "diag-unknown",
            label: "Not sure",
            consequence: "record a limitation",
            hoverPreview: col ? deriveDiagnoseHoverPreview(col, "unknown") : null,
            onPick: () =>
              void handleClassifyFinding(
                activeDiagnoseFinding.id,
                col,
                "unknown",
                "Origin unknown; keep on record as a limitation.",
              ),
          },
        ],
      };
    }

    // 6. Phase 06 Treat: Approve / Reject proposed step with impact counts
    if (activePhase === "treat" && activeTreatStep && activeTreatStep.state === "proposed") {
      const previewInfo = stepPreviews[activeTreatStep.id] ?? null;
      const imp = previewInfo?.impact;
      const metrics: DockedDecisionMetric[] = imp
        ? [
            { label: "Rows changed", value: numFmt.format(imp.rowsChanged) },
            { label: "Rows dropped", value: numFmt.format(imp.rowsDropped) },
            { label: "Cells changed", value: numFmt.format(imp.cellsChanged) },
            { label: "Columns added", value: String(imp.columnsAdded.length) },
            { label: "Findings resolved", value: String(imp.findingsGone.length) },
          ]
        : [
            { label: "Columns", value: activeTreatStep.columns.join(", ") || "table" },
            { label: "Local cells diff", value: String(treatDiff?.changedCells.size ?? 0) },
          ];

      return {
        id: `treat-${activeTreatStep.id}`,
        kicker: `Treat · ${stepKindLabel(activeTreatStep.kind)}`,
        counter: `${pendingSteps.findIndex((s) => s.id === activeTreatStep.id) + 1} of ${pendingSteps.length} pending`,
        question: activeTreatStep.reason || `Apply ${stepKindLabel(activeTreatStep.kind)}?`,
        context:
          "Nothing changes on the clean table until you approve. Changed cells are previewed on the sheet above.",
        metrics,
        submitting: treatBusy,
        extraControls: rejectingStep ? (
          <Input
            value={rejectStepReason}
            onChange={(e) => setRejectStepReason(e.target.value)}
            placeholder="Reason for rejecting this step…"
            aria-label="Reason for rejecting step"
            className="h-8 bg-background text-xs"
          />
        ) : undefined,
        options: [
          {
            id: "treat-approve",
            label: "Approve step",
            consequence: "Rebuild clean version with this change",
            recommended: true,
            hoverPreview: { kind: "treat", stepId: activeTreatStep.id, action: "approve" },
            onPick: () => void handleDecideStep(activeTreatStep.id, "approve", ""),
          },
          {
            id: "treat-reject",
            label: rejectingStep ? "Confirm reject" : "Reject step",
            consequence: "Leave data unchanged and record reason",
            tone: "destructive",
            hoverPreview: { kind: "treat", stepId: activeTreatStep.id, action: "reject" },
            onPick: () => {
              if (!rejectingStep) {
                setRejectingStep(true);
                return;
              }
              void handleDecideStep(activeTreatStep.id, "reject", rejectStepReason);
            },
          },
        ],
        footerActions: (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={previewStepJob.isRunning}
              onClick={() => void handlePreviewStep(activeTreatStep.id)}
            >
              {previewStepJob.isRunning && <Spinner data-icon="inline-start" />}
              {previewInfo ? "Re-run exact impact preview" : "Measure exact impact"}
            </Button>
            {previewInfo && (
              <span className="text-[11px] text-muted-foreground">Measured on {previewInfo.part} rows</span>
            )}
          </div>
        ),
      };
    }

    // 7. Phase 07 Explore: Outcome gate prediction panel on the sheet
    if (activePhase === "explore" && declaredOutcome && !outcomeUnlocked) {
      if (!sealed) {
        return {
          id: "explore-needs-seal",
          kicker: "Explore · Outcome gate locked",
          question: `Seal confirmation rows before opening relations with ${declaredOutcome}`,
          context: "Reading how columns relate to the outcome stays locked until a seal decision is recorded.",
          options: [
            {
              id: "go-seal",
              label: "Decide seal now",
              consequence: "Open the seal dialog or return to Intake",
              recommended: true,
              onPick: onOpenSeal,
            },
            {
              id: "go-intake",
              label: "Review in Intake",
              consequence: "Inspect intake checks and seal on the sheet",
              onPick: () => onSelectPhase("intake"),
            },
          ],
        };
      }

      const selectedList = [...predictedCols];
      const canSubmit = selectedList.length > 0 || predictionNote.trim().length > 0;
      return {
        id: "explore-outcome-gate",
        kicker: "Explore · Outcome gate",
        counter: `${selectedList.length} predicted`,
        question: `Click the column headers you expect to matter for ${declaredOutcome}`,
        context:
          "State your prediction before looking. Opening the outcome reveals relation bars against the permutation noise line and logs a recorded Look.",
        submitting: openingOutcome,
        extraControls: (
          <div className="flex flex-col gap-2">
            {selectedList.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {selectedList.map((col) => (
                  <Badge key={col} variant="secondary" className="font-mono text-[11px]">
                    {col}
                  </Badge>
                ))}
              </div>
            )}
            <Input
              value={predictionNote}
              onChange={(e) => setPredictionNote(e.target.value)}
              disabled={!canWrite || openingOutcome}
              placeholder="Optional note on why you expect these columns to matter…"
              aria-label="Prediction note"
              className="h-8 bg-background text-xs"
            />
          </div>
        ),
        options: [
          {
            id: "unlock-outcome",
            label: "Record prediction & open outcome",
            consequence: "Reveals relation bars against the noise line (recorded Look)",
            recommended: true,
            disabled: !canSubmit,
            onPick: () => void handleOpenOutcomeGate(),
          },
        ],
      };
    }

    // 8. Phase 09 Handoff: Open timing question docked on the sheet
    if (activePhase === "handoff" && activeTimingQuestion && activeTimingQuestion.column) {
      const col = activeTimingQuestion.column;
      return {
        id: `handoff-timing-${activeTimingQuestion.id}`,
        kicker: "Handoff · Timing check",
        counter: `${openTimingQuestions.length} open`,
        question: activeTimingQuestion.question || `Is ${col} known before the outcome happens?`,
        context:
          activeTimingQuestion.why || "Columns recorded after the outcome are marked forbidden to prevent leakage.",
        submitting: timingBusy,
        options: [
          {
            id: "timing-before",
            label: "Known before outcome",
            consequence: "Safe predictor for downstream models",
            recommended: true,
            hoverPreview: { kind: "timing", column: col, knownBefore: true },
            onPick: () => void handleAnswerTiming(col, true),
          },
          {
            id: "timing-after",
            label: "After outcome — forbid",
            consequence: "Striped as forbidden in handoff constraints",
            tone: "destructive",
            hoverPreview: { kind: "timing", column: col, knownBefore: false },
            onPick: () => void handleAnswerTiming(col, false),
          },
        ],
      };
    }

    return null;
  }, [
    activeDiagnoseFinding,
    activePhase,
    activeTimingQuestion,
    activeTreatStep,
    agentAskColumn,
    approvalPrediction,
    approvalRejectReason,
    approvalRejecting,
    canWrite,
    cardsQuery.data?.findings,
    checked,
    columns,
    declaredOutcome,
    diagnoseBusy,
    dictionaryQuery.data?.columns,
    handleAnswerTiming,
    handleClassifyFinding,
    handleConfirmRole,
    handleDecideStep,
    handleDeclareOutcomeFromHeader,
    handleOpenOutcomeGate,
    handlePreviewStep,
    handleRunSeal,
    isChecking,
    onAnswerAsk,
    onDecideApproval,
    onOpenSeal,
    onSelectPhase,
    openApproval,
    openAsk,
    openTimingQuestions.length,
    openingOutcome,
    outcomeUnlocked,
    pendingSteps,
    predictedCols,
    predictionNote,
    previewStepJob.isRunning,
    rejectStepReason,
    rejectingStep,
    schemaTypes,
    sealJob.isRunning,
    sealOutcomePick,
    sealed,
    sealingBusy,
    selectedUnderstandCol,
    stepPreviews,
    submittingCallId,
    timingBusy,
    totalRows,
    treatBusy,
    treatDiff?.changedCells.size,
    unclassifiedFindings,
    understandBusy,
  ]);

  // ---- Scene line copy (eyebrow, serif title, big mono stats) ----
  const activeDatasetName = datasetInfo?.filename ?? datasetInfo?.datasetName ?? "Workspace table";
  const verifyView = verifyResult ? viewVerification(verifyResult) : null;
  const verifyEarlier = progress.verification ?? handoff?.verification ?? null;
  const verifyVerdictText = useMemo(() => {
    const label = verifyView?.label ?? verifyEarlier?.label ?? null;
    if (!label) return null;
    return englishVerdict(label, verifyView?.failing ?? []) ?? label;
  }, [verifyEarlier?.label, verifyView?.failing, verifyView?.label]);

  let eyebrow = mode.eyebrowPrefix;
  let title = activeDatasetName;

  if (isChecking || isScanningAnim) {
    const scanColName = scanningColumnIndex !== null ? columns[scanningColumnIndex] : null;
    eyebrow = scanColName ? `02 · TAKING IN · SCANNING ${scanColName.toUpperCase()}` : "02 · TAKING IN · READING ROWS";
    title = `Reading ${datasetInfo?.datasetName ?? activeDatasetName}, exactly as it is`;
  } else if (activePhase === "intake") {
    eyebrow = sealed ? "02 · INTAKE" : "02 · INTAKE · WAITING FOR YOU";
    title = sealed
      ? exploratoryOnly
        ? `${datasetInfo?.datasetName ?? activeDatasetName} is in — exploratory only`
        : `${datasetInfo?.datasetName ?? activeDatasetName} is in — confirmation rows sealed`
      : "Clean enough to start. Keep some rows aside first?";
  } else if (activePhase === "understand") {
    const described = dictionaryQuery.data?.columns.length ?? 0;
    eyebrow = declaredOutcome
      ? `03 · UNDERSTAND · OUTCOME ${declaredOutcome.toUpperCase()}`
      : "03 · UNDERSTAND · PICK OUTCOME";
    title = declaredOutcome
      ? `${described} of ${totalColumnsCount} columns described · outcome is ${declaredOutcome}`
      : "Click a column header to pick the outcome or confirm roles";
  } else if (activePhase === "survey") {
    const countFindings = activeProblemFindings.length;
    eyebrow = "04 · SURVEY · DISTRIBUTIONS & FINDINGS";
    title = countFindings > 0 ? `${countFindings} findings marked across the sheet` : "Whole-table checks complete";
  } else if (activePhase === "diagnose") {
    const remaining = unclassifiedFindings.length;
    eyebrow = remaining > 0 ? "05 · DIAGNOSE · WAITING FOR YOU" : "05 · DIAGNOSE";
    title =
      remaining > 0
        ? remaining === 1
          ? "1 gap needs what only you know"
          : `${remaining} gaps need what only you know`
        : "Every gap is sorted. Treat comes next.";
  } else if (activePhase === "treat") {
    eyebrow = pendingSteps.length > 0 ? "06 · TREAT · PREVIEW BEFORE APPROVAL" : "06 · TREAT";
    title =
      pendingSteps.length > 0
        ? `${pendingSteps.length} proposed ${pendingSteps.length === 1 ? "step" : "steps"} previewed on the sheet`
        : approvedSteps.length > 0
          ? `${approvedSteps.length} approved ${approvedSteps.length === 1 ? "step" : "steps"} in the recipe`
          : "No cleaning steps proposed yet";
  } else if (activePhase === "explore") {
    eyebrow = outcomeUnlocked
      ? `07 · EXPLORE · RECORDED LOOK #${Math.max(1, recordedLooksCount)}`
      : "07 · EXPLORE · OUTCOME GATE";
    title = outcomeUnlocked
      ? `Hypothesis · ${outcomeView?.above_noise.length ?? 0} columns beat the permutation noise line`
      : "Predict which columns matter before unlocking the outcome";
  } else if (activePhase === "verify") {
    eyebrow = "08 · VERIFY";
    title = verifyVerdictText ?? "Rebuild from raw source + recipe and verify all 4 conditions";
  } else if (activePhase === "handoff") {
    eyebrow = "09 · HANDOFF";
    title = handoff?.readiness
      ? `Ready for ${handoff.readiness.level} · ${constraints.length} constraints on record`
      : "Final column roles, constraints, and candidate questions";
  }

  const stats: { value: string; label: string }[] = useMemo(() => {
    if (activePhase === "diagnose") {
      return [
        { value: numFmt.format(totalRows), label: "rows" },
        { value: String(unclassifiedFindings.length), label: "need you" },
        { value: String(activeProblemFindings.length - unclassifiedFindings.length), label: "sorted" },
      ];
    }
    if (activePhase === "treat") {
      return [
        { value: String(pendingSteps.length), label: "pending" },
        { value: String(approvedSteps.length), label: "approved" },
        { value: String((versionsQuery.data ?? []).length), label: "versions" },
      ];
    }
    if (activePhase === "explore") {
      return [
        { value: String(recordedLooksCount), label: "looks" },
        { value: String(outcomeView?.above_noise.length ?? "—"), label: "above noise" },
        { value: String(totalColumnsCount), label: "columns" },
      ];
    }
    if (activePhase === "verify") {
      const held = verifyView ? verifyView.conditions.filter((c) => c.holds).length : null;
      const limCount = verifyView?.limitations.length ?? verifyEarlier?.limitations.length ?? 0;
      return [
        { value: held !== null ? `${held}/4` : "—", label: "conditions" },
        { value: String(limCount), label: "limitations" },
        { value: String((versionsQuery.data ?? []).length), label: "versions" },
      ];
    }
    return [
      { value: isScanningAnim ? String(landedRows) : numFmt.format(totalRows), label: "rows" },
      { value: String(totalColumnsCount), label: "columns" },
      { value: String(sheetData.emptyColumnsCount), label: "with gaps" },
      { value: String(activeProblemFindings.length), label: "findings" },
    ];
  }, [
    activePhase,
    activeProblemFindings.length,
    approvedSteps.length,
    isScanningAnim,
    landedRows,
    outcomeView?.above_noise.length,
    pendingSteps.length,
    recordedLooksCount,
    sheetData.emptyColumnsCount,
    totalColumnsCount,
    totalRows,
    unclassifiedFindings.length,
    verifyEarlier?.limitations.length,
    verifyView,
    versionsQuery.data,
  ]);

  // Seal counts bar (backend never exposes per-row seal mask, so show honest counts + split bar)
  const sealPreview = hoverPreview?.kind === "seal" ? hoverPreview : null;
  const sealedConstraint = constraints.find((c) => c.kind === "sealed_part");
  const showSealStrip = Boolean(sealPreview ?? (activePhase === "intake" && sealed));

  // Column header click behavior per phase
  const handleHeaderClick = (colName: string) => {
    if (mode.columnClickAction === "pick_outcome_or_role") {
      setSelectedUnderstandCol((cur) => (cur === colName ? null : colName));
      return;
    }
    if (mode.columnClickAction === "focus_finding") {
      const hit = unclassifiedFindings.find((f) => f.columns.includes(colName));
      if (hit) setManualDiagnoseFindingId(hit.id);
      return;
    }
    if (mode.columnClickAction === "predict_or_chart") {
      if (!outcomeUnlocked) {
        if (colName === declaredOutcome) return;
        setPredictedCols((prev) => {
          const next = new Set(prev);
          if (next.has(colName)) next.delete(colName);
          else next.add(colName);
          return next;
        });
      } else {
        setInspector({ kind: "column_eda", column: colName });
      }
      return;
    }
    if (mode.columnClickAction === "inspect_column" && activePhase === "survey") {
      setInspector({ kind: "coverage_sorted" });
    }
  };

  // Verify 4 conditions checklist inline in scene line
  const verifyConditions = useMemo(() => {
    if (verifyView) return verifyView.conditions;
    const isClean = verifyEarlier?.clean === true;
    return [
      { name: "findings", title: "Findings", holds: isClean },
      { name: "steps", title: "Steps", holds: isClean },
      { name: "rebuild", title: "Rebuild", holds: isClean },
      { name: "rerun", title: "Re-run", holds: isClean },
    ];
  }, [verifyEarlier?.clean, verifyView]);

  const versionsList = versionsQuery.data ?? [];
  const headVersion = versionsList.find((v) => v.id === currentVersionId(versionsList, progress.clean_version));
  const candidateQuestions = handoff?.candidate_questions ?? [];
  const hasDecision = dockedDecision !== null;
  const liveWorking = isChecking || isScanningAnim || agentWorking || verifyJob.isRunning || edaJob.isRunning;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-muted/20">
      {/* ===== Compact Scene Line (Studio4) ===== */}
      <div className="flex shrink-0 flex-wrap items-end justify-between gap-4 px-4 pt-4 pb-3 sm:px-6">
        <div className="min-w-0 flex-1">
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

          <h1 className="mt-1 font-[family-name:var(--font-lora)] font-normal text-xl text-foreground leading-snug sm:text-[25px]">
            {title}
          </h1>

          {/* Phase 08 Verify: 4 conditions tick right in the scene line */}
          {activePhase === "verify" && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {verifyConditions.map((cond) => (
                <span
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
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-4 pb-0.5 sm:gap-5">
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
              <button
                type="button"
                aria-label="Dismiss notice"
                onClick={() => setActionNotice(null)}
                className="cursor-pointer rounded p-0.5 hover:bg-emerald-500/15"
              >
                <X className="size-3" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* ===== THE SHEET CARD ===== */}
      <div className="relative mx-4 mb-4 flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl bg-card shadow-2xs ring-1 ring-border sm:mx-6 sm:mb-5">
        {/* Sheet toolbar */}
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-3.5 py-2 text-xs text-muted-foreground">
          <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-foreground">
            <FileSpreadsheet className="size-3.5 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span className="truncate">{activeDatasetName}</span>
          </span>

          <span className="truncate font-mono text-[11px] tabular-nums">
            preview · {previewRows.length} of {numFmt.format(totalRows)} rows
            {preview.data?.masking_applied ? " · personal values masked" : ""}
          </span>

          <span className="flex-1" />

          {/* Phase-specific toolbar controls */}
          {activePhase === "intake" && !reducedMotion && previewRows.length > 0 && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={isScanningAnim}
              onClick={() => setReplayNonce((n) => n + 1)}
              className="h-6.5 whitespace-nowrap px-2 text-xs"
            >
              <Play data-icon="inline-start" className="size-3" />
              Replay scan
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
                <button
                  key={step.id}
                  type="button"
                  onClick={() => setSelectedStepId(step.id)}
                  className={cn(
                    "h-6 cursor-pointer whitespace-nowrap rounded-md px-2 font-mono text-[11px] transition-colors",
                    activeTreatStep?.id === step.id
                      ? "bg-foreground text-background"
                      : "bg-muted text-muted-foreground hover:text-foreground",
                  )}
                >
                  Step {i + 1}
                </button>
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
                  disabled={edaJob.isRunning}
                  onClick={() => void handleRunEda()}
                  className="h-6.5 whitespace-nowrap px-2.5 text-xs"
                >
                  {edaJob.isRunning ? <Spinner data-icon="inline-start" /> : <BarChart3 data-icon="inline-start" />}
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
                  <button
                    key={ver}
                    type="button"
                    aria-pressed={verifyVersionMode === ver}
                    onClick={() => setVerifyVersionMode(ver)}
                    className={cn(
                      "h-5.5 cursor-pointer whitespace-nowrap rounded px-2 font-mono text-[11px] transition-colors",
                      verifyVersionMode === ver
                        ? "bg-background font-semibold text-foreground shadow-2xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {ver === "v2" && headVersion ? versionLabel(headVersion) : ver}
                  </button>
                ))}
              </fieldset>
              {canWrite && (
                <Button
                  type="button"
                  size="xs"
                  disabled={verifyJob.isRunning}
                  onClick={() => void handleRunVerify()}
                  className="h-6.5 whitespace-nowrap px-2.5 text-xs"
                >
                  {verifyJob.isRunning ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <ShieldCheck data-icon="inline-start" />
                  )}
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

        {/* Scrollable Sheet Grid */}
        <div ref={gridRef} className="min-h-0 flex-1 overflow-auto overscroll-contain">
          {preview.loading && previewRows.length === 0 ? (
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
              <table className="w-full border-separate border-spacing-0 text-[12.5px] tabular-nums">
                <thead>
                  <tr>
                    <th
                      scope="col"
                      className="sticky top-0 left-0 z-20 w-11 border-b bg-muted px-2 py-2 text-right align-top font-mono font-medium text-[11px] text-muted-foreground"
                    >
                      #
                    </th>
                    {sheetData.headers.map((h) => {
                      const clickable = mode.columnClickAction !== "none";
                      const roleStyle = h.meaning?.role
                        ? (ROLE_CHIP_STYLE[h.meaning.role] ?? ROLE_CHIP_STYLE.other)
                        : null;
                      return (
                        <th
                          key={h.name}
                          scope="col"
                          data-cursor={`col:${h.name}`}
                          onClick={clickable ? () => handleHeaderClick(h.name) : undefined}
                          title={h.meaning?.meaning ? `${h.name}: ${h.meaning.meaning}` : h.name}
                          className={cn(
                            "sticky top-0 z-10 min-w-32 border-b bg-muted px-3 py-2 text-left align-top font-semibold transition-colors",
                            clickable && "cursor-pointer hover:bg-accent",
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
                                  <span
                                    className={cn(
                                      "inline-flex items-center gap-1 rounded px-1.5 py-px font-medium text-[10px] capitalize",
                                      roleStyle,
                                    )}
                                  >
                                    {h.meaning.confirmed_by && <Check className="size-2.5" aria-hidden="true" />}
                                    {h.meaning.role}
                                  </span>
                                ) : (
                                  <span className="rounded bg-background/70 px-1.5 py-px text-[10px] text-muted-foreground">
                                    unassigned
                                  </span>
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
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {sheetData.rows.map((row) => (
                    <tr
                      key={row.rowIndex}
                      className={cn(
                        "ds-land transition-colors",
                        row.dropped && "bg-rose-500/8 line-through opacity-55",
                      )}
                    >
                      <td
                        className={cn(
                          "sticky left-0 z-10 border-b bg-card px-2 py-1.5 text-right font-mono text-[11px] text-muted-foreground",
                          sealed && exploratoryOnly && "shadow-[inset_3px_0_0_var(--color-sky-500)]",
                        )}
                      >
                        {row.rowNumber}
                      </td>
                      {row.cells.map((cell) => (
                        <td
                          key={cell.column}
                          title={cell.title}
                          className={cn(
                            "max-w-52 truncate whitespace-nowrap border-b px-3 py-1.5 transition-colors",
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
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>

              {previewRows.length === 0 && (
                <p className="px-4 py-6 text-center text-muted-foreground text-xs">
                  Preview rows are unavailable for this version; column metadata is shown in the headers above.
                </p>
              )}

              {/* Bottom spacer so the docked decision panel never hides the last rows */}
              <div aria-hidden="true" style={{ height: hasDecision ? 220 : 16 }} />
            </>
          )}
        </div>

        {/* Frosted decision panel docked at bottom of the sheet */}
        {dockedDecision && (
          <SheetDecisionPanel decision={dockedDecision} canWrite={canWrite} onHoverPreview={setHoverPreview} />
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
        dictionary={dictionaryQuery.data}
        context={contextQuery.data}
        findings={allFindings}
        coverage={coverageQuery.data}
        versions={versionsList}
        schemaColumns={schema?.columns ?? []}
        forbiddenColumns={forbiddenColumns}
        edaStory={edaStory}
        outcomeView={outcomeView}
        onSelectPhase={onSelectPhase}
        onRunEda={() => void handleRunEda()}
        edaRunning={edaJob.isRunning}
      />
    </div>
  );
}
