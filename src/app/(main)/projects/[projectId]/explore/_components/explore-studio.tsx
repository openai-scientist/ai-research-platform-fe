"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useQueries, useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { Lock, Sparkles, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useDatasetsQuery } from "@/hooks/use-datasets-query";
import {
  exploreKeys,
  useExploreSourcesQuery,
  useExploreThreadQuery,
  useExploreThreadsQuery,
} from "@/hooks/use-explore";
import { useProjectAccess } from "@/hooks/use-project-access";
import type { SchemaColumn } from "@/lib/api/services/fetch-data-ask";
import { fetchDatasets } from "@/lib/api/services/fetch-datasets";
import { type ExploreStep, fetchExplore } from "@/lib/api/services/fetch-explore";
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
import {
  buildExploreStarterQuestions,
  buildFollowUpSuggestions,
  buildThreadChain,
  deriveExploreComposerReason,
  formatExploreContextLabel,
  groupExploreSources,
  isExploreAccessDenied,
  isSourceSelectable,
  resolveThreadSources,
  stepTitle,
} from "./explore-model";
import { ExploreSourcePickerDialog, ExploreSourcePickerList } from "./explore-source-picker";
import { ExploreThreadRail, type PendingExploreStep } from "./explore-thread-rail";
import { StepResult } from "./step-result";
import { canFollowUpStep, resolveFollowUpStep } from "./thread-tree";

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
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="flex flex-1 flex-col gap-4 bg-muted/25 p-6">
          <Skeleton className="h-9 w-64" />
          <Skeleton className="h-64 w-full max-w-2xl rounded-xl" />
        </div>
        <div className="flex w-full flex-col gap-3 border-t p-3.5 lg:w-[24.5rem] lg:border-t-0 lg:border-l xl:w-[26rem]">
          <Skeleton className="h-8 w-full rounded-lg" />
          <Skeleton className="h-14 w-full rounded-lg" />
          <Skeleton className="h-24 w-full flex-1 rounded-lg" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

/**
 * Project Explore page: Data Formulator studio across 1–5 dataset versions from the project library.
 * - LEFT: closable result tabs + chart with encoding shelf, Code, PNG/CSV, typed result table,
 *   explanation, rows_hidden notice — or the serif empty canvas with source picker and 3 starter questions.
 * - RIGHT: Data Formulator thread rail with thread switcher/new/rename/delete, source node + Add data,
 *   question rows, result nodes with real chart thumbnails, follow-ups box, and pinned composer.
 * - ~500px: result above, rail below; dark mode via semantic tokens.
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
  const threadsQuery = useExploreThreadsQuery(projectId, canReadDatasets);

  const sources = sourcesQuery.data ?? [];
  const threadList = threadsQuery.data ?? [];

  // Draft mode is active when the user starts a fresh thread (or lands via ?version=<id> from a Data Workspace).
  const [creatingNewThread, setCreatingNewThread] = useState<boolean>(() => Boolean(initialVersionId));
  const [threadId, setThreadId] = useState<string | null>(null);
  const [draftVersionIds, setDraftVersionIds] = useState<string[]>(() => (initialVersionId ? [initialVersionId] : []));

  // Pick the most recent thread automatically on initial load unless starting a new pre-selected thread.
  useEffect(() => {
    if (creatingNewThread) return;
    if (threadId === null && threadList.length > 0) {
      setThreadId(threadList[0].id);
    } else if (threadId !== null && threadsQuery.isSuccess && !threadList.some((item) => item.id === threadId)) {
      setThreadId(threadList[0]?.id ?? null);
    }
  }, [creatingNewThread, threadId, threadList, threadsQuery.isSuccess]);

  // If the user opened Explore with no threads and no initialVersionId, pre-select the first dataset's latest readable version.
  const autoPickedRef = useRef<boolean>(false);
  useEffect(() => {
    if (autoPickedRef.current || initialVersionId) return;
    if (threadsQuery.isSuccess && threadList.length === 0 && sources.length > 0 && draftVersionIds.length === 0) {
      const grouped = groupExploreSources(sources);
      const firstSelectable =
        grouped.find((group) => isSourceSelectable(group.primary))?.primary ??
        sources.find((source) => isSourceSelectable(source));
      if (firstSelectable) {
        autoPickedRef.current = true;
        setDraftVersionIds([firstSelectable.version_id]);
      }
    }
  }, [draftVersionIds.length, initialVersionId, sources, threadList.length, threadsQuery.isSuccess]);

  const activeThreadId = creatingNewThread ? null : threadId;
  const threadQuery = useExploreThreadQuery(projectId, activeThreadId, canReadDatasets);
  const currentThread = threadQuery.data?.thread ?? threadList.find((item) => item.id === activeThreadId) ?? null;
  const steps = activeThreadId ? (threadQuery.data?.steps ?? []) : [];

  const datasetAccessDenied = isExploreAccessDenied({
    canReadRawDatasets: access.context?.permissions.can_read_raw_datasets,
    errors: [sourcesQuery.error, threadsQuery.error, threadQuery.error],
  });

  // Active dataset_version_ids come from the active thread, or the draft picker when creating a new thread.
  const activeVersionIds = useMemo(
    () => (currentThread ? currentThread.dataset_version_ids : draftVersionIds),
    [currentThread, draftVersionIds],
  );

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

  const resolvedSources = useMemo(() => resolveThreadSources(activeVersionIds, sources), [activeVersionIds, sources]);
  const activeSources = useMemo(
    () => resolvedSources.flatMap((entry) => (entry.source ? [entry.source] : [])),
    [resolvedSources],
  );

  const starterInputs = useMemo(
    () =>
      activeSources.map((src) => ({
        datasetName: src.dataset_name,
        columns: latestColumnsByVersion.get(src.version_id) ?? olderColumnsByVersion.get(src.version_id) ?? [],
      })),
    [activeSources, latestColumnsByVersion, olderColumnsByVersion],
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

  // Step selection & closable result tabs
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [openTabIds, setOpenTabIds] = useState<string[]>([]);
  const [followHidden, setFollowHidden] = useState(false);
  const [pending, setPending] = useState<PendingExploreStep | null>(null);
  const [threadBusy, setThreadBusy] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [askError, setAskError] = useState<StudioInlineError | null>(null);
  const [editRequest, setEditRequest] = useState<{ id: number; text: string } | null>(null);
  const askAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      askAbortRef.current?.abort();
    };
  }, []);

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

  const resetThreadView = useCallback((nextId: string | null, startNew = false) => {
    setCreatingNewThread(startNew);
    setThreadId(nextId);
    setSelectedStepId(null);
    setOpenTabIds([]);
    setFollowHidden(false);
    setAskError(null);
    prevLoadedThreadRef.current = null;
  }, []);

  const openStep = useCallback((step: ExploreStep) => {
    if (!canFollowUpStep(step)) return;
    setSelectedStepId(step.id);
    setFollowHidden(false);
    setOpenTabIds((current) => (current.includes(step.id) ? current : [...current, step.id]));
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

    try {
      let tid = activeThreadId;
      if (!tid) {
        const created = (
          await fetchExplore.createThread(projectId, {
            dataset_version_ids: activeVersionIds,
          })
        ).data;
        if (controller.signal.aborted) return;
        tid = created.id;
        prevLoadedThreadRef.current = tid;
        setCreatingNewThread(false);
        setThreadId(tid);
      }

      const step = (
        await fetchExplore.ask(projectId, tid, { question: trimmed, parent_step_id: parentId }, controller.signal)
      ).data;
      if (controller.signal.aborted) return;

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: exploreKeys.threads(projectId) }),
        queryClient.invalidateQueries({ queryKey: exploreKeys.thread(projectId, tid) }),
      ]);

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
    void queryClient.invalidateQueries({ queryKey: exploreKeys.threads(projectId) });
    if (activeThreadId) {
      void queryClient.invalidateQueries({ queryKey: exploreKeys.thread(projectId, activeThreadId) });
    }
  };

  const handleSaveThreadSources = async (versionIds: string[]) => {
    setAskError(null);
    if (!activeThreadId) {
      setDraftVersionIds(versionIds);
      setPickerOpen(false);
      return;
    }

    setThreadBusy(true);
    try {
      await fetchExplore.updateThread(projectId, activeThreadId, { dataset_version_ids: versionIds });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: exploreKeys.threads(projectId) }),
        queryClient.invalidateQueries({ queryKey: exploreKeys.thread(projectId, activeThreadId) }),
      ]);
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
      setThreadBusy(false);
    }
  };

  const handleErrorAction = (action: StudioErrorAction) => {
    setAskError(null);
    if (action.kind === "choose_data") {
      setPickerOpen(true);
    } else if (action.kind === "clear_parent") {
      setSelectedStepId(null);
    } else if (action.kind === "retry") {
      void queryClient.invalidateQueries({ queryKey: exploreKeys.sources(projectId) });
      void queryClient.invalidateQueries({ queryKey: exploreKeys.threads(projectId) });
    }
  };

  const hasUnreadableSelected = resolvedSources.some((entry) => entry.source !== null && !entry.source.readable);
  const hasMultiSealedSelected = resolvedSources.some(
    (entry) => entry.source !== null && entry.source.sealed_in.length > 1,
  );

  const sourcesError = useMemo(
    () => (sourcesQuery.error ? describeStudioError(sourcesQuery.error, { phase: "ask", projectId }) : null),
    [projectId, sourcesQuery.error],
  );

  const composerReason = deriveExploreComposerReason({
    canAsk,
    selectedCount: activeVersionIds.length,
    hasUnreadableSelected,
    hasMultiSealedSelected,
    formulatorUnavailable: askError?.code === "FORMULATOR_OFF",
  });

  const contextLabel = formatExploreContextLabel(activeSources, selectedStep ? stepTitle(selectedStep) : null);
  const starterQuestions = useMemo(() => buildExploreStarterQuestions(starterInputs), [starterInputs]);
  const followUpSuggestions = useMemo(
    () => (selectedStep ? buildFollowUpSuggestions(selectedStep, schemaColumns) : []),
    [selectedStep, schemaColumns],
  );
  const showFollowUps = Boolean(selectedStep) && !followHidden && pending === null && canAsk && !composerReason;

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

  if (sourcesQuery.isPending && threadsQuery.isPending) {
    return <ExploreStudioSkeleton />;
  }

  return (
    <section
      aria-label="Explore datasets"
      style={affectTheme}
      className="-m-4 flex min-h-[34rem] min-w-0 flex-col overflow-hidden bg-background md:-m-6 lg:h-[calc(100dvh-3rem)]"
    >
      {/* Desktop: Result LEFT, Thread rail RIGHT. ~500px: Result ABOVE, Thread rail BELOW. */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        {/* LEFT / TOP: Result area or Empty canvas */}
        <main aria-label="Explore result" className="flex min-h-[22rem] min-w-0 flex-1 flex-col bg-muted/25 lg:min-h-0">
          {selectedStep && selectedChainItem ? (
            <StepResult
              key={selectedStep.id}
              step={selectedStep}
              stepNumber={selectedChainItem.number}
              parentNumber={selectedChainItem.parentNumber}
              tabs={resultTabs}
              schemaColumns={schemaColumns}
              canWrite={canAsk}
              askDisabled={pending !== null || Boolean(composerReason)}
              onAskSuggestion={(suggestion) => void ask(suggestion, { parentId: selectedStep.id })}
            />
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-background">
              <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-5 py-8 sm:px-8 sm:py-10">
                {sourcesError && <StudioErrorAlert error={sourcesError} onAction={handleErrorAction} />}

                <div className="flex flex-col gap-2">
                  <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 font-medium text-[11px] text-muted-foreground">
                    <Sparkles className="size-3" aria-hidden="true" />
                    Project Explore
                  </span>
                  <h1 className="font-[family-name:var(--font-lora)] font-normal text-3xl text-foreground leading-[1.25] tracking-[-0.01em] sm:text-[34px]">
                    Ask anything about your data
                  </h1>
                  <p className="max-w-[58ch] text-muted-foreground text-sm leading-relaxed">
                    Choose up to 5 dataset versions from the project library. Answers are exploratory and stay outside
                    every workflow; sealed versions read only their exploration rows.
                  </p>
                </div>

                {/* Dataset picker inline on the empty canvas */}
                <div className="flex flex-col gap-2 rounded-xl bg-card p-4 shadow-2xs ring-1 ring-border">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-medium text-foreground text-xs">
                      {currentThread ? "Datasets in this thread" : "Choose datasets"}
                    </h2>
                    {currentThread && canAsk && (
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={threadBusy || pending !== null}
                        onClick={() => setPickerOpen(true)}
                      >
                        Change datasets
                      </Button>
                    )}
                  </div>
                  <ExploreSourcePickerList
                    projectId={projectId}
                    sources={sources}
                    loading={sourcesQuery.isPending}
                    selectedVersionIds={activeVersionIds}
                    disabled={!canAsk || Boolean(currentThread)}
                    maxHeightClass="max-h-64"
                    onChange={(nextIds) => {
                      if (!currentThread) {
                        setDraftVersionIds(nextIds);
                      }
                    }}
                  />
                </div>

                {/* 3 starter questions built from the chosen datasets' column names */}
                <div className="flex flex-col gap-2.5">
                  <h2 className="font-medium text-muted-foreground text-xs">Starter questions</h2>
                  <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                    {starterQuestions.map((question) => (
                      <Button
                        key={question}
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!canAsk || Boolean(composerReason) || pending !== null}
                        onClick={() => void ask(question, { parentId: null })}
                        className="h-auto justify-start whitespace-normal rounded-xl bg-card px-3.5 py-2 text-left font-normal text-xs leading-snug"
                      >
                        {question}
                      </Button>
                    ))}
                  </div>
                  {!canAsk && (
                    <p className="text-muted-foreground text-xs">
                      You have read-only access. Switch between existing threads on the right to review saved answers.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </main>

        {/* RIGHT / BOTTOM: Data Formulator thread rail + composer */}
        <ExploreThreadRail
          projectId={projectId}
          userId={userId}
          resolvedSources={resolvedSources}
          threads={threadList}
          threadId={activeThreadId}
          steps={steps}
          loading={threadsQuery.isPending || (activeThreadId !== null && threadQuery.isPending)}
          canAsk={canAsk}
          selectedStepId={selectedStep?.id ?? null}
          pending={pending}
          busy={threadBusy}
          onOpenAddData={() => setPickerOpen(true)}
          onSelectSource={() => setSelectedStepId(null)}
          onSelectThread={(nextId) => resetThreadView(nextId, false)}
          onNewThread={() => {
            const seed = activeVersionIds.length > 0 ? activeVersionIds : draftVersionIds;
            setDraftVersionIds(seed);
            resetThreadView(null, true);
          }}
          onRenameThread={async (id, nextTitle) => {
            setThreadBusy(true);
            try {
              await fetchExplore.updateThread(projectId, id, { title: nextTitle });
              await Promise.all([
                queryClient.invalidateQueries({ queryKey: exploreKeys.threads(projectId) }),
                queryClient.invalidateQueries({ queryKey: exploreKeys.thread(projectId, id) }),
              ]);
            } finally {
              setThreadBusy(false);
            }
          }}
          onDeleteThread={async (id) => {
            setThreadBusy(true);
            setAskError(null);
            try {
              await fetchExplore.deleteThread(projectId, id);
              await queryClient.invalidateQueries({ queryKey: exploreKeys.threads(projectId) });
              if (id === activeThreadId) {
                resetThreadView(null, false);
              }
            } catch (error) {
              setAskError(describeStudioError(error, { phase: "ask", projectId, datasetId: errorDatasetId }));
            } finally {
              setThreadBusy(false);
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
              contextLabel={contextLabel}
              hasSelectedStep={Boolean(selectedStep)}
              selectedStepNumber={selectedChainItem?.number ?? null}
              followUps={followUpSuggestions}
              showFollowUps={showFollowUps}
              onHideFollowUps={() => setFollowHidden(true)}
              running={pending !== null}
              reason={composerReason}
              error={askError}
              editRequest={editRequest}
              onClearContext={() => setSelectedStepId(null)}
              onErrorAction={handleErrorAction}
              onSubmit={(question) => void ask(question)}
              onStop={stopAsk}
            />
          }
        />
      </div>

      {canAsk && (
        <ExploreSourcePickerDialog
          projectId={projectId}
          open={pickerOpen}
          sources={sources}
          loading={sourcesQuery.isPending}
          initialSelectedIds={activeVersionIds}
          saving={threadBusy}
          onOpenChange={setPickerOpen}
          onSave={handleSaveThreadSources}
        />
      )}
    </section>
  );
}
