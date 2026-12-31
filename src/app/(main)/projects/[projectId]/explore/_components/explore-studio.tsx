"use client";

import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { useQueries, useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { BookOpen, PanelRight, Sparkles, Table2, Upload } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useDatasetFileTypes } from "@/hooks/use-dataset-file-types";
import { useDatasetsQuery } from "@/hooks/use-datasets-query";
import {
  exploreKeys,
  patchExploreStepCitationConfirmedInDetail,
  patchExploreStepExplanationStatusInDetail,
  patchExploreStepInsightInDetail,
  upsertExploreSessionInList,
  upsertExploreStepInDetail,
  useExploreReportPolling,
  useExploreSessionDataQuery,
  useExploreSessionQuery,
  useExploreSessionsQuery,
  useExploreSessionTitlePolling,
  useExploreSourcesQuery,
  useExploreSuggestionsQuery,
} from "@/hooks/use-explore";
import { usePaperContentNames } from "@/hooks/use-paper-content-names";
import { paperKeys, usePaperProfileQuery, usePapersStatusPolling, useProjectPapersQuery } from "@/hooks/use-papers";
import { useProjectAccess } from "@/hooks/use-project-access";
import {
  useConfirmDocumentClassificationMutation,
  useProjectDocumentsQuery,
  useRequestDocumentClassificationMutation,
} from "@/hooks/use-project-files-query";
import { TOKEN_LIMIT_EVENT } from "@/lib/api/core";
import { adminKeys, projectKeys } from "@/lib/api/query-keys";
import { requestContentName } from "@/lib/api/services/content-name-suggestion";
import {
  appendExploreProgress,
  askExploreStream,
  isStreamEndpointUnavailableError,
} from "@/lib/api/services/explore-ask-stream";
import type { SchemaColumn } from "@/lib/api/services/fetch-data-ask";
import { type DatasetItem, fetchDatasets } from "@/lib/api/services/fetch-datasets";
import {
  type ExploreReportChartBlock,
  type ExploreSession,
  type ExploreSessionDetail,
  type ExploreSource,
  type ExploreStep,
  fetchExplore,
} from "@/lib/api/services/fetch-explore";
import {
  type ExploreAskScope,
  fetchPapers,
  type PaperCitation,
  type PaperIndexItem,
  type PaperProfileRecord,
  type PapersListResponse,
  type UpdatePaperProfileInput,
} from "@/lib/api/services/fetch-papers";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import {
  type DocumentClassificationType,
  fetchProjectFiles,
  type ProjectFileItem,
} from "@/lib/api/services/fetch-project-files";
import { datasetFileAccept, datasetFileRejection, describeDatasetFileTypes } from "@/lib/dataset-file";
import { ApiError } from "@/types/api";

import { DatasetConnectionImport } from "../../_components/dataset-connection-import";
import { PersonalColumnsButton } from "../../_components/dataset-personal-columns";
import { datasetNameFor } from "../../_components/dataset-upload";
import { formatDocumentUploadToast } from "../../_components/document-classification-control";
import { useDocumentReviewQueue } from "../../_components/use-document-review-queue";
import { useWindowFileDrop } from "../../_components/use-window-file-drop";
import { affectTheme } from "../../workspaces/_components/data-studio/affect-theme";
import {
  describeStudioError,
  type StudioErrorAction,
  type StudioInlineError,
} from "../../workspaces/_components/data-studio/data-studio-errors";
import { useCanWrite } from "../../workspaces/_components/use-can-write";
import { ExploreAccessDenied } from "./explore-access-denied";
import {
  describeExploreAskError,
  isRecoverableAskDrop,
  recoverAskAfterDrop,
  retryReportSubmission,
} from "./explore-ask-recovery";
import { type ExploreAskFailure, ExploreChat, type ExploreStoppedTurn } from "./explore-chat";
import { ExploreComposer } from "./explore-composer";
import { ExploreDetailPanel } from "./explore-detail-panel";
import { createDraftStream, type DraftStream } from "./explore-draft-stream";
import { type EntryChatTurn, ExploreEntryView } from "./explore-entry-view";
import {
  classifyExplainTriggerError,
  expandCodeLinesToHighlight,
  isStepExplanationPending,
} from "./explore-explanation";
import { ExploreHistoryPanel } from "./explore-history-panel";
import { readExploreIdeasPreference, writeExploreIdeasPreference } from "./explore-ideas-preference";
import {
  createConnectionIngestJob,
  createUploadIngestJob,
  type ExploreIngestEvent,
  type ExploreIngestJob,
  pollReadableExploreSource,
  resolveIngestSessionCapacity,
  transitionIngestJob,
} from "./explore-ingest";
import { useExploreModeConfirmation } from "./explore-mode-confirmation";
import {
  blankSession,
  buildExploreStarterPrompts,
  buildExploreStarterQuestions,
  buildFollowUpSuggestions,
  buildNextDatasetResources,
  buildThreadChain,
  countLoadedTables,
  deriveExploreComposerReason,
  type ExploreComposerMode,
  type ExploreLoadConfirmation,
  formatExploreContextLabel,
  formatLoadedConfirmation,
  formatSessionHeaderLabel,
  isExploreAccessDenied,
  isSourceUnreadable,
  isUncombinedCollectionSource,
  openingSession,
  type PendingExploreStep,
  removeLoadConfirmation,
  resolveAutoSelectedCollectionResource,
  resolveThreadSources,
  sessionLabel,
  shouldSendDatasetResources,
  stepTitle,
  toggleSourceSelection,
  upsertLoadConfirmation,
  usedSessions,
} from "./explore-model";
import {
  clampExplorePanelWidth,
  closeExplorePanel,
  EXPLORE_PANEL_DEFAULT_PX,
  EXPLORE_PANEL_MIN_PX,
  type ExplorePanelState,
  type ExplorePanelTab,
  type ExploreWorkspaceMode,
  INITIAL_EXPLORE_PANEL_STATE,
  openDataPanel,
  openPaperPanel,
  openReportChartResultPanel,
  openReportPanel,
  openResultPanel,
  readStoredPanelWidth,
  resolveExploreWorkspaceMode,
  setPanelTab,
  writeStoredPanelWidth,
} from "./explore-panel";
import {
  type ActivePaperCitationTarget,
  getCitationBboxes,
  getCitationDisplayTitle,
  getCitationPositionedBboxes,
  getPaperAnswerPayload,
  getPaperDisplayTitle,
  hasInProgressPapers,
  inferAskScope,
  isPaperAnswerStep,
  isPaperSelectable,
  isPapersDisabledError,
  isPapersFeatureEnabled,
  isPaperUploadFileAccepted,
  isReferenceSelectable,
  lastReferences,
  PAPER_UPLOAD_ACCEPT,
} from "./explore-papers";
import {
  hasOpenableReport,
  insightTargetKey,
  isInsightUnavailableError,
  isReportStep,
  isRouteUnavailableError,
  isRunningReportStep,
  isStepNotRunningError,
  reportChartBlockToStep,
  resolveStepStartedAtMs,
} from "./explore-report";
import { ExploreSessionControls } from "./explore-session-controls";
import {
  canRegenerateSessionTitle,
  classifyRegenerateTitleError,
  isAutoGeneratedTitle,
  isPendingAutoTitleSource,
  resolveSessionDatasetNames,
  type SessionTitlePollMode,
  shouldContinueTitlePoll,
  shouldStartInitialAutoTitlePoll,
} from "./explore-session-history";
import { ExploreSourcesDialog } from "./explore-sources-dialog";
import { cancelAskWithFallback, generateAskRequestId, isAskCancelledError } from "./explore-timer";
import { stripExploreBootstrapQuery } from "./explore-url";
import { matchesClarificationSources } from "./explore-verification";
import { finishIngestAfterLeaving } from "./finish-ingest";
import { canFollowUpStep } from "./thread-tree";

import "./explore.css";

export { ExploreAccessDenied };

function useIsBelowMd(): boolean {
  const [belowMd, setBelowMd] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 767px)");
    const update = () => setBelowMd(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  return belowMd;
}

/** Headless per-step poller reusing `useExploreReportPolling` while `explanation_status === "pending"`. */
function ExplanationStepPoller({
  projectId,
  sessionId,
  stepId,
  onSettled,
  onRouteUnavailable,
}: {
  projectId: string;
  sessionId: string;
  stepId: string;
  onSettled: (stepId: string) => void;
  onRouteUnavailable: (stepId: string) => void;
}) {
  useExploreReportPolling({
    projectId,
    sessionId,
    stepId,
    enabled: true,
    isPending: isStepExplanationPending,
    invalidateSessionsOnSettled: false,
    onSettled: () => onSettled(stepId),
    onRouteUnavailable: () => onRouteUnavailable(stepId),
  });
  return null;
}

const LOAD_CONFIRMATION_TTL_MS = 4_500;

export function ExploreStudioSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading Explore"
      className="-m-4 flex min-h-[34rem] min-w-0 flex-col overflow-hidden bg-background md:-m-6 lg:h-[calc(100dvh-3rem)]"
    >
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-6">
        <Skeleton className="size-12 rounded-2xl" />
        <Skeleton className="h-6 w-44" />
        <Skeleton className="h-4 w-72" />
        <Skeleton className="mt-4 h-24 w-full max-w-[680px] rounded-2xl" />
      </div>
    </div>
  );
}

const EMPTY_COLUMNS_MAP = new Map<string, string[]>();
const EXPLORE_MODES = [
  { value: "data", label: "Data", title: "Ask questions about selected datasets" },
  { value: "papers", label: "Documents", title: "Ask questions about selected documents" },
] as const;

const EMPTY_DATASET_RESOURCES: Record<string, string[]> = {};

/** Browser storage can be blocked: Explore then opens on the latest analysis. */
function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // nothing to remember it with
  }
}

/**
 * Julius-style Project Explore page: one session = one conversation.
 * - Top bar: current session title top-left, Data/Sources panel triggers + corner History popover & '+' top-right
 * - Empty session: centred entry with composer, loaded source chips, and starter questions
 * - Active session: centred conversation stream (max ~760px) when no panel is open; narrows cleanly to the left
 *   when the resizable right panel (Result / Data / Sources) opens (a dialog below md)
 */
export function ExploreStudio({
  project,
  userId,
  initialVersionId = null,
  initialPaperId = null,
}: {
  project: ProjectItem;
  userId: string;
  initialVersionId?: string | null;
  initialPaperId?: string | null;
}) {
  const projectId = project.id;
  const queryClient = useQueryClient();
  const canWrite = useCanWrite(project);
  const access = useProjectAccess(projectId);
  const accessDeniedByContext = access.context?.permissions.can_read_raw_datasets === false;
  const canReadDatasets = !accessDeniedByContext;
  const canAsk = canWrite && canReadDatasets;
  const isBelowMd = useIsBelowMd();
  const [sourcesDialogOpen, setSourcesDialogOpen] = useState(false);
  const [composerDraft, setComposerDraft] = useState("");
  const composerDraftRevisionRef = useRef(0);

  const sourcesQuery = useExploreSourcesQuery(projectId, canReadDatasets);
  const sessionsQuery = useExploreSessionsQuery(projectId, canReadDatasets);
  const papersQuery = useProjectPapersQuery(projectId, canReadDatasets);
  const projectDocumentsQuery = useProjectDocumentsQuery(projectId, canReadDatasets);
  const confirmDocumentClassificationMutation = useConfirmDocumentClassificationMutation(projectId);
  const requestDocumentClassificationMutation = useRequestDocumentClassificationMutation(projectId);

  const sources = sourcesQuery.data ?? [];
  const sessionList = sessionsQuery.data ?? [];
  const projectDocuments = projectDocumentsQuery.data ?? [];
  const [papersForceDisabled, setPapersForceDisabled] = useState(false);
  const papersEnabled =
    !papersForceDisabled &&
    isPapersFeatureEnabled({
      papersEnabled: papersQuery.data?.enabled,
      papersQueryError: papersQuery.error,
    });
  const papers = useMemo(
    () =>
      papersEnabled
        ? (papersQuery.data?.items ?? []).map((paper) => ({
            ...paper,
            classification:
              projectDocuments.find((file) => file.id === paper.project_file_id)?.classification ??
              paper.classification,
          }))
        : [],
    [papersEnabled, papersQuery.data?.items, projectDocuments],
  );
  usePaperContentNames(projectId, papers, canAsk && papersEnabled && papersQuery.isSuccess);
  const papersByFileId = useMemo(() => new Map(papers.map((paper) => [paper.project_file_id, paper])), [papers]);

  usePapersStatusPolling({
    projectId,
    enabled: papersEnabled && hasInProgressPapers(papers),
    onPapersDisabled: () => setPapersForceDisabled(true),
  });

  // Draft session mode is active only when arriving via ?load=<id> before the session is persisted.
  const [creatingNewSession, setCreatingNewSession] = useState<boolean>(() => Boolean(initialVersionId));
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [draftVersionIds, setDraftVersionIds] = useState<string[]>(() => (initialVersionId ? [initialVersionId] : []));
  const [draftDatasetResources, setDraftDatasetResources] = useState<Record<string, string[]>>(EMPTY_DATASET_RESOURCES);
  const [draftPaperFileIds, setDraftPaperFileIds] = useState<string[]>([]);
  const [draftCreatedAt, setDraftCreatedAt] = useState<string>("");

  useEffect(() => {
    setDraftCreatedAt((current) => current || new Date().toISOString());
  }, []);

  // A reload goes on with the analysis that was open, unless starting a draft ?load session.
  const lastSessionKey = `explore:last-session:${projectId}:${userId}`;
  useEffect(() => {
    if (creatingNewSession) return;
    const known = sessionId !== null && sessionList.some((item) => item.id === sessionId);
    if (known || (sessionId === null ? sessionList.length === 0 : !sessionsQuery.isSuccess)) return;
    setSessionId(openingSession(sessionList, readStored(lastSessionKey)));
  }, [creatingNewSession, lastSessionKey, sessionId, sessionList, sessionsQuery.isSuccess]);

  const activeSessionId = creatingNewSession ? null : sessionId;
  useEffect(() => {
    if (activeSessionId) writeStored(lastSessionKey, activeSessionId);
  }, [activeSessionId, lastSessionKey]);
  const historySessions = useMemo(() => usedSessions(sessionList, activeSessionId), [sessionList, activeSessionId]);
  const sessionDetailQuery = useExploreSessionQuery(
    projectId,
    activeSessionId,
    canReadDatasets && Boolean(activeSessionId),
  );

  const currentSession =
    sessionDetailQuery.data?.session ?? sessionList.find((item) => item.id === activeSessionId) ?? null;

  const stepsLoading = activeSessionId !== null && sessionDetailQuery.isPending;
  // the server could not be reached: the analysis is still there, so the empty start screen would mislead
  const detailError = sessionDetailQuery.data ? null : sessionDetailQuery.error;
  const stepsFailed =
    activeSessionId !== null &&
    detailError !== null &&
    !(detailError instanceof ApiError && detailError.status >= 400 && detailError.status < 500);

  const { sessionSteps, stepsById, chainById } = useMemo(() => {
    const steps = activeSessionId ? (sessionDetailQuery.data?.steps ?? []) : [];
    const stepMap = new Map(steps.map((step) => [step.id, step]));
    const chain = buildThreadChain(steps);
    const chainMap = new Map(chain.map((item) => [item.step.id, item]));
    return {
      sessionSteps: steps,
      stepsById: stepMap,
      chainById: chainMap,
    };
  }, [activeSessionId, sessionDetailQuery.data?.steps]);

  const activeVersionIds = useMemo(
    () => (currentSession ? currentSession.dataset_version_ids : draftVersionIds),
    [currentSession, draftVersionIds],
  );
  const activeDatasetResources = useMemo(
    () => (currentSession ? (currentSession.dataset_resources ?? EMPTY_DATASET_RESOURCES) : draftDatasetResources),
    [currentSession, draftDatasetResources],
  );
  const activePaperFileIds = useMemo(
    () => (currentSession ? (currentSession.paper_file_ids ?? []) : draftPaperFileIds),
    [currentSession, draftPaperFileIds],
  );
  const loadedPapers = useMemo<PaperIndexItem[]>(
    () =>
      activePaperFileIds.map(
        (fileId) =>
          papersByFileId.get(fileId) ?? {
            id: fileId,
            project_id: projectId,
            project_file_id: fileId,
            // Not in the papers list: keep the uploaded name so chips never fall back to the file ID.
            filename: projectDocuments.find((file) => file.id === fileId)?.filename ?? null,
            title: null,
            doi: null,
            sha256: null,
            ragflow_dataset_id: null,
            ragflow_document_id: null,
            status: "ready",
            progress: null,
            error: null,
            chunk_count: null,
            indexed_at: null,
            created_at: null,
            updated_at: null,
          },
      ),
    [activePaperFileIds, papersByFileId, projectDocuments, projectId],
  );
  const readySelectedPaperCount = useMemo(
    () => loadedPapers.filter((paper) => isPaperSelectable(paper)).length,
    [loadedPapers],
  );
  const hasLoadedData = activeVersionIds.length > 0;
  const hasLoadedPapers = activePaperFileIds.length > 0;
  const hasCheckablePapers = readySelectedPaperCount > 0;
  const hasLoadedSources = hasLoadedData || hasLoadedPapers;

  // `ids` is null until the researcher chooses: a reopened analysis then shows what it consulted before.
  const [referenceSelection, setReferenceSelection] = useState<{ sessionId: string | null; ids: string[] | null }>({
    sessionId: activeSessionId,
    ids: null,
  });
  const activateCreatedSession = useCallback((id: string) => {
    setSessionId(id);
    setReferenceSelection((prev) => ({ sessionId: id, ids: prev.sessionId === null ? prev.ids : null }));
  }, []);
  const savedReferences = useMemo(() => lastReferences(sessionSteps), [sessionSteps]);
  const chosenReferences = referenceSelection.sessionId === activeSessionId ? referenceSelection.ids : null;
  const referenceDocumentIds = chosenReferences ?? savedReferences;
  const referenceDocuments = papers.filter(
    (paper) => referenceDocumentIds.includes(paper.project_file_id) && isReferenceSelectable(paper),
  );

  const [explicitMode, setExplicitMode] = useState<ExploreWorkspaceMode | null>(null);
  const [preferredScope, setPreferredScope] = useState<ExploreAskScope>("auto");
  const [busyPaperId, setBusyPaperId] = useState<string | null>(null);
  const [uploadingPaper, setUploadingPaper] = useState(false);
  const documentReviews = useDocumentReviewQueue(projectId, canAsk, papersEnabled);
  const [savingPaperProfile, setSavingPaperProfile] = useState(false);
  const [confirmingCitationKeys, setConfirmingCitationKeys] = useState<Set<string>>(() => new Set());

  const workspaceMode = useMemo(
    () =>
      resolveExploreWorkspaceMode({
        explicitMode,
        hasDatasets: hasLoadedData,
        hasPapers: hasLoadedPapers,
        papersEnabled,
      }),
    [explicitMode, hasLoadedData, hasLoadedPapers, papersEnabled],
  );

  const {
    confirmMode: confirmSourceMode,
    dialog: sourceModeDialog,
    confirmationOpen,
    cancelConfirmation,
  } = useExploreModeConfirmation(workspaceMode, hasLoadedData, hasLoadedPapers);

  const effectiveScope = useMemo(
    () =>
      explicitMode ??
      inferAskScope({
        hasDatasets: hasLoadedData,
        hasPapers: hasCheckablePapers,
        preferredScope,
      }),
    [explicitMode, hasCheckablePapers, hasLoadedData, preferredScope],
  );

  // Right detail panel state (Result / Data / Paper / History) + persisted resizable width
  const [panel, setPanel] = useState<ExplorePanelState>(INITIAL_EXPLORE_PANEL_STATE);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [panelExpanded, setPanelExpanded] = useState(false);
  useEffect(() => {
    if (!panelExpanded) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !historyOpen) setPanelExpanded(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [historyOpen, panelExpanded]);
  const [panelWidth, setPanelWidth] = useState<number>(EXPLORE_PANEL_DEFAULT_PX);
  const workspaceContainerRef = useRef<HTMLDivElement>(null);
  const panelAsideRef = useRef<HTMLElement>(null);
  const resizeRafRef = useRef<number | null>(null);
  const panelWidthRef = useRef<number>(EXPLORE_PANEL_DEFAULT_PX);
  panelWidthRef.current = panelWidth;

  useEffect(() => {
    const containerWidth = workspaceContainerRef.current?.getBoundingClientRect().width;
    setPanelWidth(readStoredPanelWidth(undefined, containerWidth));
  }, []);

  const sessionDataQuery = useExploreSessionDataQuery(
    projectId,
    activeSessionId,
    canReadDatasets && Boolean(activeSessionId) && hasLoadedData && panel.open,
  );

  const suggestionsSourceKey = useMemo(() => {
    const dsKey = [...activeVersionIds].sort().join(",");
    const paperKey = [...activePaperFileIds].sort().join(",");
    return dsKey || paperKey ? `${dsKey}|${paperKey}` : "";
  }, [activePaperFileIds, activeVersionIds]);

  const suggestionsQuery = useExploreSuggestionsQuery(
    projectId,
    activeSessionId,
    suggestionsSourceKey,
    canReadDatasets && Boolean(activeSessionId) && (hasLoadedData || hasCheckablePapers),
  );
  // A question this session has asked already is no longer a suggestion.
  const sessionSuggestions = useMemo(() => {
    const asked = new Set(sessionSteps.map((step) => step.question.trim().toLowerCase()));
    return (suggestionsQuery.data ?? []).filter((suggestion) => !asked.has(suggestion.text.trim().toLowerCase()));
  }, [suggestionsQuery.data, sessionSteps]);

  const activePaperFileIdForProfile =
    panel.open && (panel.tab === "paper" || panel.tab === "profile")
      ? (panel.paperTarget?.projectFileId ?? null)
      : null;
  const paperProfileQuery = usePaperProfileQuery(
    projectId,
    activePaperFileIdForProfile,
    papersEnabled &&
      Boolean(activePaperFileIdForProfile) &&
      projectDocuments.some(
        (file) => file.id === activePaperFileIdForProfile && file.classification?.confirmed_type === "paper",
      ),
  );

  const datasetAccessDenied = isExploreAccessDenied({
    canReadRawDatasets: access.context?.permissions.can_read_raw_datasets,
    errors: [sourcesQuery.error, sessionsQuery.error, sessionDetailQuery.error, sessionDataQuery.error],
  });

  // Enrich column names from the project datasets library because GET /explore/sources returns column counts only.
  const datasetsQuery = useDatasetsQuery(
    projectId,
    { limit: 100 },
    {
      enabled: Boolean(projectId) && !datasetAccessDenied,
      silentErrorCodes: ["DATASET_ACCESS_DENIED", "FORBIDDEN", "NOT_FOUND"],
    },
  );
  const latestColumnsByVersion = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const ds of datasetsQuery.data?.data ?? []) {
      if (ds.latest_version?.id && ds.latest_version.column_names?.length) {
        map.set(ds.latest_version.id, ds.latest_version.column_names);
      }
    }
    return map;
  }, [datasetsQuery.data]);

  const sourcesByVersion = useMemo(() => new Map(sources.map((s) => [s.version_id, s])), [sources]);

  const missingDatasetIds = useMemo(() => {
    if (datasetAccessDenied) return [];
    const ids = new Set<string>();
    for (const vid of activeVersionIds) {
      const src = sourcesByVersion.get(vid);
      if (!src) continue;
      if (latestColumnsByVersion.has(vid)) continue;
      ids.add(src.dataset_id);
    }
    return [...ids];
  }, [activeVersionIds, datasetAccessDenied, latestColumnsByVersion, sourcesByVersion]);

  const olderVersionQueries = useQueries({
    queries: missingDatasetIds.map((datasetId) => ({
      queryKey: ["projects", "detail", projectId, "explore-version-columns", datasetId],
      queryFn: async ({ signal }: { signal: AbortSignal }) =>
        (await fetchDatasets.getVersions(projectId, datasetId, { limit: 100 }, signal)).data,
      enabled: Boolean(projectId && datasetId) && !datasetAccessDenied,
      refetchOnWindowFocus: false as const,
      staleTime: 60_000,
    })),
  });

  const olderVersionDataKey = olderVersionQueries.map((q) => q.dataUpdatedAt).join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: stabilize Map identity by query dataUpdatedAt signature instead of fresh useQueries array ref
  const olderColumnsByVersion = useMemo(() => {
    if (olderVersionQueries.length === 0) return EMPTY_COLUMNS_MAP;
    const map = new Map<string, string[]>();
    for (const q of olderVersionQueries) {
      for (const version of q.data ?? []) {
        if (version.column_names?.length) {
          map.set(version.id, version.column_names);
        }
      }
    }
    return map;
  }, [olderVersionDataKey]);

  const columnsByVersion = useMemo(() => {
    const map = new Map<string, readonly string[]>();
    for (const vid of activeVersionIds) {
      const cols = latestColumnsByVersion.get(vid) ?? olderColumnsByVersion.get(vid);
      if (cols && cols.length > 0) map.set(vid, cols);
    }
    return map;
  }, [activeVersionIds, latestColumnsByVersion, olderColumnsByVersion]);

  const resolvedSources = useMemo(() => resolveThreadSources(activeVersionIds, sources), [activeVersionIds, sources]);
  const activeSources = useMemo(
    () => resolvedSources.flatMap((entry) => (entry.source ? [entry.source] : [])),
    [resolvedSources],
  );

  const starterInputs = useMemo(
    () =>
      activeSources.map((src) => ({
        datasetName: src.dataset_name,
        columns: columnsByVersion.get(src.version_id) ?? [],
      })),
    [activeSources, columnsByVersion],
  );

  const schemaColumns = useMemo<SchemaColumn[]>(() => {
    const seen = new Set<string>();
    const list: SchemaColumn[] = [];
    for (const item of starterInputs) {
      for (const name of item.columns) {
        if (seen.has(name)) continue;
        seen.add(name);
        list.push({ name, type: null });
      }
    }
    return list;
  }, [starterInputs]);

  // Follow-up context (`parent_step_id`), composer mode, pending ask, running report, stopped turn, ingest jobs
  const [intentPrompt, setIntentPrompt] = useState<{
    question: string;
    parentId: string | null;
    scope: "data" | "papers";
    sessionId: string | null;
    dataIds: string[];
    paperIds: string[];
    resources: string;
    state: "checking" | "clarify" | "unavailable" | "paper-report";
  } | null>(null);
  const intentSequenceRef = useRef(0);
  // The check is a quick lookup, so it shows nothing; the dialog opens only when the reader must
  // choose, and keeps its last choice on screen while it closes.
  const outputChoice = intentPrompt && intentPrompt.state !== "checking" ? intentPrompt : null;
  const shownChoiceRef = useRef(outputChoice);
  if (outputChoice) shownChoiceRef.current = outputChoice;
  const shownChoice = outputChoice ?? shownChoiceRef.current;
  const [askStreamAvailable, setAskStreamAvailable] = useState(true);
  /** The step just answered in this tab: its answer is typed out once. */
  const [revealStepId, setRevealStepId] = useState<string | null>(null);
  /** The answer the running ask is writing, outside React state so its pieces do not re-render the chat. */
  const draftStreamRef = useRef<DraftStream | null>(null);
  draftStreamRef.current ??= createDraftStream();
  /** The code the analysis model is writing for the running ask, kept the same way. */
  const codeStreamRef = useRef<DraftStream | null>(null);
  codeStreamRef.current ??= createDraftStream();
  /** The detailed explanation the running ask is writing after its answer. */
  const explanationStreamRef = useRef<DraftStream | null>(null);
  explanationStreamRef.current ??= createDraftStream();
  const [reportAvailable, setReportAvailable] = useState(true);
  const [insightAvailable, setInsightAvailable] = useState(true);
  const [explainAvailable, setExplainAvailable] = useState(true);
  const [regenerateTitleAvailable, setRegenerateTitleAvailable] = useState(true);
  const [titlePoll, setTitlePoll] = useState<{
    sessionId: string;
    mode: SessionTitlePollMode;
    baselineTitle: string;
    token: number;
  } | null>(null);
  const [reportStoppingId, setReportStoppingId] = useState<string | null>(null);
  const [reportStartMsById, setReportStartMsById] = useState<Record<string, number>>({});
  const [loadingInsightKeys, setLoadingInsightKeys] = useState<Set<string>>(() => new Set());
  const [unavailableInsightKeys, setUnavailableInsightKeys] = useState<Set<string>>(() => new Set());
  const [pendingExplainStepIds, setPendingExplainStepIds] = useState<Set<string>>(() => new Set());
  const [requestingExplainStepIds, setRequestingExplainStepIds] = useState<Set<string>>(() => new Set());
  const [stoppedExplainPollIds, setStoppedExplainPollIds] = useState<Set<string>>(() => new Set());
  const [codeHighlight, setCodeHighlight] = useState<{
    stepId: string;
    chartId: string | null;
    range: [number, number];
    token: number;
  } | null>(null);
  const [followUpStepId, setFollowUpStepId] = useState<string | null>(null);
  const [staleClarificationIds, setStaleClarificationIds] = useState<Set<string>>(() => new Set());
  const invalidClarificationIds = useMemo(() => {
    const invalid = new Set(staleClarificationIds);
    for (const step of sessionSteps) {
      if (
        step.outcome === "clarification" &&
        !matchesClarificationSources(step, activeVersionIds, activeDatasetResources)
      )
        invalid.add(step.id);
    }
    return invalid;
  }, [staleClarificationIds, sessionSteps, activeVersionIds, activeDatasetResources]);
  const [followHidden, setFollowHidden] = useState(false);
  const [ideasOpen, setIdeasOpen] = useState(false);
  useEffect(() => {
    setIdeasOpen(readExploreIdeasPreference());
  }, []);
  const updateIdeasOpen = useCallback((open: boolean) => {
    setIdeasOpen(open);
    writeExploreIdeasPreference(open);
  }, []);
  const [pending, setPending] = useState<PendingExploreStep | null>(null);
  const [stoppedTurn, setStoppedTurn] = useState<ExploreStoppedTurn | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyVersionId, setBusyVersionId] = useState<string | null>(null);
  const [entryTurns, setEntryTurns] = useState<EntryChatTurn[]>([]);
  const [loadConfirmations, setLoadConfirmations] = useState<ExploreLoadConfirmation[]>([]);
  const loadConfirmationTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const clearLoadConfirmationTimers = useCallback(() => {
    for (const timer of loadConfirmationTimersRef.current.values()) {
      clearTimeout(timer);
    }
    loadConfirmationTimersRef.current.clear();
  }, []);

  const pushLoadConfirmation = useCallback((id: string, text: string) => {
    const existingTimer = loadConfirmationTimersRef.current.get(id);
    if (existingTimer) clearTimeout(existingTimer);
    setLoadConfirmations((prev) => upsertLoadConfirmation(prev, { id, text }));
    const timer = setTimeout(() => {
      loadConfirmationTimersRef.current.delete(id);
      setLoadConfirmations((prev) => removeLoadConfirmation(prev, id));
    }, LOAD_CONFIRMATION_TTL_MS);
    loadConfirmationTimersRef.current.set(id, timer);
  }, []);

  const dismissLoadConfirmation = useCallback((id: string) => {
    const existingTimer = loadConfirmationTimersRef.current.get(id);
    if (existingTimer) {
      clearTimeout(existingTimer);
      loadConfirmationTimersRef.current.delete(id);
    }
    setLoadConfirmations((prev) => removeLoadConfirmation(prev, id));
  }, []);

  useEffect(() => clearLoadConfirmationTimers, [clearLoadConfirmationTimers]);

  useEffect(() => {
    if (activeVersionIds.length === 0 && activePaperFileIds.length === 0 && loadConfirmations.length > 0) {
      clearLoadConfirmationTimers();
      setLoadConfirmations([]);
    }
  }, [activePaperFileIds.length, activeVersionIds.length, clearLoadConfirmationTimers, loadConfirmations.length]);
  const [ingestJobs, setIngestJobs] = useState<ExploreIngestJob[]>([]);
  const [connectionImportOpen, setConnectionImportOpen] = useState(false);
  const [connectionImportBusy, setConnectionImportBusy] = useState(false);
  const [askError, setAskError] = useState<StudioInlineError | null>(null);
  const [askFailure, setAskFailure] = useState<ExploreAskFailure | null>(null);
  const [editRequest, setEditRequest] = useState<{ id: number; text: string } | null>(null);
  const [composerFocusToken, setComposerFocusToken] = useState(0);

  const askAbortRef = useRef<AbortController | null>(null);
  const askRunSeqRef = useRef(0);
  const cancelRequestedRef = useRef(false);
  const cancelFallbackTimerRef = useRef<number | null>(null);
  const activeAskRef = useRef<{
    sessionId: string | null;
    requestId: string;
    question: string;
    parentId: string | null;
    streaming?: boolean;
  } | null>(null);
  const ingestAbortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const paperFileInputRef = useRef<HTMLInputElement>(null);
  const turnSeqRef = useRef(0);
  const activeSessionIdRef = useRef<string | null>(activeSessionId);
  const activeVersionIdsRef = useRef<readonly string[]>(activeVersionIds);
  const activePaperIdsRef = useRef<readonly string[]>(activePaperFileIds);
  const activeDatasetResourcesRef = useRef<Record<string, string[]>>(activeDatasetResources);
  const sourcesByVersionRef = useRef<ReadonlyMap<string, ExploreSource>>(sourcesByVersion);
  const bootstrapVersionRef = useRef<string | null>(null);
  const bootstrapPaperRef = useRef<string | null>(null);

  activeSessionIdRef.current = activeSessionId;
  activeVersionIdsRef.current = activeVersionIds;
  activePaperIdsRef.current = activePaperFileIds;
  activeDatasetResourcesRef.current = activeDatasetResources;
  sourcesByVersionRef.current = sourcesByVersion;

  const clearCancelFallbackTimer = useCallback(() => {
    if (cancelFallbackTimerRef.current !== null) {
      window.clearTimeout(cancelFallbackTimerRef.current);
      cancelFallbackTimerRef.current = null;
    }
  }, []);

  const handlePanelResizePointerDown = useCallback((event: ReactPointerEvent<HTMLHRElement>) => {
    if (event.button !== 0) return;
    const container = workspaceContainerRef.current;
    if (!container) return;
    event.preventDefault();
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);

    const scheduleWidthUpdate = (clientX: number) => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const desired = rect.right - clientX;
      const next = clampExplorePanelWidth(desired, rect.width);
      if (next === panelWidthRef.current) return;
      panelWidthRef.current = next;
      if (resizeRafRef.current !== null) return;
      resizeRafRef.current = window.requestAnimationFrame(() => {
        resizeRafRef.current = null;
        panelAsideRef.current?.style.setProperty("--explore-panel-width", `${panelWidthRef.current}px`);
      });
    };

    const onPointerMove = (moveEvent: PointerEvent) => {
      scheduleWidthUpdate(moveEvent.clientX);
    };
    const onPointerEnd = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerEnd);
      window.removeEventListener("pointercancel", onPointerEnd);
      if (resizeRafRef.current !== null) {
        window.cancelAnimationFrame(resizeRafRef.current);
        resizeRafRef.current = null;
      }
      const rect = container.getBoundingClientRect();
      const committed = writeStoredPanelWidth(panelWidthRef.current, undefined, rect.width);
      panelAsideRef.current?.style.setProperty("--explore-panel-width", `${committed}px`);
      setPanelWidth(committed);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerEnd);
    window.addEventListener("pointercancel", onPointerEnd);
  }, []);

  const handlePanelResizeReset = useCallback(() => {
    const containerWidth = workspaceContainerRef.current?.getBoundingClientRect().width;
    const reset = writeStoredPanelWidth(EXPLORE_PANEL_DEFAULT_PX, undefined, containerWidth);
    setPanelWidth(reset);
  }, []);

  const handlePanelResizeKeyDown = useCallback((event: ReactKeyboardEvent<HTMLHRElement>) => {
    const containerWidth = workspaceContainerRef.current?.getBoundingClientRect().width;
    let next: number | null = null;
    if (event.key === "ArrowLeft") {
      next = clampExplorePanelWidth(panelWidthRef.current + 32, containerWidth);
    } else if (event.key === "ArrowRight") {
      next = clampExplorePanelWidth(panelWidthRef.current - 32, containerWidth);
    } else if (event.key === "Home") {
      next = clampExplorePanelWidth(EXPLORE_PANEL_MIN_PX, containerWidth);
    } else if (event.key === "End") {
      next = clampExplorePanelWidth(containerWidth ?? 900, containerWidth);
    } else if (event.key === "Enter" || event.key === "0") {
      next = clampExplorePanelWidth(EXPLORE_PANEL_DEFAULT_PX, containerWidth);
    }
    if (next === null) return;
    event.preventDefault();
    setPanelWidth(writeStoredPanelWidth(next, undefined, containerWidth));
  }, []);

  const fileTypes = useDatasetFileTypes(projectId);
  const fileAccept = datasetFileAccept(fileTypes.types);
  const acceptedTypesLabel = describeDatasetFileTypes(fileTypes.types);
  const canUploadFiles = canAsk && fileTypes.ready && fileTypes.types.length > 0;

  useEffect(() => {
    const controller = new AbortController();
    ingestAbortRef.current = controller;
    return () => {
      askRunSeqRef.current += 1;
      clearCancelFallbackTimer();
      askAbortRef.current?.abort();
      controller.abort();
    };
  }, [clearCancelFallbackTimer]);

  // One-shot ?load=<version_id> bootstrap: strip the query param immediately and create a new session with that version.
  useEffect(() => {
    if (!initialVersionId) return;
    if (typeof window !== "undefined") {
      const cleaned = stripExploreBootstrapQuery(window.location.href);
      const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (cleaned !== current) {
        window.history.replaceState(null, "", cleaned);
      }
    }
    if (!canAsk || !access.context || sourcesQuery.isPending || bootstrapVersionRef.current === initialVersionId)
      return;
    bootstrapVersionRef.current = initialVersionId;

    const bootstrapSource = sourcesByVersion.get(initialVersionId);
    const soleBootstrapResource = resolveAutoSelectedCollectionResource(bootstrapSource);

    let cancelled = false;
    void (async () => {
      setBusy(true);
      try {
        const created = (
          await fetchExplore.createSession(projectId, {
            dataset_version_ids: [initialVersionId],
            ...(soleBootstrapResource ? { dataset_resources: { [initialVersionId]: [soleBootstrapResource] } } : {}),
          })
        ).data;
        if (cancelled) return;
        queryClient.setQueryData<ExploreSession[]>(exploreKeys.sessions(projectId), (prev) => [
          created,
          ...(prev ?? []).filter((s) => s.id !== created.id),
        ]);
        queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, created.id), {
          session: created,
          steps: [],
        });
        activeSessionIdRef.current = created.id;
        activeVersionIdsRef.current = created.dataset_version_ids;
        activeDatasetResourcesRef.current = created.dataset_resources ?? EMPTY_DATASET_RESOURCES;
        setCreatingNewSession(false);
        setSessionId(created.id);
        setDraftVersionIds([]);
        setDraftDatasetResources(EMPTY_DATASET_RESOURCES);
        await queryClient.invalidateQueries({ queryKey: exploreKeys.sessions(projectId) });
      } catch (error) {
        if (cancelled) return;
        setAskError(
          describeStudioError(error, {
            phase: "ask",
            projectId,
            datasetId: null,
          }),
        );
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [access.context, canAsk, initialVersionId, projectId, queryClient, sourcesByVersion, sourcesQuery.isPending]);

  // Accept only a selectable paper returned by this project's authorized papers query.
  useEffect(() => {
    if (
      !initialPaperId ||
      initialVersionId ||
      !access.context ||
      papersQuery.isPending ||
      sessionsQuery.isPending ||
      bootstrapPaperRef.current === initialPaperId
    )
      return;
    bootstrapPaperRef.current = initialPaperId;
    const cleaned = stripExploreBootstrapQuery(window.location.href);
    // `null`, not the current state: with it Next.js keeps the old address and puts `?paper=` back later.
    window.history.replaceState(null, "", cleaned);
    const paper = papersByFileId.get(initialPaperId);
    if (!canAsk || !papersEnabled || !paper || !isPaperSelectable(paper)) {
      toast.error("This paper is not available in Explore.");
      return;
    }
    const unused = blankSession(sessionList, userId, initialPaperId);
    if (unused) {
      setCreatingNewSession(false);
      setSessionId(unused.id);
      return;
    }
    setBusy(true);
    void fetchExplore
      .createSession(projectId, { paper_file_ids: [initialPaperId] })
      .then(({ data: created }) => {
        queryClient.setQueryData<ExploreSession[]>(exploreKeys.sessions(projectId), (prev) => [
          created,
          ...(prev ?? []).filter((s) => s.id !== created.id),
        ]);
        queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, created.id), {
          session: created,
          steps: [],
        });
        setCreatingNewSession(false);
        setSessionId(created.id);
        void queryClient.invalidateQueries({ queryKey: exploreKeys.sessions(projectId) });
      })
      .catch((error: unknown) => {
        toast.error(
          error instanceof Error && error.message ? error.message : "Could not open this document in Explore.",
        );
      })
      .finally(() => {
        setBusy(false);
      });
  }, [
    access.context,
    canAsk,
    initialPaperId,
    initialVersionId,
    papersByFileId,
    papersEnabled,
    papersQuery.isPending,
    projectId,
    queryClient,
    sessionList,
    sessionsQuery.isPending,
    userId,
  ]);

  const followUpStep = useMemo(() => {
    if (!followUpStepId) return null;
    const found = stepsById.get(followUpStepId) ?? null;
    return canFollowUpStep(found) ? found : null;
  }, [followUpStepId, stepsById]);
  const followUpChainItem = followUpStep ? (chainById.get(followUpStep.id) ?? null) : null;

  const runningReportStep = useMemo(
    () => sessionSteps.find((step) => isRunningReportStep(step)) ?? null,
    [sessionSteps],
  );

  const panelReportStep = useMemo(() => {
    if (panel.reportStepId) {
      const matched = stepsById.get(panel.reportStepId) ?? null;
      if (hasOpenableReport(matched)) return matched;
    }
    for (let i = sessionSteps.length - 1; i >= 0; i -= 1) {
      if (hasOpenableReport(sessionSteps[i])) return sessionSteps[i];
    }
    return null;
  }, [panel.reportStepId, sessionSteps, stepsById]);
  const panelReportChainItem = panelReportStep ? (chainById.get(panelReportStep.id) ?? null) : null;

  const { panelStep, panelChainItem, panelResultSourceStepId, inspectingReportChartId } = useMemo(() => {
    if (!panel.stepId) {
      return {
        panelStep: null,
        panelChainItem: null,
        panelResultSourceStepId: null,
        inspectingReportChartId: null,
      };
    }
    const found = stepsById.get(panel.stepId) ?? null;
    if (!found) {
      return {
        panelStep: null,
        panelChainItem: null,
        panelResultSourceStepId: null,
        inspectingReportChartId: null,
      };
    }
    if (panel.reportChartId && isReportStep(found) && found.report) {
      const chartBlock = found.report.blocks.find(
        (block): block is ExploreReportChartBlock => block.type === "chart" && block.chart_id === panel.reportChartId,
      );
      if (chartBlock) {
        return {
          panelStep: reportChartBlockToStep(found, chartBlock),
          panelChainItem: chainById.get(found.id) ?? null,
          panelResultSourceStepId: found.id,
          inspectingReportChartId: chartBlock.chart_id,
        };
      }
    }
    if (canFollowUpStep(found) && !isReportStep(found)) {
      return {
        panelStep: found,
        panelChainItem: chainById.get(found.id) ?? null,
        panelResultSourceStepId: found.id,
        inspectingReportChartId: null,
      };
    }
    return {
      panelStep: null,
      panelChainItem: null,
      panelResultSourceStepId: null,
      inspectingReportChartId: null,
    };
  }, [chainById, panel.reportChartId, panel.stepId, stepsById]);

  const startTitlePoll = useCallback((targetSessionId: string, mode: SessionTitlePollMode, baselineTitle: string) => {
    setTitlePoll((prev) => ({
      sessionId: targetSessionId,
      mode,
      baselineTitle,
      token: (prev?.token ?? 0) + 1,
    }));
  }, []);

  useExploreSessionTitlePolling({
    projectId,
    sessionId: titlePoll?.sessionId ?? null,
    enabled: Boolean(titlePoll),
    pollKey: titlePoll?.token ?? 0,
    shouldContinue: (session, elapsedMs) =>
      titlePoll
        ? shouldContinueTitlePoll({
            session,
            mode: titlePoll.mode,
            baselineTitle: titlePoll.baselineTitle,
            elapsedMs,
          })
        : false,
    onSettled: () => {
      setTitlePoll((current) =>
        current && titlePoll && current.sessionId === titlePoll.sessionId && current.token === titlePoll.token
          ? null
          : current,
      );
    },
  });

  const generatingTitleSessionIds = useMemo(
    () => (titlePoll ? new Set([titlePoll.sessionId]) : new Set<string>()),
    [titlePoll],
  );
  const isCurrentTitleGenerating = Boolean(activeSessionId && titlePoll?.sessionId === activeSessionId);

  const reportPoller = useExploreReportPolling({
    projectId,
    sessionId: activeSessionId,
    stepId: runningReportStep?.id ?? null,
    enabled: Boolean(activeSessionId && runningReportStep),
    onSettled: (settledStep) => {
      setReportStoppingId((current) => (current === settledStep.id ? null : current));
      if (hasOpenableReport(settledStep)) {
        setPanel((current) =>
          current.open && current.tab === "report" ? openReportPanel(current, settledStep.id) : current,
        );
      }
      if (activeSessionId && settledStep.status === "ok") {
        const latestDetail = queryClient.getQueryData<ExploreSessionDetail>(
          exploreKeys.session(projectId, activeSessionId),
        );
        const okCount = (latestDetail?.steps ?? sessionSteps).filter((step) => step.status === "ok").length;
        const latestSession = latestDetail?.session ?? currentSession;
        if (shouldStartInitialAutoTitlePoll(latestSession, okCount > 1)) {
          startTitlePoll(activeSessionId, "initial", latestSession?.title ?? "");
        }
      }
    },
    onRouteUnavailable: () => {
      setReportStoppingId(null);
    },
  });

  const pendingExplanationPollIds = useMemo(() => {
    if (!activeSessionId) return [];
    const ids: string[] = [];
    for (const step of sessionSteps) {
      if (stoppedExplainPollIds.has(step.id) || requestingExplainStepIds.has(step.id)) continue;
      if (isStepExplanationPending(step) || pendingExplainStepIds.has(step.id)) {
        ids.push(step.id);
      }
    }
    return ids;
  }, [activeSessionId, pendingExplainStepIds, requestingExplainStepIds, sessionSteps, stoppedExplainPollIds]);

  const handleExplanationPollSettled = useCallback((stepId: string) => {
    setPendingExplainStepIds((prev) => {
      if (!prev.has(stepId)) return prev;
      const next = new Set(prev);
      next.delete(stepId);
      return next;
    });
  }, []);

  const handleExplanationPollRouteUnavailable = useCallback((stepId: string) => {
    setPendingExplainStepIds((prev) => {
      if (!prev.has(stepId)) return prev;
      const next = new Set(prev);
      next.delete(stepId);
      return next;
    });
    setStoppedExplainPollIds((prev) => {
      if (prev.has(stepId)) return prev;
      const next = new Set(prev);
      next.add(stepId);
      return next;
    });
  }, []);

  const panelHighlightedCodeLines = useMemo(() => {
    if (!codeHighlight || !panelStep || !panelResultSourceStepId) return undefined;
    const sameStep = codeHighlight.stepId === panelResultSourceStepId;
    const sameChart = (codeHighlight.chartId ?? null) === (inspectingReportChartId ?? null);
    if (!sameStep || !sameChart) return undefined;
    const lines = expandCodeLinesToHighlight(codeHighlight.range, panelStep.code);
    return lines.length > 0 ? lines : undefined;
  }, [codeHighlight, inspectingReportChartId, panelResultSourceStepId, panelStep]);
  const panelCodeHighlightToken = panelHighlightedCodeLines ? (codeHighlight?.token ?? 0) : 0;

  const resetSessionView = useCallback(
    (nextSessionId: string | null, startNewSession = false, options?: { keepHistoryOpen?: boolean }) => {
      askRunSeqRef.current += 1;
      clearCancelFallbackTimer();
      askAbortRef.current?.abort();
      cancelRequestedRef.current = false;
      activeAskRef.current = null;
      setCreatingNewSession(startNewSession);
      setPanelExpanded(false);
      setSessionId(nextSessionId);
      setReferenceSelection({ sessionId: nextSessionId, ids: null });
      setExplicitMode(null);
      setPanel((current) =>
        options?.keepHistoryOpen && current.open && current.tab === "history"
          ? { ...INITIAL_EXPLORE_PANEL_STATE, open: true, tab: "history" }
          : INITIAL_EXPLORE_PANEL_STATE,
      );
      setFollowUpStepId(null);
      setFollowHidden(false);
      setPending(null);
      setReportStoppingId(null);
      setLoadingInsightKeys(new Set());
      setUnavailableInsightKeys(new Set());
      setPendingExplainStepIds(new Set());
      setRequestingExplainStepIds(new Set());
      setStoppedExplainPollIds(new Set());
      setCodeHighlight(null);
      setStoppedTurn(null);
      setAskError(null);
      setAskFailure(null);
      setEntryTurns([]);
      setLoadConfirmations([]);
      setIngestJobs([]);
      if (startNewSession) {
        setDraftVersionIds([]);
        setDraftDatasetResources(EMPTY_DATASET_RESOURCES);
        setDraftPaperFileIds([]);
        setDraftCreatedAt(new Date().toISOString());
      }
    },
    [clearCancelFallbackTimer],
  );

  const handleConfirmPaperCitation = useCallback(
    async (step: ExploreStep, citation: PaperCitation) => {
      if (!canAsk || !activeSessionId || citation.confirmed) return;
      const key = `${step.id}:${citation.n}`;
      if (confirmingCitationKeys.has(key)) return;

      const targetSessionId = activeSessionId;
      setConfirmingCitationKeys((prev) => {
        const next = new Set(prev);
        next.add(key);
        return next;
      });
      try {
        const evidence = (await fetchPapers.confirmCitation(projectId, targetSessionId, step.id, citation.n)).data;
        queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, targetSessionId), (prev) =>
          patchExploreStepCitationConfirmedInDetail(prev, step.id, citation.n, evidence.id),
        );
        toast.success("Citation added to evidence");
      } catch (error) {
        toast.error(error instanceof Error && error.message ? error.message : "Could not add citation to evidence.");
      } finally {
        setConfirmingCitationKeys((prev) => {
          if (!prev.has(key)) return prev;
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      }
    },
    [activeSessionId, canAsk, confirmingCitationKeys, projectId, queryClient],
  );

  const handleOpenPaperCitation = useCallback(
    (step: ExploreStep, citation: PaperCitation) => {
      const bboxes = getCitationBboxes(citation);
      const positionedBboxes = getCitationPositionedBboxes(citation);
      const target: ActivePaperCitationTarget = {
        stepId: step.id,
        n: citation.n,
        paperId: citation.project_file_id,
        projectFileId: citation.project_file_id,
        title: getCitationDisplayTitle(citation, papersByFileId),
        page: citation.page ?? 1,
        bbox: bboxes[0] ?? citation.bbox,
        bboxes,
        positionedBboxes,
        pageWidthPt: citation.page_width ?? null,
        pageHeightPt: citation.page_height ?? null,
        quote: citation.quote,
        filename: citation.filename,
        locator: citation.locator,
        support: citation.support ?? null,
        confirmed: citation.confirmed,
        viewMode: "pdf",
      };
      setPanel((current) => openPaperPanel(current, target));
    },
    [papersByFileId],
  );

  const buildPaperTargetForItem = useCallback(
    (paper: PaperIndexItem, viewMode: "guide" | "pdf" = "pdf"): ActivePaperCitationTarget => ({
      stepId: null,
      n: null,
      paperId: paper.project_file_id,
      projectFileId: paper.project_file_id,
      title: getPaperDisplayTitle(paper),
      page: 1,
      bbox: null,
      bboxes: [],
      positionedBboxes: [],
      pageWidthPt: null,
      pageHeightPt: null,
      quote: "",
      support: null,
      confirmed: false,
      viewMode,
    }),
    [],
  );

  const handleOpenPaperDocument = useCallback(
    (paper: PaperIndexItem) => {
      setSourcesDialogOpen(false);
      setPanel((current) =>
        openPaperPanel(
          current,
          buildPaperTargetForItem(paper, paper.classification?.confirmed_type === "paper" ? "guide" : "pdf"),
        ),
      );
    },
    [buildPaperTargetForItem],
  );

  const handleSelectPanelPaper = useCallback(
    (paper: PaperIndexItem) => {
      setPanel((current) => {
        if (current.paperTarget?.projectFileId === paper.project_file_id) return current;
        return openPaperPanel(current, buildPaperTargetForItem(paper, current.tab === "profile" ? "guide" : "pdf"));
      });
    },
    [buildPaperTargetForItem],
  );

  const handleOpenPaperInspector = useCallback(() => {
    const existingTarget = panel.paperTarget;
    if (existingTarget) {
      setPanel((current) => openPaperPanel(current, existingTarget));
      return;
    }
    const firstPaper = loadedPapers[0];
    if (firstPaper) {
      setPanel((current) => openPaperPanel(current, buildPaperTargetForItem(firstPaper, "pdf")));
      return;
    }
    setPanel((current) => setPanelTab(current, "paper"));
  }, [buildPaperTargetForItem, loadedPapers, panel.paperTarget]);

  const handleWorkspaceModeChange = useCallback(
    (nextMode: ExploreWorkspaceMode) => {
      if (!papersEnabled && nextMode === "papers") return;
      setExplicitMode(nextMode);
      setPreferredScope(nextMode === "papers" ? "papers" : "data");
      setPanel((current) => {
        if (!current.open || current.tab === "history") return current;
        if (nextMode === "papers" && current.tab !== "paper" && current.tab !== "profile") {
          const target =
            current.paperTarget ?? (loadedPapers[0] ? buildPaperTargetForItem(loadedPapers[0], "pdf") : null);
          return target ? openPaperPanel(current, target) : setPanelTab(current, "paper");
        }
        if (nextMode === "data" && (current.tab === "paper" || current.tab === "profile")) {
          return setPanelTab(current, current.stepId ? "result" : "data");
        }
        return current;
      });
    },
    [buildPaperTargetForItem, loadedPapers, papersEnabled],
  );

  const handleConfirmPaperTarget = useCallback(
    async (target: ActivePaperCitationTarget) => {
      if (!target.stepId || target.n === null) return;
      const step = stepsById.get(target.stepId);
      if (!step) return;
      const payload = getPaperAnswerPayload(step);
      const citation = payload.citations.find((c) => c.n === target.n);
      if (!citation) return;
      await handleConfirmPaperCitation(step, citation);
    },
    [handleConfirmPaperCitation, stepsById],
  );

  const handleSavePaperProfile = useCallback(
    async (projectFileId: string, patch: UpdatePaperProfileInput) => {
      if (!canAsk) return;
      setSavingPaperProfile(true);
      try {
        const updated = (await fetchPapers.updateProfile(projectId, projectFileId, patch)).data;
        if (updated) {
          queryClient.setQueryData<PaperProfileRecord | null>(paperKeys.profile(projectId, projectFileId), updated);
        }
        toast.success("Source guide updated");
        void queryClient.invalidateQueries({ queryKey: paperKeys.all(projectId) });
      } catch (error) {
        toast.error(error instanceof Error && error.message ? error.message : "Could not update source guide.");
      } finally {
        setSavingPaperProfile(false);
      }
    },
    [canAsk, projectId, queryClient],
  );

  const handleJumpToPaperPage = useCallback((page: number) => {
    setPanel((current) => {
      if (!current.paperTarget) return current;
      return {
        ...current,
        open: true,
        tab: "paper",
        paperTarget: {
          ...current.paperTarget,
          page: Math.max(1, page),
          viewMode: "pdf",
        },
      };
    });
  }, []);

  const resolvedPaperTarget = useMemo<ActivePaperCitationTarget | null>(() => {
    const raw = panel.paperTarget;
    if (!raw) return null;
    if (!raw.stepId || raw.n === null) return raw;
    const step = stepsById.get(raw.stepId);
    if (!step) return raw;
    const matched = getPaperAnswerPayload(step).citations.find((c) => c.n === raw.n);
    if (!matched) return raw;
    const bboxes = getCitationBboxes(matched);
    const positionedBboxes = getCitationPositionedBboxes(matched);
    return {
      ...raw,
      confirmed: matched.confirmed,
      quote: matched.quote || raw.quote,
      filename: matched.filename ?? raw.filename,
      locator: matched.locator ?? raw.locator,
      bbox: bboxes[0] ?? matched.bbox ?? raw.bbox,
      bboxes: bboxes.length > 0 ? bboxes : raw.bboxes,
      positionedBboxes: positionedBboxes.length > 0 ? positionedBboxes : raw.positionedBboxes,
      pageWidthPt: matched.page_width ?? raw.pageWidthPt,
      pageHeightPt: matched.page_height ?? raw.pageHeightPt,
      support: matched.support ?? raw.support,
      page: matched.page ?? raw.page,
    };
  }, [panel.paperTarget, stepsById]);

  const activeCitationKey =
    panel.open && panel.tab === "paper" && resolvedPaperTarget?.stepId && resolvedPaperTarget.n !== null
      ? `${resolvedPaperTarget.stepId}:${resolvedPaperTarget.n}`
      : null;

  const confirmingPaperTarget = Boolean(
    resolvedPaperTarget?.stepId &&
      resolvedPaperTarget.n !== null &&
      confirmingCitationKeys.has(`${resolvedPaperTarget.stepId}:${resolvedPaperTarget.n}`),
  );

  const handleOpenStepResult = useCallback((step: ExploreStep) => {
    if (isReportStep(step)) {
      if (hasOpenableReport(step)) {
        setPanel((current) => openReportPanel(current, step.id));
      }
      return;
    }
    if (!canFollowUpStep(step)) return;
    setCodeHighlight((current) => (current && current.stepId === step.id && current.chartId === null ? current : null));
    setPanel((current) => openResultPanel(current, step.id));
  }, []);

  const handleOpenStepCodeLines = useCallback((step: ExploreStep, range: [number, number]) => {
    if (!canFollowUpStep(step)) return;
    setPanel((current) => openResultPanel(current, step.id));
    setCodeHighlight((prev) => ({
      stepId: step.id,
      chartId: null,
      range,
      token: (prev?.token ?? 0) + 1,
    }));
  }, []);

  const handleSelectPanelCodeLines = useCallback((stepId: string, range: [number, number], chartId?: string | null) => {
    setCodeHighlight((prev) => ({
      stepId,
      chartId: chartId ?? null,
      range,
      token: (prev?.token ?? 0) + 1,
    }));
  }, []);

  const handleOpenReportStep = useCallback((step: ExploreStep) => {
    if (!hasOpenableReport(step)) return;
    setPanel((current) => openReportPanel(current, step.id));
  }, []);

  const handleInspectReportChart = useCallback((step: ExploreStep, block: ExploreReportChartBlock) => {
    setPanel((current) => openReportChartResultPanel(current, step.id, block.chart_id));
  }, []);

  const handleAskAboutStep = useCallback(
    (step: ExploreStep) => {
      if (!canFollowUpStep(step)) return;
      if (!isPaperAnswerStep(step) && !matchesClarificationSources(step, activeVersionIds, activeDatasetResources)) {
        setFollowUpStepId(null);
        toast.info("The previous sources cannot be verified. Start a new analysis.");
        return;
      }
      setFollowUpStepId(step.id);
      setPreferredScope(isPaperAnswerStep(step) ? "papers" : "data");
      setFollowHidden(false);
      setComposerFocusToken((n) => n + 1);
    },
    [activeDatasetResources, activeVersionIds],
  );

  const handleOpenDataTab = useCallback((versionId?: string) => {
    setPanel((current) => openDataPanel(current, versionId ?? null));
  }, []);

  const handleOpenSourcesTab = useCallback(() => {
    setSourcesDialogOpen(true);
  }, []);

  const handleToggleSourcesOverlay = useCallback((mode?: "open" | "toggle") => {
    setSourcesDialogOpen((prev) => (mode === "open" ? true : !prev));
  }, []);

  const handleToggleHistoryTab = useCallback(() => {
    setHistoryOpen((current) => !current);
  }, []);

  const handleSelectSession = useCallback(
    (nextId: string) => {
      resetSessionView(nextId, false);
      setHistoryOpen(false);
    },
    [resetSessionView],
  );

  const handlePanelTabChange = useCallback((tab: ExplorePanelTab) => {
    setPanel((current) => setPanelTab(current, tab));
  }, []);

  const handleClosePanel = useCallback(() => {
    setPanel((current) => closeExplorePanel(current));
    setPanelExpanded(false);
  }, []);

  // the datasets whose columns wait for a person, one after another; then the question is asked again
  const [personalCheck, setPersonalCheck] = useState<{
    step: ExploreStep;
    datasets: { id: string; name: string }[];
  } | null>(null);
  const handleCheckPersonalData = (step: ExploreStep) => {
    const read = new Set(step.tables?.map((table) => table.dataset_version_id));
    const asked = activeSources.filter((src) => read.has(src.version_id));
    const datasets = new Map((asked.length > 0 ? asked : activeSources).map((s) => [s.dataset_id, s.dataset_name]));
    if (datasets.size > 0) setPersonalCheck({ step, datasets: [...datasets].map(([id, name]) => ({ id, name })) });
  };

  const errorDatasetId = useMemo(() => {
    const missingSource = activeSources.find(
      (src) =>
        isSourceUnreadable(src) &&
        (src.reason === "DATASET_FILE_MISSING" ||
          src.reason === "PARENT_UNREADABLE" ||
          src.reason === "PACKAGE_FILE_MISSING" ||
          src.reason === "RESOURCE_FILE_MISSING"),
    );
    if (missingSource) return missingSource.dataset_id;
    return activeSources.length === 1 ? activeSources[0].dataset_id : null;
  }, [activeSources]);

  const invalidateExploreCaches = useCallback(
    async (sid: string | null) => {
      const jobs: Promise<unknown>[] = [queryClient.invalidateQueries({ queryKey: exploreKeys.sessions(projectId) })];
      if (sid) {
        jobs.push(queryClient.invalidateQueries({ queryKey: exploreKeys.session(projectId, sid) }));
        jobs.push(queryClient.invalidateQueries({ queryKey: exploreKeys.sessionData(projectId, sid) }));
      }
      await Promise.all(jobs);
    },
    [projectId, queryClient],
  );

  /** Creates a new empty session and opens its centred entry state. */
  const handleCreateNewSession = async () => {
    if (!canAsk) return;
    setAskError(null);
    const blank = blankSession(sessionList, userId);
    if (blank && (blank.id !== activeSessionId || sessionSteps.length === 0)) {
      resetSessionView(blank.id, false);
      return;
    }
    setBusy(true);
    try {
      const created = (await fetchExplore.createSession(projectId, {})).data;
      queryClient.setQueryData<ExploreSession[]>(exploreKeys.sessions(projectId), (prev) => [
        created,
        ...(prev ?? []).filter((s) => s.id !== created.id),
      ]);
      queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, created.id), {
        session: created,
        steps: [],
      });
      resetSessionView(created.id, false);
      await invalidateExploreCaches(created.id);
    } catch (error) {
      setAskError(
        describeStudioError(error, {
          phase: "ask",
          projectId,
          datasetId: errorDatasetId,
        }),
      );
    } finally {
      setBusy(false);
    }
  };

  const updateSessionVersionIds = async (
    nextVersionIds: string[],
    options: {
      versionId: string;
      confirmation?: string;
      datasetResources?: Record<string, string[]>;
      openDataKey?: string;
    },
  ) => {
    if (!canAsk) return false;
    setAskError(null);
    setBusy(true);
    setBusyVersionId(options.versionId);
    try {
      if (!activeSessionId) {
        if (nextVersionIds.length === 0) {
          setDraftVersionIds([]);
          setDraftDatasetResources(EMPTY_DATASET_RESOURCES);
          return true;
        }
        const created = (
          await fetchExplore.createSession(projectId, {
            dataset_version_ids: nextVersionIds,
            ...(options.datasetResources !== undefined ? { dataset_resources: options.datasetResources } : {}),
          })
        ).data;
        queryClient.setQueryData<ExploreSession[]>(exploreKeys.sessions(projectId), (prev) => [
          created,
          ...(prev ?? []).filter((s) => s.id !== created.id),
        ]);
        queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, created.id), {
          session: created,
          steps: [],
        });
        setCreatingNewSession(false);
        activateCreatedSession(created.id);
        setDraftVersionIds([]);
        setDraftDatasetResources(EMPTY_DATASET_RESOURCES);
        setEntryTurns([]);
        if (options.confirmation) {
          pushLoadConfirmation(`ds:${options.versionId}`, options.confirmation);
        }
        if (options.openDataKey && !isBelowMd) {
          setPanel((current) => openDataPanel(current, options.openDataKey));
        }
        void queryClient.invalidateQueries({ queryKey: exploreKeys.sessionData(projectId, created.id) });
        return true;
      }

      const updated = (
        await fetchExplore.updateSession(projectId, activeSessionId, {
          dataset_version_ids: nextVersionIds,
          ...(options.datasetResources !== undefined ? { dataset_resources: options.datasetResources } : {}),
        })
      ).data;
      setFollowUpStepId(null);
      setStaleClarificationIds(
        (previous) =>
          new Set([...previous, ...sessionSteps.filter((s) => s.outcome === "clarification").map((s) => s.id)]),
      );
      queryClient.setQueryData<ExploreSession[]>(exploreKeys.sessions(projectId), (prev) =>
        prev ? prev.map((s) => (s.id === updated.id ? updated : s)) : prev,
      );
      queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, activeSessionId), (prev) =>
        prev ? { ...prev, session: updated } : prev,
      );
      if (nextVersionIds.length > 0) {
        setEntryTurns([]);
      }
      if (options.confirmation) {
        pushLoadConfirmation(`ds:${options.versionId}`, options.confirmation);
      } else {
        dismissLoadConfirmation(`ds:${options.versionId}`);
      }
      if (options.openDataKey && !isBelowMd) {
        setPanel((current) => openDataPanel(current, options.openDataKey));
      }
      void queryClient.invalidateQueries({ queryKey: exploreKeys.sessionData(projectId, activeSessionId) });
      return true;
    } catch (error) {
      setAskError(
        describeStudioError(error, {
          phase: "ask",
          projectId,
          datasetId: errorDatasetId,
        }),
      );
      return false;
    } finally {
      setBusy(false);
      setBusyVersionId(null);
    }
  };

  const handleLoadVersion = async (source: ExploreSource) => {
    if (!canAsk || activeVersionIds.includes(source.version_id)) return;
    const soleResource = resolveAutoSelectedCollectionResource(source);
    if (isUncombinedCollectionSource(source) && !soleResource) {
      setSourcesDialogOpen(true);
      toast.info("Select one table from this collection in Sources.");
      return;
    }
    const nextIds = toggleSourceSelection(activeVersionIds, source, sourcesByVersion, activeDatasetResources);
    if (nextIds.length <= activeVersionIds.length) return;
    const nextResources = buildNextDatasetResources(
      nextIds,
      activeDatasetResources,
      soleResource ? { [source.version_id]: [soleResource] } : undefined,
    );
    const sendResources = shouldSendDatasetResources(activeDatasetResources, nextResources);
    if (!(await confirmSourceMode("data"))) return false;
    const succeeded = await updateSessionVersionIds(nextIds, {
      versionId: source.version_id,
      ...(sendResources ? { datasetResources: nextResources } : {}),
      confirmation: soleResource
        ? `Loaded "${soleResource}" from ${source.dataset_name}`
        : formatLoadedConfirmation(source),
      openDataKey: soleResource ? `${source.version_id}::${soleResource}` : source.version_id,
    });
    if (succeeded) {
      setExplicitMode("data");
      setPreferredScope("data");
    }
    return Boolean(succeeded);
  };

  const handleSelectDatasetResource = async (source: ExploreSource, resourceName: string) => {
    if (!canAsk) return;
    const isAlreadyLoaded = activeVersionIds.includes(source.version_id);
    const nextIds = isAlreadyLoaded
      ? activeVersionIds
      : toggleSourceSelection(activeVersionIds, source, sourcesByVersion, activeDatasetResources);
    if (!isAlreadyLoaded && nextIds.length <= activeVersionIds.length) return;

    const nextResources = buildNextDatasetResources(nextIds, activeDatasetResources, {
      [source.version_id]: [resourceName],
    });

    if (!(await confirmSourceMode("data"))) return;
    const succeeded = await updateSessionVersionIds(nextIds, {
      versionId: source.version_id,
      datasetResources: nextResources,
      confirmation: `Loaded "${resourceName}" from ${source.dataset_name}`,
      openDataKey: `${source.version_id}::${resourceName}`,
    });
    if (succeeded) {
      setExplicitMode("data");
      setPreferredScope("data");
    }
  };

  const handleRemoveVersion = async (source: ExploreSource) => {
    if (!canAsk || !activeVersionIds.includes(source.version_id)) return;
    const nextIds = activeVersionIds.filter((id) => id !== source.version_id);
    const nextResources = buildNextDatasetResources(nextIds, activeDatasetResources);
    const sendResources = shouldSendDatasetResources(activeDatasetResources, nextResources);
    if (panel.dataVersionId === source.version_id || panel.dataVersionId?.startsWith(`${source.version_id}::`)) {
      setPanel((current) => ({ ...current, dataVersionId: null }));
    }
    await updateSessionVersionIds(nextIds, {
      versionId: source.version_id,
      ...(sendResources ? { datasetResources: nextResources } : {}),
    });
  };

  const updateSessionPaperFileIds = async (
    nextPaperIds: string[],
    options: { paperId: string; confirmation?: string },
  ) => {
    if (!canAsk) return false;
    setAskError(null);
    setBusy(true);
    setBusyPaperId(options.paperId);
    try {
      if (!activeSessionId) {
        if (nextPaperIds.length === 0) {
          setDraftPaperFileIds([]);
          setPanel((current) => (current.paperTarget?.n === null ? { ...current, paperTarget: null } : current));
          return true;
        }
        const created = (
          await fetchExplore.createSession(projectId, {
            ...(activeVersionIds.length > 0 ? { dataset_version_ids: activeVersionIds } : {}),
            ...(activeVersionIds.length > 0 && Object.keys(activeDatasetResources).length > 0
              ? { dataset_resources: activeDatasetResources }
              : {}),
            paper_file_ids: nextPaperIds,
          })
        ).data;
        queryClient.setQueryData<ExploreSession[]>(exploreKeys.sessions(projectId), (prev) => [
          created,
          ...(prev ?? []).filter((s) => s.id !== created.id),
        ]);
        queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, created.id), {
          session: created,
          steps: [],
        });
        setCreatingNewSession(false);
        activateCreatedSession(created.id);
        setDraftVersionIds([]);
        setDraftPaperFileIds([]);
        setEntryTurns([]);
        if (options.confirmation) {
          pushLoadConfirmation(`paper:${options.paperId}`, options.confirmation);
        }
        return true;
      }

      const updated = (await fetchExplore.updateSession(projectId, activeSessionId, { paper_file_ids: nextPaperIds }))
        .data;
      setPanel((current) => {
        const target = current.paperTarget;
        return target &&
          target.n === null &&
          activePaperFileIds.includes(target.projectFileId) &&
          !nextPaperIds.includes(target.projectFileId)
          ? { ...current, paperTarget: null }
          : current;
      });
      queryClient.setQueryData<ExploreSession[]>(exploreKeys.sessions(projectId), (prev) =>
        prev ? prev.map((s) => (s.id === updated.id ? updated : s)) : prev,
      );
      queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, activeSessionId), (prev) =>
        prev ? { ...prev, session: updated } : prev,
      );
      if (nextPaperIds.length > 0) {
        setEntryTurns([]);
      }
      if (options.confirmation) {
        pushLoadConfirmation(`paper:${options.paperId}`, options.confirmation);
      } else {
        dismissLoadConfirmation(`paper:${options.paperId}`);
      }
      return true;
    } catch (error) {
      if (isPapersDisabledError(error)) {
        setPapersForceDisabled(true);
      }
      toast.error(error instanceof Error && error.message ? error.message : "Could not update session documents.");
      return false;
    } finally {
      setBusy(false);
      setBusyPaperId(null);
    }
  };

  const handleLoadPaper = async (paper: PaperIndexItem) => {
    if (!canAsk || !isPaperSelectable(paper) || activePaperFileIds.includes(paper.project_file_id)) return;
    const nextIds = [...activePaperFileIds, paper.project_file_id];
    if (!(await confirmSourceMode("papers"))) return false;
    const succeeded = await updateSessionPaperFileIds(nextIds, {
      paperId: paper.id,
      confirmation: `Added document "${getPaperDisplayTitle(paper)}"`,
    });
    if (succeeded) {
      setExplicitMode("papers");
      setPreferredScope("papers");
      setFollowUpStepId(null);
      if (!isBelowMd) setPanel((current) => openPaperPanel(current, buildPaperTargetForItem(paper, "pdf")));
    }
    return Boolean(succeeded);
  };

  const handleRemovePaper = async (paper: PaperIndexItem) => {
    if (!canAsk || !activePaperFileIds.includes(paper.project_file_id)) return;
    const nextIds = activePaperFileIds.filter((id) => id !== paper.project_file_id);
    await updateSessionPaperFileIds(nextIds, { paperId: paper.id });
  };

  const handleSelectAllPapers = async (nextPaperFileIds: string[]) => {
    if (!canAsk) return;
    const addsPaper = nextPaperFileIds.some((id) => !activePaperFileIds.includes(id));
    if (addsPaper && !(await confirmSourceMode("papers"))) return;
    const succeeded = await updateSessionPaperFileIds(nextPaperFileIds, { paperId: "all" });
    if (succeeded && addsPaper) {
      setExplicitMode("papers");
      setPreferredScope("papers");
      setFollowUpStepId(null);
    }
  };

  const openPaperFilePicker = useCallback(() => {
    if (!canAsk || !papersEnabled) return;
    paperFileInputRef.current?.click();
  }, [canAsk, papersEnabled]);

  const handleUploadPaperFiles = useCallback(
    async (files: FileList | null) => {
      if (!canAsk || !papersEnabled || !files?.length) return;
      const accepted: File[] = [];
      for (const file of Array.from(files)) {
        if (!isPaperUploadFileAccepted(file)) {
          toast.error("Unsupported document format. Upload a PDF, DOCX, TXT, or Markdown file.", {
            description: file.name,
          });
          continue;
        }
        accepted.push(file);
      }
      if (accepted.length === 0) return;

      setUploadingPaper(true);
      const uploadedItems: Pick<ProjectFileItem, "filename" | "classification" | "uploadReused">[] = [];
      try {
        for (const file of accepted) {
          try {
            const uploaded = (await fetchProjectFiles.upload(projectId, file)).data;
            uploadedItems.push(uploaded);
            documentReviews.enqueue(uploaded);
          } catch (error) {
            toast.error(error instanceof Error && error.message ? error.message : "Could not upload document.", {
              description: file.name,
            });
          }
        }
        if (uploadedItems.length > 0) {
          const copy = formatDocumentUploadToast(uploadedItems);
          toast.success(copy.title, copy.description ? { description: copy.description } : undefined);
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: paperKeys.all(projectId) }),
            queryClient.invalidateQueries({ queryKey: projectKeys.fileLists(projectId) }),
          ]);
        }
      } finally {
        setUploadingPaper(false);
      }
    },
    [canAsk, documentReviews.enqueue, papersEnabled, projectId, queryClient],
  );

  const handleConfirmDocumentClassification = useCallback(
    async (fileId: string, type: DocumentClassificationType, filename: string) => {
      if (!canAsk) return;
      setBusyPaperId(fileId);
      try {
        await confirmDocumentClassificationMutation.mutateAsync({
          fileId,
          type,
          filename,
          papersEnabled,
        });
      } catch {
        // Error toast already shown by useApiMutation.
      } finally {
        setBusyPaperId(null);
      }
    },
    [canAsk, confirmDocumentClassificationMutation, papersEnabled],
  );

  const handleRequestDocumentClassification = useCallback(
    async (fileId: string, filename: string) => {
      if (!canAsk) return;
      setBusyPaperId(fileId);
      try {
        await requestDocumentClassificationMutation.mutateAsync({ fileId, filename });
      } catch {
        // Error toast already shown by useApiMutation.
      } finally {
        setBusyPaperId(null);
      }
    },
    [canAsk, requestDocumentClassificationMutation],
  );

  const handleIndexDocument = async (file: ProjectFileItem) => {
    if (!canAsk || !papersEnabled) return;
    setBusyPaperId(file.id);
    try {
      await fetchPapers.index(projectId, { project_file_id: file.id });
      toast.success("Document will be read for search", { description: file.filename });
      void queryClient.invalidateQueries({ queryKey: paperKeys.all(projectId) });
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : "Could not index document.");
    } finally {
      setBusyPaperId(null);
    }
  };

  const handleReindexPaper = async (paper: PaperIndexItem) => {
    if (!canAsk) return;
    setBusyPaperId(paper.project_file_id);
    try {
      const updated = (await fetchPapers.reindex(projectId, paper.project_file_id)).data;
      queryClient.setQueryData<PapersListResponse>(paperKeys.all(projectId), (prev) => {
        const current = prev ?? { enabled: true, items: [] };
        return {
          enabled: current.enabled,
          items: current.items.map((item) => (item.project_file_id === updated.project_file_id ? updated : item)),
        };
      });
      toast.success("Reading the document again", { description: getPaperDisplayTitle(paper) });
      void queryClient.invalidateQueries({ queryKey: paperKeys.all(projectId) });
    } catch (error) {
      if (isPapersDisabledError(error)) {
        setPapersForceDisabled(true);
      }
      toast.error(error instanceof Error && error.message ? error.message : "Could not start reading again.");
    } finally {
      setBusyPaperId(null);
    }
  };

  const handleRemovePaperFromIndex = async (paper: PaperIndexItem) => {
    if (!canAsk) return;
    setBusyPaperId(paper.project_file_id);
    try {
      await fetchPapers.remove(projectId, paper.project_file_id);
      queryClient.setQueryData<PapersListResponse>(paperKeys.all(projectId), (prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          items: prev.items.filter((item) => item.project_file_id !== paper.project_file_id),
        };
      });
      if (activePaperFileIds.includes(paper.project_file_id) && activeSessionId) {
        const nextPaperIds = activePaperFileIds.filter((id) => id !== paper.project_file_id);
        await fetchExplore
          .updateSession(projectId, activeSessionId, { paper_file_ids: nextPaperIds })
          .catch(() => null);
        await invalidateExploreCaches(activeSessionId);
      }
      toast.success("Document removed from index", { description: getPaperDisplayTitle(paper) });
      void queryClient.invalidateQueries({ queryKey: paperKeys.all(projectId) });
    } catch (error) {
      if (isPapersDisabledError(error)) {
        setPapersForceDisabled(true);
      }
      toast.error(error instanceof Error && error.message ? error.message : "Could not remove document from index.");
    } finally {
      setBusyPaperId(null);
    }
  };

  const dispatchIngestJob = useCallback((jobId: string, event: ExploreIngestEvent) => {
    setIngestJobs((prev) => prev.map((job) => (job.id === jobId ? transitionIngestJob(job, event) : job)));
  }, []);

  const invalidateProjectDatasetCaches = useCallback(async () => {
    await Promise.all(
      [projectKeys.detail(projectId), projectKeys.lists(), adminKeys.all, exploreKeys.sources(projectId)].map(
        (queryKey) => queryClient.invalidateQueries({ queryKey }),
      ),
    );
  }, [projectId, queryClient]);

  const attachIngestedSourceToSession = useCallback(
    async (jobId: string, source: ExploreSource) => {
      const capacity = resolveIngestSessionCapacity(
        activeVersionIdsRef.current,
        source.version_id,
        sourcesByVersionRef.current,
        source,
      );
      if (capacity.kind === "limit_reached") {
        dispatchIngestJob(jobId, { type: "LIMIT_REACHED", datasetName: source.dataset_name });
        return;
      }
      if (capacity.kind === "already_loaded") {
        dispatchIngestJob(jobId, { type: "LOAD_SUCCEEDED", source });
        return;
      }

      dispatchIngestJob(jobId, { type: "VERSION_READY", source });
      const currentSid = activeSessionIdRef.current;
      const soleResource = resolveAutoSelectedCollectionResource(source);
      const currentResources = activeDatasetResourcesRef.current;
      const nextResources = buildNextDatasetResources(
        capacity.nextVersionIds,
        currentResources,
        soleResource ? { [source.version_id]: [soleResource] } : undefined,
      );
      const sendResources = shouldSendDatasetResources(currentResources, nextResources);
      const openDataKey = soleResource ? `${source.version_id}::${soleResource}` : source.version_id;

      if (!currentSid) {
        const created = (
          await fetchExplore.createSession(projectId, {
            dataset_version_ids: capacity.nextVersionIds,
            ...(sendResources ? { dataset_resources: nextResources } : {}),
          })
        ).data;
        queryClient.setQueryData<ExploreSession[]>(exploreKeys.sessions(projectId), (prev) => [
          created,
          ...(prev ?? []).filter((s) => s.id !== created.id),
        ]);
        queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, created.id), {
          session: created,
          steps: [],
        });
        activeSessionIdRef.current = created.id;
        activeVersionIdsRef.current = created.dataset_version_ids;
        activeDatasetResourcesRef.current = created.dataset_resources ?? EMPTY_DATASET_RESOURCES;
        setCreatingNewSession(false);
        activateCreatedSession(created.id);
        setDraftVersionIds([]);
        setDraftDatasetResources(EMPTY_DATASET_RESOURCES);
        setEntryTurns([]);
        setExplicitMode("data");
        setPreferredScope("data");
        if (!isBelowMd) {
          setPanel((current) => openDataPanel(current, openDataKey));
        }
        dispatchIngestJob(jobId, { type: "LOAD_SUCCEEDED", source });
        await invalidateExploreCaches(created.id);
        return;
      }

      const updated = (
        await fetchExplore.updateSession(projectId, currentSid, {
          dataset_version_ids: capacity.nextVersionIds,
          ...(sendResources ? { dataset_resources: nextResources } : {}),
        })
      ).data;
      queryClient.setQueryData<ExploreSession[]>(exploreKeys.sessions(projectId), (prev) =>
        prev ? prev.map((s) => (s.id === updated.id ? updated : s)) : prev,
      );
      queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, currentSid), (prev) =>
        prev ? { ...prev, session: updated } : prev,
      );
      activeVersionIdsRef.current = updated.dataset_version_ids;
      activeDatasetResourcesRef.current = updated.dataset_resources ?? EMPTY_DATASET_RESOURCES;
      setFollowUpStepId(null);
      setStaleClarificationIds(
        (previous) =>
          new Set([...previous, ...sessionSteps.filter((s) => s.outcome === "clarification").map((s) => s.id)]),
      );
      setEntryTurns([]);
      setExplicitMode("data");
      setPreferredScope("data");
      if (!isBelowMd) {
        setPanel((current) => openDataPanel(current, openDataKey));
      }
      dispatchIngestJob(jobId, { type: "LOAD_SUCCEEDED", source });
      await invalidateExploreCaches(currentSid);
    },
    [
      activateCreatedSession,
      dispatchIngestJob,
      invalidateExploreCaches,
      isBelowMd,
      projectId,
      queryClient,
      sessionSteps,
    ],
  );

  const pollAndLoadIngestJob = useCallback(
    async (jobId: string, target: { datasetId: string; versionId: string | null; datasetName: string }) => {
      const signal = ingestAbortRef.current?.signal;
      const finishAway = () =>
        finishIngestAfterLeaving({ projectId, sessionId: activeSessionIdRef.current, queryClient, ...target });
      if (signal?.aborted) return finishAway();
      try {
        const result = await pollReadableExploreSource({
          fetchSources: async (pollSignal) => {
            const list = (await fetchExplore.listSources(projectId, pollSignal)).data;
            queryClient.setQueryData<ExploreSource[]>(exploreKeys.sources(projectId), list);
            return list;
          },
          datasetId: target.datasetId,
          versionId: target.versionId,
          signal,
        });
        if (result.kind === "aborted") return finishAway();
        if (result.kind === "failed") {
          dispatchIngestJob(jobId, { type: "FAILED", message: result.message });
          return;
        }
        await attachIngestedSourceToSession(jobId, result.source);
      } catch (error) {
        if (signal?.aborted) return finishAway();
        dispatchIngestJob(jobId, {
          type: "FAILED",
          message:
            error instanceof Error && error.message ? error.message : "Could not load the dataset into this session.",
        });
      }
    },
    [attachIngestedSourceToSession, dispatchIngestJob, projectId, queryClient],
  );

  const runUploadIngestJob = useCallback(
    async (job: ExploreIngestJob) => {
      if (!job.file) return;
      const signal = ingestAbortRef.current?.signal;
      try {
        const { data: dataset, meta } = await fetchDatasets.create(
          projectId,
          { name: job.datasetName, file: job.file },
          (progress) => dispatchIngestJob(job.id, { type: "UPLOAD_PROGRESS", progress }),
        );
        const versionId = meta.upload.version_id || dataset.latest_version?.id || null;
        if (versionId && !dataset.latest_version?.name_suggestion)
          void requestContentName(projectId, "dataset", versionId, dataset.id).then((ok) => {
            if (ok) void invalidateProjectDatasetCaches();
          });
        dispatchIngestJob(job.id, {
          type: "UPLOAD_SUCCEEDED",
          datasetId: dataset.id,
          datasetName: dataset.name,
          versionId,
        });
        await invalidateProjectDatasetCaches();
        await pollAndLoadIngestJob(job.id, { datasetId: dataset.id, versionId, datasetName: dataset.name });
      } catch (error) {
        const message =
          error instanceof Error && error.message ? error.message : "Unable to upload the dataset. Please try again.";
        // on another page by now: the row that would say this is gone
        if (signal?.aborted) toast.error(message, { description: job.file.name });
        else dispatchIngestJob(job.id, { type: "FAILED", message });
      }
    },
    [dispatchIngestJob, invalidateProjectDatasetCaches, pollAndLoadIngestJob, projectId],
  );

  const handleFilesSelected = useCallback(
    (files: FileList | null) => {
      if (!canUploadFiles || !files?.length) return;
      const accepted: ExploreIngestJob[] = [];
      for (const file of Array.from(files)) {
        const reason = datasetFileRejection(file, fileTypes.types);
        if (reason) {
          toast.error(reason, { description: file.name });
          continue;
        }
        accepted.push(
          createUploadIngestJob({
            id: `ingest-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            file,
            datasetName: datasetNameFor(file.name),
          }),
        );
      }
      if (accepted.length === 0) return;
      setIngestJobs((prev) => [...prev, ...accepted]);
      void (async () => {
        for (const job of accepted) {
          await runUploadIngestJob(job);
        }
      })();
    },
    [canUploadFiles, fileTypes.types, runUploadIngestJob],
  );

  const handleConnectionImportComplete = useCallback(
    (dataset: DatasetItem) => {
      const job = createConnectionIngestJob({
        id: `ingest-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        datasetId: dataset.id,
        datasetName: dataset.name,
        versionId: dataset.latest_version?.id ?? null,
      });
      setIngestJobs((prev) => [...prev, job]);
      void (async () => {
        await invalidateProjectDatasetCaches();
        await pollAndLoadIngestJob(job.id, {
          datasetId: dataset.id,
          versionId: dataset.latest_version?.id ?? null,
          datasetName: dataset.name,
        });
      })();
    },
    [invalidateProjectDatasetCaches, pollAndLoadIngestJob],
  );

  const handleRetryIngest = useCallback(
    (job: ExploreIngestJob) => {
      const next = transitionIngestJob(job, { type: "RETRY" });
      setIngestJobs((prev) => prev.map((item) => (item.id === job.id ? next : item)));
      if (next.datasetId) {
        void pollAndLoadIngestJob(next.id, {
          datasetId: next.datasetId,
          versionId: next.versionId,
          datasetName: next.datasetName,
        });
      } else {
        void runUploadIngestJob(next);
      }
    },
    [pollAndLoadIngestJob, runUploadIngestJob],
  );

  const handleDismissIngest = useCallback((jobId: string) => {
    setIngestJobs((prev) => prev.filter((item) => item.id !== jobId));
  }, []);

  const openFilePicker = useCallback(() => {
    if (!canUploadFiles) return;
    fileInputRef.current?.click();
  }, [canUploadFiles]);

  const openConnectionImport = useCallback(() => {
    if (!canAsk) return;
    setSourcesDialogOpen(false);
    setConnectionImportOpen(true);
  }, [canAsk]);

  const draggingFiles = useWindowFileDrop({
    enabled: canUploadFiles && !connectionImportBusy,
    onDropFiles: handleFilesSelected,
  });

  const appendEntryTurn = useCallback((turn: Omit<EntryChatTurn, "id">) => {
    turnSeqRef.current += 1;
    setEntryTurns((current) => [...current, { ...turn, id: `entry-${turnSeqRef.current}` }]);
  }, []);

  const handleShowDatasets = useCallback(() => {
    appendEntryTurn({
      userPrompt: "Show me the datasets in this project",
      kind: "sources",
      assistantText: "Here are the datasets available in this project. Pick one or more to load into this session:",
    });
  }, [appendEntryTurn]);

  const handleCompareDatasets = useCallback(() => {
    appendEntryTurn({
      userPrompt: "Compare two datasets side by side",
      kind: "sources",
      assistantText: "Pick two datasets below to load them into this session and compare them side by side:",
    });
  }, [appendEntryTurn]);

  const handleWhatCanIAsk = useCallback(() => {
    appendEntryTurn({
      userPrompt: "What can I ask?",
      kind: "help",
      assistantText: "You can ask about this project's own data, in plain words:",
    });
  }, [appendEntryTurn]);

  const handleTabPrompt = useCallback(() => {
    appendEntryTurn({
      userPrompt: "What data are available to load?",
      kind: "sources",
      assistantText: "Here are the datasets available in this project. Pick one or more to load into this session:",
    });
  }, [appendEntryTurn]);

  const handleEntrySubmit = useCallback(
    (question: string) => {
      const trimmed = question.trim();
      if (!trimmed) return;
      if (/what can i ask|^\s*help\s*$/i.test(trimmed)) {
        appendEntryTurn({
          userPrompt: trimmed,
          kind: "help",
          assistantText: "You can ask about this project's own data, in plain words:",
        });
        return;
      }

      appendEntryTurn({
        userPrompt: trimmed,
        kind: "sources",
        assistantText: "Load one or more tables from this project to get started:",
      });
    },
    [appendEntryTurn],
  );

  const ask = async (
    question: string,
    options?: {
      parentId?: string | null;
      scope?: ExploreAskScope;
      confirmation?: { source_id: string; metric_column: string; confirmed: true };
    },
  ) => {
    const trimmed = question.trim();
    const requestedScope = options?.scope ?? effectiveScope;
    const targetScope = requestedScope === "auto" ? workspaceMode : requestedScope;
    const canRunScope = targetScope === "papers" ? readySelectedPaperCount > 0 : activeVersionIds.length > 0;
    if (!trimmed || !canAsk || !canRunScope || activeAskRef.current) return;

    clearCancelFallbackTimer();
    askRunSeqRef.current += 1;
    const runToken = askRunSeqRef.current;
    askAbortRef.current?.abort();
    const controller = new AbortController();
    askAbortRef.current = controller;
    cancelRequestedRef.current = false;

    const isCurrentRun = () => askRunSeqRef.current === runToken && !controller.signal.aborted;

    const parentId = options && "parentId" in options ? (options.parentId ?? null) : (followUpStep?.id ?? null);
    const requestId = generateAskRequestId();
    const startedAtMs = Date.now();
    const knownStepIds = new Set(sessionSteps.map((s) => s.id));
    const hadAnsweredStepsBefore = sessionSteps.some((s) => s.status === "ok");

    let sid = activeSessionId;
    let sessionBeforeAsk = currentSession;
    activeAskRef.current = { sessionId: sid, requestId, question: trimmed, parentId, streaming: false };
    setPending({
      parentId,
      question: trimmed,
      requestId,
      startedAtMs,
      stopping: false,
      scope: targetScope,
      ...(targetScope === "papers" && activePaperFileIds.length > 0
        ? { paperCount: new Set(activePaperFileIds).size }
        : {}),
      progress: [],
      streaming: false,
    });
    setStoppedTurn(null);
    setAskError(null);
    setAskFailure(null);
    setFollowHidden(true);
    setEntryTurns([]);

    try {
      if (!sid) {
        const createdSession = (
          await fetchExplore.createSession(projectId, {
            ...(activeVersionIds.length > 0 ? { dataset_version_ids: activeVersionIds } : {}),
            ...(Object.keys(activeDatasetResources).length > 0 ? { dataset_resources: activeDatasetResources } : {}),
            ...(activePaperFileIds.length > 0 ? { paper_file_ids: activePaperFileIds } : {}),
          })
        ).data;
        if (!isCurrentRun()) return;
        sid = createdSession.id;
        sessionBeforeAsk = createdSession;
        if (activeAskRef.current) {
          activeAskRef.current.sessionId = sid;
        }
        queryClient.setQueryData<ExploreSession[]>(exploreKeys.sessions(projectId), (prev) => [
          createdSession,
          ...(prev ?? []).filter((s) => s.id !== createdSession.id),
        ]);
        queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, createdSession.id), {
          session: createdSession,
          steps: [],
        });
        setCreatingNewSession(false);
        activateCreatedSession(sid);
        setDraftVersionIds([]);
        setDraftPaperFileIds([]);
      }

      const askPayload = {
        question: trimmed,
        parent_step_id: parentId,
        request_id: requestId,
        scope: targetScope,
        ...(targetScope === "data" && referenceDocumentIds.length > 0
          ? { reference_document_ids: referenceDocumentIds }
          : {}),
        ...(options?.confirmation ? { clarification_confirmation: options.confirmation } : {}),
      };
      let step: ExploreStep;
      let sawDraft = false;
      let sawCode = false;
      let sawExplanation = false;
      draftStreamRef.current?.reset();
      codeStreamRef.current?.reset();
      explanationStreamRef.current?.reset();
      if (askStreamAvailable) {
        let sawStreamEvent = false;
        if (activeAskRef.current) activeAskRef.current.streaming = true;
        try {
          const streamed = await askExploreStream(projectId, sid, askPayload, {
            signal: controller.signal,
            onStart: (startEvent) => {
              sawStreamEvent = true;
              if (!isCurrentRun()) return;
              if (activeAskRef.current) {
                activeAskRef.current.requestId = startEvent.request_id;
                activeAskRef.current.streaming = true;
              }
              setPending((current) =>
                current && current.startedAtMs === startedAtMs
                  ? { ...current, requestId: startEvent.request_id, streaming: true }
                  : current,
              );
            },
            onProgress: (item) => {
              sawStreamEvent = true;
              if (!isCurrentRun()) return;
              if (activeAskRef.current) {
                activeAskRef.current.streaming = true;
              }
              setPending((current) =>
                current && current.startedAtMs === startedAtMs
                  ? { ...current, streaming: true, progress: appendExploreProgress(current.progress, item) }
                  : current,
              );
            },
            onExplanation: (text) => {
              sawStreamEvent = true;
              if (!isCurrentRun()) return;
              if (text === null) {
                explanationStreamRef.current?.reset();
                return;
              }
              explanationStreamRef.current?.append(text);
              if (sawExplanation) return;
              sawExplanation = true;
              setPending((current) =>
                current && current.startedAtMs === startedAtMs ? { ...current, explaining: true } : current,
              );
            },
            onCode: (text) => {
              sawStreamEvent = true;
              if (!isCurrentRun()) return;
              if (text === null) {
                codeStreamRef.current?.reset();
                return;
              }
              codeStreamRef.current?.append(text);
              if (sawCode) return;
              sawCode = true;
              setPending((current) =>
                current && current.startedAtMs === startedAtMs
                  ? { ...current, streaming: true, coding: true }
                  : current,
              );
            },
            onDraft: (text) => {
              sawStreamEvent = true;
              if (!isCurrentRun()) return;
              draftStreamRef.current?.append(text);
              if (sawDraft) return;
              sawDraft = true;
              setPending((current) =>
                current && current.startedAtMs === startedAtMs
                  ? { ...current, streaming: true, drafting: true }
                  : current,
              );
            },
          });
          step = streamed.step;
        } catch (streamError) {
          if (!sawStreamEvent && isStreamEndpointUnavailableError(streamError) && isCurrentRun()) {
            setAskStreamAvailable(false);
            if (activeAskRef.current) activeAskRef.current.streaming = false;
            step = (await fetchExplore.ask(projectId, sid, askPayload, controller.signal)).data;
          } else {
            throw streamError;
          }
        }
      } else {
        step = (await fetchExplore.ask(projectId, sid, askPayload, controller.signal)).data;
      }
      if (!isCurrentRun()) return;

      // An answer already written out live is not typed out again.
      setRevealStepId(sawDraft ? null : step.id);
      queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, sid), (prev) =>
        upsertExploreStepInDetail(prev, step),
      );
      await invalidateExploreCaches(sid);

      if (step.status === "ok") {
        const latestDetail = queryClient.getQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, sid));
        const latestSession = latestDetail?.session ?? sessionBeforeAsk;
        if (shouldStartInitialAutoTitlePoll(latestSession, hadAnsweredStepsBefore)) {
          startTitlePoll(sid, "initial", latestSession?.title ?? "");
        }
      }

      // Keep the panel closed by default so the answer sits in the centred column; if the panel
      // is already open on Result, update it to the freshly answered step.
      if (canFollowUpStep(step)) {
        setPanel((current) => (current.open && current.tab === "result" ? openResultPanel(current, step.id) : current));
      }
    } catch (error) {
      if (askRunSeqRef.current !== runToken) return;

      if (
        error instanceof ApiError &&
        (error.code === "SOURCE_CHANGED" ||
          (options?.confirmation && ["CONFIRMATION_REQUIRED", "INVALID_CONFIRMATION"].includes(error.code)))
      ) {
        if (parentId) setStaleClarificationIds((previous) => new Set([...previous, parentId]));
        setFollowUpStepId(null);
        toast.error(error.message || "The source or confirmation is no longer valid. Start a new analysis.");
        if (sid) void invalidateExploreCaches(sid);
        return;
      }

      if (isAskCancelledError(error) || (controller.signal.aborted && cancelRequestedRef.current)) {
        setStoppedTurn({ question: trimmed, parentId });
        if (sid) {
          void invalidateExploreCaches(sid);
        }
        return;
      }

      if (controller.signal.aborted) return;

      // On timeout / proxy / network drop, refetch the session first: the backend often completes
      // slow model-gateway asks cleanly even after a proxy drop.
      if (sid && isRecoverableAskDrop(error)) {
        const targetSessionId = sid;
        const recovered = await recoverAskAfterDrop({
          fetchSession: async (signal) => (await fetchExplore.getSession(projectId, targetSessionId, signal)).data,
          knownStepIds,
          question: trimmed,
          parentStepId: parentId,
          signal: controller.signal,
        });
        if (askRunSeqRef.current !== runToken) return;
        if (controller.signal.aborted) {
          if (cancelRequestedRef.current) {
            setStoppedTurn({ question: trimmed, parentId });
          }
          return;
        }
        if (recovered) {
          queryClient.setQueryData<ExploreSessionDetail>(
            exploreKeys.session(projectId, targetSessionId),
            recovered.detail,
          );
          await invalidateExploreCaches(targetSessionId);
          if (
            recovered.step.status === "ok" &&
            shouldStartInitialAutoTitlePoll(recovered.detail.session, hadAnsweredStepsBefore)
          ) {
            startTitlePoll(targetSessionId, "initial", recovered.detail.session.title);
          }
          if (canFollowUpStep(recovered.step)) {
            setPanel((current) =>
              current.open && current.tab === "result" ? openResultPanel(current, recovered.step.id) : current,
            );
          }
          return;
        }
      }

      if (
        error instanceof ApiError &&
        (error.code === "PAPER_NOT_SEARCHABLE" ||
          error.code === "PAPER_INDEX_CHANGED" ||
          error.code === "PAPER_SOURCE_CHANGED")
      ) {
        void queryClient.invalidateQueries({ queryKey: paperKeys.all(projectId) });
      }

      setAskFailure({
        question: trimmed,
        parentId,
        mode: "answer",
        error: describeExploreAskError(error, {
          phase: "ask",
          projectId,
          datasetId: errorDatasetId,
        }),
      });
    } finally {
      if (askRunSeqRef.current === runToken) {
        clearCancelFallbackTimer();
        activeAskRef.current = null;
        setPending(null);
      }
    }
  };

  const runReport = async (
    question: string,
    options?: {
      parentId?: string | null;
      confirmation?: { source_id: string; metric_column: string; confirmed: true };
      requestId?: string;
    },
  ) => {
    const trimmed = question.trim();
    if (!trimmed || !canAsk || activeVersionIds.length === 0 || !reportAvailable || activeAskRef.current) return;

    clearCancelFallbackTimer();
    askRunSeqRef.current += 1;
    const runToken = askRunSeqRef.current;
    askAbortRef.current?.abort();
    const controller = new AbortController();
    askAbortRef.current = controller;
    cancelRequestedRef.current = false;

    const parentId = options && "parentId" in options ? (options.parentId ?? null) : (followUpStep?.id ?? null);
    const requestId = options?.requestId ?? generateAskRequestId();
    const startedAtMs = Date.now();

    let sid = activeSessionId;
    activeAskRef.current = { sessionId: sid, requestId, question: trimmed, parentId };
    setPending({ parentId, question: trimmed, requestId, startedAtMs, stopping: false, mode: "report" });
    setStoppedTurn(null);
    setAskError(null);
    setAskFailure(null);
    setFollowHidden(true);
    setEntryTurns([]);

    try {
      if (!sid) {
        const createdSession = (
          await fetchExplore.createSession(projectId, {
            dataset_version_ids: activeVersionIds,
            ...(Object.keys(activeDatasetResources).length > 0 ? { dataset_resources: activeDatasetResources } : {}),
          })
        ).data;
        if (controller.signal.aborted) return;
        sid = createdSession.id;
        if (activeAskRef.current) {
          activeAskRef.current.sessionId = sid;
        }
        queryClient.setQueryData<ExploreSession[]>(exploreKeys.sessions(projectId), (prev) => [
          createdSession,
          ...(prev ?? []).filter((s) => s.id !== createdSession.id),
        ]);
        queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, createdSession.id), {
          session: createdSession,
          steps: [],
        });
        setCreatingNewSession(false);
        activateCreatedSession(sid);
        setDraftVersionIds([]);
      }

      const payload = {
        question: trimmed,
        parent_step_id: parentId,
        request_id: requestId,
        ...(referenceDocumentIds.length > 0 ? { reference_document_ids: referenceDocumentIds } : {}),
        ...(options?.confirmation ? { clarification_confirmation: options.confirmation } : {}),
      };
      const targetSessionId = sid;
      const response = await retryReportSubmission(
        () => fetchExplore.analyze(projectId, targetSessionId, payload, controller.signal),
        controller.signal,
      );
      const step = response.data;
      if (controller.signal.aborted) return;

      const normalizedStep: ExploreStep = { ...step, kind: step.kind ?? "report" };
      setReportStartMsById((prev) => ({
        ...prev,
        [normalizedStep.id]: resolveStepStartedAtMs(normalizedStep, startedAtMs),
      }));
      queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, sid), (prev) =>
        upsertExploreStepInDetail(prev, normalizedStep),
      );
      void queryClient.invalidateQueries({ queryKey: exploreKeys.sessions(projectId) });
    } catch (error) {
      if (controller.signal.aborted) return;

      if (error instanceof ApiError && error.code === "REPORT_REQUEST_CONFLICT") {
        toast.error(error.message || "The report request no longer matches. Start a new analysis.");
        if (sid) void invalidateExploreCaches(sid);
        return;
      }

      if (
        error instanceof ApiError &&
        (error.code === "SOURCE_CHANGED" ||
          (options?.confirmation && ["CONFIRMATION_REQUIRED", "INVALID_CONFIRMATION"].includes(error.code)))
      ) {
        if (parentId) setStaleClarificationIds((previous) => new Set([...previous, parentId]));
        setFollowUpStepId(null);
        toast.error(error.message || "The source or confirmation is no longer valid. Start a new analysis.");
        if (sid) void invalidateExploreCaches(sid);
        return;
      }

      if (isRouteUnavailableError(error)) {
        setReportAvailable(false);
        toast.info("Reports are not available on this server yet.");
        return;
      }

      if (sid && error instanceof ApiError && error.code === "REPORT_RUNNING") {
        void queryClient.invalidateQueries({ queryKey: exploreKeys.session(projectId, sid) });
      }

      if (
        error instanceof ApiError &&
        (error.code === "PAPER_NOT_SEARCHABLE" ||
          error.code === "PAPER_INDEX_CHANGED" ||
          error.code === "PAPER_SOURCE_CHANGED")
      ) {
        void queryClient.invalidateQueries({ queryKey: paperKeys.all(projectId) });
      }

      setAskFailure({
        question: trimmed,
        parentId,
        mode: "report",
        ...(isRecoverableAskDrop(error) ? { reportRequestId: requestId, confirmation: options?.confirmation } : {}),
        error: describeExploreAskError(error, {
          phase: "ask",
          projectId,
          datasetId: errorDatasetId,
        }),
      });
    } finally {
      if (askRunSeqRef.current === runToken) {
        clearCancelFallbackTimer();
        activeAskRef.current = null;
        setPending(null);
      }
    }
  };

  const submitPrompt = (
    question: string,
    options?: { mode?: ExploreComposerMode; parentId?: string | null; scope?: ExploreAskScope },
  ) => {
    const targetScope = options?.scope ?? effectiveScope;
    if (options?.mode === "report") {
      void runReport(question, { parentId: options?.parentId });
      return;
    }
    if (options?.mode === "answer") {
      void ask(question, { parentId: options?.parentId, scope: targetScope });
      return;
    }
    const scope = targetScope === "auto" ? workspaceMode : targetScope;
    const prompt = {
      question,
      parentId: options && "parentId" in options ? (options.parentId ?? null) : (followUpStep?.id ?? null),
      scope,
      sessionId: activeSessionId,
      dataIds: [...activeVersionIds],
      paperIds: [...activePaperFileIds],
      resources: JSON.stringify(activeDatasetResources),
      state: "checking" as const,
    };
    const sequence = ++intentSequenceRef.current;
    setIntentPrompt(prompt);
    void fetchExplore
      .classifyIntent(projectId, question, scope)
      .then((result) => {
        if (sequence !== intentSequenceRef.current) return;
        const sameIds = (a: readonly string[], b: readonly string[]) =>
          a.length === b.length && a.every((id) => b.includes(id));
        if (
          prompt.sessionId !== activeSessionIdRef.current ||
          !sameIds(prompt.dataIds, activeVersionIdsRef.current) ||
          !sameIds(prompt.paperIds, activePaperIdsRef.current) ||
          prompt.resources !== JSON.stringify(activeDatasetResourcesRef.current)
        ) {
          setIntentPrompt(null);
          setEditRequest((current) => ({ id: (current?.id ?? 0) + 1, text: question }));
          toast.warning("Sources changed. Review the question before submitting again.");
          return;
        }
        if (result.intent === "answer" || (result.intent === "report" && scope === "data" && reportAvailable)) {
          setIntentPrompt(null);
          if (result.intent === "report") void runReport(question, { parentId: prompt.parentId });
          else void ask(question, { parentId: prompt.parentId, scope });
        } else {
          setIntentPrompt({ ...prompt, state: result.intent === "report_unavailable" ? "paper-report" : "clarify" });
        }
      })
      .catch(() => {
        if (sequence === intentSequenceRef.current) setIntentPrompt({ ...prompt, state: "unavailable" });
      });
  };

  const resolveIntentPrompt = (mode: ExploreComposerMode | null) => {
    const prompt = intentPrompt;
    if (!prompt) return;
    intentSequenceRef.current += 1;
    setIntentPrompt(null);
    const sameIds = (a: readonly string[], b: readonly string[]) =>
      a.length === b.length && a.every((id) => b.includes(id));
    if (
      !mode ||
      prompt.sessionId !== activeSessionIdRef.current ||
      !sameIds(prompt.dataIds, activeVersionIdsRef.current) ||
      !sameIds(prompt.paperIds, activePaperIdsRef.current) ||
      prompt.resources !== JSON.stringify(activeDatasetResourcesRef.current)
    ) {
      setEditRequest((current) => ({ id: (current?.id ?? 0) + 1, text: prompt.question }));
      if (mode) toast.warning("Sources changed. Review the question before submitting again.");
      return;
    }
    if (mode === "report") void runReport(prompt.question, { parentId: prompt.parentId });
    else void ask(prompt.question, { parentId: prompt.parentId, scope: prompt.scope });
  };

  const handleReaskWithScope = (step: ExploreStep, scope: "data" | "papers") => {
    submitPrompt(step.question, { parentId: step.parent_step_id, scope, mode: "answer" });
  };

  const stopReport = (step: ExploreStep) => {
    if (!activeSessionId || reportStoppingId === step.id) return;
    const targetSessionId = activeSessionId;
    setReportStoppingId(step.id);

    void fetchExplore
      .cancelStep(projectId, targetSessionId, step.id)
      .then(() => {
        reportPoller.pollNow();
      })
      .catch(async (error: unknown) => {
        if (isStepNotRunningError(error)) {
          try {
            const latest = (await fetchExplore.getStep(projectId, targetSessionId, step.id)).data;
            queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, targetSessionId), (prev) =>
              upsertExploreStepInDetail(prev, latest),
            );
          } catch {
            void invalidateExploreCaches(targetSessionId);
          }
          setReportStoppingId((current) => (current === step.id ? null : current));
          return;
        }
        setReportStoppingId((current) => (current === step.id ? null : current));
        toast.error(error instanceof Error && error.message ? error.message : "Could not stop the running report.");
      });
  };

  const handleExplainChart = useCallback(
    (stepId: string, chartId?: string | null) => {
      if (!activeSessionId || !insightAvailable) return;
      const key = insightTargetKey(stepId, chartId);
      if (loadingInsightKeys.has(key)) return;

      const targetSessionId = activeSessionId;
      setLoadingInsightKeys((prev) => {
        const next = new Set(prev);
        next.add(key);
        return next;
      });

      void fetchExplore
        .generateInsight(projectId, targetSessionId, stepId, chartId ? { chart_id: chartId } : {})
        .then(({ data: insight }) => {
          queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, targetSessionId), (prev) =>
            patchExploreStepInsightInDetail(prev, stepId, insight, chartId),
          );
          setUnavailableInsightKeys((prev) => {
            if (!prev.has(key)) return prev;
            const next = new Set(prev);
            next.delete(key);
            return next;
          });
        })
        .catch((error: unknown) => {
          if (isInsightUnavailableError(error)) {
            setUnavailableInsightKeys((prev) => {
              const next = new Set(prev);
              next.add(key);
              return next;
            });
            return;
          }
          if (isRouteUnavailableError(error)) {
            setInsightAvailable(false);
            return;
          }
          toast.error(error instanceof Error && error.message ? error.message : "Could not explain this chart.");
        })
        .finally(() => {
          setLoadingInsightKeys((prev) => {
            if (!prev.has(key)) return prev;
            const next = new Set(prev);
            next.delete(key);
            return next;
          });
        });
    },
    [activeSessionId, insightAvailable, loadingInsightKeys, projectId, queryClient],
  );

  const handleExplainStep = useCallback(
    (stepId: string, chartId?: string | null) => {
      if (!activeSessionId || !explainAvailable || !canAsk) return;
      if (requestingExplainStepIds.has(stepId)) return;

      const targetSessionId = activeSessionId;
      setRequestingExplainStepIds((prev) => {
        const next = new Set(prev);
        next.add(stepId);
        return next;
      });
      setPendingExplainStepIds((prev) => {
        const next = new Set(prev);
        next.add(stepId);
        return next;
      });
      setStoppedExplainPollIds((prev) => {
        if (!prev.has(stepId)) return prev;
        const next = new Set(prev);
        next.delete(stepId);
        return next;
      });

      void fetchExplore
        .explainStep(projectId, targetSessionId, stepId, chartId ? { chart_id: chartId } : {})
        .then(({ data: returnedStep }) => {
          const normalizedStep: ExploreStep = {
            ...returnedStep,
            explanation_status: returnedStep.explanation_status ?? "pending",
          };
          queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, targetSessionId), (prev) =>
            upsertExploreStepInDetail(prev, normalizedStep),
          );
          if (!isStepExplanationPending(normalizedStep)) {
            setPendingExplainStepIds((prev) => {
              if (!prev.has(stepId)) return prev;
              const next = new Set(prev);
              next.delete(stepId);
              return next;
            });
          }
        })
        .catch((error: unknown) => {
          const classified = classifyExplainTriggerError(error);
          if (classified.outcome === "pending") {
            queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, targetSessionId), (prev) =>
              patchExploreStepExplanationStatusInDetail(prev, stepId, "pending"),
            );
            return;
          }
          setPendingExplainStepIds((prev) => {
            if (!prev.has(stepId)) return prev;
            const next = new Set(prev);
            next.delete(stepId);
            return next;
          });
          if (classified.outcome === "route_unavailable") {
            setExplainAvailable(false);
            return;
          }
          toast.error(classified.message);
        })
        .finally(() => {
          setRequestingExplainStepIds((prev) => {
            if (!prev.has(stepId)) return prev;
            const next = new Set(prev);
            next.delete(stepId);
            return next;
          });
        });
    },
    [activeSessionId, canAsk, explainAvailable, projectId, queryClient, requestingExplainStepIds],
  );

  const stopAsk = () => {
    if (runningReportStep) {
      stopReport(runningReportStep);
      return;
    }

    const active = activeAskRef.current;
    if (!active || !pending) return;

    cancelRequestedRef.current = true;
    setPending((current) => (current ? { ...current, stopping: true } : current));

    if (!active.sessionId) {
      askAbortRef.current?.abort();
      setStoppedTurn({ question: active.question, parentId: active.parentId });
      setPending(null);
      return;
    }

    const targetSessionId = active.sessionId;
    const targetRequestId = active.requestId;

    if (active.streaming) {
      // Disconnect and request cancellation; persistence may already have started.
      void fetchExplore.cancelAsk(projectId, targetSessionId, targetRequestId).catch(() => undefined);
      askAbortRef.current?.abort();
      return;
    }

    void cancelAskWithFallback({
      cancelRequest: async () => (await fetchExplore.cancelAsk(projectId, targetSessionId, targetRequestId)).data,
      abortClient: () => {
        askAbortRef.current?.abort();
      },
    }).then((outcome) => {
      if (outcome === "server_cancelled") {
        // Safety net: if the backend accepted cancel but the in-flight /ask socket lingers, abort client-side.
        clearCancelFallbackTimer();
        cancelFallbackTimerRef.current = window.setTimeout(() => {
          if (activeAskRef.current?.requestId === targetRequestId) {
            askAbortRef.current?.abort();
          }
        }, 2500);
      }
    });
  };

  const stopAskRef = useRef(stopAsk);
  stopAskRef.current = stopAsk;

  useEffect(() => {
    const runningNow = pending !== null || runningReportStep !== null;
    if (!runningNow || typeof window === "undefined") return;
    const onWindowKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (
        target?.closest(
          '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-slot="popover-content"], [data-sources-overlay]',
        )
      ) {
        return;
      }
      if (
        document.querySelector(
          '[data-slot="popover-content"][data-state="open"], [data-sources-overlay], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
        )
      ) {
        return;
      }
      if (target?.tagName === "INPUT") return;
      if (panel.open && panel.tab === "history") return;
      event.preventDefault();
      stopAskRef.current();
    };
    window.addEventListener("keydown", onWindowKeyDown);
    return () => window.removeEventListener("keydown", onWindowKeyDown);
  }, [panel.open, panel.tab, pending, runningReportStep]);

  const handleErrorAction = (action: StudioErrorAction) => {
    const failedAsk = askFailure;
    setAskError(null);
    setAskFailure(null);
    if (action.kind === "choose_data") {
      handleOpenSourcesTab();
    } else if (action.kind === "clear_parent") {
      setFollowUpStepId(null);
    } else if (action.kind === "retry") {
      if (action.label === "Try again" && failedAsk?.question) {
        if (failedAsk.mode === "report" && failedAsk.reportRequestId) {
          void runReport(failedAsk.question, {
            parentId: failedAsk.parentId,
            requestId: failedAsk.reportRequestId,
            confirmation: failedAsk.confirmation,
          });
          return;
        }
        submitPrompt(failedAsk.question, { mode: failedAsk.mode ?? "answer", parentId: failedAsk.parentId });
        return;
      }
      void queryClient.invalidateQueries({ queryKey: exploreKeys.sources(projectId) });
      void queryClient.invalidateQueries({ queryKey: exploreKeys.sessions(projectId) });
      if (activeSessionId) {
        void queryClient.invalidateQueries({ queryKey: exploreKeys.session(projectId, activeSessionId) });
        void queryClient.invalidateQueries({ queryKey: exploreKeys.sessionData(projectId, activeSessionId) });
      }
    }
  };

  const handleRenameSession = async (id: string, nextTitle: string) => {
    setBusy(true);
    try {
      const updated = (await fetchExplore.updateSession(projectId, id, { title: nextTitle })).data;
      queryClient.setQueryData<ExploreSession[]>(exploreKeys.sessions(projectId), (prev) =>
        upsertExploreSessionInList(prev, updated),
      );
      queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, id), (prev) =>
        prev ? { ...prev, session: updated } : prev,
      );
      if (nextTitle.trim().length === 0 && updated.step_count > 0 && isPendingAutoTitleSource(updated.title_source)) {
        startTitlePoll(id, "initial", updated.title);
      } else {
        setTitlePoll((current) => (current?.sessionId === id ? null : current));
      }
      await invalidateExploreCaches(id);
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerateTitle = useCallback(
    async (targetSession: ExploreSession) => {
      if (!canAsk || !regenerateTitleAvailable) return;
      const baselineTitle = targetSession.title;
      startTitlePoll(targetSession.id, "regenerate", baselineTitle);
      try {
        const res = await fetchExplore.regenerateSessionTitle(projectId, targetSession.id);
        const updated = res.data;
        if (updated) {
          queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, targetSession.id), (prev) =>
            prev ? { ...prev, session: updated } : prev,
          );
          queryClient.setQueryData<ExploreSession[]>(exploreKeys.sessions(projectId), (prev) =>
            upsertExploreSessionInList(prev, updated),
          );
          if (updated.title.trim() !== baselineTitle.trim() && updated.title.trim().length > 0) {
            setTitlePoll((current) => (current?.sessionId === targetSession.id ? null : current));
          }
        }
      } catch (error) {
        setTitlePoll((current) => (current?.sessionId === targetSession.id ? null : current));
        const classified = classifyRegenerateTitleError(error);
        if (classified.outcome === "route_unavailable") {
          setRegenerateTitleAvailable(false);
          toast.info(classified.message);
          return;
        }
        if (classified.outcome === "title_is_user") {
          void invalidateExploreCaches(targetSession.id);
          toast.error(classified.message);
          return;
        }
        toast.error(classified.message);
      }
    },
    [canAsk, invalidateExploreCaches, projectId, queryClient, regenerateTitleAvailable, startTitlePoll],
  );

  const handleDeleteSession = async (id: string) => {
    setBusy(true);
    setAskError(null);
    try {
      await fetchExplore.deleteSession(projectId, id);
      setTitlePoll((current) => (current?.sessionId === id ? null : current));
      await queryClient.invalidateQueries({ queryKey: exploreKeys.sessions(projectId) });
      if (id === activeSessionId) {
        resetSessionView(null, false, { keepHistoryOpen: !isBelowMd });
      }
    } catch (error) {
      setAskError(describeStudioError(error, { phase: "ask", projectId, datasetId: errorDatasetId }));
    } finally {
      setBusy(false);
    }
  };

  const hasUnreadableSelected = resolvedSources.some(
    (entry) => entry.source !== null && isSourceUnreadable(entry.source),
  );
  const hasMultiSealedSelected = resolvedSources.some(
    (entry) => entry.source !== null && entry.source.sealed_in.length > 1,
  );
  const hasBrokenSource = hasUnreadableSelected || hasMultiSealedSelected;
  const loadedTableCount = useMemo(
    () => countLoadedTables(activeVersionIds, sourcesByVersion, activeDatasetResources),
    [activeDatasetResources, activeVersionIds, sourcesByVersion],
  );

  const sourcesError = useMemo(
    () => (sourcesQuery.error ? describeStudioError(sourcesQuery.error, { phase: "ask", projectId }) : null),
    [projectId, sourcesQuery.error],
  );

  const sessionDataError = useMemo(
    () => (sessionDataQuery.error ? describeStudioError(sessionDataQuery.error, { phase: "ask", projectId }) : null),
    [projectId, sessionDataQuery.error],
  );

  const loadedAskFailure: ExploreAskFailure | null =
    askFailure ?? (askError ? { question: null, parentId: null, error: askError } : null);

  // what went wrong is said once, in a toast; a spent token budget opens its own dialog
  const failure = loadedAskFailure?.error ?? null;
  useEffect(() => {
    if (!failure) return;
    if (failure.code === "PROJECT_BUDGET_EXCEEDED") window.dispatchEvent(new Event(TOKEN_LIMIT_EVENT));
    else toast.error(failure.title, { description: failure.message });
  }, [failure]);

  const formulatorUnavailable = askError?.code === "FORMULATOR_OFF" || askFailure?.error.code === "FORMULATOR_OFF";
  const papersUnavailable =
    !papersEnabled || askError?.code === "PAPERS_OFF" || askFailure?.error.code === "PAPERS_OFF";

  const entryComposerReason = deriveExploreComposerReason({
    canAsk,
    selectedCount: activeVersionIds.length,
    hasUnreadableSelected: hasLoadedData ? hasUnreadableSelected : false,
    hasMultiSealedSelected: hasLoadedData ? hasMultiSealedSelected : false,
    formulatorUnavailable,
    scope: hasLoadedSources ? effectiveScope : "auto",
    selectedPaperCount: activePaperFileIds.length,
    readyPaperCount: readySelectedPaperCount,
    papersUnavailable,
  });

  const loadedComposerReason = deriveExploreComposerReason({
    canAsk,
    selectedCount: activeVersionIds.length,
    hasUnreadableSelected,
    hasMultiSealedSelected,
    formulatorUnavailable,
    scope: effectiveScope,
    selectedPaperCount: activePaperFileIds.length,
    readyPaperCount: readySelectedPaperCount,
    papersUnavailable,
  });

  const paperContextLabel = useMemo(() => {
    if (loadedPapers.length === 0) return "No documents selected";
    if (loadedPapers.length === 1) {
      return `${getPaperDisplayTitle(loadedPapers[0])} · document`;
    }
    return `${loadedPapers.length} documents`;
  }, [loadedPapers]);

  const contextLabel =
    effectiveScope === "papers" && !followUpStep
      ? paperContextLabel
      : formatExploreContextLabel(activeSources, followUpStep ? stepTitle(followUpStep) : null);

  const paperStarterQuestions = useMemo(() => {
    if (loadedPapers.some((item) => item.document_type === "document")) {
      return [
        "Summarize the selected documents with citations",
        "Which terms and variables are defined in these documents?",
        "What examples or exceptions do the documents give?",
      ];
    }
    if (loadedPapers.length === 1) {
      const title = getPaperDisplayTitle(loadedPapers[0]);
      return [
        `Summarize the main findings of ${title}`,
        `What methodology and datasets are described in ${title}?`,
        `What limitations or open questions does ${title} report?`,
      ];
    }
    return [
      "Compare the main methods across the selected papers",
      "Summarize the key empirical results and metrics",
      "What limitations do the selected papers highlight?",
    ];
  }, [loadedPapers]);

  const starterQuestions = useMemo(
    () => (effectiveScope === "papers" ? paperStarterQuestions : buildExploreStarterQuestions(starterInputs)),
    [effectiveScope, paperStarterQuestions, starterInputs],
  );
  const starterPrompts = useMemo(
    () =>
      effectiveScope === "papers"
        ? paperStarterQuestions.map((text) => ({ text, mode: "answer" as const }))
        : buildExploreStarterPrompts(starterInputs, { includeReports: reportAvailable }),
    [effectiveScope, paperStarterQuestions, reportAvailable, starterInputs],
  );
  const followUpSuggestions = useMemo(() => {
    if (!followUpStep) return starterQuestions;
    if (isPaperAnswerStep(followUpStep)) {
      return [
        "Give more detail on the methodology",
        "What exact numbers or metrics support this?",
        "Are there any limitations or caveats mentioned?",
      ];
    }
    return buildFollowUpSuggestions(followUpStep, schemaColumns);
  }, [followUpStep, schemaColumns, starterQuestions]);
  const isRunning = pending !== null || runningReportStep !== null;
  const activeRunningStartedAtMs =
    pending?.startedAtMs ??
    (runningReportStep ? (reportStartMsById[runningReportStep.id] ?? resolveStepStartedAtMs(runningReportStep)) : null);
  const activeStopping = pending?.stopping ?? (runningReportStep !== null && reportStoppingId === runningReportStep.id);

  const showFollowUps =
    !isRunning &&
    canAsk &&
    !loadedComposerReason &&
    ((Boolean(followUpStep) && !followHidden) || (ideasOpen && sessionSuggestions.length === 0));

  const showConversation =
    sessionSteps.length > 0 ||
    pending !== null ||
    stoppedTurn !== null ||
    loadedAskFailure !== null ||
    stepsLoading ||
    stepsFailed;

  const currentDatasetNames = useMemo(
    () =>
      currentSession
        ? resolveSessionDatasetNames(currentSession, sourcesByVersion)
        : activeSources.map((src) => src.dataset_name),
    [activeSources, currentSession, sourcesByVersion],
  );
  const headerTitle = sessionLabel(currentSession, sessionSteps[0]?.question ?? null, currentDatasetNames);
  const headerTooltip = formatSessionHeaderLabel(
    currentSession,
    draftCreatedAt,
    undefined,
    sessionSteps[0]?.question ?? null,
    currentDatasetNames,
  );
  const headerTitleIsAuto = isAutoGeneratedTitle(currentSession);
  const canRegenerateHeaderTitle = canRegenerateSessionTitle(currentSession, {
    canAsk,
    routeAvailable: regenerateTitleAvailable,
  });

  if (datasetAccessDenied) {
    return <ExploreAccessDenied />;
  }

  if (sourcesQuery.isPending && sessionsQuery.isPending) {
    return <ExploreStudioSkeleton />;
  }

  const detailPanel = (
    <ExploreDetailPanel
      projectId={projectId}
      workspaceMode={workspaceMode}
      activeTab={panel.tab}
      onTabChange={handlePanelTabChange}
      onClose={handleClosePanel}
      expanded={panelExpanded}
      onToggleExpanded={() => setPanelExpanded((current) => !current)}
      step={panelStep}
      chainItem={panelChainItem}
      reportStep={panelReportStep}
      reportChainItem={panelReportChainItem}
      reportAvailable={reportAvailable}
      paperTarget={resolvedPaperTarget}
      onSelectPaper={handleSelectPanelPaper}
      paperProfileRecord={paperProfileQuery.data ?? null}
      paperProfileLoading={paperProfileQuery.isPending}
      paperProfileSaving={savingPaperProfile}
      confirmingPaperTarget={confirmingPaperTarget}
      onConfirmPaperTarget={handleConfirmPaperTarget}
      onSavePaperProfile={handleSavePaperProfile}
      onJumpToPaperPage={handleJumpToPaperPage}
      inspectingReportChartId={inspectingReportChartId}
      resultSourceStepId={panelResultSourceStepId}
      loadingInsightKeys={loadingInsightKeys}
      unavailableInsightKeys={unavailableInsightKeys}
      insightAvailable={insightAvailable}
      highlightedCodeLines={panelHighlightedCodeLines}
      codeHighlightToken={panelCodeHighlightToken}
      explainAvailable={explainAvailable}
      explainPending={Boolean(panelResultSourceStepId && pendingExplainStepIds.has(panelResultSourceStepId))}
      explainRequesting={Boolean(panelResultSourceStepId && requestingExplainStepIds.has(panelResultSourceStepId))}
      schemaColumns={schemaColumns}
      sessionData={sessionDataQuery.data}
      sessionDataLoading={sessionDataQuery.isPending}
      sessionDataError={sessionDataError}
      selectedDataVersionId={panel.dataVersionId}
      onSelectDataVersionId={(versionId) => setPanel((current) => ({ ...current, dataVersionId: versionId }))}
      sources={sources}
      sourcesByVersion={sourcesByVersion}
      sourcesLoading={sourcesQuery.isPending}
      sourcesError={sourcesError}
      loadedVersionIds={activeVersionIds}
      datasetResources={activeDatasetResources}
      columnsByVersion={columnsByVersion}
      papersEnabled={papersEnabled}
      papers={papers}
      papersLoading={papersQuery.isPending}
      loadedPaperFileIds={activePaperFileIds}
      showSourcesTab={false}
      busyPaperId={busyPaperId}
      uploadingPaper={uploadingPaper}
      ingestJobs={ingestJobs}
      canAsk={canAsk}
      canUploadFiles={canUploadFiles}
      acceptedTypesLabel={acceptedTypesLabel}
      busyVersionId={busyVersionId}
      busy={busy}
      askDisabled={isRunning || Boolean(loadedComposerReason)}
      onErrorAction={handleErrorAction}
      onAskQuestion={(question, parentStepId) => {
        if (isBelowMd) handleClosePanel();
        void ask(question, { parentId: parentStepId });
      }}
      onInspectReportChart={handleInspectReportChart}
      onExplainChart={handleExplainChart}
      onExplainStep={handleExplainStep}
      onSelectCodeLines={handleSelectPanelCodeLines}
      onLoadVersion={(source) => {
        void handleLoadVersion(source);
      }}
      onRemoveVersion={handleRemoveVersion}
      onSelectDatasetResource={handleSelectDatasetResource}
      onLoadPaper={(paper) => {
        void handleLoadPaper(paper);
      }}
      onRemovePaper={handleRemovePaper}
      onSelectAllPapers={handleSelectAllPapers}
      onUploadPaper={canAsk && papersEnabled ? openPaperFilePicker : undefined}
      onReindexPaper={handleReindexPaper}
      onRemovePaperFromIndex={handleRemovePaperFromIndex}
      onOpenPaper={handleOpenPaperDocument}
      onOpenSources={handleOpenSourcesTab}
      onUploadFile={canUploadFiles ? openFilePicker : undefined}
      onImportFromConnection={canAsk ? openConnectionImport : undefined}
      onRetryIngest={handleRetryIngest}
      onDismissIngest={handleDismissIngest}
      sessions={historySessions}
      currentSessionId={activeSessionId}
      currentFirstQuestion={sessionSteps[0]?.question ?? null}
      generatingTitleSessionIds={generatingTitleSessionIds}
      regenerateTitleAvailable={regenerateTitleAvailable}
      onSelectSession={handleSelectSession}
      onNewSession={() => void handleCreateNewSession()}
      onRenameSession={handleRenameSession}
      onRegenerateTitle={handleRegenerateTitle}
      onDeleteSession={handleDeleteSession}
    />
  );

  const sharedSourcesPickerProps = {
    projectId,
    papersEnabled,
    loadedTableCount,
    loadedPaperCount: activePaperFileIds.length,
    sources,
    sourcesLoading: sourcesQuery.isPending,
    loadedVersionIds: activeVersionIds,
    datasetResources: activeDatasetResources,
    defaultTab: (workspaceMode === "papers" ? "documents" : "datasets") as "datasets" | "documents",
    papers,
    papersLoading: papersQuery.isPending,
    loadedPaperFileIds: activePaperFileIds,
    projectDocuments,
    sourcesError,
    ingestJobs,
    canAsk,
    busyVersionId,
    busyPaperId,
    uploadingPaper,
    busy,
    onErrorAction: handleErrorAction,
    onRetryIngest: handleRetryIngest,
    onDismissIngest: handleDismissIngest,
    onLoadVersion: (source: ExploreSource) => {
      void handleLoadVersion(source);
    },
    onRemoveVersion: handleRemoveVersion,
    onSelectDatasetResource: handleSelectDatasetResource,
    onUploadFile: canUploadFiles ? openFilePicker : undefined,
    onImportFromConnection: canAsk ? openConnectionImport : undefined,
    onLoadPaper: (paper: PaperIndexItem) => {
      void handleLoadPaper(paper);
    },
    onRemovePaper: handleRemovePaper,
    onSelectAllPapers: handleSelectAllPapers,
    onUploadPaper: canAsk && papersEnabled ? openPaperFilePicker : undefined,
    onIndexDocument: handleIndexDocument,
    onReindexPaper: handleReindexPaper,
    onRemovePaperFromIndex: handleRemovePaperFromIndex,
    onOpenPaper: handleOpenPaperDocument,
    onConfirmDocumentClassification: canAsk ? handleConfirmDocumentClassification : undefined,
    onRequestDocumentClassification: canAsk ? handleRequestDocumentClassification : undefined,
  };

  const workspaceModeSelector = papersEnabled ? (
    <>
      <ToggleGroup
        type="single"
        value={workspaceMode}
        onValueChange={(value) => {
          if (value === "data" || value === "papers") handleWorkspaceModeChange(value);
        }}
        spacing={0}
        aria-label="Explore mode"
        className="h-7 rounded-full bg-muted p-0.5"
      >
        {EXPLORE_MODES.map((mode) => (
          <ToggleGroupItem
            key={mode.value}
            value={mode.value}
            title={mode.title}
            className="h-6 min-w-0 rounded-full! px-2.5! text-muted-foreground text-xs hover:bg-transparent data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-sm dark:data-[state=on]:bg-input"
          >
            {mode.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {workspaceMode === "data" && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" size="xs">
              <BookOpen data-icon="inline-start" className="sm:hidden" aria-hidden />
              <span className="max-sm:sr-only">References</span> ({referenceDocumentIds.length})
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="top" className="w-72 max-w-[calc(100vw-2rem)]">
            {referenceDocuments.length !== referenceDocumentIds.length && (
              <DropdownMenuItem
                onSelect={() =>
                  setReferenceSelection({
                    sessionId: activeSessionId,
                    ids: referenceDocuments.map((item) => item.project_file_id),
                  })
                }
              >
                Remove unavailable references
              </DropdownMenuItem>
            )}
            {referenceDocumentIds.length >= 24 && (
              <p className="p-2 text-xs text-muted-foreground">Up to 24 references</p>
            )}
            {papers.filter(isReferenceSelectable).length === 0 && (
              <span className="block p-2 text-xs text-muted-foreground">
                No documents to consult yet. Upload a data dictionary or notes in Documents.
              </span>
            )}
            {papers.filter(isReferenceSelectable).map((document) => (
              <DropdownMenuCheckboxItem
                key={document.project_file_id}
                checked={referenceDocumentIds.includes(document.project_file_id)}
                disabled={referenceDocumentIds.length >= 24 && !referenceDocumentIds.includes(document.project_file_id)}
                onSelect={(event) => event.preventDefault()}
                onCheckedChange={(checked) =>
                  setReferenceSelection({
                    sessionId: activeSessionId,
                    ids: checked
                      ? [...referenceDocumentIds, document.project_file_id]
                      : referenceDocumentIds.filter((id) => id !== document.project_file_id),
                  })
                }
              >
                <span className="truncate">{getPaperDisplayTitle(document)}</span>
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </>
  ) : null;

  return (
    <section
      aria-label="Explore datasets"
      style={affectTheme}
      className="relative -m-4 flex h-[calc(100dvh-3rem)] min-h-0 min-w-0 flex-col overflow-hidden bg-background md:-m-6"
    >
      {documentReviews.dialog}
      <Dialog
        open={Boolean(outputChoice)}
        onOpenChange={(open) => {
          if (!open) resolveIntentPrompt(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Choose an output</DialogTitle>
            <DialogDescription>
              {shownChoice?.state === "paper-report"
                ? "Reports are not available for documents. You can ask for an answer instead."
                : shownChoice?.state === "unavailable"
                  ? "Automatic selection is unavailable. Choose how to continue."
                  : "Would you like a direct answer or a report?"}
            </DialogDescription>
          </DialogHeader>
          <p className="max-h-32 overflow-y-auto break-words rounded-md bg-muted p-3 text-sm">
            {shownChoice?.question}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => resolveIntentPrompt(null)}>
              Cancel
            </Button>
            <Button variant="outline" onClick={() => resolveIntentPrompt("answer")}>
              Answer
            </Button>
            {shownChoice?.scope === "data" && reportAvailable && (
              <Button onClick={() => resolveIntentPrompt("report")}>Create report</Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {activeSessionId &&
        pendingExplanationPollIds.map((pollStepId) => (
          <ExplanationStepPoller
            key={pollStepId}
            projectId={projectId}
            sessionId={activeSessionId}
            stepId={pollStepId}
            onSettled={handleExplanationPollSettled}
            onRouteUnavailable={handleExplanationPollRouteUnavailable}
          />
        ))}
      {canAsk && (
        <>
          <input
            ref={fileInputRef}
            type="file"
            accept={fileAccept}
            disabled={!canUploadFiles}
            multiple
            className="hidden"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              handleFilesSelected(event.target.files);
              event.target.value = "";
            }}
          />
          {papersEnabled && (
            <input
              ref={paperFileInputRef}
              type="file"
              accept={PAPER_UPLOAD_ACCEPT}
              disabled={uploadingPaper}
              multiple
              className="hidden"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(event) => {
                void handleUploadPaperFiles(event.target.files);
                event.target.value = "";
              }}
            />
          )}
        </>
      )}

      {/* Calm top bar: seamless Julius-style header without harsh horizontal divider */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 bg-background px-4 sm:px-5">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="hidden shrink-0 font-semibold text-sm sm:inline">Explore</span>
          <span className="hidden text-muted-foreground sm:inline" aria-hidden="true">
            /
          </span>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <h1
                  aria-busy={isCurrentTitleGenerating || undefined}
                  className={cn(
                    "min-w-0 max-w-full truncate font-medium text-foreground text-sm sm:max-w-[26rem]",
                    isCurrentTitleGenerating && "explore-title-shimmer",
                  )}
                >
                  {headerTitle}
                </h1>
              </TooltipTrigger>
              <TooltipContent side="bottom" align="start">
                {headerTooltip}
              </TooltipContent>
            </Tooltip>

            {currentSession &&
              headerTitleIsAuto &&
              (canRegenerateHeaderTitle ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      disabled={busy || isRunning || isCurrentTitleGenerating}
                      aria-label="Regenerate title"
                      onClick={() => void handleRegenerateTitle(currentSession)}
                      className="shrink-0 text-muted-foreground hover:text-foreground"
                    >
                      <Sparkles aria-hidden="true" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">Auto-generated title · Click to regenerate</TooltipContent>
                </Tooltip>
              ) : (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span
                      role="img"
                      className="inline-flex size-5 shrink-0 items-center justify-center text-muted-foreground"
                      aria-label="Auto-generated title"
                    >
                      <Sparkles className="size-3.5" aria-hidden="true" />
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">Auto-generated title</TooltipContent>
                </Tooltip>
              ))}
          </TooltipProvider>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {workspaceMode === "papers" && papersEnabled ? (
            <Button
              type="button"
              variant={panel.open && panel.tab === "paper" ? "secondary" : "ghost"}
              size="xs"
              onClick={handleOpenPaperInspector}
              aria-label="Open document viewer"
              className="h-7 gap-1.5 whitespace-nowrap px-2 text-foreground/75 text-xs hover:text-foreground dark:text-muted-foreground dark:hover:text-foreground"
            >
              <BookOpen
                data-icon="inline-start"
                className={panel.open && panel.tab === "paper" ? "text-blue-600 dark:text-blue-400" : undefined}
              />
              <span className="hidden sm:inline">Paper</span>
            </Button>
          ) : (
            <Button
              type="button"
              variant={panel.open && panel.tab === "data" ? "secondary" : "ghost"}
              size="xs"
              onClick={() => handleOpenDataTab()}
              aria-label="Open Data explorer"
              className="h-7 gap-1.5 whitespace-nowrap px-2 text-foreground/75 text-xs hover:text-foreground dark:text-muted-foreground dark:hover:text-foreground"
            >
              <Table2
                data-icon="inline-start"
                className={panel.open && panel.tab === "data" ? "text-teal-600 dark:text-teal-400" : undefined}
              />
              <span className="hidden sm:inline">Data</span>
            </Button>
          )}

          {(panelStep || panelReportStep || resolvedPaperTarget) && !panel.open && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Open detail panel"
              title="Open detail panel"
              onClick={() => {
                if (panel.tab === "paper" && resolvedPaperTarget) {
                  setPanel((current) => openPaperPanel(current, resolvedPaperTarget));
                } else if (panel.tab === "report" && panelReportStep) {
                  handleOpenReportStep(panelReportStep);
                } else if (panelStep) {
                  setPanel((current) => ({ ...current, open: true }));
                } else if (resolvedPaperTarget) {
                  setPanel((current) => openPaperPanel(current, resolvedPaperTarget));
                } else if (panelReportStep) {
                  handleOpenReportStep(panelReportStep);
                }
              }}
              className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
            >
              <PanelRight />
            </Button>
          )}

          <ExploreSessionControls
            currentSession={currentSession}
            currentFirstQuestion={sessionSteps[0]?.question ?? null}
            currentDatasetNames={currentDatasetNames}
            draftCreatedAt={draftCreatedAt}
            historyOpen={historyOpen}
            canAsk={canAsk}
            busy={busy || isRunning}
            showTitle={false}
            onHistoryOpenChange={setHistoryOpen}
            historyContent={
              <ExploreHistoryPanel
                sessions={historySessions}
                currentSessionId={activeSessionId}
                currentFirstQuestion={sessionSteps[0]?.question ?? null}
                sourcesByVersion={sourcesByVersion}
                canAsk={canAsk}
                busy={busy || isRunning}
                generatingTitleSessionIds={generatingTitleSessionIds}
                regenerateTitleAvailable={regenerateTitleAvailable}
                onSelectSession={handleSelectSession}
                onNewSession={() => {
                  setHistoryOpen(false);
                  void handleCreateNewSession();
                }}
                onRenameSession={handleRenameSession}
                onRegenerateTitle={handleRegenerateTitle}
                onDeleteSession={handleDeleteSession}
                onClose={() => setHistoryOpen(false)}
              />
            }
            onNewSession={() => void handleCreateNewSession()}
          />
        </div>
      </header>

      {/* Main wide workspace: centered chat + optional on-demand right detail panel (a dialog below md) */}
      <div ref={workspaceContainerRef} className="flex min-h-0 w-full min-w-0 flex-1 overflow-hidden">
        <div
          className={cn(
            "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden",
            panel.open && panelExpanded && !isBelowMd && "hidden",
          )}
        >
          {!showConversation ? (
            <ExploreEntryView
              workspaceMode={workspaceMode}
              projectId={projectId}
              sources={sources}
              resolvedSources={resolvedSources}
              sourcesLoading={sourcesQuery.isPending}
              sourcesError={sourcesError}
              loadedVersionIds={activeVersionIds}
              papersEnabled={papersEnabled}
              loadedPapers={loadedPapers}
              hideLoadedSourcesStrip
              askScope={effectiveScope}
              columnsByVersion={columnsByVersion}
              turns={entryTurns}
              loadConfirmations={loadConfirmations}
              ingestJobs={ingestJobs}
              recentSessions={historySessions.slice(0, 4)}
              sourcesByVersion={sourcesByVersion}
              starterPrompts={sessionSuggestions.length === 0 ? starterPrompts : []}
              canAsk={canAsk}
              askDisabled={busy || isRunning || Boolean(loadedComposerReason)}
              busyVersionId={busyVersionId}
              busy={busy}
              onErrorAction={handleErrorAction}
              onShowDatasets={handleShowDatasets}
              onCompareDatasets={handleCompareDatasets}
              onWhatCanIAsk={handleWhatCanIAsk}
              onAskStarter={(question, mode) => {
                if (mode === "report") {
                  if (effectiveScope === "data" && reportAvailable) void runReport(question, { parentId: null });
                  else toast.info("Reports are not available for the selected source.");
                } else {
                  void ask(question, { parentId: null, scope: effectiveScope });
                }
              }}
              onOpenDataTab={(versionId) => handleOpenDataTab(versionId)}
              onOpenSourcesTab={handleOpenSourcesTab}
              onOpenPaper={handleOpenPaperDocument}
              onRemovePaper={handleRemovePaper}
              onUploadFile={canUploadFiles ? openFilePicker : undefined}
              onImportFromConnection={canAsk ? openConnectionImport : undefined}
              onRetryIngest={handleRetryIngest}
              onDismissIngest={handleDismissIngest}
              onLoadVersion={(source) => {
                void handleLoadVersion(source);
              }}
              onRemoveVersion={handleRemoveVersion}
              onSelectSession={handleSelectSession}
              onOpenHistory={handleToggleHistoryTab}
              composer={
                <ExploreComposer
                  variant="entry"
                  projectId={projectId}
                  contextLabel={contextLabel}
                  hasSelectedStep={false}
                  selectedStepNumber={null}
                  followUps={[]}
                  showFollowUps={false}
                  onHideFollowUps={() => undefined}
                  running={isRunning}
                  reason={entryComposerReason}
                  error={askError}
                  editRequest={editRequest}
                  sources={sources}
                  sourcesLoading={sourcesQuery.isPending}
                  loadedVersionIds={activeVersionIds}
                  datasetResources={activeDatasetResources}
                  loadedPaperCount={activePaperFileIds.length}
                  resolvedSources={resolvedSources}
                  loadedPapers={loadedPapers}
                  sourcesOpen={sourcesDialogOpen}
                  papersEnabled={papersEnabled}
                  suggestions={sessionSuggestions}
                  columnsByVersion={columnsByVersion}
                  busyVersionId={busyVersionId}
                  pickerBusy={busy}
                  canAsk={canAsk}
                  workspaceModeSelector={workspaceModeSelector}
                  askScope={effectiveScope}
                  showScopeSelector={false}
                  onScopeChange={setPreferredScope}
                  onOpenSources={handleToggleSourcesOverlay}
                  draft={composerDraft}
                  draftRevisionRef={composerDraftRevisionRef}
                  onDraftChange={setComposerDraft}
                  papers={papers}
                  onMentionPaper={
                    canAsk
                      ? async (paper) => {
                          if (activePaperFileIds.includes(paper.project_file_id)) {
                            if (!(await confirmSourceMode("papers"))) return false;
                            handleWorkspaceModeChange("papers");
                            setFollowUpStepId(null);
                            return true;
                          }
                          return handleLoadPaper(paper);
                        }
                      : undefined
                  }
                  onMentionDataset={
                    canAsk
                      ? async (source) => {
                          if (activeVersionIds.includes(source.version_id)) {
                            if (!(await confirmSourceMode("data"))) return false;
                            handleWorkspaceModeChange("data");
                            setFollowUpStepId(null);
                            return true;
                          }
                          return handleLoadVersion(source);
                        }
                      : undefined
                  }
                  onClearContext={() => undefined}
                  onLoadVersion={
                    canAsk
                      ? (source) => {
                          void handleLoadVersion(source);
                        }
                      : undefined
                  }
                  onRemoveVersion={canAsk ? handleRemoveVersion : undefined}
                  onRemovePaper={canAsk ? handleRemovePaper : undefined}
                  onUploadFile={canUploadFiles ? openFilePicker : undefined}
                  onUploadPaper={canAsk && papersEnabled ? openPaperFilePicker : undefined}
                  onImportFromConnection={canAsk ? openConnectionImport : undefined}
                  onTabPrompt={!hasLoadedSources ? handleTabPrompt : undefined}
                  onIdeaClick={!hasLoadedSources ? handleWhatCanIAsk : undefined}
                  onSubmit={(text) => {
                    if (hasLoadedSources) {
                      submitPrompt(text, { parentId: null });
                    } else {
                      handleEntrySubmit(text);
                    }
                  }}
                  onStop={() => undefined}
                />
              }
            />
          ) : (
            <ExploreChat
              revealStepId={revealStepId}
              draftStream={draftStreamRef.current}
              codeStream={codeStreamRef.current}
              explanationStream={explanationStreamRef.current}
              projectId={projectId}
              userId={userId}
              steps={sessionSteps}
              stepsLoading={stepsLoading}
              onReloadSteps={stepsFailed ? () => void sessionDetailQuery.refetch() : undefined}
              openedStepId={panel.tab === "result" && !panel.reportChartId ? panel.stepId : null}
              openedReportStepId={panel.tab === "report" ? (panelReportStep?.id ?? panel.reportStepId) : null}
              activeCitationKey={activeCitationKey}
              papersEnabled={papersEnabled}
              papersLoaded={papersQuery.isSuccess}
              hasBothSourceKinds={hasLoadedData && hasCheckablePapers}
              papersByFileId={papersByFileId}
              confirmingCitationKeys={confirmingCitationKeys}
              panelOpen={panel.open}
              pending={pending}
              stoppedTurn={stoppedTurn}
              askFailure={loadedAskFailure}
              loadConfirmations={loadConfirmations}
              ingestJobs={ingestJobs}
              canAsk={canAsk}
              askDisabled={isRunning || Boolean(loadedComposerReason)}
              hasBrokenSource={hasBrokenSource}
              explainAvailable={explainAvailable}
              pendingExplainStepIds={pendingExplainStepIds}
              requestingExplainStepIds={requestingExplainStepIds}
              onOpenStep={handleOpenStepResult}
              onOpenStepCodeLines={handleOpenStepCodeLines}
              onOpenReport={handleOpenReportStep}
              onOpenPaperCitation={handleOpenPaperCitation}
              onConfirmPaperCitation={handleConfirmPaperCitation}
              onReaskWithScope={handleReaskWithScope}
              onOpenSources={handleOpenSourcesTab}
              onAskAboutStep={handleAskAboutStep}
              staleClarificationIds={invalidClarificationIds}
              onConfirmClarification={(step, source_id, metric_column) => {
                const options = {
                  parentId: step.id,
                  confirmation: { source_id, metric_column, confirmed: true as const },
                };
                if (isReportStep(step)) void runReport(step.question, options);
                else void ask(step.question, { ...options, scope: "data" });
              }}
              onExplainStep={(step) => handleExplainStep(step.id)}
              onCheckPersonalData={handleCheckPersonalData}
              onRetryStep={(failedStep) =>
                submitPrompt(failedStep.question, {
                  mode: isReportStep(failedStep) ? "report" : "answer",
                  parentId: failedStep.parent_step_id,
                  scope: isPaperAnswerStep(failedStep) ? "papers" : effectiveScope,
                })
              }
              onEditStep={(failedStep) => {
                setFollowUpStepId(failedStep.parent_step_id);
                if (isPaperAnswerStep(failedStep)) {
                  setPreferredScope("papers");
                  setExplicitMode("papers");
                } else if (isReportStep(failedStep) && reportAvailable) {
                  setPreferredScope("data");
                  setExplicitMode("data");
                }
                setEditRequest((current) => ({ id: (current?.id ?? 0) + 1, text: failedStep.question }));
              }}
              onAskErrorAction={handleErrorAction}
              onDismissAskFailure={() => {
                setAskError(null);
                setAskFailure(null);
              }}
              onRetryIngest={handleRetryIngest}
              onDismissIngest={handleDismissIngest}
              composer={
                <ExploreComposer
                  variant="floating"
                  projectId={projectId}
                  contextLabel={contextLabel}
                  hasSelectedStep={Boolean(followUpStep)}
                  selectedStepNumber={followUpChainItem?.number ?? null}
                  followUps={followUpSuggestions}
                  showFollowUps={showFollowUps}
                  showSuggestions={ideasOpen && !showFollowUps}
                  onHideFollowUps={() => {
                    setFollowHidden(true);
                    updateIdeasOpen(false);
                  }}
                  running={isRunning}
                  runningStartedAtMs={activeRunningStartedAtMs}
                  stopping={activeStopping}
                  reason={loadedComposerReason}
                  error={null}
                  editRequest={editRequest}
                  focusToken={composerFocusToken}
                  sources={sources}
                  sourcesLoading={sourcesQuery.isPending}
                  loadedVersionIds={activeVersionIds}
                  datasetResources={activeDatasetResources}
                  loadedPaperCount={activePaperFileIds.length}
                  resolvedSources={resolvedSources}
                  loadedPapers={loadedPapers}
                  sourcesOpen={sourcesDialogOpen}
                  papersEnabled={papersEnabled}
                  suggestions={sessionSuggestions}
                  columnsByVersion={columnsByVersion}
                  busyVersionId={busyVersionId}
                  pickerBusy={busy}
                  canAsk={canAsk}
                  ideaActive={showFollowUps || ideasOpen}
                  workspaceModeSelector={workspaceModeSelector}
                  askScope={effectiveScope}
                  showScopeSelector={false}
                  onScopeChange={setPreferredScope}
                  onOpenSources={handleToggleSourcesOverlay}
                  draft={composerDraft}
                  draftRevisionRef={composerDraftRevisionRef}
                  onDraftChange={setComposerDraft}
                  papers={papers}
                  onMentionPaper={
                    canAsk
                      ? async (paper) => {
                          if (activePaperFileIds.includes(paper.project_file_id)) {
                            if (!(await confirmSourceMode("papers"))) return false;
                            handleWorkspaceModeChange("papers");
                            setFollowUpStepId(null);
                            return true;
                          }
                          return handleLoadPaper(paper);
                        }
                      : undefined
                  }
                  onMentionDataset={
                    canAsk
                      ? async (source) => {
                          if (activeVersionIds.includes(source.version_id)) {
                            if (!(await confirmSourceMode("data"))) return false;
                            handleWorkspaceModeChange("data");
                            setFollowUpStepId(null);
                            return true;
                          }
                          return handleLoadVersion(source);
                        }
                      : undefined
                  }
                  onClearContext={() => setFollowUpStepId(null)}
                  onLoadVersion={
                    canAsk
                      ? (source) => {
                          void handleLoadVersion(source);
                        }
                      : undefined
                  }
                  onRemoveVersion={canAsk ? handleRemoveVersion : undefined}
                  onRemovePaper={canAsk ? handleRemovePaper : undefined}
                  onUploadFile={canUploadFiles ? openFilePicker : undefined}
                  onUploadPaper={canAsk && papersEnabled ? openPaperFilePicker : undefined}
                  onImportFromConnection={canAsk ? openConnectionImport : undefined}
                  onIdeaClick={() => {
                    const nextOpen = !(showFollowUps || ideasOpen);
                    setFollowHidden(!nextOpen);
                    updateIdeasOpen(nextOpen);
                  }}
                  onSubmit={(question) => submitPrompt(question)}
                  onStop={stopAsk}
                />
              }
            />
          )}
        </div>

        {/* Desktop resizable right panel (md+): Julius-style floating rounded surface with invisible resize gutter */}
        {panel.open && !isBelowMd && (
          <>
            {!panelExpanded && (
              <hr
                tabIndex={0}
                aria-orientation="vertical"
                aria-label="Resize right panel"
                aria-valuemin={EXPLORE_PANEL_MIN_PX}
                aria-valuemax={1200}
                aria-valuenow={panelWidth}
                title="Drag to resize · Double-click to reset"
                onPointerDown={handlePanelResizePointerDown}
                onDoubleClick={handlePanelResizeReset}
                onKeyDown={handlePanelResizeKeyDown}
                className="relative m-0 hidden h-full w-3 shrink-0 cursor-col-resize select-none items-center justify-center border-0 bg-transparent outline-none after:block after:h-10 after:w-1 after:rounded-full after:bg-transparent after:transition-colors after:duration-150 hover:after:bg-muted-foreground/35 focus-visible:after:bg-primary/65 md:flex"
              />
            )}
            <aside
              ref={panelAsideRef}
              aria-label="Explore detail panel"
              style={{ "--explore-panel-width": panelExpanded ? "100%" : `${panelWidth}px` } as CSSProperties}
              className="explore-detail-panel explore-panel-enter hidden min-h-0 min-w-0 flex-col overflow-hidden bg-card md:mt-1 md:mr-3 md:mb-3 md:flex md:rounded-2xl md:border md:border-border/85 md:shadow-xs dark:md:border-border/65 dark:md:shadow-2xs"
            >
              {detailPanel}
            </aside>
          </>
        )}
      </div>

      {canUploadFiles && draggingFiles && (
        <Empty
          className="pointer-events-none absolute inset-0 z-40 rounded-none border-2 border-primary bg-background/95"
          role="status"
        >
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Upload />
            </EmptyMedia>
            <EmptyTitle>Drop to add to this project and load it here</EmptyTitle>
            <EmptyDescription>{acceptedTypesLabel} files · Up to 50 MiB per file.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {personalCheck?.datasets[0] && (
        <PersonalColumnsButton
          key={personalCheck.datasets[0].id}
          dataset={personalCheck.datasets[0]}
          projectId={projectId}
          open
          onOpenChange={(open) => {
            if (!open) setPersonalCheck(null);
          }}
          onSaved={() => {
            const { step, datasets } = personalCheck;
            const left = datasets.slice(1);
            if (left.length > 0) return setPersonalCheck({ step, datasets: left });
            submitPrompt(step.question, {
              mode: isReportStep(step) ? "report" : "answer",
              parentId: step.parent_step_id,
              scope: "data",
            });
          }}
        />
      )}

      {canAsk && (
        <DatasetConnectionImport
          project={project}
          userId={userId}
          canWrite={canAsk}
          picking={connectionImportOpen}
          onPickingChange={setConnectionImportOpen}
          onBusyChange={setConnectionImportBusy}
          backLabel="Explore"
          returnPage="explore"
          inlineConnect
          onComplete={handleConnectionImportComplete}
        />
      )}

      <ExploreSourcesDialog
        open={sourcesDialogOpen}
        onOpenChange={setSourcesDialogOpen}
        onNestedEscape={confirmationOpen ? cancelConfirmation : undefined}
        {...sharedSourcesPickerProps}
      />
      {sourceModeDialog}

      {/* Below md: a dialog holds the right panel */}
      <Dialog
        open={panel.open && isBelowMd}
        onOpenChange={(open) => {
          if (!open) handleClosePanel();
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="flex h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
        >
          <DialogTitle className="sr-only">Explore detail panel</DialogTitle>
          <DialogDescription className="sr-only">
            Inspect result charts, loaded session data, sources, and session history.
          </DialogDescription>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{detailPanel}</div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
