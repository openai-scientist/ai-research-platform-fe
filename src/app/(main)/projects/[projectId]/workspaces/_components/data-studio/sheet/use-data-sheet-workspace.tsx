"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { Check, Target } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { useApiQuery } from "@/hooks/use-api";
import { isDataRunMismatch, useDataRunScope } from "@/hooks/use-data-run-scope";
import { dataHandoffKey, dataProgressKey, type WorkspaceDatasetInfo } from "@/hooks/use-data-studio";
import { useDswJob } from "@/hooks/use-dsw-job";
import {
  dswCardsKey,
  dswCoverageKey,
  dswRootKey,
  dswStudioSummaryKey,
  dswTimingQuestionsKey,
  invalidateDswWorkspace,
  useDswContextQuery,
  useDswDictionaryQuery,
  useDswFindingsQuery,
  useDswStudioSummaryQuery,
  useDswWorkingRevisionQuery,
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
import { stageRuns } from "@/lib/api/services/stage-runs";

import { MAX_PREVIEW_ROWS, useDatasetVersionPreview } from "../../../../_components/dataset-sheet-utils";
import type { AddDataTab } from "../add-data-dialog";
import type { StudioInlineError } from "../data-studio-errors";
import { currentHandoffForVersion } from "../readiness-model";
import { detectTimeColumn, SEAL_METHOD_OPTIONS } from "../seal-dialog";
import type { ApprovalRequestItem, AskQuestionItem } from "../timeline-reducer";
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
import { VerifyGateCompareCard } from "../workflow/phase-7-verify/compare-panel";
import { viewVerification } from "../workflow/phase-7-verify/verify-model";
import { partitionConstraints } from "../workflow/phase-8-handoff/handoff-helpers";
import type { WorkflowPhaseKey } from "../workflow/types";
import { describeDswError } from "../workflow/workflow-errors";
import { rememberSeal } from "../workspace-adapter";
import { explorationNote, isExploratoryLook, outcomeIntent } from "./outcome-intent";
import { evaluateFindings } from "./phase-scene-model";
import { PublishVersionDialogBody } from "./publish-version-dialog-body";
import type { DockedDecisionOption, DockedDecisionSpec } from "./sheet-decision-panel";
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

function suggestOutcomeColumns(columns: readonly string[]): string[] {
  const nonId = columns.filter((col) => !/(^|_)(id|uuid|email|phone|name|date|timestamp)(_|$)/i.test(col));
  const pool = nonId.length > 0 ? nonId : columns;
  const matched = pool.filter((col) =>
    /(^|_)(approved|outcome|target|class|label|churn|default|status|result|score|completed|y)(_|$)/i.test(col),
  );
  const picks = [...matched];
  if (pool.length > 0 && !picks.includes(pool[pool.length - 1])) {
    picks.push(pool[pool.length - 1]);
  }
  for (const col of pool) {
    if (picks.length >= 4) break;
    if (!picks.includes(col)) picks.push(col);
  }
  return picks.slice(0, 4);
}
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
  onRequestDefinitions?: () => void;
  onGuideAgent?: (prompt: string, displayText?: string) => void;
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
  onSelectPhase: (phase: WorkflowPhaseKey) => void;
  onAdvancePhase?: (targetPhase: "verify" | "handoff") => Promise<void> | void;
  advancingPhase?: boolean;
  verifyClosed?: boolean;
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
  onRequestDefinitions,
  onGuideAgent,
  progress,
  handoff,
  handoffLoading,
  datasetInfo,
  schema,
  openAsk,
  openApproval,
  submittingCallId,
  onAnswerAsk,
  onSelectPhase,
  onAdvancePhase,
  advancingPhase = false,
  verifyClosed = false,
  onOpenAddData,
  onOpenSeal,
}: UseDataSheetWorkspaceOptions) {
  const getDataRunId = useDataRunScope();
  const projectId = project.id;
  const workspaceId = workspace.id;
  const queryClient = useQueryClient();

  const checked = Boolean(progress.clean_version);
  const intakeItem = progress.phases?.find((p) => p.key === "intake");
  const understandItem = progress.phases?.find((p) => p.key === "understand");
  const exploreItem = progress.phases?.find((p) => p.key === "explore");
  const sealed =
    intakeItem?.sealed === true || (intakeItem?.exit?.some((e) => e.key === "seal_decided" && e.met) ?? false);
  const exploratoryOnly = progress.constraints?.some((c) => c.kind === "exploratory_only");
  const currentHandoff = currentHandoffForVersion(handoff, progress.clean_version);
  const declaredOutcome =
    currentHandoff?.outcome ??
    (typeof understandItem?.outcome === "string" && understandItem.outcome ? understandItem.outcome : null);
  const recordedLooksCount = typeof exploreItem?.outcome_looks === "number" ? exploreItem.outcome_looks : 0;

  const mode = useMemo(() => deriveSheetMode(activePhase, { checking: isChecking }), [activePhase, isChecking]);

  // Masked preview rows via shared dataset preview API (never reveals personal values, max 40 rows)
  const previewVersionId = datasetInfo?.previewVersionId ?? datasetInfo?.versionId;
  const preview = useDatasetVersionPreview(
    projectId,
    datasetInfo?.datasetId,
    previewVersionId,
    sheetActive && Boolean(datasetInfo?.datasetId && previewVersionId),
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
    sheetActive && checked && ["intake", "survey", "diagnose", "treat", "verify", "handoff"].includes(activePhase),
  );
  const activeRunId = getDataRunId(projectId, workspaceId);
  const studioSummaryQuery = useDswStudioSummaryQuery(projectId, workspaceId, sheetActive, activeRunId);

  useEffect(() => {
    const err = studioSummaryQuery.error;
    if (!err || !isDataRunMismatch(err)) return;
    queryClient.removeQueries({
      queryKey: [...dswStudioSummaryKey(projectId, workspaceId), activeRunId ?? "default"],
    });
    void queryClient.invalidateQueries({ queryKey: ["stage-history", projectId] });
    toast.error(err.message || "Selected run is no longer available.");
  }, [activeRunId, projectId, queryClient, studioSummaryQuery.error, workspaceId]);
  const cardsQuery = useApiQuery(
    [...dswCardsKey(projectId, workspaceId), activeRunId ?? "default"],
    async (signal) => (await dswFindingsCoverageCardsCritique.getCards(projectId, workspaceId, signal)).data,
    {
      enabled: sheetActive && checked && (activePhase === "survey" || activePhase === "diagnose"),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );
  const coverageQuery = useApiQuery(
    [...dswCoverageKey(projectId, workspaceId), activeRunId ?? "default"],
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
    sheetActive && checked && ["survey", "diagnose", "treat", "verify", "handoff"].includes(activePhase),
  );
  const versionsQuery = useTreatVersionsQuery(
    projectId,
    workspaceId,
    sheetActive && checked && ["survey", "diagnose", "treat", "verify", "handoff"].includes(activePhase),
  );
  const timingQuery = useApiQuery(
    [...dswTimingQuestionsKey(projectId, workspaceId), activeRunId ?? "default"],
    async (signal) => (await dswHandoff.getTimingQuestions(projectId, workspaceId, signal)).data,
    {
      enabled: sheetActive && checked && activePhase === "handoff",
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );
  const savedEdaQuery = useApiQuery(
    [...dswRootKey(projectId, workspaceId), "eda", activeRunId ?? "default"],
    async (signal) =>
      (await dswEdaFeaturesPatternsOutcome.getLatestEda(projectId, workspaceId, signal, activeRunId)).data,
    {
      enabled: sheetActive && checked && activePhase === "explore",
      silentErrorCodes: [...SILENT_CODES, "NOT_FOUND", "WORKSPACE_NOT_OPENED"],
      refetchOnWindowFocus: false,
    },
  );
  const handoffRevision = useDswWorkingRevisionQuery({
    projectId,
    workspaceId,
    datasetId: datasetInfo?.datasetId,
    versionId: datasetInfo?.versionId,
    enabled: Boolean(sheetActive && checked && activePhase === "handoff"),
    explicitRunId: activeRunId,
  });
  const handoffRevisionNumber = handoffRevision.revisionNumber;

  const handoffPublishPreviewQuery = useApiQuery(
    [...dswRootKey(projectId, workspaceId), "publish-preview", activeRunId ?? "default", handoffRevisionNumber ?? 0],
    async (signal) =>
      (await dswHandoff.getPublishPreview(projectId, workspaceId, handoffRevisionNumber ?? 1, signal, activeRunId))
        .data,
    {
      enabled: Boolean(sheetActive && checked && activePhase === "handoff" && handoffRevisionNumber !== null),
      silentErrorCodes: [...SILENT_CODES, "NOT_FOUND", "FORBIDDEN", "WORKSPACE_NOT_OPENED"],
      refetchOnWindowFocus: false,
    },
  );
  const [handoffPublishMode, setHandoffPublishMode] = useState(false);
  const [handoffPublishNote, setHandoffPublishNote] = useState("");
  const [publishingVersion, setPublishingVersion] = useState(false);

  useEffect(() => {
    if (activePhase !== "handoff") setHandoffPublishMode(false);
  }, [activePhase]);

  const handlePublishFromGate = useCallback(async () => {
    if (!canWrite || handoffRevisionNumber === null || publishingVersion) return;
    if ((handoffPublishPreviewQuery.data?.integrity_errors ?? []).length > 0) return;
    setPublishingVersion(true);
    try {
      const runId = getDataRunId(projectId, workspaceId);
      const restatement = handoffPublishNote.trim() || null;
      const res = await dswHandoff.publishRevision(
        projectId,
        workspaceId,
        handoffRevisionNumber,
        { restatement },
        runId,
      );
      if (runId) {
        try {
          await stageRuns.finish(projectId, workspaceId, runId, "completed", undefined, {
            handoff: true,
            revision: handoffRevisionNumber,
            restatement,
          });
        } catch {
          // Keep the published dataset version even if the run is already finished or a turn is still winding down.
        }
      }
      toast.success(`Published dataset version v${res.data.version_number}`, {
        description: `Frozen from working revision #${handoffRevisionNumber}.`,
      });
      setHandoffPublishNote("");
      setHandoffPublishMode(false);
      await Promise.all([
        invalidateDswWorkspace(queryClient, projectId, workspaceId),
        queryClient.invalidateQueries({ queryKey: dataProgressKey(projectId, workspaceId) }),
        queryClient.invalidateQueries({ queryKey: dataHandoffKey(projectId, workspaceId) }),
        queryClient.invalidateQueries({ queryKey: ["stage-history", projectId] }),
      ]);
    } catch (err) {
      if (isDataRunMismatch(err)) return;
      const message =
        err instanceof Error && err.message ? err.message : "Could not publish dataset version. Please try again.";
      toast.error(message);
    } finally {
      setPublishingVersion(false);
    }
  }, [
    canWrite,
    handoffPublishNote,
    handoffPublishPreviewQuery.data?.integrity_errors,
    handoffRevisionNumber,
    projectId,
    publishingVersion,
    queryClient,
    workspaceId,
    getDataRunId,
  ]);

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
  const [customSplitMethod, setCustomSplitMethod] = useState<SealMethod>("random");
  const [customSplitPercent, setCustomSplitPercent] = useState("20");
  const [customSplitColumn, setCustomSplitColumn] = useState("");
  const [sealMethodTouched, setSealMethodTouched] = useState(false);
  const [sealingBusy, setSealingBusy] = useState(false);

  // Understand column selection state (Phase 03)
  const [selectedUnderstandCol, setSelectedUnderstandCol] = useState<string | null>(null);
  const [understandBusy, setUnderstandBusy] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: A new dataset version invalidates the previous selection.
  useEffect(() => {
    setSealOutcomePick("");
    setCustomSplitMethod("random");
    setCustomSplitPercent("20");
    setCustomSplitColumn("");
    setSealMethodTouched(false);
    setSelectedUnderstandCol(null);
    setActionNotice(null);
  }, [datasetInfo?.versionId]);

  // Diagnose state (Phase 05)
  const [diagnoseBusy, setDiagnoseBusy] = useState(false);
  const [localDiagnoseAnswers, setLocalDiagnoseAnswers] = useState<Map<string, FindingStatus>>(() => new Map());
  const [manualDiagnoseFindingId, setManualDiagnoseFindingId] = useState<string | null>(null);
  const [triggeredGuidedPhases, setTriggeredGuidedPhases] = useState<Set<string>>(() => new Set());

  const markGuidedTriggered = useCallback((key: string) => {
    setTriggeredGuidedPhases((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  }, []);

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
  const [localEdaStory, setEdaStory] = useState<EdaStoryResult | null>(() =>
    readCachedEdaStory(workspaceId, progress.clean_version),
  );
  const edaStory = localEdaStory ?? savedEdaQuery.data?.result ?? null;
  const [outcomeView, setOutcomeView] = useState<OutcomeViewResponse | null>(() =>
    readCachedOutcomeView(workspaceId, progress.clean_version),
  );
  const [predictedCols, setPredictedCols] = useState<Set<string>>(() => new Set());
  const [predictionNote, setPredictionNote] = useState("");
  const [openingOutcome, setOpeningOutcome] = useState(false);

  // Verify state (Phase 08)
  const verifyJob = useDswJob<VerificationResult>(projectId, workspaceId, { label: "Verification" });
  const [verifyVersionMode, setVerifyVersionMode] = useState<"v1" | "v2">("v2");
  const [lastVerification, setVerifyResult] = useState<VerificationResult | null>(null);
  const verifyResult =
    lastVerification && lastVerification.clean_version === progress.clean_version ? lastVerification : null;
  const verifyEarlier = progress.verification ?? currentHandoff?.verification ?? null;

  const analysisScope = JSON.stringify([workspaceId, progress.clean_version]);
  const latestScope = useRef(analysisScope);
  useEffect(() => {
    latestScope.current = analysisScope;
    setPredictedCols(new Set());
    setPredictionNote("");
    setLocalDiagnoseAnswers(new Map());
    setManualDiagnoseFindingId(null);
    setTriggeredGuidedPhases(new Set());
    setStepPreviews({});
    setSelectedStepId(null);
    setVerifyResult(null);
    setEdaStory(readCachedEdaStory(workspaceId, progress.clean_version));
    setOutcomeView(readCachedOutcomeView(workspaceId, progress.clean_version));
  }, [workspaceId, progress.clean_version, analysisScope]);

  // Clear transient hover/errors when switching phases or open decisions
  const resetContextKey = `${activePhase}:${openAsk?.callId ?? ""}:${openApproval?.callId ?? ""}`;
  useEffect(() => {
    void resetContextKey;
    setHoverPreview(null);
    setActionError(null);
    setActionNotice(null);
    setRejectingStep(false);
    setRejectStepReason("");
  }, [resetContextKey]);

  const totalRows = schema?.rows ?? datasetInfo?.rows ?? handoff?.dataset_version.rows ?? previewRows.length;
  const totalColumnsCount =
    columns.length || schema?.column_count || datasetInfo?.columns || handoff?.dataset_version.columns || 0;
  const outcomeUnlocked = recordedLooksCount > 0 || outcomeView !== null;

  const allFindings = useMemo(() => findingsQuery.data ?? [], [findingsQuery.data]);

  const detectedIntakeTimeCol = useMemo(() => detectTimeColumn(columns, schema?.columns), [columns, schema?.columns]);
  const hasIntakeOrderDrift = useMemo(
    () => allFindings.some((f) => /row_order|order_drift|change_point/i.test(`${f.kind} ${f.check}`)),
    [allFindings],
  );

  // Auto-select a time-order-preserving seal method before the user edits the split controls.
  useEffect(() => {
    if (sealMethodTouched || sealed) return;
    const rec = progress.seal_recommendation;
    if (rec && rec.method !== "none") {
      setCustomSplitMethod(rec.method);
      if (rec.columns?.[0]) setCustomSplitColumn(rec.columns[0]);
      else if (rec.method === "by_time" && detectedIntakeTimeCol) setCustomSplitColumn(detectedIntakeTimeCol);
      if (typeof rec.fraction === "number" && rec.fraction > 0 && rec.fraction < 1) {
        setCustomSplitPercent(String(Math.round(rec.fraction * 100)));
      }
      return;
    }
    if (detectedIntakeTimeCol) {
      setCustomSplitMethod("by_time");
      setCustomSplitColumn(detectedIntakeTimeCol);
      return;
    }
    if (hasIntakeOrderDrift) {
      setCustomSplitMethod("tail_by_order");
      setCustomSplitColumn("");
    }
  }, [detectedIntakeTimeCol, hasIntakeOrderDrift, progress.seal_recommendation, sealMethodTouched, sealed]);
  const sortedSteps = useMemo(() => sortSteps(stepsQuery.data ?? []), [stepsQuery.data]);
  const versionsList = useMemo(() => versionsQuery.data ?? [], [versionsQuery.data]);
  const currentId = currentVersionId(versionsList, progress.clean_version);
  const headVersion = versionsList.find((v) => v.id === currentId);
  const verifyPhaseItem = progress.phases?.find((p) => p.key === "verify");
  const verifyExitMet = verifyPhaseItem?.exit?.some((e) => e.key === "verified" && e.met) === true;
  const verifyFindingsCond = verifyResult?.conditions.find((c) => c.name === "findings");
  const verifyUnfixedErrorsCount = Array.isArray(verifyFindingsCond?.errors_unfixed)
    ? verifyFindingsCond.errors_unfixed.length
    : 0;
  const verifyIntegrityHolds = Boolean(
    verifyResult &&
      verifyResult.conditions.some((c) => c.name === "rebuild" && c.holds) &&
      verifyResult.conditions.some((c) => c.name === "steps" && c.holds) &&
      verifyUnfixedErrorsCount === 0,
  );
  const verifyClean = Boolean(verifyResult?.clean ?? verifyEarlier?.clean ?? handoff?.verification?.clean);
  const verifyReady = verifyClean || verifyExitMet || verifyIntegrityHolds || verifyPhaseItem?.state === "done";

  const evaluatedFindings = useMemo(
    () =>
      evaluateFindings({
        findings: allFindings,
        steps: sortedSteps,
        limitations: verifyResult?.limitations ?? verifyEarlier?.limitations,
        headVersionId: progress.clean_version ?? headVersion?.id ?? null,
        verificationCleanForCurrent: Boolean(
          verifyResult?.clean && verifyResult.conditions.length && verifyResult.conditions.every((c) => c.holds),
        ),
      }),
    [allFindings, sortedSteps, verifyResult, verifyEarlier?.limitations, progress.clean_version, headVersion?.id],
  );
  const activeProblemFindings = useMemo(
    () => evaluatedFindings.filter((item) => item.disposition.kind !== "rejected").map((item) => item.finding),
    [evaluatedFindings],
  );
  const unclassifiedFindings = useMemo(
    () => evaluatedFindings.filter((item) => item.disposition.needsReview).map((item) => item.finding),
    [evaluatedFindings],
  );
  // Build columnAnswers map from column-scoped classified findings + local answers
  // (exclude table-wide findings like duplicate rows so unrelated columns are not stamped as column errors)
  const columnAnswers = useMemo(() => {
    const map = new Map<string, FindingStatus>();
    const tableWideThreshold = Math.max(8, columns.length > 0 ? columns.length - 1 : 8);
    const statusPriority = (status: FindingStatus): number =>
      status === "error" ? 0 : status === "signal" ? 1 : status === "undecidable" ? 2 : 3;

    for (const f of activeProblemFindings) {
      if (f.status === "unknown") continue;
      if (f.columns.length === 0 || (columns.length > 0 && f.columns.length >= tableWideThreshold)) continue;
      for (const col of f.columns) {
        const prev = map.get(col);
        if (!prev || statusPriority(f.status) < statusPriority(prev)) {
          map.set(col, f.status);
        }
      }
    }
    for (const [col, status] of localDiagnoseAnswers) {
      map.set(col, status);
    }
    return map;
  }, [activeProblemFindings, columns.length, localDiagnoseAnswers]);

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

  const constraints = progress.constraints ?? currentHandoff?.constraints ?? [];
  const { forbiddenColumns } = useMemo(() => partitionConstraints(constraints), [constraints]);

  const previewOutcome = declaredOutcome || (activePhase === "intake" ? sealOutcomePick || null : null);
  const sheetData = useMemo(
    () =>
      deriveSheetCells({
        columns,
        schemaTypes,
        rows: previewRows,
        mode,
        declaredOutcome: previewOutcome,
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
      previewOutcome,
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
    async (method: SealMethod, fraction: number, splitColumns: string[] = []) => {
      if (!canWrite || sealed || sealingBusy || sealJob.isRunning) return;
      const targetOutcome = declaredOutcome ?? (columns.includes(sealOutcomePick) ? sealOutcomePick : null);
      if (!targetOutcome) return;
      setSealingBusy(true);
      setActionError(null);
      setActionNotice(null);
      try {
        if (!declaredOutcome) {
          await dswProgressPhase.declareOutcome(
            projectId,
            workspaceId,
            targetOutcome,
            getDataRunId(projectId, workspaceId),
          );
        }
        const result = await sealJob.start(() =>
          dswProgressPhase.seal(
            projectId,
            workspaceId,
            { method, fraction: method === "none" ? 0 : fraction, columns: splitColumns },
            getDataRunId(projectId, workspaceId),
          ),
        );
        rememberSeal(projectId, workspaceId, datasetInfo?.versionId, result);
        setActionNotice(
          method === "none" ? "Exploratory-only recorded · all rows readable." : "Confirmation rows sealed.",
        );
        await invalidateDswWorkspace(queryClient, projectId, workspaceId);
      } catch (err) {
        if (isDataRunMismatch(err)) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        setActionError(describeDswError(err, { area: "seal", projectId, datasetId: datasetInfo?.datasetId }));
        // Outcome declaration can succeed independently of the seal job.
        await invalidateDswWorkspace(queryClient, projectId, workspaceId);
      } finally {
        setSealingBusy(false);
      }
    },
    [
      canWrite,
      columns,
      datasetInfo?.datasetId,
      datasetInfo?.versionId,
      declaredOutcome,
      projectId,
      queryClient,
      sealJob,
      sealed,
      sealOutcomePick,
      sealingBusy,
      workspaceId,
      getDataRunId,
    ],
  );

  const handleDeclareOutcomeFromHeader = useCallback(
    async (column: string) => {
      if (!canWrite || understandBusy) return;
      setUnderstandBusy(true);
      setActionError(null);
      setActionNotice(null);
      try {
        await dswProgressPhase.declareOutcome(projectId, workspaceId, column, getDataRunId(projectId, workspaceId));
        setActionNotice(`Outcome column declared: ${column}.`);
        setSelectedUnderstandCol(null);
        await invalidateDswWorkspace(queryClient, projectId, workspaceId);
      } catch (err) {
        if (isDataRunMismatch(err)) return;
        setActionError(describeDswError(err, { area: "outcome", projectId, datasetId: datasetInfo?.datasetId }));
      } finally {
        setUnderstandBusy(false);
      }
    },
    [canWrite, datasetInfo?.datasetId, projectId, queryClient, understandBusy, workspaceId, getDataRunId],
  );

  const handleConfirmRole = useCallback(
    async (column: string, role: ColumnRole) => {
      if (!canWrite || understandBusy) return;
      setUnderstandBusy(true);
      setActionError(null);
      setActionNotice(null);
      try {
        const res = await dswDictionaryContextDocuments.confirmColumnRole(
          projectId,
          workspaceId,
          column,
          role,
          getDataRunId(projectId, workspaceId),
        );
        setActionNotice(`Confirmed ${column} as ${res.data.role}.`);
        setSelectedUnderstandCol(null);
        await invalidateDswWorkspace(queryClient, projectId, workspaceId);
      } catch (err) {
        if (isDataRunMismatch(err)) return;
        setActionError(describeDswError(err, { area: "dictionary", projectId, datasetId: datasetInfo?.datasetId }));
      } finally {
        setUnderstandBusy(false);
      }
    },
    [canWrite, datasetInfo?.datasetId, projectId, queryClient, understandBusy, workspaceId, getDataRunId],
  );

  const handleClassifyFinding = useCallback(
    async (findingId: string, column: string | null, status: FindingStatus, reason: string) => {
      if (!canWrite || diagnoseBusy) return;
      setDiagnoseBusy(true);
      setActionError(null);
      setActionNotice(null);
      try {
        await dswFindingsCoverageCardsCritique.classifyFinding(
          projectId,
          workspaceId,
          findingId,
          {
            status,
            reason,
          },
          getDataRunId(projectId, workspaceId),
        );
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
        if (isDataRunMismatch(err)) return;
        setActionError(describeDswError(err, { area: "checks", projectId, datasetId: datasetInfo?.datasetId }));
      } finally {
        setDiagnoseBusy(false);
      }
    },
    [canWrite, datasetInfo?.datasetId, diagnoseBusy, projectId, queryClient, workspaceId, getDataRunId],
  );

  const handlePreviewStep = useCallback(
    async (stepId: string) => {
      if (!canWrite || previewStepJob.isRunning) return;
      setActionError(null);
      try {
        const result = await previewStepJob.start(() =>
          dswStepsParamsVersions.previewStep(projectId, workspaceId, stepId, getDataRunId(projectId, workspaceId)),
        );
        if (latestScope.current !== analysisScope || result.step !== stepId) return;
        setStepPreviews((prev) => ({ ...prev, [stepId]: parsePreview(result) }));
      } catch (err) {
        if (isDataRunMismatch(err)) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        setActionError(describeTreatError(err, { area: "preview", projectId, datasetId: datasetInfo?.datasetId }));
      }
    },
    [analysisScope, canWrite, datasetInfo?.datasetId, previewStepJob, projectId, workspaceId, getDataRunId],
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

  const handleApproveStepsBatch = useCallback(
    async (stepIds: readonly string[]) => {
      if (!canWrite || treatBusy || stepIds.length === 0) return;
      setTreatBusy(true);
      setActionError(null);
      setActionNotice(null);
      let approvedCount = 0;
      try {
        for (const stepId of stepIds) {
          const revision = await withLatestRevision(revisionRef.current, (number) =>
            dswStepsParamsVersions
              .approveRevisionStep(projectId, workspaceId, number, stepId, {
                reason: "Batch approved in Treat review.",
              })
              .then((res) => res.data),
          );
          revisionRef.current = revision.number;
          approvedCount += 1;
        }
        setActionNotice(`${approvedCount} ${approvedCount === 1 ? "step" : "steps"} approved · clean version rebuilt.`);
        await invalidateDswWorkspace(queryClient, projectId, workspaceId);
      } catch (err) {
        if (approvedCount > 0) {
          await invalidateDswWorkspace(queryClient, projectId, workspaceId);
        }
        setActionError(describeTreatError(err, { area: "approve", projectId, datasetId: datasetInfo?.datasetId }));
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
      const result = await edaJob.start(() =>
        dswEdaFeaturesPatternsOutcome.runEda(projectId, workspaceId, getDataRunId(projectId, workspaceId)),
      );
      if (latestScope.current !== analysisScope) return;
      setEdaStory(result);
      writeCachedEdaStory(workspaceId, progress.clean_version, result);
      await invalidateDswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      if (isDataRunMismatch(err)) return;
      if (err instanceof DOMException && err.name === "AbortError") return;
      setActionError(describeEdaError(err, { area: "eda", projectId, datasetId: datasetInfo?.datasetId }));
    }
  }, [
    analysisScope,
    canWrite,
    checked,
    datasetInfo?.datasetId,
    edaJob,
    progress.clean_version,
    projectId,
    queryClient,
    workspaceId,
    getDataRunId,
  ]);

  const handleOpenOutcomeGate = useCallback(async () => {
    if (!canWrite || !checked || openingOutcome) return;
    const { request } = outcomeIntent(predictedCols, predictionNote);
    setOpeningOutcome(true);
    setActionError(null);
    try {
      const res = await dswEdaFeaturesPatternsOutcome.showOutcome(
        projectId,
        workspaceId,
        request,
        getDataRunId(projectId, workspaceId),
      );
      if (latestScope.current !== analysisScope) return;
      setOutcomeView(res.data);
      writeCachedOutcomeView(workspaceId, progress.clean_version, res.data);
      setActionNotice(`Outcome unlocked · recorded look ${res.data.look}.`);
      await invalidateDswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      if (isDataRunMismatch(err)) return;
      setActionError(describeEdaError(err, { area: "outcome", projectId, datasetId: datasetInfo?.datasetId }));
    } finally {
      setOpeningOutcome(false);
    }
  }, [
    canWrite,
    checked,
    datasetInfo?.datasetId,
    openingOutcome,
    analysisScope,
    predictedCols,
    predictionNote,
    progress.clean_version,
    projectId,
    queryClient,
    workspaceId,
    getDataRunId,
  ]);

  const handleRunVerify = useCallback(async () => {
    if (!canWrite || verifyJob.isRunning) return;
    setActionError(null);
    try {
      const done = await verifyJob.start(() =>
        dswVerifyCompare.verify(projectId, workspaceId, {}, getDataRunId(projectId, workspaceId)),
      );
      setVerifyResult(done);
      await invalidateDswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      if (isDataRunMismatch(err)) return;
      if (err instanceof DOMException && err.name === "AbortError") return;
      setActionError(describeTreatError(err, { area: "verify", projectId, datasetId: datasetInfo?.datasetId }));
    }
  }, [canWrite, datasetInfo?.datasetId, projectId, queryClient, verifyJob, workspaceId, getDataRunId]);

  // ---- Build Right-Rail Decision Card (priority: open agent decision -> phase-native decision) ----
  const dockedDecision = useMemo<DockedDecisionSpec | null>(() => {
    const phaseOrder: WorkflowPhaseKey[] = [
      "choose",
      "intake",
      "understand",
      "survey",
      "diagnose",
      "treat",
      "explore",
      "verify",
      "handoff",
    ];
    const activeIdx = phaseOrder.indexOf(activePhase);
    let furthestIdx = -1;
    const verifyPhaseState = progress.phases?.find((p) => p.key === "verify")?.state;
    for (const p of progress.phases ?? []) {
      const hasDirectWork =
        (p.key === "explore" && Boolean(edaStory)) ||
        (p.key === "verify" &&
          (Boolean(verifyResult) ||
            Boolean(verifyEarlier) ||
            (typeof p.verifications === "number" && p.verifications > 0)));
      if (p.state === "not_started" && !hasDirectWork) continue;
      // Pre-seeded timing questions in Handoff can mark handoff non-idle before Verify completes;
      // don't let that treat Explore/Verify as past phases and suppress their bottom decision gate.
      if (p.key === "handoff" && p.published !== true && verifyPhaseState !== "done" && !p.current) {
        continue;
      }
      const idx = phaseOrder.indexOf(p.key);
      if (idx > furthestIdx) furthestIdx = idx;
    }
    if (verifyClosed || verifyPhaseState === "done") {
      furthestIdx = Math.max(furthestIdx, phaseOrder.indexOf("handoff"));
    }
    const isViewingPastPhase = furthestIdx > activeIdx && activeIdx >= 0;
    const isViewingFuturePhase = activeIdx > furthestIdx && furthestIdx >= 0;
    const agentPhaseKey = furthestIdx >= 0 ? phaseOrder[furthestIdx] : activePhase;
    const agentPhaseLabel =
      agentPhaseKey === "verify" ? "Validate" : agentPhaseKey.charAt(0).toUpperCase() + agentPhaseKey.slice(1);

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
        kicker: `${actorName} asks you · ${agentPhaseLabel}`,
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

    // 2. Open agent `approval_request` is handled by shared WorkspaceTimeline; avoid phase fallback while waiting
    if (openApproval) return null;

    if (!sheetActive || isChecking || !checked) return null;

    // 3. Phase 02 Intake: Seal holdout split (or advance to Understand once sealed, only when idle and not peeking back at a past phase)
    if (activePhase === "intake") {
      if (sealed) {
        if (agentWorking || isViewingPastPhase) return null;
        return {
          id: "intake-sealed-next",
          kicker: "Steward · Intake complete",
          counter: "sealed",
          question: "Test set is sealed — ready to start 3 · Understand",
          context:
            "Move to Understand so Data agent inspects the schema, proposes column meanings, units, and roles, and guides you through the next phases.",
          options: [
            {
              id: "intake-to-understand",
              label: onGuideAgent ? "Continue to 3 · Understand with Data agent" : "Review column roles",
              consequence: onGuideAgent
                ? "Open Phase 3 · Understand and let Data agent propose column roles & meanings"
                : "Open Phase 3 · Understand",
              recommended: true,
              onPick: () => {
                onSelectPhase("understand");
                if (onGuideAgent) {
                  markGuidedTriggered("understand");
                  onGuideAgent(
                    "Work through Phase 3 (Understand): inspect the dataset schema and any attached documentation, propose meanings, units, and roles for the columns, confirm the study context, and continue through the preparation workflow.",
                    "Start 3 · Understand with Data agent",
                  );
                }
              },
            },
          ],
        };
      }

      if (canWrite && !agentWorking) {
        const outcome = declaredOutcome ?? (columns.includes(sealOutcomePick) ? sealOutcomePick : "");
        const split0 = deriveSealHoverPreview(totalRows, "none", 0);
        const rowsSummary = (preview: ReturnType<typeof deriveSealHoverPreview>, fallback: string) =>
          preview.explorationRows !== null && preview.confirmationRows !== null
            ? `≈ ${numFmt.format(preview.explorationRows)} to explore · ≈ ${numFmt.format(preview.confirmationRows)} held back`
            : fallback;

        const busySeal = sealingBusy || sealJob.isRunning;
        const detectedTimeCol = detectTimeColumn(columns, schema?.columns);
        const hasTimeOrderSignal =
          Boolean(detectedTimeCol) ||
          allFindings.some((f) => /row_order|order_drift|change_point|time/i.test(`${f.kind} ${f.check}`));
        const activeSplitMethod: SealMethod = customSplitMethod;
        const customMethodMeta =
          SEAL_METHOD_OPTIONS.find((item) => item.value === activeSplitMethod) ?? SEAL_METHOD_OPTIONS[0];
        const customPct = Number(customSplitPercent);
        const customFraction = activeSplitMethod === "none" ? 0 : customPct / 100;
        const validCustomFraction =
          activeSplitMethod === "none" || (Number.isFinite(customFraction) && customFraction > 0 && customFraction < 1);
        const customColumnValid = !customMethodMeta.needsColumn || columns.includes(customSplitColumn);
        const customPreview = deriveSealHoverPreview(totalRows, activeSplitMethod, customFraction);
        const canRunCustom = Boolean(outcome) && validCustomFraction && customColumnValid;
        const splitColumnOptions = columns.filter((col) => col !== outcome);
        const randomOnTimeWarning = hasTimeOrderSignal && activeSplitMethod === "random";

        const suggestedOutcomes = !declaredOutcome ? suggestOutcomeColumns(columns) : [];
        const outcomeControl = (
          <div
            className={cn(
              "flex flex-col gap-2.5 rounded-xl border p-3 text-xs transition-colors",
              outcome ? "border-emerald-500/35 bg-emerald-500/[0.06]" : "border-border/80 bg-muted/30",
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className={cn(
                    "grid size-7 shrink-0 place-items-center rounded-lg border",
                    outcome
                      ? "border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                      : "border-border/80 bg-background text-muted-foreground",
                  )}
                >
                  {outcome ? (
                    <Check className="size-3.5" aria-hidden="true" />
                  ) : (
                    <Target className="size-3.5" aria-hidden="true" />
                  )}
                </span>
                <div className="min-w-0">
                  <p className="font-medium text-foreground text-[13px] leading-tight">Outcome column</p>
                  <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                    {outcome
                      ? "Target selected — pick a holdout split below to seal."
                      : "Choose the column you want to predict to unlock split options."}
                  </p>
                </div>
              </div>
              {declaredOutcome ? (
                <Badge variant="secondary" className="h-7 px-2.5 font-mono text-xs">
                  {declaredOutcome}
                </Badge>
              ) : (
                <Select value={outcome} onValueChange={setSealOutcomePick} disabled={busySeal || columns.length === 0}>
                  <SelectTrigger
                    size="sm"
                    aria-label="Outcome column"
                    className="h-8 w-52 bg-background font-mono text-xs shadow-2xs"
                  >
                    <SelectValue placeholder="Select column…" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {columns.map((column) => (
                        <SelectItem key={column} value={column} className="font-mono text-xs">
                          {column}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              )}
            </div>
            {!declaredOutcome && suggestedOutcomes.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 border-border/60 border-t pt-2">
                <span className="text-[11px] text-muted-foreground">Suggested:</span>
                {suggestedOutcomes.map((col) => {
                  const selected = outcome === col;
                  return (
                    <button
                      key={col}
                      type="button"
                      disabled={busySeal}
                      onClick={() => setSealOutcomePick(col)}
                      className={cn(
                        "inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border px-2 font-mono text-[11px] transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                        selected
                          ? "border-foreground bg-foreground text-background"
                          : "border-border/80 bg-background text-foreground hover:bg-muted",
                      )}
                    >
                      {selected && <Check className="size-3" aria-hidden="true" />}
                      {col}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );

        return {
          id: "intake-seal-decision",
          kicker: "Steward asks you · Intake & seal",
          counter: outcome ? `target: ${outcome}` : "pick outcome",
          question: "Keep some rows unseen for the final test?",
          context:
            "Held-back rows stay hidden until a locked test plan requests them. This choice is final for this dataset.",
          hint: !outcome
            ? "Choose an outcome column above first"
            : customMethodMeta.needsColumn && !customColumnValid
              ? `Choose a ${activeSplitMethod === "by_time" ? "time" : "group"} column above`
              : undefined,
          submitting: busySeal,
          extraControls: (
            <div className="flex flex-col gap-2">
              {outcomeControl}
              <div className="flex flex-col gap-2.5 rounded-xl border border-border/70 bg-background/80 p-3 text-xs">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <span className="font-medium text-muted-foreground">Split method</span>
                    <Select
                      value={activeSplitMethod}
                      onValueChange={(value) => {
                        const nextMethod = value as SealMethod;
                        setSealMethodTouched(true);
                        setCustomSplitMethod(nextMethod);
                        setCustomSplitColumn(nextMethod === "by_time" && detectedTimeCol ? detectedTimeCol : "");
                      }}
                      disabled={busySeal}
                    >
                      <SelectTrigger size="sm" aria-label="Split method" className="h-8 w-full bg-background text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {SEAL_METHOD_OPTIONS.filter((opt) => opt.value !== "none").map((opt) => (
                            <SelectItem key={opt.value} value={opt.value} className="text-xs">
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex flex-col gap-1">
                    <span className="font-medium text-muted-foreground">Holdout (%)</span>
                    <div className="flex items-center gap-1.5">
                      {(["15", "20", "30"] as const).map((pct) => (
                        <Button
                          key={pct}
                          type="button"
                          size="xs"
                          variant={customSplitPercent === pct ? "default" : "outline"}
                          disabled={busySeal}
                          className="h-8 flex-1 tabular-nums"
                          onClick={() => setCustomSplitPercent(pct)}
                        >
                          {pct}%
                        </Button>
                      ))}
                      <Input
                        type="number"
                        min={5}
                        max={50}
                        step={5}
                        value={customSplitPercent}
                        onChange={(e) => setCustomSplitPercent(e.target.value)}
                        disabled={busySeal}
                        aria-label="Holdout percentage"
                        className="h-8 w-16 bg-background text-right font-mono text-xs"
                      />
                    </div>
                  </div>
                </div>

                {customMethodMeta.needsColumn && (
                  <div className="flex flex-col gap-1">
                    <span className="font-medium text-muted-foreground">
                      {activeSplitMethod === "by_time" ? "Time column" : "Group / entity column"}
                    </span>
                    <Select
                      value={customSplitColumn}
                      onValueChange={(val) => {
                        setSealMethodTouched(true);
                        setCustomSplitColumn(val);
                      }}
                      disabled={busySeal || splitColumnOptions.length === 0}
                    >
                      <SelectTrigger
                        size="sm"
                        aria-label="Split column"
                        className="h-8 w-full bg-background font-mono text-xs"
                      >
                        <SelectValue
                          placeholder={
                            activeSplitMethod === "by_time" ? "Select date/time column…" : "Select group/entity column…"
                          }
                        />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {splitColumnOptions.map((column) => (
                            <SelectItem key={column} value={column} className="font-mono text-xs">
                              {column}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </div>
                )}

                <p
                  className={cn(
                    "text-[11px] leading-snug",
                    randomOnTimeWarning ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground",
                  )}
                >
                  {randomOnTimeWarning
                    ? detectedTimeCol
                      ? `Detected time column "${detectedTimeCol}". Use "By time column" or "Tail by row order" so future rows do not leak into exploration.`
                      : 'Time-order drift detected. Use "Tail by row order" or "By time column" to preserve row order.'
                    : customMethodMeta.hint}
                </p>
              </div>
            </div>
          ),
          options: [
            {
              id: "seal-confirm",
              label:
                customMethodMeta.needsColumn && customSplitColumn
                  ? `Seal ${Math.round(customFraction * 100)}% (${customMethodMeta.label}: ${customSplitColumn})`
                  : `Seal ${Math.round(customFraction * 100)}% (${customMethodMeta.label})`,
              consequence: rowsSummary(customPreview, "Hold back confirmation rows for final validation"),
              recommended: !randomOnTimeWarning,
              disabled: !canRunCustom,
              hoverPreview: customPreview,
              onPick: () =>
                void handleRunSeal(
                  activeSplitMethod,
                  customFraction,
                  customMethodMeta.needsColumn && customSplitColumn ? [customSplitColumn] : [],
                ),
            },
            {
              id: "seal-explore",
              label: "Explore only (no holdout)",
              consequence: "All rows remain readable · results stay exploratory",
              disabled: !outcome,
              hoverPreview: split0,
              onPick: () => void handleRunSeal("none", 0),
            },
          ],
        };
      }
    }

    // 4. Phase 03 Understand: Outcome / Role confirmation on clicked header (or next step when genuinely ready)
    if (activePhase === "understand" && !selectedUnderstandCol && !agentWorking && !isViewingPastPhase) {
      const understandPhase = progress.phases?.find((phase) => phase.key === "understand");
      const describedCount = dictionaryQuery.data?.columns.length ?? 0;
      const understandReady =
        (understandPhase?.ready === true || understandPhase?.state === "done") &&
        (columns.length === 0 || describedCount > 0);
      if (understandReady) {
        return {
          id: "understand-done-next",
          kicker: "Data agent · 3 · Understand ready",
          counter: `${columns.length} cols`,
          question: "Column dictionary is ready — continue to 4 · Survey?",
          context:
            "Click any column on the left to edit its role, or move to Survey so the agent checks distributions and findings across the whole table.",
          options: [
            {
              id: "understand-to-survey",
              label: "Continue to 4 · Survey",
              consequence: onGuideAgent
                ? "Switch to Survey and run full-table checks with Data agent"
                : "Open Phase 4 · Survey",
              recommended: true,
              onPick: () => {
                onSelectPhase("survey");
                onGuideAgent?.(
                  "Continue to Survey: inspect the full-table check findings and structure profile, then summarize the key issues that need diagnosis.",
                  "Continue to 4 · Survey",
                );
              },
            },
          ],
        };
      }

      if (
        canWrite &&
        sealed &&
        onGuideAgent &&
        describedCount === 0 &&
        !triggeredGuidedPhases.has("understand") &&
        understandPhase?.state !== "done"
      ) {
        return {
          id: "understand-start-agent",
          kicker: "Data agent · 3 · Understand",
          counter: `${columns.length} cols`,
          question: "Start describing columns and roles with Data agent?",
          context:
            "Data agent will inspect the schema and documentation, propose column meanings, units, and roles, and ask you whenever context is uncertain.",
          options: [
            {
              id: "understand-run-agent",
              label: "Start Understand with Data agent",
              consequence: "Propose meanings, units, and roles for all columns automatically",
              recommended: true,
              onPick: () => {
                markGuidedTriggered("understand");
                onGuideAgent(
                  "Work through Phase 3 (Understand): inspect the dataset schema and any attached documentation, propose meanings, units, and roles for the columns, confirm the study context, and continue through the preparation workflow.",
                  "Start 3 · Understand with Data agent",
                );
              },
            },
          ],
        };
      }
    }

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
            : "Ask Steward to propose a definition before confirming this field’s role.",
      );

      return {
        id: `understand-${selectedUnderstandCol}`,
        kicker: "Data agent asks you · Understand",
        counter: isCurrentOutcome
          ? "declared outcome"
          : meaning?.confirmed_by
            ? "confirmed"
            : meaning
              ? "proposed"
              : "unassigned",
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

    // 5. Phase 05 Diagnose: Do NOT auto-pop 20+ per-finding gates (agent classifies automatically; user only answers real backend openAsk/openApproval).
    if (
      activePhase === "diagnose" &&
      manualDiagnoseFindingId &&
      activeDiagnoseFinding?.id === manualDiagnoseFindingId &&
      !agentWorking
    ) {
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

    // 6. Phase 06 Treat: Approve / Reject proposed step with impact counts (only when idle)
    if (activePhase === "treat" && activeTreatStep && activeTreatStep.state === "proposed" && !agentWorking) {
      const previewInfo = stepPreviews[activeTreatStep.id] ?? null;
      const imp = previewInfo?.impact;
      const metrics = [
        { label: "Columns", value: activeTreatStep.columns.join(", ") || "Table" },
        ...(treatDiff
          ? [{ label: "Changed cells in preview", value: numFmt.format(treatDiff.changedCells.size) }]
          : []),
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
        impact: imp,
        impactMeta: previewInfo ? { part: previewInfo.part, locality: previewInfo.locality } : undefined,
        governance: { changeTier: activeTreatStep.step_class, actor: activeTreatStep.proposed_by },
        evidence: allFindings
          .filter((item) => activeTreatStep.findings.includes(item.id))
          .map((item) => ({ id: item.id, label: item.kind, summary: item.reason || item.check, source: item.source })),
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

    // 7. Phase 07 Explore: Outcome gate prediction panel (only when Explore is actually active/reached, never while peeking ahead)
    const explorePhase = progress.phases?.find((p) => p.key === "explore");
    const exploreReached = explorePhase?.current === true || explorePhase?.state === "in_progress";
    if (activePhase === "explore" && declaredOutcome && !outcomeUnlocked && exploreReached && !agentWorking) {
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
      const { exploratory } = outcomeIntent(predictedCols, predictionNote);
      return {
        id: "explore-outcome-gate",
        kicker: "Steward asks you · Explore",
        counter: `${selectedList.length} predicted`,
        question: `How would you like to explore ${declaredOutcome}?`,
        context:
          "Select columns in the data table or enter a prediction. Leave both blank to explore without a prediction. Opening the outcome records a look.",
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
              placeholder="Optional prediction or rationale…"
              aria-label="Prediction note"
              className="h-8 bg-background text-xs"
            />
          </div>
        ),
        options: [
          {
            id: "unlock-outcome",
            label: exploratory ? "Explore without a prediction" : "Record prediction & open outcome",
            consequence: exploratory
              ? `Records a look with the note “${explorationNote}”.`
              : "Records a look and compares the outcome with your prediction.",
            disabled: !canWrite || openingOutcome,
            onPick: () => void handleOpenOutcomeGate(),
          },
        ],
      };
    }

    // 9. Guided next-step card when idle on Survey / Diagnose / Treat / Explore / Validate / Handoff
    // Never pop up guided gates when peeking at past completed phases or future not-started phases,
    // except Explore / Verify when the user directly enters them with checked data.
    const allowPhaseGate =
      !isViewingPastPhase &&
      (!isViewingFuturePhase ||
        (checked && (activePhase === "explore" || activePhase === "verify" || activePhase === "handoff")));
    if (!agentWorking && canWrite && allowPhaseGate) {
      const phaseState = progress.phases?.find((p) => p.key === activePhase)?.state;
      if (activePhase === "survey") {
        const done = phaseState === "done";
        const triggerKey = done ? "survey:done" : "survey:start";
        if (triggeredGuidedPhases.has(triggerKey)) return null;
        return {
          id: done ? "survey-done-next" : "survey-start-next",
          kicker: done ? "Data agent · 4 · Survey complete" : "Data agent · 4 · Survey",
          question: done ? "Survey complete — continue to 5 · Diagnose?" : "Run Survey across all columns?",
          context: done
            ? "Move to Diagnose to classify findings into errors, signals, or limitations."
            : "Data agent will review all findings and column distributions, then highlight what needs diagnosis.",
          options: done
            ? [
                {
                  id: "survey-to-diagnose",
                  label: "Continue to 5 · Diagnose",
                  consequence: "Review and classify findings from Survey",
                  recommended: true,
                  onPick: () => {
                    markGuidedTriggered("survey:done");
                    onSelectPhase("diagnose");
                    onGuideAgent?.(
                      "Continue to Diagnose: walk through the highest-impact findings from Survey and help classify each as error, signal, or limitation.",
                      "Continue to 5 · Diagnose",
                    );
                  },
                },
              ]
            : [
                {
                  id: "survey-run-agent",
                  label: "Start 4 · Survey with Data agent",
                  consequence: "Profile distributions and summarize check findings",
                  recommended: true,
                  disabled: !onGuideAgent,
                  onPick: () => {
                    markGuidedTriggered("survey:start");
                    onGuideAgent?.(
                      "Run Survey on this dataset: review the check findings and structure profile across all columns, summarize what needs diagnosis, and propose moving to Diagnose when Survey exit conditions are met.",
                      "Start 4 · Survey",
                    );
                  },
                },
                ...(allFindings.length > 0
                  ? [
                      {
                        id: "survey-skip-to-diagnose",
                        label: "Continue directly to 5 · Diagnose",
                        consequence: `${allFindings.length} findings are already ready to classify`,
                        onPick: () => {
                          markGuidedTriggered("survey:start");
                          onSelectPhase("diagnose");
                        },
                      },
                    ]
                  : []),
              ],
        };
      }

      if (activePhase === "diagnose" && !manualDiagnoseFindingId) {
        const done = phaseState === "done";
        const triggerKey = done ? "diagnose:done" : "diagnose:start";
        if (triggeredGuidedPhases.has(triggerKey)) return null;
        return {
          id: done ? "diagnose-done-next" : "diagnose-start-next",
          kicker: done ? "Data agent · 5 · Diagnose complete" : "Data agent · 5 · Diagnose",
          question: done ? "Diagnosis complete — continue to 6 · Treat?" : "Start diagnosing data quality findings?",
          context: done
            ? "Move to Treat so Data agent can propose cleaning steps for the diagnosed errors."
            : "Data agent will inspect findings and surface items that need your classification.",
          options: [
            done
              ? {
                  id: "diagnose-to-treat",
                  label: "Continue to 6 · Treat",
                  consequence: "Review proposed cleaning steps",
                  recommended: true,
                  onPick: () => {
                    markGuidedTriggered("diagnose:done");
                    onSelectPhase("treat");
                    onGuideAgent?.(
                      "Continue to Treat: propose concrete cleaning steps for the diagnosed errors and leave approval to me.",
                      "Continue to 6 · Treat",
                    );
                  },
                }
              : {
                  id: "diagnose-run-agent",
                  label: "Start 5 · Diagnose with Data agent",
                  consequence: "Inspect findings and surface items for classification",
                  recommended: true,
                  disabled: !onGuideAgent,
                  onPick: () => {
                    markGuidedTriggered("diagnose:start");
                    onGuideAgent?.(
                      "Work through Diagnose: review the check findings and classify or ask me about each real issue.",
                      "Start 5 · Diagnose",
                    );
                  },
                },
          ],
        };
      }

      if (activePhase === "treat" && (!activeTreatStep || activeTreatStep.state !== "proposed")) {
        const done = phaseState === "done";
        const triggerKey = done ? "treat:done" : "treat:start";
        if (triggeredGuidedPhases.has(triggerKey)) return null;
        return {
          id: done ? "treat-done-next" : "treat-start-next",
          kicker: done ? "Data agent · 6 · Treat complete" : "Data agent · 6 · Treat",
          question: done ? "Cleaning complete — continue to 7 · Explore?" : "Ask Data agent to propose cleaning steps?",
          context: done
            ? "Move to Explore to run exploratory analysis on the clean dataset."
            : "Data agent will draft cleaning steps based on diagnosed issues and wait for your approval.",
          options: done
            ? [
                {
                  id: "treat-to-explore",
                  label: "Continue to 7 · Explore",
                  consequence: "Inspect patterns and outcome relations",
                  recommended: true,
                  onPick: () => {
                    markGuidedTriggered("treat:done");
                    onSelectPhase("explore");
                  },
                },
              ]
            : [
                {
                  id: "treat-run-agent",
                  label: "Propose cleaning steps",
                  consequence: "Draft cleaning recipe for your review",
                  recommended: true,
                  disabled: !onGuideAgent,
                  onPick: () => {
                    markGuidedTriggered("treat:start");
                    onGuideAgent?.(
                      "Work through Treat: propose cleaning steps for the diagnosed issues and wait for my approval before applying.",
                      "Propose cleaning steps",
                    );
                  },
                },
                {
                  id: "treat-skip-to-explore",
                  label: "Continue to 7 · Explore",
                  consequence: "Keep the table as is and move on to exploratory analysis",
                  onPick: () => {
                    markGuidedTriggered("treat:start");
                    onSelectPhase("explore");
                  },
                },
              ],
        };
      }

      if (activePhase === "explore" && phaseState !== "done" && (outcomeUnlocked || !declaredOutcome)) {
        return {
          id: "explore-next",
          kicker: "Data agent · 7 · Explore",
          question: edaStory ? "EDA ready — continue to 8 · Verify?" : "Run exploratory analysis (EDA)?",
          context: edaStory
            ? "Review features and patterns, or continue to Verify to validate the clean version."
            : "Compute distributions, feature patterns, and summary charts on the exploration split.",
          submitting: edaJob.isRunning || advancingPhase,
          options: edaStory
            ? [
                {
                  id: "explore-to-verify",
                  label: "Continue to 8 · Verify",
                  consequence: "Close Explore and validate the clean dataset",
                  recommended: true,
                  onPick: () => {
                    if (onAdvancePhase) void onAdvancePhase("verify");
                    else onSelectPhase("verify");
                  },
                },
                ...(onGuideAgent
                  ? [
                      {
                        id: "explore-agent-verify",
                        label: "Ask Data agent to verify",
                        consequence: "Summarize exploration findings and run verification with Data agent",
                        onPick: () => {
                          if (onAdvancePhase) void onAdvancePhase("verify");
                          else onSelectPhase("verify");
                          onGuideAgent(
                            "Continue to Verify: summarize the key exploration findings, move to Verify, and check validation gates and independent critique.",
                            "Continue to 8 · Verify",
                          );
                        },
                      },
                    ]
                  : []),
              ]
            : [
                {
                  id: "explore-run-eda",
                  label: "Run EDA now",
                  consequence: "Generate distributions and feature patterns",
                  recommended: true,
                  onPick: () => void handleRunEda(),
                },
                ...(onGuideAgent
                  ? [
                      {
                        id: "explore-run-agent",
                        label: "Explore with Data agent",
                        consequence: "Let Data agent run EDA and highlight key signals",
                        onPick: () =>
                          onGuideAgent(
                            "Work through Explore: run EDA on the exploration split, summarize key distributions and feature patterns, then prepare to move to Verify.",
                            "Explore with Data agent",
                          ),
                      },
                    ]
                  : []),
              ],
        };
      }

      if (activePhase === "verify" && phaseState !== "done" && !verifyClosed) {
        const canCompareVersions = versionsList.length >= 2;
        const inlineCompare = canCompareVersions ? (
          <VerifyGateCompareCard
            projectId={projectId}
            workspaceId={workspaceId}
            datasetId={datasetInfo?.datasetId}
            versions={versionsList}
            canWrite={canWrite}
          />
        ) : undefined;
        return {
          id: verifyReady ? "verify-done-next" : "verify-run-next",
          kicker: verifyReady
            ? verifyClean
              ? "Data agent · 8 · Verify passed"
              : "Data agent · 8 · Integrity verified"
            : "Data agent · 8 · Verify",
          question: verifyReady
            ? verifyClean
              ? "Validation passed — continue to 9 · Handoff?"
              : "Integrity verified — continue to 9 · Handoff?"
            : "Verify the clean dataset version?",
          context: verifyReady
            ? verifyClean
              ? "All 4 code gates passed. Continue to close Step 8 · Verify and open the Handoff publish & export gate, or compare versions below first."
              : "The clean version rebuilds and every step holds. Remaining limitations carry forward to Handoff automatically."
            : "Rebuild the clean version from scratch and run independent verification checks.",
          submitting: verifyJob.isRunning || advancingPhase,
          extraControls: inlineCompare,
          options: verifyReady
            ? [
                {
                  id: "verify-to-handoff",
                  label: "Continue to 9 · Handoff",
                  consequence: "Close Step 8 · Verify and open the Step 9 · Handoff gate",
                  recommended: true,
                  onPick: () => {
                    if (onAdvancePhase) void onAdvancePhase("handoff");
                    else onSelectPhase("handoff");
                  },
                },
                ...(onGuideAgent
                  ? [
                      {
                        id: "verify-agent-handoff",
                        label: "Finish Handoff with Data agent",
                        consequence: "Close Step 8 · Verify and hand off to Data agent for timing checks & publishing",
                        onPick: () => {
                          if (onAdvancePhase) void onAdvancePhase("handoff");
                          else onSelectPhase("handoff");
                          onGuideAgent(
                            "Complete Handoff: check all remaining timing constraints, summarize data limitations, and prepare the clean version for publishing.",
                            "Continue to 9 · Handoff with Data agent",
                          );
                        },
                      },
                    ]
                  : []),
                {
                  id: "verify-rerun-now",
                  label: "Re-run validation",
                  consequence: "Rebuild the clean version and run verification checks again",
                  onPick: () => void handleRunVerify(),
                },
              ]
            : [
                {
                  id: "verify-run-now",
                  label: "Run validation",
                  consequence: "Verify reproducibility and data quality",
                  recommended: true,
                  onPick: () => void handleRunVerify(),
                },
              ],
        };
      }

      if (activePhase === "handoff") {
        const handoffPhase = progress.phases?.find((p) => p.key === "handoff");
        const published = handoffPhase?.published === true;
        if (published) return null;
        const isVerifyClosed = verifyClosed === true || verifyPhaseState === "done";
        if (!isVerifyClosed) {
          if (!verifyReady) return null;
          return {
            id: "handoff-close-verify",
            kicker: "Data agent · 8 · Verify → 9 · Handoff",
            question: "Close Step 8 · Verify to open Handoff?",
            context: verifyClean
              ? "Validation passed. Closing Step 8 marks Verify done and unlocks the dedicated Handoff publish & export gate."
              : "Integrity verified (rebuilds and every step holds). Closing Step 8 carries remaining limitations into Handoff.",
            submitting: advancingPhase,
            options: [
              {
                id: "handoff-confirm-close-verify",
                label: "Close 8 · Verify & open Handoff",
                consequence: "Mark Verify done (8/9) and open Step 9 options",
                recommended: true,
                onPick: () => {
                  if (onAdvancePhase) void onAdvancePhase("handoff");
                  else onSelectPhase("handoff");
                },
              },
              {
                id: "handoff-back-to-verify",
                label: "Back to 8 · Verify",
                consequence: "Return to review validation checks and agent critique",
                onPick: () => onSelectPhase("verify"),
              },
            ],
          };
        }
        const canDownload = handoffRevisionNumber !== null;
        if (handoffPublishMode) {
          const integrityBlocked = (handoffPublishPreviewQuery.data?.integrity_errors ?? []).length > 0;
          const previewBusy =
            handoffRevision.isPending || (handoffRevisionNumber !== null && handoffPublishPreviewQuery.isPending);
          const canConfirmPublish = canWrite && handoffRevisionNumber !== null && !previewBusy && !integrityBlocked;
          const datasetLabel = datasetInfo?.filename ?? datasetInfo?.datasetName ?? "Workspace table";
          return {
            id: "handoff-publish-confirm",
            kicker: "Data agent · 9 · Handoff · Publish",
            counter: handoffRevisionNumber !== null ? `revision #${handoffRevisionNumber}` : undefined,
            question: "Publish this clean dataset version?",
            context:
              "Freeze this validated revision so downstream research stages can use it. Open limitations travel with it automatically.",
            submitting: publishingVersion,
            extraControls: (
              <PublishVersionDialogBody
                inline
                projectId={projectId}
                workspaceId={workspaceId}
                datasetId={datasetInfo?.datasetId}
                versionId={datasetInfo?.versionId}
                datasetName={datasetLabel}
                canWrite={canWrite}
                checked={checked}
                published={published}
                progress={progress}
                handoff={handoff}
                note={handoffPublishNote}
                onNoteChange={setHandoffPublishNote}
                submitting={publishingVersion}
              />
            ),
            options: [
              {
                id: "handoff-confirm-publish",
                label:
                  handoffRevisionNumber !== null ? `Publish revision #${handoffRevisionNumber}` : "Publish version",
                consequence: integrityBlocked
                  ? "Resolve the integrity blockers listed above before publishing"
                  : "Create an immutable published dataset version and mark Step 9 done",
                recommended: true,
                disabled: !canConfirmPublish || publishingVersion,
                onPick: () => void handlePublishFromGate(),
              },
            ],
            footerActions: (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                disabled={publishingVersion}
                onClick={() => setHandoffPublishMode(false)}
                className="text-muted-foreground text-xs"
              >
                ← Back to options
              </Button>
            ),
          };
        }
        return {
          id: "handoff-next",
          kicker: "Data agent · 9 · Handoff",
          question: "Ready to hand off and publish this dataset?",
          context:
            "Publish the clean version for downstream research, or export the reproducible Notebook and Review pack first.",
          options: [
            {
              id: "handoff-publish-version",
              label: "Publish version",
              consequence:
                handoffRevisionNumber !== null
                  ? `Review checklist & freeze revision #${handoffRevisionNumber} as a published version`
                  : "Review readiness and publish the clean dataset version",
              recommended: true,
              onPick: () => setHandoffPublishMode(true),
            },
            {
              id: "handoff-download-notebook",
              label: "Download Notebook",
              consequence: canDownload
                ? "Export the reproducible cleaning & verification Jupyter notebook (.ipynb)"
                : "Available once the workspace revision loads",
              disabled: !canDownload,
              onPick: () => {
                if (handoffRevisionNumber === null) return;
                window.open(
                  dswHandoff.notebookDownloadUrl(projectId, workspaceId, handoffRevisionNumber, activeRunId),
                  "_blank",
                  "noopener,noreferrer",
                );
              },
            },
            {
              id: "handoff-download-review-pack",
              label: "Download Review pack",
              consequence: canDownload
                ? "Export the full audit bundle, limitations, and handoff summary"
                : "Available once the workspace revision loads",
              disabled: !canDownload,
              onPick: () => {
                if (handoffRevisionNumber === null) return;
                window.open(
                  dswHandoff.reviewPackDownloadUrl(projectId, workspaceId, handoffRevisionNumber, activeRunId),
                  "_blank",
                  "noopener,noreferrer",
                );
              },
            },
          ],
        };
      }
    }

    return null;
  }, [
    activeDiagnoseFinding,
    activePhase,
    activeTreatStep,
    allFindings,
    manualDiagnoseFindingId,
    markGuidedTriggered,
    triggeredGuidedPhases,
    agentAskColumn,
    agentWorking,
    canWrite,
    cardsQuery.data?.findings,
    checked,
    columns,
    customSplitColumn,
    customSplitMethod,
    customSplitPercent,
    declaredOutcome,
    diagnoseBusy,
    dictionaryQuery.data?.columns,
    schema?.columns,
    edaJob.isRunning,
    edaStory,
    handleClassifyFinding,
    handleConfirmRole,
    handleDecideStep,
    handleDeclareOutcomeFromHeader,
    handleOpenOutcomeGate,
    handlePreviewStep,
    handleRunEda,
    handleRunSeal,
    handleRunVerify,
    verifyEarlier,
    isChecking,
    advancingPhase,
    onAdvancePhase,
    onAnswerAsk,
    onGuideAgent,
    onOpenSeal,
    onSelectPhase,
    verifyClean,
    verifyClosed,
    verifyReady,
    openApproval,
    openAsk,
    openingOutcome,
    outcomeUnlocked,
    pendingSteps,
    predictedCols,
    predictionNote,
    previewRows,
    previewStepJob.isRunning,
    progress.phases,

    rejectStepReason,
    rejectingStep,
    sealJob.isRunning,
    sealOutcomePick,
    sealed,
    sealingBusy,
    selectedUnderstandCol,
    sheetActive,
    stepPreviews,
    submittingCallId,
    totalRows,
    treatBusy,
    treatDiff,
    unclassifiedFindings,
    understandBusy,
    handoff,
    handoffRevision.isPending,
    handoffPublishMode,
    handoffPublishNote,
    handoffPublishPreviewQuery.data?.integrity_errors,
    handoffPublishPreviewQuery.isPending,
    handoffRevisionNumber,
    handlePublishFromGate,
    activeRunId,
    datasetInfo?.datasetId,
    datasetInfo?.datasetName,
    datasetInfo?.filename,
    datasetInfo?.versionId,
    progress,
    projectId,
    publishingVersion,
    verifyJob.isRunning,
    verifyResult,
    versionsList,
    workspaceId,
  ]);

  // ---- Scene line copy (eyebrow, serif title, big mono stats) ----
  const activeDatasetName = datasetInfo?.filename ?? datasetInfo?.datasetName ?? "Workspace table";
  const verifyView = verifyResult ? viewVerification(verifyResult) : null;

  let eyebrow = mode.eyebrowPrefix;
  let title = activeDatasetName;

  if (isChecking || isScanningAnim) {
    const scanColName = scanningColumnIndex !== null ? columns[scanningColumnIndex] : null;
    eyebrow = scanColName ? `02 · INTAKE · SCANNING ${scanColName.toUpperCase()}` : "02 · INTAKE · READING ROWS";
    title = `Reading ${datasetInfo?.datasetName ?? activeDatasetName}, exactly as it is`;
  } else if (activePhase === "intake") {
    eyebrow = sealed ? "02 · INTAKE" : "02 · INTAKE · WAITING FOR YOU";
    title = sealed
      ? exploratoryOnly
        ? `${datasetInfo?.datasetName ?? activeDatasetName} is in — exploratory only`
        : `${datasetInfo?.datasetName ?? activeDatasetName} is in — confirmation rows sealed`
      : "Keep some rows unseen for the final test?";
  } else if (activePhase === "understand") {
    const described = dictionaryQuery.data?.columns.length ?? 0;
    eyebrow = declaredOutcome
      ? `03 · UNDERSTAND · OUTCOME ${declaredOutcome.toUpperCase()}`
      : "03 · UNDERSTAND · PICK OUTCOME";
    title = declaredOutcome
      ? `${described} of ${totalColumnsCount} columns described · outcome is ${declaredOutcome}`
      : "Choose the outcome and review column roles";
  } else if (activePhase === "survey") {
    const countFindings = activeProblemFindings.length;
    eyebrow = "04 · SURVEY · DISTRIBUTIONS & FINDINGS";
    title = countFindings > 0 ? `${countFindings} findings marked across the sheet` : "Whole-table checks complete";
  } else if (activePhase === "diagnose") {
    const remaining = unclassifiedFindings.length;
    const diagnoseDone = progress.phases?.find((p) => p.key === "diagnose")?.state === "done";
    const sortedCount = Math.max(0, activeProblemFindings.length - remaining);
    eyebrow = remaining > 0 && !diagnoseDone ? "05 · DIAGNOSE · WAITING FOR YOU" : "05 · DIAGNOSE";
    title =
      remaining > 0
        ? diagnoseDone
          ? `${sortedCount} findings classified · ${remaining} kept open`
          : remaining === 1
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
    title = "Explore relationships in the data";
    if (declaredOutcome && !outcomeUnlocked) title = "Review the outcome before opening it";
    if (outcomeUnlocked)
      title = outcomeView
        ? `${outcomeView.above_noise.length} columns above the permutation noise line`
        : "Review recorded outcome exploration";
    if (isExploratoryLook(outcomeView?.prediction)) title = explorationNote;
  } else if (activePhase === "verify") {
    eyebrow = "08 · VERIFY";
    title = "Verify data quality";
  } else if (activePhase === "handoff") {
    eyebrow = "09 · HANDOFF";
    title = "Review the research package and its limitations";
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
      const held = verifyView?.conditions.filter((c) => c.holds).length;
      const limCount = verifyView?.limitations.length ?? verifyEarlier?.limitations.length;
      return [
        { value: verifyView?.conditions.length ? `${held}/${verifyView.conditions.length}` : "—", label: "conditions" },
        { value: limCount === undefined ? "—" : String(limCount), label: "limitations" },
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

  const verifyConditions = verifyView?.conditions ?? [];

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
    treatDiff,
    activePreview: activeTreatStep?.state === "proposed" ? stepPreviews[activeTreatStep.id] : undefined,
    setSelectedStepId,
    allFindings,
    evaluatedFindings,
    activeProblemFindings,
    unclassifiedFindings,
    constraints,
    forbiddenColumns,
    dictionary: dictionaryQuery.data,
    dictionaryLoading: dictionaryQuery.isPending,
    onRequestDefinitions,
    dictionaryError: dictionaryQuery.isError,
    retryDictionary: dictionaryQuery.refetch,
    declaredOutcome,
    sealOutcomePick,
    setSealOutcomePick,
    sealingBusy: sealingBusy || sealJob.isRunning,
    handleRunSeal,
    context: contextQuery.data,
    coverage: coverageQuery.data,
    studioSummary: studioSummaryQuery.data,
    studioSummaryLoading: studioSummaryQuery.isPending,
    studioSummaryError: studioSummaryQuery.error,
    activeRunId,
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
    handleConfirmRole,
    handleApproveStepsBatch,
    treatBusy,
    understandBusy,
    handleRunEda,
    handleRunVerify,
    onGuideAgent,
    onSelectPhase,
    onAdvancePhase,
    advancingPhase,
    verifyClean,
    verifyReady,
    verifyClosed,
    onOpenAddData,
    onOpenSeal,
  };
}

export type DataSheetWorkspaceController = ReturnType<typeof useDataSheetWorkspace>;
