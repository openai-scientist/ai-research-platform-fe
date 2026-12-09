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
import { Upload } from "lucide-react";
import { toast } from "sonner";

import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useDatasetFileTypes } from "@/hooks/use-dataset-file-types";
import { useDatasetsQuery } from "@/hooks/use-datasets-query";
import {
  exploreKeys,
  useExploreSessionQuery,
  useExploreSessionsQuery,
  useExploreSourcesQuery,
} from "@/hooks/use-explore";
import { useProjectAccess } from "@/hooks/use-project-access";
import { adminKeys, projectKeys } from "@/lib/api/query-keys";
import type { SchemaColumn } from "@/lib/api/services/fetch-data-ask";
import { type DatasetItem, fetchDatasets } from "@/lib/api/services/fetch-datasets";
import {
  type ExploreSession,
  type ExploreSessionDetail,
  type ExploreSource,
  type ExploreStep,
  fetchExplore,
} from "@/lib/api/services/fetch-explore";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { datasetFileAccept, datasetFileRejection, describeDatasetFileTypes } from "@/lib/dataset-file";

import { DatasetConnectionImport } from "../../_components/dataset-connection-import";
import { datasetNameFor } from "../../_components/dataset-upload";
import { useWindowFileDrop } from "../../_components/use-window-file-drop";
import { affectTheme } from "../../workspaces/_components/data-studio/affect-theme";
import {
  describeStudioError,
  type StudioErrorAction,
  type StudioInlineError,
} from "../../workspaces/_components/data-studio/data-studio-errors";
import { useCanWrite } from "../../workspaces/_components/use-can-write";
import { ExploreAccessDenied } from "./explore-access-denied";
import { describeExploreAskError, isRecoverableAskDrop, recoverAskAfterDrop } from "./explore-ask-recovery";
import { ExploreComposer } from "./explore-composer";
import { type EntryChatTurn, ExploreEntryView } from "./explore-entry-view";
import {
  createConnectionIngestJob,
  createUploadIngestJob,
  type ExploreIngestEvent,
  type ExploreIngestJob,
  pollReadableExploreSource,
  resolveIngestSessionCapacity,
  transitionIngestJob,
} from "./explore-ingest";
import { type ExploreAskFailure, ExploreLeftPane } from "./explore-left-pane";
import {
  buildExploreStarterQuestions,
  buildFollowUpSuggestions,
  buildThreadChain,
  deriveExploreComposerReason,
  type ExploreLoadConfirmation,
  formatExploreContextLabel,
  formatLoadedConfirmation,
  isExploreAccessDenied,
  type PendingExploreStep,
  resolveExploreLayoutState,
  resolveThreadSources,
  stepTitle,
  toggleSourceSelection,
} from "./explore-model";
import { ExploreSessionControls } from "./explore-session-controls";
import {
  clampExploreSplitRatio,
  EXPLORE_LEFT_MAX_RATIO,
  EXPLORE_LEFT_MIN_RATIO,
  EXPLORE_SPLIT_DEFAULT_RATIO,
  readStoredSplitRatio,
  toExploreSplitCssWidth,
  writeStoredSplitRatio,
} from "./explore-split";
import { stripExploreBootstrapQuery } from "./explore-url";
import { ExploreViewerPane, type ViewerTabItem } from "./explore-viewer-pane";
import { canFollowUpStep } from "./thread-tree";

import "./explore.css";

export { ExploreAccessDenied };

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
        <Skeleton className="mt-4 h-24 w-full max-w-[620px] rounded-2xl" />
      </div>
    </div>
  );
}

/**
 * Project Explore page: one session = one conversation.
 * - Quiet corner session controls: truncated session title (tooltip with time), 'Sessions' popover, and '+' New session
 * - Entry state (no data loaded): centred empty prompt + centred bottom composer with inline table previews
 * - Loaded state (two-pane layout):
 *   - LEFT pane (~half width): corner session controls, collapsible `WORKSPACE` tree, starter questions (before first
 *     question), unified conversation chain with inline `WorkingNode` loading state and branches, and floating composer.
 *   - RIGHT pane (~half width): closable viewer tabs for opened charts/results (`StepResult`) and source tables,
 *     or one quiet line ("Select a table or a chart to open it here") when empty.
 */
export function ExploreStudio({
  project,
  userId,
  initialVersionId = null,
}: {
  project: ProjectItem;
  userId: string;
  initialVersionId?: string | null;
}) {
  const projectId = project.id;
  const queryClient = useQueryClient();
  const canWrite = useCanWrite(project);
  const access = useProjectAccess(projectId);
  const accessDeniedByContext = access.context?.permissions.can_read_raw_datasets === false;
  const canReadDatasets = !accessDeniedByContext;
  const canAsk = canWrite && canReadDatasets;

  const sourcesQuery = useExploreSourcesQuery(projectId, canReadDatasets);
  const sessionsQuery = useExploreSessionsQuery(projectId, canReadDatasets);

  const sources = sourcesQuery.data ?? [];
  const sessionList = sessionsQuery.data ?? [];

  // Draft session mode is active only when arriving via ?version=<id> before the session is persisted.
  const [creatingNewSession, setCreatingNewSession] = useState<boolean>(() => Boolean(initialVersionId));
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [draftVersionIds, setDraftVersionIds] = useState<string[]>(() => (initialVersionId ? [initialVersionId] : []));
  const [draftCreatedAt, setDraftCreatedAt] = useState<string>("");

  useEffect(() => {
    setDraftCreatedAt((current) => current || new Date().toISOString());
  }, []);

  // Pick the most recent session automatically on initial load unless starting a draft ?version session.
  useEffect(() => {
    if (creatingNewSession) return;
    if (sessionId === null && sessionList.length > 0) {
      setSessionId(sessionList[0].id);
    } else if (sessionId !== null && sessionsQuery.isSuccess && !sessionList.some((item) => item.id === sessionId)) {
      setSessionId(sessionList[0]?.id ?? null);
    }
  }, [creatingNewSession, sessionId, sessionList, sessionsQuery.isSuccess]);

  const activeSessionId = creatingNewSession ? null : sessionId;
  const sessionDetailQuery = useExploreSessionQuery(
    projectId,
    activeSessionId,
    canReadDatasets && Boolean(activeSessionId),
  );

  const currentSession =
    sessionDetailQuery.data?.session ?? sessionList.find((item) => item.id === activeSessionId) ?? null;

  const stepsLoading = activeSessionId !== null && sessionDetailQuery.isPending;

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

  const datasetAccessDenied = isExploreAccessDenied({
    canReadRawDatasets: access.context?.permissions.can_read_raw_datasets,
    errors: [sourcesQuery.error, sessionsQuery.error, sessionDetailQuery.error],
  });

  const activeVersionIds = useMemo(
    () => (currentSession ? currentSession.dataset_version_ids : draftVersionIds),
    [currentSession, draftVersionIds],
  );

  const layoutState = resolveExploreLayoutState(activeVersionIds);
  const hasLoadedData = layoutState === "loaded";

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

  const olderColumnsByVersion = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const q of olderVersionQueries) {
      for (const version of q.data ?? []) {
        if (version.column_names?.length) {
          map.set(version.id, version.column_names);
        }
      }
    }
    return map;
  }, [olderVersionQueries]);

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

  // Right-pane closable tabs (steps + source tables), follow-up context, pending ask, and mobile Sheet
  const [viewerTabs, setViewerTabs] = useState<ViewerTabItem[]>([]);
  const [activeTab, setActiveTab] = useState<ViewerTabItem | null>(null);
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [followHidden, setFollowHidden] = useState(false);
  const [ideasOpen, setIdeasOpen] = useState(false);
  const [pending, setPending] = useState<PendingExploreStep | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyVersionId, setBusyVersionId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [mobileViewerOpen, setMobileViewerOpen] = useState(false);
  const [entryTurns, setEntryTurns] = useState<EntryChatTurn[]>([]);
  const [loadConfirmations, setLoadConfirmations] = useState<ExploreLoadConfirmation[]>([]);
  const [ingestJobs, setIngestJobs] = useState<ExploreIngestJob[]>([]);
  const [connectionImportOpen, setConnectionImportOpen] = useState(false);
  const [connectionImportBusy, setConnectionImportBusy] = useState(false);
  const [askError, setAskError] = useState<StudioInlineError | null>(null);
  const [askFailure, setAskFailure] = useState<ExploreAskFailure | null>(null);
  const [editRequest, setEditRequest] = useState<{ id: number; text: string } | null>(null);
  const [splitRatio, setSplitRatio] = useState<number>(EXPLORE_SPLIT_DEFAULT_RATIO);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const splitRatioRef = useRef<number>(EXPLORE_SPLIT_DEFAULT_RATIO);
  const askAbortRef = useRef<AbortController | null>(null);
  const ingestAbortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const turnSeqRef = useRef(0);
  const activeSessionIdRef = useRef<string | null>(activeSessionId);
  const activeVersionIdsRef = useRef<readonly string[]>(activeVersionIds);
  const bootstrapVersionRef = useRef<string | null>(null);

  activeSessionIdRef.current = activeSessionId;
  activeVersionIdsRef.current = activeVersionIds;
  splitRatioRef.current = splitRatio;

  useEffect(() => {
    const stored = readStoredSplitRatio();
    setSplitRatio(stored);
  }, []);

  const handleResizePointerDown = useCallback((event: ReactPointerEvent<HTMLHRElement>) => {
    if (event.button !== 0) return;
    const container = splitContainerRef.current;
    if (!container) return;
    event.preventDefault();
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);

    const updateFromClientX = (clientX: number) => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const next = clampExploreSplitRatio((clientX - rect.left) / rect.width, rect.width);
      splitRatioRef.current = next;
      setSplitRatio(next);
    };

    const onPointerMove = (moveEvent: PointerEvent) => {
      updateFromClientX(moveEvent.clientX);
    };
    const onPointerEnd = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerEnd);
      window.removeEventListener("pointercancel", onPointerEnd);
      writeStoredSplitRatio(splitRatioRef.current);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerEnd);
    window.addEventListener("pointercancel", onPointerEnd);
  }, []);

  const handleResizeReset = useCallback(() => {
    const reset = writeStoredSplitRatio(EXPLORE_SPLIT_DEFAULT_RATIO);
    setSplitRatio(reset);
  }, []);

  const handleResizeKeyDown = useCallback((event: ReactKeyboardEvent<HTMLHRElement>) => {
    const containerWidth = splitContainerRef.current?.getBoundingClientRect().width;
    let next: number | null = null;
    if (event.key === "ArrowLeft") {
      next = clampExploreSplitRatio(splitRatioRef.current - 0.03, containerWidth);
    } else if (event.key === "ArrowRight") {
      next = clampExploreSplitRatio(splitRatioRef.current + 0.03, containerWidth);
    } else if (event.key === "Home") {
      next = clampExploreSplitRatio(EXPLORE_LEFT_MIN_RATIO, containerWidth);
    } else if (event.key === "End") {
      next = clampExploreSplitRatio(EXPLORE_LEFT_MAX_RATIO, containerWidth);
    } else if (event.key === "Enter" || event.key === "0") {
      next = EXPLORE_SPLIT_DEFAULT_RATIO;
    }
    if (next === null) return;
    event.preventDefault();
    setSplitRatio(writeStoredSplitRatio(next));
  }, []);

  const fileTypes = useDatasetFileTypes(projectId);
  const fileAccept = datasetFileAccept(fileTypes.types);
  const acceptedTypesLabel = describeDatasetFileTypes(fileTypes.types);
  const canUploadFiles = canAsk && fileTypes.ready && fileTypes.types.length > 0;

  useEffect(() => {
    const controller = new AbortController();
    ingestAbortRef.current = controller;
    return () => {
      askAbortRef.current?.abort();
      controller.abort();
    };
  }, []);

  // One-shot ?load=<version_id> bootstrap: strip the query param immediately and create a new session with that version.
  useEffect(() => {
    if (!initialVersionId) return;
    if (typeof window !== "undefined") {
      const cleaned = stripExploreBootstrapQuery(window.location.href);
      const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (cleaned !== current) {
        window.history.replaceState(window.history.state, "", cleaned);
      }
    }
    if (!canAsk || !access.context || bootstrapVersionRef.current === initialVersionId) return;
    bootstrapVersionRef.current = initialVersionId;

    let cancelled = false;
    void (async () => {
      setBusy(true);
      try {
        const created = (await fetchExplore.createSession(projectId, { dataset_version_ids: [initialVersionId] })).data;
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
        setCreatingNewSession(false);
        setSessionId(created.id);
        setDraftVersionIds([]);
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
  }, [access.context, canAsk, initialVersionId, projectId, queryClient]);

  useEffect(() => {
    if (!hasLoadedData) {
      setMobileViewerOpen(false);
    }
  }, [hasLoadedData]);

  // Auto-open the latest answered step in the right viewer once when opening an existing session with steps.
  const autoOpenedSessionRef = useRef<string | null>(null);
  useEffect(() => {
    if (!activeSessionId || autoOpenedSessionRef.current === activeSessionId) return;
    if (stepsLoading) return;

    autoOpenedSessionRef.current = activeSessionId;
    const latestOk = [...sessionSteps].reverse().find((step) => canFollowUpStep(step)) ?? null;
    if (latestOk) {
      const tab: ViewerTabItem = { kind: "step", id: latestOk.id };
      setViewerTabs([tab]);
      setActiveTab(tab);
      setSelectedStepId(latestOk.id);
    }
  }, [activeSessionId, sessionSteps, stepsLoading]);

  const selectedStep = useMemo(() => {
    if (!selectedStepId) return null;
    const found = stepsById.get(selectedStepId) ?? null;
    return canFollowUpStep(found) ? found : null;
  }, [selectedStepId, stepsById]);
  const selectedChainItem = selectedStep ? (chainById.get(selectedStep.id) ?? null) : null;

  const resetSessionView = useCallback((nextSessionId: string | null, startNewSession = false) => {
    setCreatingNewSession(startNewSession);
    setSessionId(nextSessionId);
    setViewerTabs([]);
    setActiveTab(null);
    setSelectedStepId(null);
    setFollowHidden(false);
    setIdeasOpen(false);
    setAskError(null);
    setAskFailure(null);
    setEntryTurns([]);
    setLoadConfirmations([]);
    setIngestJobs([]);
    autoOpenedSessionRef.current = null;
    if (startNewSession) {
      setDraftVersionIds([]);
      setDraftCreatedAt(new Date().toISOString());
    }
  }, []);

  const openStepTab = useCallback((step: ExploreStep) => {
    if (!canFollowUpStep(step)) return;
    const nextTab: ViewerTabItem = { kind: "step", id: step.id };
    setSelectedStepId(step.id);
    setFollowHidden(false);
    setIdeasOpen(false);
    setActiveTab(nextTab);
    setViewerTabs((current) =>
      current.some((item) => item.kind === "step" && item.id === step.id) ? current : [...current, nextTab],
    );
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches) {
      setMobileViewerOpen(true);
    }
  }, []);

  const openTableTab = useCallback((versionId: string) => {
    const nextTab: ViewerTabItem = { kind: "table", id: versionId };
    setActiveTab(nextTab);
    setViewerTabs((current) =>
      current.some((item) => item.kind === "table" && item.id === versionId) ? current : [...current, nextTab],
    );
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches) {
      setMobileViewerOpen(true);
    }
  }, []);

  const selectViewerTab = useCallback((tab: ViewerTabItem) => {
    setActiveTab(tab);
    if (tab.kind === "step") {
      setSelectedStepId(tab.id);
      setFollowHidden(false);
    }
  }, []);

  const closeViewerTab = useCallback(
    (tab: ViewerTabItem) => {
      setViewerTabs((current) => {
        const next = current.filter((item) => !(item.kind === tab.kind && item.id === tab.id));
        if (activeTab?.kind === tab.kind && activeTab.id === tab.id) {
          const fallback = next[next.length - 1] ?? null;
          setActiveTab(fallback);
          setSelectedStepId(fallback?.kind === "step" ? fallback.id : null);
        }
        return next;
      });
    },
    [activeTab],
  );

  const errorDatasetId = useMemo(() => {
    const missingSource = activeSources.find(
      (src) => !src.readable && (src.reason === "DATASET_FILE_MISSING" || src.reason === "PARENT_UNREADABLE"),
    );
    if (missingSource) return missingSource.dataset_id;
    return activeSources.length === 1 ? activeSources[0].dataset_id : null;
  }, [activeSources]);

  const invalidateExploreCaches = useCallback(
    async (sid: string | null) => {
      const jobs: Promise<unknown>[] = [queryClient.invalidateQueries({ queryKey: exploreKeys.sessions(projectId) })];
      if (sid) {
        jobs.push(queryClient.invalidateQueries({ queryKey: exploreKeys.session(projectId, sid) }));
      }
      await Promise.all(jobs);
    },
    [projectId, queryClient],
  );

  /** Creates a new empty session and opens its entry state. */
  const handleCreateNewSession = async () => {
    if (!canAsk) return;
    setAskError(null);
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
    options: { versionId: string; confirmation?: string },
  ) => {
    if (!canAsk) return;
    setAskError(null);
    setBusy(true);
    setBusyVersionId(options.versionId);
    try {
      if (!activeSessionId) {
        if (nextVersionIds.length === 0) {
          setDraftVersionIds([]);
          return;
        }
        const created = (await fetchExplore.createSession(projectId, { dataset_version_ids: nextVersionIds })).data;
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
        setDraftVersionIds([]);
        setEntryTurns([]);
        if (options.confirmation) {
          turnSeqRef.current += 1;
          const confirmationText = options.confirmation;
          setLoadConfirmations((prev) => [...prev, { id: `load-${turnSeqRef.current}`, text: confirmationText }]);
        }
        await invalidateExploreCaches(created.id);
        return;
      }

      const updated = (
        await fetchExplore.updateSession(projectId, activeSessionId, { dataset_version_ids: nextVersionIds })
      ).data;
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
        turnSeqRef.current += 1;
        const confirmationText = options.confirmation;
        setLoadConfirmations((prev) => [...prev, { id: `load-${turnSeqRef.current}`, text: confirmationText }]);
      }
      await invalidateExploreCaches(activeSessionId);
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
      setBusyVersionId(null);
    }
  };

  const handleLoadVersion = async (source: ExploreSource) => {
    if (!canAsk || activeVersionIds.includes(source.version_id)) return;
    const nextIds = toggleSourceSelection(activeVersionIds, source);
    if (nextIds.length <= activeVersionIds.length) return;
    await updateSessionVersionIds(nextIds, {
      versionId: source.version_id,
      confirmation: formatLoadedConfirmation(source),
    });
  };

  const handleRemoveVersion = async (source: ExploreSource) => {
    if (!canAsk || !activeVersionIds.includes(source.version_id)) return;
    const nextIds = activeVersionIds.filter((id) => id !== source.version_id);
    closeViewerTab({ kind: "table", id: source.version_id });
    await updateSessionVersionIds(nextIds, { versionId: source.version_id });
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
      const capacity = resolveIngestSessionCapacity(activeVersionIdsRef.current, source.version_id);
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

      if (!currentSid) {
        const created = (await fetchExplore.createSession(projectId, { dataset_version_ids: capacity.nextVersionIds }))
          .data;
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
        setCreatingNewSession(false);
        setSessionId(created.id);
        setDraftVersionIds([]);
        setEntryTurns([]);
        dispatchIngestJob(jobId, { type: "LOAD_SUCCEEDED", source });
        await invalidateExploreCaches(created.id);
        return;
      }

      const updated = (
        await fetchExplore.updateSession(projectId, currentSid, { dataset_version_ids: capacity.nextVersionIds })
      ).data;
      queryClient.setQueryData<ExploreSession[]>(exploreKeys.sessions(projectId), (prev) =>
        prev ? prev.map((s) => (s.id === updated.id ? updated : s)) : prev,
      );
      queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, currentSid), (prev) =>
        prev ? { ...prev, session: updated } : prev,
      );
      activeVersionIdsRef.current = updated.dataset_version_ids;
      setEntryTurns([]);
      dispatchIngestJob(jobId, { type: "LOAD_SUCCEEDED", source });
      await invalidateExploreCaches(currentSid);
    },
    [dispatchIngestJob, invalidateExploreCaches, projectId, queryClient],
  );

  const pollAndLoadIngestJob = useCallback(
    async (jobId: string, target: { datasetId: string; versionId: string | null }) => {
      const signal = ingestAbortRef.current?.signal;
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
        if (result.kind === "aborted") return;
        if (result.kind === "failed") {
          dispatchIngestJob(jobId, { type: "FAILED", message: result.message });
          return;
        }
        await attachIngestedSourceToSession(jobId, result.source);
      } catch (error) {
        if (signal?.aborted) return;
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
        if (signal?.aborted) return;
        const versionId = meta.upload.version_id || dataset.latest_version?.id || null;
        dispatchIngestJob(job.id, {
          type: "UPLOAD_SUCCEEDED",
          datasetId: dataset.id,
          datasetName: dataset.name,
          versionId,
        });
        await invalidateProjectDatasetCaches();
        await pollAndLoadIngestJob(job.id, { datasetId: dataset.id, versionId });
      } catch (error) {
        if (signal?.aborted) return;
        dispatchIngestJob(job.id, {
          type: "FAILED",
          message:
            error instanceof Error && error.message ? error.message : "Unable to upload the dataset. Please try again.",
        });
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
        void pollAndLoadIngestJob(next.id, { datasetId: next.datasetId, versionId: next.versionId });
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
      assistantText: "Project Explore lets you explore datasets from this project in an interactive session:",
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
          assistantText: "Project Explore lets you explore datasets from this project in an interactive session:",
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

  const ask = async (question: string, options?: { parentId?: string | null }) => {
    const trimmed = question.trim();
    if (!trimmed || !canAsk || activeVersionIds.length === 0) return;

    askAbortRef.current?.abort();
    const controller = new AbortController();
    askAbortRef.current = controller;

    const parentId = options && "parentId" in options ? (options.parentId ?? null) : (selectedStep?.id ?? null);
    const knownStepIds = new Set(sessionSteps.map((s) => s.id));
    setPending({ parentId, question: trimmed });
    setAskError(null);
    setAskFailure(null);
    setFollowHidden(true);
    setIdeasOpen(false);

    let sid = activeSessionId;
    try {
      if (!sid) {
        const createdSession = (
          await fetchExplore.createSession(projectId, {
            dataset_version_ids: activeVersionIds,
          })
        ).data;
        if (controller.signal.aborted) return;
        sid = createdSession.id;
        queryClient.setQueryData<ExploreSession[]>(exploreKeys.sessions(projectId), (prev) => [
          createdSession,
          ...(prev ?? []).filter((s) => s.id !== createdSession.id),
        ]);
        queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, createdSession.id), {
          session: createdSession,
          steps: [],
        });
        setCreatingNewSession(false);
        setSessionId(sid);
        setDraftVersionIds([]);
      }

      const step = (
        await fetchExplore.ask(projectId, sid, { question: trimmed, parent_step_id: parentId }, controller.signal)
      ).data;
      if (controller.signal.aborted) return;

      await invalidateExploreCaches(sid);

      if (canFollowUpStep(step)) {
        openStepTab(step);
      }
    } catch (error) {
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
        if (controller.signal.aborted) return;
        if (recovered) {
          queryClient.setQueryData<ExploreSessionDetail>(
            exploreKeys.session(projectId, targetSessionId),
            recovered.detail,
          );
          await invalidateExploreCaches(targetSessionId);
          if (canFollowUpStep(recovered.step)) {
            openStepTab(recovered.step);
          }
          return;
        }
      }

      setAskFailure({
        question: trimmed,
        parentId,
        error: describeExploreAskError(error, {
          phase: "ask",
          projectId,
          datasetId: errorDatasetId,
        }),
      });
    } finally {
      setPending(null);
    }
  };

  const stopAsk = () => {
    askAbortRef.current?.abort();
    setPending(null);
    void invalidateExploreCaches(activeSessionId);
  };

  const handleErrorAction = (action: StudioErrorAction) => {
    const failedAsk = askFailure;
    setAskError(null);
    setAskFailure(null);
    if (action.kind === "choose_data") {
      setPickerOpen(true);
    } else if (action.kind === "clear_parent") {
      setSelectedStepId(null);
    } else if (action.kind === "retry") {
      if (action.label === "Try again" && failedAsk?.question) {
        void ask(failedAsk.question, { parentId: failedAsk.parentId });
        return;
      }
      void queryClient.invalidateQueries({ queryKey: exploreKeys.sources(projectId) });
      void queryClient.invalidateQueries({ queryKey: exploreKeys.sessions(projectId) });
    }
  };

  const handleRenameSession = async (id: string, nextTitle: string) => {
    setBusy(true);
    try {
      await fetchExplore.updateSession(projectId, id, { title: nextTitle });
      await invalidateExploreCaches(id);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSession = async (id: string) => {
    setBusy(true);
    setAskError(null);
    try {
      await fetchExplore.deleteSession(projectId, id);
      await queryClient.invalidateQueries({ queryKey: exploreKeys.sessions(projectId) });
      if (id === activeSessionId) {
        resetSessionView(null, false);
      }
    } catch (error) {
      setAskError(describeStudioError(error, { phase: "ask", projectId, datasetId: errorDatasetId }));
    } finally {
      setBusy(false);
    }
  };

  const hasUnreadableSelected = resolvedSources.some((entry) => entry.source !== null && !entry.source.readable);
  const hasMultiSealedSelected = resolvedSources.some(
    (entry) => entry.source !== null && entry.source.sealed_in.length > 1,
  );
  const hasBrokenSource = hasUnreadableSelected || hasMultiSealedSelected;

  const sourcesError = useMemo(
    () => (sourcesQuery.error ? describeStudioError(sourcesQuery.error, { phase: "ask", projectId }) : null),
    [projectId, sourcesQuery.error],
  );

  const loadedAskFailure: ExploreAskFailure | null =
    askFailure ?? (askError ? { question: null, parentId: null, error: askError } : null);

  const formulatorUnavailable = askError?.code === "FORMULATOR_OFF" || askFailure?.error.code === "FORMULATOR_OFF";

  const entryComposerReason = deriveExploreComposerReason({
    canAsk,
    selectedCount: 1,
    hasUnreadableSelected: false,
    hasMultiSealedSelected: false,
    formulatorUnavailable,
  });

  const loadedComposerReason = deriveExploreComposerReason({
    canAsk,
    selectedCount: activeVersionIds.length,
    hasUnreadableSelected,
    hasMultiSealedSelected,
    formulatorUnavailable,
  });

  const contextLabel = formatExploreContextLabel(activeSources, selectedStep ? stepTitle(selectedStep) : null);
  const starterQuestions = useMemo(() => buildExploreStarterQuestions(starterInputs), [starterInputs]);
  const followUpSuggestions = useMemo(
    () => (selectedStep ? buildFollowUpSuggestions(selectedStep, schemaColumns) : starterQuestions),
    [selectedStep, schemaColumns, starterQuestions],
  );
  const showFollowUps =
    pending === null && canAsk && !loadedComposerReason && (selectedStep ? !followHidden : ideasOpen);

  const focusedTableVersionId = activeTab?.kind === "table" ? activeTab.id : null;

  if (datasetAccessDenied) {
    return <ExploreAccessDenied />;
  }

  if (sourcesQuery.isPending && sessionsQuery.isPending) {
    return <ExploreStudioSkeleton />;
  }

  const viewerPane = (
    <ExploreViewerPane
      projectId={projectId}
      tabs={viewerTabs}
      activeTab={activeTab}
      stepsById={stepsById}
      chainById={chainById}
      sourcesByVersion={sourcesByVersion}
      columnsByVersion={columnsByVersion}
      schemaColumns={schemaColumns}
      sourcesError={sourcesError}
      canAsk={canAsk}
      askDisabled={pending !== null || Boolean(loadedComposerReason)}
      onSelectTab={selectViewerTab}
      onCloseTab={closeViewerTab}
      onErrorAction={handleErrorAction}
      onAskQuestion={(question, parentStepId) => {
        setMobileViewerOpen(false);
        void ask(question, { parentId: parentStepId });
      }}
    />
  );

  const sessionControls = (
    <ExploreSessionControls
      sessions={sessionList}
      currentSession={currentSession}
      currentFirstQuestion={sessionSteps[0]?.question ?? null}
      draftCreatedAt={draftCreatedAt}
      canAsk={canAsk}
      busy={busy || pending !== null}
      onSelectSession={(nextId) => resetSessionView(nextId, false)}
      onNewSession={() => void handleCreateNewSession()}
      onRenameSession={handleRenameSession}
      onDeleteSession={handleDeleteSession}
    />
  );

  return (
    <section
      aria-label="Explore datasets"
      style={affectTheme}
      className="relative -m-4 flex h-[calc(100dvh-3rem)] min-h-[34rem] min-w-0 flex-col overflow-hidden bg-background md:-m-6"
    >
      {canAsk && (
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
      )}

      {!hasLoadedData ? (
        <ExploreEntryView
          projectId={projectId}
          sources={sources}
          sourcesLoading={sourcesQuery.isPending}
          sourcesError={sourcesError}
          loadedVersionIds={activeVersionIds}
          columnsByVersion={columnsByVersion}
          turns={entryTurns}
          ingestJobs={ingestJobs}
          canAsk={canAsk}
          busyVersionId={busyVersionId}
          busy={busy}
          onErrorAction={handleErrorAction}
          onShowDatasets={handleShowDatasets}
          onCompareDatasets={handleCompareDatasets}
          onWhatCanIAsk={handleWhatCanIAsk}
          onUploadFile={canUploadFiles ? openFilePicker : undefined}
          onImportFromConnection={canAsk ? openConnectionImport : undefined}
          onRetryIngest={handleRetryIngest}
          onDismissIngest={handleDismissIngest}
          onLoadVersion={handleLoadVersion}
          onRemoveVersion={handleRemoveVersion}
          sessionControls={sessionControls}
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
              running={busy}
              reason={entryComposerReason}
              error={askError}
              sources={sources}
              sourcesLoading={sourcesQuery.isPending}
              loadedVersionIds={activeVersionIds}
              columnsByVersion={columnsByVersion}
              busyVersionId={busyVersionId}
              pickerBusy={busy}
              pickerOpen={pickerOpen}
              onPickerOpenChange={setPickerOpen}
              canAsk={canAsk}
              onClearContext={() => undefined}
              onErrorAction={handleErrorAction}
              onLoadVersion={canAsk ? handleLoadVersion : undefined}
              onRemoveVersion={canAsk ? handleRemoveVersion : undefined}
              onUploadFile={canUploadFiles ? openFilePicker : undefined}
              onImportFromConnection={canAsk ? openConnectionImport : undefined}
              onTabPrompt={handleTabPrompt}
              onIdeaClick={handleWhatCanIAsk}
              onSubmit={handleEntrySubmit}
              onStop={() => undefined}
            />
          }
        />
      ) : (
        <div
          ref={splitContainerRef}
          className="explore-workspace-enter flex min-h-0 w-full min-w-0 flex-1 overflow-hidden"
        >
          <ExploreLeftPane
            style={{ "--explore-left-width": toExploreSplitCssWidth(splitRatio) } as CSSProperties}
            projectId={projectId}
            userId={userId}
            resolvedSources={resolvedSources}
            columnsByVersion={columnsByVersion}
            focusedTableVersionId={focusedTableVersionId}
            steps={sessionSteps}
            stepsLoading={stepsLoading}
            selectedStepId={selectedStep?.id ?? null}
            pending={pending}
            askFailure={loadedAskFailure}
            loadConfirmations={loadConfirmations}
            ingestJobs={ingestJobs}
            starterQuestions={starterQuestions}
            canAsk={canAsk}
            busy={busy}
            askDisabled={pending !== null || Boolean(loadedComposerReason)}
            hasBrokenSource={hasBrokenSource}
            onOpenTableTab={openTableTab}
            onAddMoreData={() => setPickerOpen(true)}
            onRemoveVersion={handleRemoveVersion}
            onSelectStep={openStepTab}
            onNewRootQuestion={() => setSelectedStepId(null)}
            onAskStarter={(question) => void ask(question, { parentId: null })}
            onRetryStep={(failedStep) => void ask(failedStep.question, { parentId: failedStep.parent_step_id })}
            onEditStep={(failedStep) => {
              setSelectedStepId(failedStep.parent_step_id);
              setEditRequest((current) => ({ id: (current?.id ?? 0) + 1, text: failedStep.question }));
            }}
            onAskErrorAction={handleErrorAction}
            onDismissAskFailure={() => {
              setAskError(null);
              setAskFailure(null);
            }}
            onRetryIngest={handleRetryIngest}
            onDismissIngest={handleDismissIngest}
            openTabCount={viewerTabs.length}
            onOpenMobileViewer={() => setMobileViewerOpen(true)}
            sessionControls={sessionControls}
            composer={
              <ExploreComposer
                variant="floating"
                projectId={projectId}
                contextLabel={contextLabel}
                hasSelectedStep={Boolean(selectedStep)}
                selectedStepNumber={selectedChainItem?.number ?? null}
                followUps={followUpSuggestions}
                showFollowUps={showFollowUps}
                onHideFollowUps={() => {
                  if (selectedStep) setFollowHidden(true);
                  else setIdeasOpen(false);
                }}
                running={pending !== null}
                reason={loadedComposerReason}
                error={null}
                editRequest={editRequest}
                sources={sources}
                sourcesLoading={sourcesQuery.isPending}
                loadedVersionIds={activeVersionIds}
                columnsByVersion={columnsByVersion}
                busyVersionId={busyVersionId}
                pickerBusy={busy}
                pickerOpen={pickerOpen}
                onPickerOpenChange={setPickerOpen}
                canAsk={canAsk}
                ideaActive={showFollowUps}
                onClearContext={() => setSelectedStepId(null)}
                onErrorAction={handleErrorAction}
                onLoadVersion={canAsk ? handleLoadVersion : undefined}
                onRemoveVersion={canAsk ? handleRemoveVersion : undefined}
                onUploadFile={canUploadFiles ? openFilePicker : undefined}
                onImportFromConnection={canAsk ? openConnectionImport : undefined}
                onIdeaClick={() => {
                  if (selectedStep) setFollowHidden((hidden) => !hidden);
                  else setIdeasOpen((open) => !open);
                }}
                onSubmit={(question) => void ask(question)}
                onStop={stopAsk}
              />
            }
          />

          <hr
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="Resize workspace and viewer panes"
            aria-valuemin={Math.round(EXPLORE_LEFT_MIN_RATIO * 100)}
            aria-valuemax={Math.round(EXPLORE_LEFT_MAX_RATIO * 100)}
            aria-valuenow={Math.round(splitRatio * 100)}
            title="Drag to resize · Double-click to reset"
            onPointerDown={handleResizePointerDown}
            onDoubleClick={handleResizeReset}
            onKeyDown={handleResizeKeyDown}
            className="relative m-0 hidden h-full w-1.5 shrink-0 cursor-col-resize select-none items-center justify-center border-0 bg-transparent outline-none after:block after:h-full after:w-px after:bg-border after:transition-colors hover:bg-primary/10 hover:after:bg-primary/60 focus-visible:bg-primary/15 focus-visible:after:bg-primary lg:flex"
          />

          <main
            aria-label="Explore viewer"
            className="hidden min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-muted/20 lg:flex"
          >
            {viewerPane}
          </main>
        </div>
      )}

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

      <Sheet open={mobileViewerOpen} onOpenChange={setMobileViewerOpen}>
        <SheetContent side="right" className="flex w-[min(94vw,42rem)] flex-col gap-0 p-0 sm:max-w-2xl">
          <SheetHeader className="border-b px-4 py-3">
            <SheetTitle className="text-sm">Viewer</SheetTitle>
            <SheetDescription className="sr-only">Active result chart, table, and source data viewer.</SheetDescription>
          </SheetHeader>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{viewerPane}</div>
        </SheetContent>
      </Sheet>
    </section>
  );
}
