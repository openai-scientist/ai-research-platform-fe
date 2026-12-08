"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { ChartColumn, Columns3, Table2, X } from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import {
  dataProgressKey,
  threadsKey,
  useDataHandoffQuery,
  useDataProgressQuery,
  useDictionaryQuery,
  useThreadQuery,
  useThreadsQuery,
  useWorkspaceDatasetInfo,
} from "@/hooks/use-data-studio";
import { type DataStep, fetchDataThreads } from "@/lib/api/services/fetch-data-threads";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";

import { affectTheme } from "./affect-theme";
import { ColumnsTab } from "./columns-tab";
import { describeStudioError, type StudioErrorAction, type StudioInlineError } from "./data-studio-errors";
import { DataWorkspaceDialog, type DialogPrepareStep } from "./data-workspace-dialog";
import { DataWorkspaceSetup } from "./data-workspace-setup";
import { StepResult } from "./step-result";
import { StudioComposer } from "./studio-composer";
import { type PendingStep, ThreadPanel } from "./thread-panel";
import { canFollowUpStep, resolveFollowUpStep } from "./thread-tree";
import { WorkspacePanel } from "./workspace-panel";

const COLUMNS_TAB = "columns";

export function DataStudioSkeleton() {
  return (
    <div
      role="status"
      className="grid min-w-0 grid-cols-1 gap-4 lg:h-[calc(100dvh-11rem)] lg:min-h-[34rem] lg:grid-cols-[21.5rem_minmax(0,1fr)]"
      aria-label="Loading data studio"
    >
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-3">
        <Skeleton className="h-24 w-full rounded-lg" />
        <Skeleton className="h-8 w-full rounded-lg" />
        <Skeleton className="h-32 w-full flex-1 rounded-lg" />
        <Skeleton className="h-14 w-full rounded-xl" />
      </div>
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
        <Skeleton className="h-8 w-44 rounded-md" />
        <Skeleton className="h-64 w-full flex-1 rounded-lg" />
      </div>
    </div>
  );
}

/**
 * The Data studio: shows the 3-step guided setup until the workspace has been checked,
 * then opens the Data Formulator studio (workspace + thread + pinned composer on the left,
 * real table tabs on the right).
 */
export function DataStudio({
  projectId,
  workspace,
  canWrite,
}: {
  projectId: string;
  workspace: ProjectWorkspace;
  canWrite: boolean;
}) {
  const queryClient = useQueryClient();
  const progress = useDataProgressQuery(projectId, workspace.id);
  const checked = progress.data?.checked ?? false;
  const sealed = progress.data?.sealed ?? false;

  const [setupActive, setSetupActive] = useState(false);
  const seenInitialProgress = useRef(false);
  useEffect(() => {
    if (!progress.data || seenInitialProgress.current) return;
    seenInitialProgress.current = true;
    if (!progress.data.checked) setSetupActive(true);
  }, [progress.data]);

  const showSetup = !checked || setupActive;

  const dictionary = useDictionaryQuery(projectId, workspace.id, checked);
  const handoff = useDataHandoffQuery(projectId, workspace.id, checked);
  const datasetInfo = useWorkspaceDatasetInfo(projectId, handoff.data, checked);
  const threads = useThreadsQuery(projectId, workspace.id);

  const [threadId, setThreadId] = useState<string | null>(null);
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [tabs, setTabs] = useState<string[]>([]);
  const [active, setActive] = useState<string>(COLUMNS_TAB);
  const [pending, setPending] = useState<PendingStep | null>(null);
  const [threadBusy, setThreadBusy] = useState(false);
  const [askError, setAskError] = useState<StudioInlineError | null>(null);
  const [prepare, setPrepare] = useState<{ step: DialogPrepareStep; key: number } | null>(null);
  const abort = useRef<AbortController | null>(null);

  const threadList = threads.data ?? [];
  useEffect(() => {
    if (threadId === null && threadList.length > 0) setThreadId(threadList[0].id);
  }, [threadId, threadList]);
  useEffect(() => () => abort.current?.abort(), []);

  const thread = useThreadQuery(projectId, workspace.id, threadId);
  const steps = useMemo(() => thread.data?.steps ?? [], [thread.data]);
  const selectedStep = useMemo(() => resolveFollowUpStep(steps, selectedStepId), [steps, selectedStepId]);

  const resetThreadView = (next: string | null) => {
    setThreadId(next);
    setSelectedStepId(null);
    setTabs([]);
    setActive(COLUMNS_TAB);
    setAskError(null);
  };

  const openStep = (step: DataStep) => {
    if (!canFollowUpStep(step)) return;
    setSelectedStepId(step.id);
    setTabs((current) => (current.includes(step.id) ? current : [...current, step.id]));
    setActive(step.id);
  };

  const closeTab = (id: string) => {
    setTabs((current) => current.filter((item) => item !== id));
    setActive((current) => (current === id ? COLUMNS_TAB : current));
  };

  const openPrepare = (step: DialogPrepareStep) => setPrepare((current) => ({ step, key: (current?.key ?? 0) + 1 }));

  const ask = async (question: string) => {
    const controller = new AbortController();
    abort.current = controller;
    const parentId = selectedStep?.id ?? null;
    setPending({ parentId, question });
    setAskError(null);
    try {
      let id = threadId;
      if (!id) {
        id = (await fetchDataThreads.create(projectId, workspace.id)).data.id;
        setThreadId(id);
      }
      const step = (await fetchDataThreads.ask(projectId, workspace.id, id, question, parentId, controller.signal))
        .data;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: threadsKey(projectId, workspace.id) }),
        queryClient.invalidateQueries({ queryKey: dataProgressKey(projectId, workspace.id) }),
      ]);
      if (canFollowUpStep(step)) {
        openStep(step);
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      setAskError(
        describeStudioError(error, {
          phase: "ask",
          projectId,
          datasetId: datasetInfo.data?.datasetId ?? null,
          checked,
          sealed,
        }),
      );
    } finally {
      setPending(null);
    }
  };

  const stop = () => {
    abort.current?.abort();
    setPending(null);
    void queryClient.invalidateQueries({ queryKey: threadsKey(projectId, workspace.id) });
  };

  const handleComposerErrorAction = (action: StudioErrorAction) => {
    setAskError(null);
    if (action.kind === "choose_data") openPrepare("data");
    else if (action.kind === "open_seal") openPrepare("seal");
    else if (action.kind === "clear_parent") setSelectedStepId(null);
  };

  if (progress.isPending) {
    return <DataStudioSkeleton />;
  }

  if (showSetup) {
    return (
      <DataWorkspaceSetup
        projectId={projectId}
        workspace={workspace}
        canWrite={canWrite}
        onReady={() => setSetupActive(false)}
      />
    );
  }

  const disabledReason = canWrite
    ? null
    : "You have read-only access to this project, so you can browse results but cannot ask new questions.";

  const tabSteps = tabs.flatMap((id) => steps.filter((step) => step.id === id && canFollowUpStep(step)));
  const knownColumns = dictionary.data?.map((column) => column.name) ?? [];
  const activeIsColumns = active === COLUMNS_TAB || !tabSteps.some((step) => step.id === active);

  return (
    <div
      className="grid min-w-0 grid-cols-1 gap-4 lg:h-[calc(100dvh-11rem)] lg:min-h-[34rem] lg:grid-cols-[21.5rem_minmax(0,1fr)]"
      style={affectTheme}
    >
      <aside className="flex max-h-[38rem] min-h-[26rem] min-w-0 flex-col overflow-hidden rounded-xl border bg-card lg:max-h-none lg:min-h-0">
        <div className="shrink-0 border-b p-3">
          <WorkspacePanel
            projectId={projectId}
            state={progress.data}
            datasetInfo={datasetInfo.data}
            datasetLoading={handoff.isPending || datasetInfo.isPending}
            columnCount={dictionary.data?.length}
            loading={progress.isPending}
            canWrite={canWrite}
            selected={selectedStep === null}
            onSelect={() => {
              setSelectedStepId(null);
              setActive(COLUMNS_TAB);
            }}
            onPrepareData={() => openPrepare("data")}
            onPrepareSeal={() => openPrepare("seal")}
          />
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-3">
          <ThreadPanel
            threads={threadList}
            threadId={threadId}
            steps={steps}
            loading={threads.isPending || (threadId !== null && thread.isPending)}
            canWrite={canWrite}
            selectedStepId={selectedStep?.id ?? null}
            pending={pending}
            busy={threadBusy}
            onSelectThread={resetThreadView}
            onNewThread={async () => {
              setThreadBusy(true);
              setAskError(null);
              try {
                const created = (await fetchDataThreads.create(projectId, workspace.id)).data;
                await queryClient.invalidateQueries({ queryKey: threadsKey(projectId, workspace.id) });
                resetThreadView(created.id);
              } catch (error) {
                setAskError(describeStudioError(error, { phase: "ask", projectId, checked, sealed }));
              } finally {
                setThreadBusy(false);
              }
            }}
            onRename={async (id, title) => {
              setThreadBusy(true);
              try {
                await fetchDataThreads.rename(projectId, workspace.id, id, title);
                await queryClient.invalidateQueries({ queryKey: threadsKey(projectId, workspace.id) });
              } finally {
                setThreadBusy(false);
              }
            }}
            onDelete={async (id) => {
              setThreadBusy(true);
              setAskError(null);
              try {
                await fetchDataThreads.remove(projectId, workspace.id, id);
                await queryClient.invalidateQueries({ queryKey: threadsKey(projectId, workspace.id) });
                if (id === threadId) resetThreadView(null);
              } catch (error) {
                setAskError(describeStudioError(error, { phase: "ask", projectId, checked, sealed }));
              } finally {
                setThreadBusy(false);
              }
            }}
            onSelectStep={openStep}
          />
        </div>

        <div className="shrink-0 border-t bg-muted/15 p-3">
          <StudioComposer
            contextQuestion={selectedStep?.question ?? null}
            running={pending !== null}
            disabledReason={disabledReason}
            error={askError}
            onClearContext={() => setSelectedStepId(null)}
            onErrorAction={handleComposerErrorAction}
            onSubmit={(question) => void ask(question)}
            onStop={stop}
          />
        </div>
      </aside>

      <section
        className="flex min-h-[24rem] min-w-0 flex-col overflow-hidden rounded-xl border bg-card lg:min-h-0"
        aria-label="Workspace tables and results"
      >
        <div
          role="tablist"
          aria-label="Open tables"
          className="flex shrink-0 items-end gap-1 overflow-x-auto border-b bg-muted/35 px-2 pt-1.5"
        >
          <StudioTab
            selected={activeIsColumns}
            onSelect={() => setActive(COLUMNS_TAB)}
            icon={<Columns3 className="size-3.5 shrink-0" />}
            badge={dictionary.data ? String(dictionary.data.length) : undefined}
          >
            Columns
          </StudioTab>
          {tabSteps.map((step) => {
            const StepIcon = step.chart ? ChartColumn : Table2;
            return (
              <StudioTab
                key={step.id}
                selected={!activeIsColumns && active === step.id}
                onSelect={() => {
                  setActive(step.id);
                  setSelectedStepId(step.id);
                }}
                onClose={() => closeTab(step.id)}
                icon={<StepIcon className="size-3.5 shrink-0" />}
              >
                <span className="block max-w-44 truncate">{step.question}</span>
              </StudioTab>
            );
          })}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4" role="tabpanel">
          {activeIsColumns ? (
            <ColumnsTab columns={dictionary.data} loading={dictionary.isPending} />
          ) : (
            tabSteps.filter((step) => step.id === active).map((step) => <StepResult key={step.id} step={step} />)
          )}
        </div>
      </section>

      {prepare && (
        <DataWorkspaceDialog
          key={prepare.key}
          projectId={projectId}
          workspace={workspace}
          initialStep={prepare.step}
          knownColumns={knownColumns}
          initialDatasetId={datasetInfo.data?.datasetId ?? null}
          open
          onOpenChange={(open) => {
            if (!open) setPrepare(null);
          }}
        />
      )}
    </div>
  );
}

function StudioTab({
  selected,
  icon,
  badge,
  onSelect,
  onClose,
  children,
}: {
  selected: boolean;
  icon?: React.ReactNode;
  badge?: string;
  onSelect: () => void;
  onClose?: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "group relative -mb-px flex shrink-0 items-center rounded-t-lg border text-xs transition-colors",
        selected
          ? "border-border border-b-card bg-card font-medium text-foreground shadow-2xs"
          : "border-transparent bg-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground",
      )}
    >
      <button
        type="button"
        role="tab"
        aria-selected={selected}
        onClick={onSelect}
        className={cn(
          "flex items-center gap-1.5 whitespace-nowrap rounded-t-lg px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
          onClose && "pr-1.5",
        )}
      >
        {icon}
        {children}
        {badge !== undefined && (
          <span className="rounded-full bg-muted px-1.5 py-0.5 font-normal text-[10px] text-muted-foreground tabular-nums">
            {badge}
          </span>
        )}
      </button>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Close tab"
          className="mr-1.5 rounded-sm p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}
