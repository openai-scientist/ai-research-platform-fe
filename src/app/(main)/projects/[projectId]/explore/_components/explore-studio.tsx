"use client";

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useQueries, useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { Lock, Sparkles, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useDatasetsQuery } from "@/hooks/use-datasets-query";
import {
  type ExploreSessionsQueryResult,
  exploreKeys,
  legacyThreadToSession,
  useExploreSessionQuery,
  useExploreSessionsQuery,
  useExploreSourcesQuery,
  useExploreThreadQuery,
} from "@/hooks/use-explore";
import { useProjectAccess } from "@/hooks/use-project-access";
import type { SchemaColumn } from "@/lib/api/services/fetch-data-ask";
import { fetchDatasets } from "@/lib/api/services/fetch-datasets";
import { type ExploreSource, type ExploreStep, fetchExplore } from "@/lib/api/services/fetch-explore";
import type { ProjectItem } from "@/lib/api/services/fetch-project";

import { affectTheme } from "../../workspaces/_components/data-studio/affect-theme";
import {
  describeStudioError,
  type StudioErrorAction,
  type StudioInlineError,
} from "../../workspaces/_components/data-studio/data-studio-errors";
import { StudioErrorAlert } from "../../workspaces/_components/data-studio/studio-error-alert";
import { useCanWrite } from "../../workspaces/_components/use-can-write";
import { ExploreComposer } from "./explore-composer";
import { ExploreDataPanel } from "./explore-data-panel";
import { type EntryChatTurn, ExploreEntryView } from "./explore-entry-view";
import { ExploreHeader } from "./explore-header";
import {
  buildExploreStarterQuestions,
  buildFollowUpSuggestions,
  buildSessionExportPayload,
  buildThreadChain,
  deriveExploreComposerReason,
  formatExploreContextLabel,
  groupExploreSources,
  isExploreAccessDenied,
  isSourceSelectable,
  MAX_EXPLORE_SOURCES,
  resolveExploreLayoutState,
  resolveThreadSources,
  sessionExportFileName,
  sessionLabel,
  stepTitle,
  toggleSourceSelection,
} from "./explore-model";
import { ExploreSourcePickerDialog } from "./explore-source-picker";
import { ExploreThreadRail, type PendingExploreStep } from "./explore-thread-rail";
import { StepResult } from "./step-result";
import { canFollowUpStep, resolveFollowUpStep } from "./thread-tree";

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
 * Project Explore page styled after Microsoft Data Formulator:
 * - Slim top bar: `Explore / Analysis session · 17:19 9 Dec ▾` session switcher + Export
 * - Entry state (no data loaded): centred empty prompt + centred composer (Tab / suggestions / @ / paperclip)
 * - Loaded state (1–5 dataset versions): workspace slides in from the left (session tables with expandable columns +
 *   current result view with chart/encoding shelf/Code/PNG/CSV/table/explanation/rows_hidden), while the conversation
 *   and thread rail occupy the right column.
 * - ~500px mobile: full-width chat/thread rail; workspace opens as a left-side Sheet.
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
  const sessionList = sessionsQuery.data?.sessions ?? [];
  const compatMode = sessionsQuery.data?.compatMode ?? false;
  const compatThreads = sessionsQuery.data?.compatThreads ?? [];

  // Draft session mode is active when starting a fresh session or arriving via ?version=<id>.
  const [creatingNewSession, setCreatingNewSession] = useState<boolean>(() => Boolean(initialVersionId));
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [draftVersionIds, setDraftVersionIds] = useState<string[]>(() => (initialVersionId ? [initialVersionId] : []));
  const [draftCreatedAt, setDraftCreatedAt] = useState<string>("");

  // Populate draft session timestamp on client mount to avoid SSR/client timezone hydration mismatch.
  useEffect(() => {
    setDraftCreatedAt((current) => current || new Date().toISOString());
  }, []);

  // Threads live inside the active session.
  const [creatingNewThread, setCreatingNewThread] = useState<boolean>(false);
  const [threadId, setThreadId] = useState<string | null>(null);

  // Pick the most recent session automatically on initial load unless starting a new session.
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
    canReadDatasets && !compatMode && Boolean(activeSessionId),
  );

  const currentSession =
    sessionDetailQuery.data?.session ?? sessionList.find((item) => item.id === activeSessionId) ?? null;

  const sessionThreads = useMemo(() => {
    if (!activeSessionId) return [];
    if (compatMode) {
      const match = compatThreads.find((item) => item.id === activeSessionId);
      return match ? [match] : [];
    }
    return sessionDetailQuery.data?.threads ?? [];
  }, [activeSessionId, compatMode, compatThreads, sessionDetailQuery.data?.threads]);

  // Pick the most recent thread inside the active session unless creating a new thread.
  useEffect(() => {
    if (!activeSessionId || creatingNewThread) return;
    if (threadId === null && sessionThreads.length > 0) {
      setThreadId(sessionThreads[0].id);
    } else if (
      threadId !== null &&
      (compatMode || sessionDetailQuery.isSuccess) &&
      !sessionThreads.some((item) => item.id === threadId)
    ) {
      setThreadId(sessionThreads[0]?.id ?? null);
    }
  }, [activeSessionId, compatMode, creatingNewThread, sessionDetailQuery.isSuccess, sessionThreads, threadId]);

  const activeThreadId = creatingNewThread || !activeSessionId ? null : threadId;
  const threadQuery = useExploreThreadQuery(projectId, activeThreadId, canReadDatasets);
  const currentThread = threadQuery.data?.thread ?? sessionThreads.find((item) => item.id === activeThreadId) ?? null;
  const steps = activeThreadId ? (threadQuery.data?.steps ?? []) : [];

  const datasetAccessDenied = isExploreAccessDenied({
    canReadRawDatasets: access.context?.permissions.can_read_raw_datasets,
    errors: [sourcesQuery.error, sessionsQuery.error, sessionDetailQuery.error, threadQuery.error],
  });

  // Active dataset_version_ids belong to the session (or draft when creating a new session).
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

  // Fetch version metadata only for selected datasets whose version isn't already in latestColumnsByVersion.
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

  const columnsLoading = datasetsQuery.isPending || olderVersionQueries.some((query) => query.isPending);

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

  // Step selection, tabs, entry conversation turns, and mobile workspace Sheet
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [openTabIds, setOpenTabIds] = useState<string[]>([]);
  const [followHidden, setFollowHidden] = useState(false);
  const [ideasOpen, setIdeasOpen] = useState(false);
  const [pending, setPending] = useState<PendingExploreStep | null>(null);
  const [busy, setBusy] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [mobileWorkspaceOpen, setMobileWorkspaceOpen] = useState(false);
  const [entryTurns, setEntryTurns] = useState<EntryChatTurn[]>([]);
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
      setMobileWorkspaceOpen(false);
    }
  }, [hasLoadedData]);

  // Auto-select latest answered step when opening an existing thread with steps.
  const prevLoadedThreadRef = useRef<string | null>(null);
  useEffect(() => {
    if (!activeThreadId || !threadQuery.isSuccess) return;
    if (prevLoadedThreadRef.current === activeThreadId) return;
    prevLoadedThreadRef.current = activeThreadId;
    const latestOk = [...steps].reverse().find((step) => canFollowUpStep(step)) ?? null;
    if (latestOk) {
      setSelectedStepId(latestOk.id);
      setOpenTabIds([latestOk.id]);
      setFollowHidden(false);
    } else {
      setSelectedStepId(null);
      setOpenTabIds([]);
    }
  }, [activeThreadId, steps, threadQuery.isSuccess]);

  const chainItems = useMemo(() => buildThreadChain(steps), [steps]);
  const chainById = useMemo(() => new Map(chainItems.map((item) => [item.step.id, item])), [chainItems]);

  const selectedStep = useMemo(() => resolveFollowUpStep(steps, selectedStepId), [steps, selectedStepId]);
  const selectedChainItem = selectedStep ? (chainById.get(selectedStep.id) ?? null) : null;

  const resetThreadSelection = useCallback((nextThreadId: string | null, startNewThread = false) => {
    setCreatingNewThread(startNewThread);
    setThreadId(nextThreadId);
    setSelectedStepId(null);
    setOpenTabIds([]);
    setFollowHidden(false);
    setIdeasOpen(false);
    setAskError(null);
    prevLoadedThreadRef.current = null;
  }, []);

  const resetSessionView = useCallback(
    (nextSessionId: string | null, startNewSession = false) => {
      setCreatingNewSession(startNewSession);
      setSessionId(nextSessionId);
      setEntryTurns([]);
      if (startNewSession) {
        setDraftVersionIds([]);
        setDraftCreatedAt(new Date().toISOString());
      }
      resetThreadSelection(null, false);
    },
    [resetThreadSelection],
  );

  const openStep = useCallback((step: ExploreStep) => {
    if (!canFollowUpStep(step)) return;
    setSelectedStepId(step.id);
    setFollowHidden(false);
    setIdeasOpen(false);
    setOpenTabIds((current) => (current.includes(step.id) ? current : [...current, step.id]));
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches) {
      setMobileWorkspaceOpen(true);
    }
  }, []);

  const closeTab = useCallback(
    (stepId: string) => {
      setOpenTabIds((current) => {
        const next = current.filter((id) => id !== stepId);
        if (selectedStepId === stepId) {
          setSelectedStepId(next[next.length - 1] ?? null);
        }
        return next;
      });
    },
    [selectedStepId],
  );

  // Pick a relevant datasetId for "Upload again" links if a DATASET_FILE_MISSING / PARENT_UNREADABLE error occurs.
  const errorDatasetId = useMemo(() => {
    const missingSource = activeSources.find(
      (src) => !src.readable && (src.reason === "DATASET_FILE_MISSING" || src.reason === "PARENT_UNREADABLE"),
    );
    if (missingSource) return missingSource.dataset_id;
    return activeSources.length === 1 ? activeSources[0].dataset_id : null;
  }, [activeSources]);

  const invalidateExploreCaches = useCallback(
    async (sid: string | null, tid: string | null) => {
      const jobs: Promise<unknown>[] = [
        queryClient.invalidateQueries({ queryKey: exploreKeys.sessions(projectId) }),
        queryClient.invalidateQueries({ queryKey: exploreKeys.threads(projectId) }),
      ];
      if (sid && !compatMode) {
        jobs.push(queryClient.invalidateQueries({ queryKey: exploreKeys.session(projectId, sid) }));
      }
      if (tid) {
        jobs.push(queryClient.invalidateQueries({ queryKey: exploreKeys.thread(projectId, tid) }));
      }
      await Promise.all(jobs);
    },
    [compatMode, projectId, queryClient],
  );

  const handleSaveSessionSources = async (versionIds: string[]) => {
    if (!canAsk || versionIds.length === 0) return;
    setAskError(null);
    setBusy(true);
    try {
      if (!activeSessionId) {
        if (compatMode) {
          const created = (await fetchExplore.createThread(projectId, { dataset_version_ids: versionIds })).data;
          const compatSession = legacyThreadToSession(created);
          queryClient.setQueryData<ExploreSessionsQueryResult>(exploreKeys.sessions(projectId), (prev) => ({
            sessions: [compatSession, ...(prev?.sessions ?? []).filter((s) => s.id !== compatSession.id)],
            compatMode: true,
            compatThreads: [created, ...(prev?.compatThreads ?? []).filter((t) => t.id !== created.id)],
          }));
          setCreatingNewSession(false);
          setSessionId(created.id);
          setCreatingNewThread(false);
          setThreadId(created.id);
          setDraftVersionIds([]);
          setEntryTurns([]);
          await invalidateExploreCaches(created.id, created.id);
        } else {
          const created = (await fetchExplore.createSession(projectId, { dataset_version_ids: versionIds })).data;
          queryClient.setQueryData<ExploreSessionsQueryResult>(exploreKeys.sessions(projectId), (prev) => ({
            sessions: [created, ...(prev?.sessions ?? []).filter((s) => s.id !== created.id)],
            compatMode: false,
            compatThreads: prev?.compatThreads ?? [],
          }));
          queryClient.setQueryData(exploreKeys.session(projectId, created.id), {
            session: created,
            threads: [],
          });
          setCreatingNewSession(false);
          setSessionId(created.id);
          setCreatingNewThread(false);
          setThreadId(null);
          setDraftVersionIds([]);
          setEntryTurns([]);
          await invalidateExploreCaches(created.id, null);
        }
        setPickerOpen(false);
        return;
      }

      if (compatMode) {
        const updated = (
          await fetchExplore.updateThread(projectId, activeSessionId, { dataset_version_ids: versionIds })
        ).data;
        const compatSession = legacyThreadToSession(updated);
        queryClient.setQueryData<ExploreSessionsQueryResult>(exploreKeys.sessions(projectId), (prev) =>
          prev
            ? {
                ...prev,
                sessions: prev.sessions.map((s) => (s.id === compatSession.id ? compatSession : s)),
                compatThreads: prev.compatThreads.map((t) => (t.id === updated.id ? updated : t)),
              }
            : prev,
        );
      } else {
        const updated = (
          await fetchExplore.updateSession(projectId, activeSessionId, { dataset_version_ids: versionIds })
        ).data;
        queryClient.setQueryData<ExploreSessionsQueryResult>(exploreKeys.sessions(projectId), (prev) =>
          prev
            ? {
                ...prev,
                sessions: prev.sessions.map((s) => (s.id === updated.id ? updated : s)),
              }
            : prev,
        );
      }
      setEntryTurns([]);
      await invalidateExploreCaches(activeSessionId, activeThreadId);
      setPickerOpen(false);
    } catch (error) {
      setAskError(
        describeStudioError(error, {
          phase: "ask",
          projectId,
          datasetId: errorDatasetId,
        }),
      );
      setPickerOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const handleQuickAddSource = (source: ExploreSource) => {
    if (!canAsk || activeVersionIds.includes(source.version_id)) return;
    const nextIds = toggleSourceSelection(activeVersionIds, source);
    if (nextIds.length > activeVersionIds.length) {
      void handleSaveSessionSources(nextIds);
    }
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

      const lower = trimmed.toLowerCase();
      const matched = groupExploreSources(sources)
        .map((group) => group.primary)
        .filter((src) => isSourceSelectable(src) && lower.includes(src.dataset_name.toLowerCase()))
        .slice(0, MAX_EXPLORE_SOURCES)
        .map((src) => src.version_id);

      appendEntryTurn({
        userPrompt: trimmed,
        kind: "sources",
        assistantText:
          matched.length > 0
            ? "I matched these datasets from your request. Confirm below to load them into this session:"
            : "Choose one or more datasets from this project to load into this session first:",
        preselectedVersionIds: matched,
      });
    },
    [appendEntryTurn, sources],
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
      let tid = activeThreadId;

      if (compatMode) {
        if (!tid) {
          const created = (
            await fetchExplore.createThread(projectId, {
              dataset_version_ids: activeVersionIds,
            })
          ).data;
          if (controller.signal.aborted) return;
          sid = created.id;
          tid = created.id;
          prevLoadedThreadRef.current = tid;
          setCreatingNewSession(false);
          setSessionId(sid);
          setCreatingNewThread(false);
          setThreadId(tid);
          setDraftVersionIds([]);
        }
      } else {
        if (!sid) {
          const createdSession = (
            await fetchExplore.createSession(projectId, {
              dataset_version_ids: activeVersionIds,
            })
          ).data;
          if (controller.signal.aborted) return;
          sid = createdSession.id;
          setCreatingNewSession(false);
          setSessionId(sid);
          setDraftVersionIds([]);
        }
        if (!tid) {
          const createdThread = (await fetchExplore.createSessionThread(projectId, sid)).data;
          if (controller.signal.aborted) return;
          tid = createdThread.id;
          prevLoadedThreadRef.current = tid;
          setCreatingNewThread(false);
          setThreadId(tid);
        }
      }

      const step = (
        await fetchExplore.ask(projectId, tid, { question: trimmed, parent_step_id: parentId }, controller.signal)
      ).data;
      if (controller.signal.aborted) return;

      await invalidateExploreCaches(sid, tid);

      if (canFollowUpStep(step)) {
        setSelectedStepId(step.id);
        setOpenTabIds((current) => (current.includes(step.id) ? current : [...current, step.id]));
        setFollowHidden(false);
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
    void invalidateExploreCaches(activeSessionId, activeThreadId);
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
      if (compatMode) {
        await fetchExplore.updateThread(projectId, id, { title: nextTitle });
      } else {
        await fetchExplore.updateSession(projectId, id, { title: nextTitle });
      }
      await invalidateExploreCaches(id, activeThreadId);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSession = async (id: string) => {
    setBusy(true);
    setAskError(null);
    try {
      if (compatMode) {
        await fetchExplore.deleteThread(projectId, id);
      } else {
        await fetchExplore.deleteSession(projectId, id);
      }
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
      activeThread: currentThread,
      steps,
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

  const sourcesError = useMemo(
    () => (sourcesQuery.error ? describeStudioError(sourcesQuery.error, { phase: "ask", projectId }) : null),
    [projectId, sourcesQuery.error],
  );

  // In entry state, allow typing/Tab to ask about datasets unless read-only or FORMULATOR_OFF.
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

  const openTabs = openTabIds.flatMap((id) => {
    const item = chainById.get(id);
    return item && canFollowUpStep(item.step) ? [item] : [];
  });

  const resultTabs = (
    <div role="tablist" aria-label="Open results" className="flex min-w-0 items-center gap-1 overflow-x-auto">
      {openTabs.map((item) => {
        const active = item.step.id === selectedStep?.id;
        return (
          <div
            key={item.step.id}
            className={cn(
              "inline-flex h-7 shrink-0 items-center gap-1 rounded-md pr-1 pl-2.5 text-xs transition-colors",
              active
                ? "bg-muted font-medium text-foreground"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
            )}
          >
            <button
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => openStep(item.step)}
              className="max-w-44 cursor-pointer truncate whitespace-nowrap text-left outline-none focus-visible:underline"
            >
              {item.title}
            </button>
            <button
              type="button"
              aria-label={`Close ${item.title}`}
              onClick={() => closeTab(item.step.id)}
              className="inline-flex size-4.5 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
            >
              <X className="size-3" />
            </button>
          </div>
        );
      })}
    </div>
  );

  if (datasetAccessDenied) {
    return <ExploreAccessDenied />;
  }

  if (sourcesQuery.isPending && sessionsQuery.isPending) {
    return <ExploreStudioSkeleton />;
  }

  const workspaceContent: ReactNode = (
    <div className="flex min-h-0 flex-1 flex-col bg-muted/25">
      <ExploreDataPanel
        projectId={projectId}
        resolvedSources={resolvedSources}
        columnsByVersion={columnsByVersion}
        columnsLoading={columnsLoading}
        canAsk={canAsk}
        busy={busy || pending !== null}
        hasActiveResult={Boolean(selectedStep && selectedChainItem)}
        onManageData={() => setPickerOpen(true)}
      />

      {selectedStep && selectedChainItem ? (
        <StepResult
          key={selectedStep.id}
          step={selectedStep}
          stepNumber={selectedChainItem.number}
          parentNumber={selectedChainItem.parentNumber}
          tabs={resultTabs}
          schemaColumns={schemaColumns}
          canWrite={canAsk}
          askDisabled={pending !== null || Boolean(loadedComposerReason)}
          onAskSuggestion={(suggestion) => {
            setMobileWorkspaceOpen(false);
            void ask(suggestion, { parentId: selectedStep.id });
          }}
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-background">
          <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-5 py-8 sm:px-8">
            {sourcesError && <StudioErrorAlert error={sourcesError} onAction={handleErrorAction} />}

            <div className="flex flex-col gap-1.5">
              <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 font-medium text-[11px] text-muted-foreground">
                <Sparkles className="size-3" aria-hidden="true" />
                Ready to explore
              </span>
              <h2 className="font-semibold text-foreground text-lg tracking-tight">Ask anything about your data</h2>
              <p className="max-w-[58ch] text-muted-foreground text-xs leading-relaxed">
                Answers are exploratory and stay outside every workflow. Sealed versions read only their exploration
                rows and record each answer as a study look.
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <h3 className="font-medium text-muted-foreground text-xs">Starter questions</h3>
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                {starterQuestions.map((question) => (
                  <Button
                    key={question}
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!canAsk || Boolean(loadedComposerReason) || pending !== null}
                    onClick={() => {
                      setMobileWorkspaceOpen(false);
                      void ask(question, { parentId: null });
                    }}
                    className="h-auto justify-start whitespace-normal rounded-xl bg-card px-3.5 py-2 text-left font-normal text-xs leading-snug"
                  >
                    {question}
                  </Button>
                ))}
              </div>
              {!canAsk && (
                <p className="text-muted-foreground text-xs">
                  You have read-only access. Switch between threads to review saved results.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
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
        tableCount={resolvedSources.length}
        hasLoadedData={hasLoadedData}
        canAsk={canAsk}
        busy={busy || pending !== null}
        onSelectSession={(nextId) => resetSessionView(nextId, false)}
        onNewSession={() => resetSessionView(null, true)}
        onRenameSession={handleRenameSession}
        onDeleteSession={handleDeleteSession}
        onOpenMobileWorkspace={() => setMobileWorkspaceOpen(true)}
        onExportSession={hasLoadedData ? handleExportSession : undefined}
      />

      {!hasLoadedData ? (
        <ExploreEntryView
          projectId={projectId}
          sources={sources}
          sourcesLoading={sourcesQuery.isPending}
          sourcesError={sourcesError}
          turns={entryTurns}
          canAsk={canAsk}
          saving={busy}
          onErrorAction={handleErrorAction}
          onShowDatasets={handleShowDatasets}
          onCompareDatasets={handleCompareDatasets}
          onWhatCanIAsk={handleWhatCanIAsk}
          onLoadSources={handleSaveSessionSources}
          composer={
            <ExploreComposer
              variant="entry"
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
              loadedVersionIds={activeVersionIds}
              onClearContext={() => undefined}
              onErrorAction={handleErrorAction}
              onOpenSourcePicker={canAsk ? () => setPickerOpen(true) : undefined}
              onQuickAddSource={canAsk ? handleQuickAddSource : undefined}
              onTabPrompt={handleTabPrompt}
              onIdeaClick={handleWhatCanIAsk}
              onSubmit={handleEntrySubmit}
              onStop={() => undefined}
            />
          }
        />
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Desktop: Workspace slides in from the left when the session has data */}
          <main
            aria-label="Explore workspace"
            className="explore-workspace-enter hidden min-h-0 min-w-0 flex-1 flex-col lg:flex"
          >
            {workspaceContent}
          </main>

          {/* Desktop right column / Mobile full-width conversation & thread rail */}
          <ExploreThreadRail
            projectId={projectId}
            userId={userId}
            resolvedSources={resolvedSources}
            threads={sessionThreads}
            threadId={activeThreadId}
            steps={steps}
            loading={
              sessionsQuery.isPending ||
              (!compatMode && activeSessionId !== null && sessionDetailQuery.isPending) ||
              (activeThreadId !== null && threadQuery.isPending)
            }
            canAsk={canAsk}
            selectedStepId={selectedStep?.id ?? null}
            pending={pending}
            busy={busy}
            onOpenAddData={() => setPickerOpen(true)}
            onSelectSource={() => setSelectedStepId(null)}
            onSelectThread={(nextId) => resetThreadSelection(nextId, false)}
            onNewThread={() => resetThreadSelection(null, true)}
            onRenameThread={async (id, nextTitle) => {
              setBusy(true);
              try {
                await fetchExplore.updateThread(projectId, id, { title: nextTitle });
                await invalidateExploreCaches(activeSessionId, id);
              } finally {
                setBusy(false);
              }
            }}
            onDeleteThread={async (id) => {
              setBusy(true);
              setAskError(null);
              try {
                await fetchExplore.deleteThread(projectId, id);
                await invalidateExploreCaches(activeSessionId, null);
                if (compatMode && id === activeSessionId) {
                  resetSessionView(null, false);
                } else if (id === activeThreadId) {
                  resetThreadSelection(null, false);
                }
              } catch (error) {
                setAskError(describeStudioError(error, { phase: "ask", projectId, datasetId: errorDatasetId }));
              } finally {
                setBusy(false);
              }
            }}
            onSelectStep={openStep}
            onRetryStep={(failedStep) => void ask(failedStep.question, { parentId: failedStep.parent_step_id })}
            onEditStep={(failedStep) => {
              setSelectedStepId(failedStep.parent_step_id);
              setEditRequest((current) => ({ id: (current?.id ?? 0) + 1, text: failedStep.question }));
            }}
            composer={
              <ExploreComposer
                variant="rail"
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
                loadedVersionIds={activeVersionIds}
                ideaActive={showFollowUps}
                onClearContext={() => setSelectedStepId(null)}
                onErrorAction={handleErrorAction}
                onOpenSourcePicker={canAsk ? () => setPickerOpen(true) : undefined}
                onQuickAddSource={canAsk ? handleQuickAddSource : undefined}
                onNewThread={canAsk ? () => resetThreadSelection(null, true) : undefined}
                onIdeaClick={() => {
                  if (selectedStep) setFollowHidden((hidden) => !hidden);
                  else setIdeasOpen((open) => !open);
                }}
                onSubmit={(question) => void ask(question)}
                onStop={stopAsk}
              />
            }
          />
        </div>
      )}

      {/* Mobile (~500px): Workspace opens as a Sheet from the left */}
      <Sheet open={mobileWorkspaceOpen} onOpenChange={setMobileWorkspaceOpen}>
        <SheetContent side="left" className="flex w-[min(92vw,36rem)] flex-col gap-0 p-0 sm:max-w-xl">
          <SheetHeader className="border-b px-4 py-3">
            <SheetTitle className="text-sm">Workspace</SheetTitle>
            <SheetDescription className="sr-only">
              Loaded datasets and active result for the current analysis session.
            </SheetDescription>
          </SheetHeader>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{workspaceContent}</div>
        </SheetContent>
      </Sheet>

      {canAsk && (
        <ExploreSourcePickerDialog
          projectId={projectId}
          open={pickerOpen}
          sources={sources}
          loading={sourcesQuery.isPending}
          initialSelectedIds={activeVersionIds}
          saving={busy}
          onOpenChange={setPickerOpen}
          onSave={handleSaveSessionSources}
        />
      )}
    </section>
  );
}
