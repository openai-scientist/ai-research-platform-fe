"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useQueries, useQueryClient } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { toast } from "sonner";

import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useDatasetsQuery } from "@/hooks/use-datasets-query";
import {
  exploreKeys,
  useExploreSessionQuery,
  useExploreSessionsQuery,
  useExploreSourcesQuery,
} from "@/hooks/use-explore";
import { useProjectAccess } from "@/hooks/use-project-access";
import type { SchemaColumn } from "@/lib/api/services/fetch-data-ask";
import { fetchDatasets } from "@/lib/api/services/fetch-datasets";
import {
  type ExploreSession,
  type ExploreSessionDetail,
  type ExploreSource,
  type ExploreStep,
  fetchExplore,
} from "@/lib/api/services/fetch-explore";
import type { ProjectItem } from "@/lib/api/services/fetch-project";

import { affectTheme } from "../../workspaces/_components/data-studio/affect-theme";
import {
  describeStudioError,
  type StudioErrorAction,
  type StudioInlineError,
} from "../../workspaces/_components/data-studio/data-studio-errors";
import { useCanWrite } from "../../workspaces/_components/use-can-write";
import { ExploreComposer } from "./explore-composer";
import { type EntryChatTurn, ExploreEntryView } from "./explore-entry-view";
import { ExploreHeader } from "./explore-header";
import { ExploreLeftPane } from "./explore-left-pane";
import {
  buildExploreStarterQuestions,
  buildFollowUpSuggestions,
  buildSessionExportPayload,
  buildThreadChain,
  deriveExploreComposerReason,
  type ExploreLoadConfirmation,
  formatExploreContextLabel,
  formatLoadedConfirmation,
  isExploreAccessDenied,
  type PendingExploreStep,
  resolveExploreLayoutState,
  resolveThreadSources,
  sessionExportFileName,
  sessionLabel,
  stepTitle,
  toggleSourceSelection,
} from "./explore-model";
import { ExploreViewerPane, type ViewerTabItem } from "./explore-viewer-pane";
import { canFollowUpStep } from "./thread-tree";

import "./explore.css";

export function ExploreAccessDenied() {
  return (
    <section
      aria-label="Explore datasets"
      className="-m-4 flex min-h-[34rem] min-w-0 flex-1 items-center justify-center bg-background p-6 md:-m-6 lg:h-[calc(100dvh-3rem)]"
    >
      <Empty className="max-w-md border bg-card">
        <EmptyHeader>
          <Lock className="size-8 text-muted-foreground" aria-hidden="true" />
          <EmptyTitle>You do not have access to the datasets</EmptyTitle>
          <EmptyDescription>
            Project Explore reads the project&apos;s datasets, which are hidden from your current role.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </section>
  );
}

export function ExploreStudioSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading Explore"
      className="-m-4 flex min-h-[34rem] min-w-0 flex-col overflow-hidden bg-background md:-m-6 lg:h-[calc(100dvh-3rem)]"
    >
      <div className="flex h-11 shrink-0 items-center justify-between border-b px-4">
        <Skeleton className="h-5 w-52" />
        <Skeleton className="h-6 w-16" />
      </div>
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
 * - Slim top bar: `Explore / Analysis session · HH:mm D MMM ▾` + icon-only `+` New session + Export
 * - Entry state (no data loaded): centred empty prompt + centred bottom composer with inline table previews
 * - Loaded state (two-pane layout):
 *   - LEFT pane (~half width): collapsible `WORKSPACE` tree, starter questions (before first question),
 *     unified conversation chain with inline `WorkingNode` loading state and branches, and floating composer.
 * - RIGHT pane (~half width): closable viewer tabs for opened charts/results (`StepResult`) and source tables,
 *   or one quiet line ("Select a table or a chart to open it here") when empty.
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
  const [askError, setAskError] = useState<StudioInlineError | null>(null);
  const [editRequest, setEditRequest] = useState<{ id: number; text: string } | null>(null);
  const askAbortRef = useRef<AbortController | null>(null);
  const turnSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      askAbortRef.current?.abort();
    };
  }, []);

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
    setEntryTurns([]);
    setLoadConfirmations([]);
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
    setPending({ parentId, question: trimmed });
    setAskError(null);
    setFollowHidden(true);
    setIdeasOpen(false);

    try {
      let sid = activeSessionId;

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
      setAskError(
        describeStudioError(error, {
          phase: "ask",
          projectId,
          datasetId: errorDatasetId,
        }),
      );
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
    setAskError(null);
    if (action.kind === "choose_data") {
      setPickerOpen(true);
    } else if (action.kind === "clear_parent") {
      setSelectedStepId(null);
    } else if (action.kind === "retry") {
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

  const handleExportSession = () => {
    const payload = buildSessionExportPayload({
      projectId,
      session: currentSession,
      sources: activeSources,
      steps: sessionSteps,
    });
    const fileName = sessionExportFileName(sessionLabel(currentSession));
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
    toast.success("Session exported", { description: fileName });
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

  const entryComposerReason = deriveExploreComposerReason({
    canAsk,
    selectedCount: 1,
    hasUnreadableSelected: false,
    hasMultiSealedSelected: false,
    formulatorUnavailable: askError?.code === "FORMULATOR_OFF",
  });

  const loadedComposerReason = deriveExploreComposerReason({
    canAsk,
    selectedCount: activeVersionIds.length,
    hasUnreadableSelected,
    hasMultiSealedSelected,
    formulatorUnavailable: askError?.code === "FORMULATOR_OFF",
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

  return (
    <section
      aria-label="Explore datasets"
      style={affectTheme}
      className="-m-4 flex h-[calc(100dvh-3rem)] min-h-[34rem] min-w-0 flex-col overflow-hidden bg-background md:-m-6"
    >
      <ExploreHeader
        sessions={sessionList}
        currentSession={currentSession}
        draftCreatedAt={draftCreatedAt}
        openTabCount={viewerTabs.length}
        hasLoadedData={hasLoadedData}
        canAsk={canAsk}
        busy={busy || pending !== null}
        onSelectSession={(nextId) => resetSessionView(nextId, false)}
        onNewSession={() => void handleCreateNewSession()}
        onRenameSession={handleRenameSession}
        onDeleteSession={handleDeleteSession}
        onOpenMobileViewer={() => setMobileViewerOpen(true)}
        onExportSession={hasLoadedData ? handleExportSession : undefined}
      />

      {!hasLoadedData ? (
        <ExploreEntryView
          projectId={projectId}
          sources={sources}
          sourcesLoading={sourcesQuery.isPending}
          sourcesError={sourcesError}
          loadedVersionIds={activeVersionIds}
          columnsByVersion={columnsByVersion}
          turns={entryTurns}
          canAsk={canAsk}
          busyVersionId={busyVersionId}
          busy={busy}
          onErrorAction={handleErrorAction}
          onShowDatasets={handleShowDatasets}
          onCompareDatasets={handleCompareDatasets}
          onWhatCanIAsk={handleWhatCanIAsk}
          onLoadVersion={handleLoadVersion}
          onRemoveVersion={handleRemoveVersion}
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
              onTabPrompt={handleTabPrompt}
              onIdeaClick={handleWhatCanIAsk}
              onSubmit={handleEntrySubmit}
              onStop={() => undefined}
            />
          }
        />
      ) : (
        <div className="explore-workspace-enter flex min-h-0 flex-1 overflow-hidden">
          <ExploreLeftPane
            projectId={projectId}
            userId={userId}
            resolvedSources={resolvedSources}
            columnsByVersion={columnsByVersion}
            focusedTableVersionId={focusedTableVersionId}
            steps={sessionSteps}
            stepsLoading={stepsLoading}
            selectedStepId={selectedStep?.id ?? null}
            pending={pending}
            loadConfirmations={loadConfirmations}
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
                error={askError}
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
                onIdeaClick={() => {
                  if (selectedStep) setFollowHidden((hidden) => !hidden);
                  else setIdeasOpen((open) => !open);
                }}
                onSubmit={(question) => void ask(question)}
                onStop={stopAsk}
              />
            }
          />

          <main aria-label="Explore viewer" className="hidden min-h-0 min-w-0 flex-1 flex-col bg-muted/20 lg:flex">
            {viewerPane}
          </main>
        </div>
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
