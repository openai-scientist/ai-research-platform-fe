"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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

import { MAX_PREVIEW_ROWS, useDatasetVersionPreview } from "../../../../_components/dataset-sheet-utils";
import type { AddDataTab } from "../add-data-dialog";
import type { StudioInlineError } from "../data-studio-errors";
import type { ApprovalRequestItem, AskQuestionItem } from "../timeline-reducer";
import { isProblemFinding } from "../workflow/phase-4-diagnose/diagnose-model";
import { describeTreatError } from "../workflow/phase-5-treat/treat-errors";
import {
  currentVersionId,
  type PreviewSummary,
  parsePreview,
  sortSteps,
  stepKindLabel,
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
import type { DockedDecisionMetric, DockedDecisionOption, DockedDecisionSpec } from "./sheet-decision-panel";
import type { ActiveSheetInspector } from "./sheet-inspectors";
import {
  computeTreatDiff,
  dedupeDecisionContext,
  deriveDiagnoseHoverPreview,
  deriveFindingDecisionCopy,
  deriveHoverPreviewFromAskOption,
  deriveSealHoverPreview,
  deriveSheetCells,
  deriveSheetMode,
  detectQuestionColumn,
  type SheetHoverPreview,
} from "./sheet-model";

const numFmt = new Intl.NumberFormat("en-US");
const SILENT_CODES = ["DATA_REFUSED", "NOT_SEALED", "DATASET_FILE_MISSING", "PARENT_UNREADABLE", "NOT_FOUND"] as const;

export interface UseDataSheetWorkspaceOptions {
  project: ProjectItem;
  workspace: ProjectWorkspace;
  canWrite: boolean;
  /** True when the Data Sheet view is active (Phases 02–09 & Checking). */
  sheetActive: boolean;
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
 * Shared controller hook linking the left Data Sheet canvas and the right-rail Decision Card:
 * - Owns masked preview rows, phase DSW queries, hover preview state, focused column, and mutations.
 * - Builds `dockedDecision` rendered above the composer in the right rail while keeping live sheet
 *   column highlighting and cell hover previews synchronized.
 */
export function useDataSheetWorkspace({
  project,
  workspace,
  canWrite,
  sheetActive,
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
}: UseDataSheetWorkspaceOptions) {
  const projectId = project.id;
  const workspaceId = workspace.id;
  const queryClient = useQueryClient();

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
    sheetActive && Boolean(datasetInfo?.datasetId && datasetInfo?.versionId),
  );

  // Core DSW phase data queries (only enabled while the sheet is active)
  const dictionaryQuery = useDswDictionaryQuery(
    projectId,
    workspaceId,
    sheetActive && checked && (activePhase === "understand" || activePhase === "survey" || activePhase === "handoff"),
  );
  const contextQuery = useDswContextQuery(
    projectId,
    workspaceId,
    sheetActive && checked && activePhase === "understand",
  );
  const findingsQuery = useDswFindingsQuery(
    projectId,
    workspaceId,
    sheetActive &&
      checked &&
      (activePhase === "intake" || activePhase === "survey" || activePhase === "diagnose" || activePhase === "verify"),
  );
  const cardsQuery = useApiQuery(
    dswCardsKey(projectId, workspaceId),
    async (signal) => (await dswFindingsCoverageCardsCritique.getCards(projectId, workspaceId, signal)).data,
    {
      enabled: sheetActive && checked && (activePhase === "survey" || activePhase === "diagnose"),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );
  const coverageQuery = useApiQuery(
    dswCoverageKey(projectId, workspaceId),
    async (signal) => (await dswFindingsCoverageCardsCritique.getCoverage(projectId, workspaceId, signal)).data,
    {
      enabled: sheetActive && checked && (activePhase === "survey" || activePhase === "diagnose"),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );
  const stepsQuery = useTreatStepsQuery(
    projectId,
    workspaceId,
    sheetActive && checked && (activePhase === "treat" || activePhase === "verify"),
  );
  const versionsQuery = useTreatVersionsQuery(
    projectId,
    workspaceId,
    sheetActive && checked && (activePhase === "treat" || activePhase === "verify"),
  );
  const timingQuery = useApiQuery(
    dswTimingQuestionsKey(projectId, workspaceId),
    async (signal) => (await dswHandoff.getTimingQuestions(projectId, workspaceId, signal)).data,
    {
      enabled: sheetActive && checked && activePhase === "handoff",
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

  // Interactive UI states across phases (hoverPreview shared with the right-rail Decision Card)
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
    () =>
      openAsk
        ? detectQuestionColumn(openAsk.question, `${openAsk.contextSeen ?? ""} ${openAsk.explanation ?? ""}`, columns)
        : null,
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

  // ---- Build Right-Rail Decision Card (priority: open agent decision -> phase-native decision) ----
  const dockedDecision = useMemo<DockedDecisionSpec | null>(() => {
    const phaseLabel = activePhase.charAt(0).toUpperCase() + activePhase.slice(1);

    // 1. Open agent `ask_researcher` question (exact backend question, deduped context, all backend options)
    if (openAsk) {
      const actorName = openAsk.actor === "steward" ? "Steward" : openAsk.actor === "critic" ? "Critic" : "Data agent";
      const opts: DockedDecisionOption[] = openAsk.options.map((opt, idx) => ({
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
        context: dedupeDecisionContext(openAsk.question, openAsk.contextSeen, openAsk.explanation),
        options: opts,
        submitting: submittingCallId === openAsk.callId,
        footerActions:
          allowsDelegate || allowsDefer ? (
            <>
              {allowsDelegate && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={submittingCallId === openAsk.callId}
                  title={openAsk.safeDefault ? `Safe default: ${openAsk.safeDefault}` : undefined}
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
            </>
          ) : undefined,
      };
    }

    // 2. Open agent `approval_request`
    if (openApproval) {
      const actorName =
        openApproval.actor === "steward" ? "Steward" : openApproval.actor === "critic" ? "Critic" : "Data agent";
      const isBudget = openApproval.reason === "budget";
      const approveDisabled = openApproval.needsPrediction && !approvalPrediction.trim();
      const metrics: DockedDecisionMetric[] = openApproval.preview?.metrics ?? [];
      const question = isBudget ? "Turn paused: project budget reached" : openApproval.title;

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
        kicker: `${actorName} asks you · ${phaseLabel}`,
        counter: isBudget ? "budget pause" : openApproval.tool.replaceAll("_", " "),
        question,
        context: dedupeDecisionContext(question, openApproval.why),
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

    if (!sheetActive || isChecking || !checked) return null;

    // 3. Phase 02 Intake: Seal decision when unsealed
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
        context: "Sealed rows stay hidden until a locked test plan asks for them. Hover an option to preview counts.",
        submitting: sealingBusy || sealJob.isRunning,
        extraControls: needOutcomePick ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-muted-foreground text-xs">Outcome column (needed to seal):</span>
            <Select value={sealOutcomePick} onValueChange={setSealOutcomePick}>
              <SelectTrigger size="sm" aria-label="Choose outcome column for seal" className="h-7.5 w-full text-xs">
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

      const question = `What role does ${selectedUnderstandCol} play in this study?`;
      const context = dedupeDecisionContext(
        question,
        meaning?.meaning
          ? meaning.unit
            ? `${meaning.meaning} · Unit: ${meaning.unit}`
            : meaning.meaning
          : meaning?.unit
            ? `Unit: ${meaning.unit}`
            : "Click any column header on the sheet to inspect or choose the outcome.",
      );

      return {
        id: `understand-${selectedUnderstandCol}`,
        kicker: "Data agent asks you · Understand",
        counter: isCurrentOutcome ? "declared outcome" : meaning?.confirmed_by ? "confirmed" : "proposed",
        question,
        context,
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
            Close
          </Button>
        ),
      };
    }

    // 5. Phase 05 Diagnose: One unclassified finding at a time with finding-kind-specific copy
    if (activePhase === "diagnose" && activeDiagnoseFinding) {
      const col = activeDiagnoseFinding.columns[0] ?? null;
      const card = cardsQuery.data?.findings.find((c) => c.id === activeDiagnoseFinding.id) ?? null;
      const idx = unclassifiedFindings.findIndex((f) => f.id === activeDiagnoseFinding.id);
      const colIdx = col ? columns.indexOf(col) : -1;
      const previewColumnValues = colIdx >= 0 ? previewRows.map((r) => r[colIdx]) : undefined;
      const copy = deriveFindingDecisionCopy({
        finding: activeDiagnoseFinding,
        card,
        previewColumnValues,
      });

      return {
        id: `diagnose-${activeDiagnoseFinding.id}`,
        kicker: "Data agent asks you · Diagnose",
        counter: `${Math.max(1, idx + 1)} of ${unclassifiedFindings.length}`,
        question: copy.question,
        context: copy.context,
        submitting: diagnoseBusy,
        options: copy.options.map((opt) => ({
          id: `diag-${opt.status}`,
          label: opt.label,
          consequence: opt.consequence,
          hoverPreview: col ? deriveDiagnoseHoverPreview(col, opt.status, activeDiagnoseFinding.kind) : null,
          onPick: () => void handleClassifyFinding(activeDiagnoseFinding.id, col, opt.status, opt.reason),
        })),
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
      const question = activeTreatStep.reason || `Apply ${stepKindLabel(activeTreatStep.kind)}?`;

      return {
        id: `treat-${activeTreatStep.id}`,
        kicker: "Data agent asks you · Treat",
        counter: `${pendingSteps.findIndex((s) => s.id === activeTreatStep.id) + 1} of ${pendingSteps.length}`,
        question,
        context: dedupeDecisionContext(
          question,
          "Nothing changes on the clean table until you approve. Changed cells are previewed on the sheet.",
        ),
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
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={previewStepJob.isRunning}
            onClick={() => void handlePreviewStep(activeTreatStep.id)}
          >
            {previewStepJob.isRunning && <Spinner data-icon="inline-start" />}
            {previewInfo ? "Re-run exact impact" : "Measure exact impact"}
          </Button>
        ),
      };
    }

    // 7. Phase 07 Explore: Outcome gate prediction panel
    if (activePhase === "explore" && declaredOutcome && !outcomeUnlocked) {
      if (!sealed) {
        return {
          id: "explore-needs-seal",
          kicker: "Steward asks you · Explore",
          counter: "outcome locked",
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
        kicker: "Steward asks you · Explore",
        counter: `${selectedList.length} predicted`,
        question: `Click the column headers on the sheet you expect to matter for ${declaredOutcome}`,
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

    // 8. Phase 09 Handoff: Open timing question
    if (activePhase === "handoff" && activeTimingQuestion && activeTimingQuestion.column) {
      const col = activeTimingQuestion.column;
      const question = activeTimingQuestion.question || `Is ${col} known before the outcome happens?`;
      return {
        id: `handoff-timing-${activeTimingQuestion.id}`,
        kicker: "Data agent asks you · Handoff",
        counter: `1 of ${openTimingQuestions.length}`,
        question,
        context: dedupeDecisionContext(
          question,
          activeTimingQuestion.why,
          "Columns recorded after the outcome are marked forbidden to prevent leakage.",
        ),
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
    previewRows,
    previewStepJob.isRunning,
    rejectStepReason,
    rejectingStep,
    schemaTypes,
    sealJob.isRunning,
    sealOutcomePick,
    sealed,
    sealingBusy,
    selectedUnderstandCol,
    sheetActive,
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
          ? "1 finding needs what only you know"
          : `${remaining} findings need what only you know`
        : "Every finding is sorted. Treat comes next.";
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

  const handleHeaderClick = useCallback(
    (colName: string) => {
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
    },
    [activePhase, declaredOutcome, mode.columnClickAction, outcomeUnlocked, unclassifiedFindings],
  );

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

  return {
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
    previewLoading: preview.loading,
    previewMaskingApplied: Boolean(preview.data?.masking_applied),
    totalRows,
    recordedLooksCount,
    outcomeUnlocked,
    outcomeView,
    edaStory,
    edaRunning: edaJob.isRunning,
    verifyRunning: verifyJob.isRunning,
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
    dictionary: dictionaryQuery.data,
    context: contextQuery.data,
    coverage: coverageQuery.data,
    sheetData,
    focusedColumn,
    scanningColumnIndex,
    isScanningAnim,
    reducedMotion,
    replayScan: () => setReplayNonce((n) => n + 1),
    hoverPreview,
    setHoverPreview,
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
  };
}

export type DataSheetWorkspaceController = ReturnType<typeof useDataSheetWorkspace>;
