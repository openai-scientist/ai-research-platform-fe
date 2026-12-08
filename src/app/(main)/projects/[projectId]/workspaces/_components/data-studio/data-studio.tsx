"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { X } from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import { showApiError } from "@/hooks/use-api";
import {
  threadsKey,
  useCreateThreadMutation,
  useDataProgressQuery,
  useDeleteThreadMutation,
  useDictionaryQuery,
  useRenameThreadMutation,
  useThreadQuery,
  useThreadsQuery,
} from "@/hooks/use-data-studio";
import { type DataStep, fetchDataThreads } from "@/lib/api/services/fetch-data-threads";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";
import { ApiError } from "@/types/api";

import { affectTheme } from "./affect-theme";
import { ColumnsTab } from "./columns-tab";
import { DataWorkspaceDialog, type PrepareStep } from "./data-workspace-dialog";
import { StepResult } from "./step-result";
import { StudioComposer } from "./studio-composer";
import { type PendingStep, ThreadPanel } from "./thread-panel";
import { WorkspacePanel } from "./workspace-panel";

const COLUMNS_TAB = "columns";
const FORMULATOR_OFF = "FORMULATOR_OFF";
const NEEDS_CHECKS = ["DATA_REFUSED", "NOT_SEALED"];

/** The Data studio: workspace and thread on the left, the columns and the opened step results on the right. */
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
  const threads = useThreadsQuery(projectId, workspace.id);
  const checked = progress.data?.checked ?? false;
  const dictionary = useDictionaryQuery(projectId, workspace.id, checked);

  const [threadId, setThreadId] = useState<string | null>(null);
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [tabs, setTabs] = useState<string[]>([]);
  const [active, setActive] = useState<string>(COLUMNS_TAB);
  const [pending, setPending] = useState<PendingStep | null>(null);
  const [offline, setOffline] = useState(false);
  const [refused, setRefused] = useState(false);
  const [prepare, setPrepare] = useState<{ step: PrepareStep; key: number } | null>(null);
  const abort = useRef<AbortController | null>(null);

  const threadList = threads.data ?? [];
  // The newest thread opens first.
  useEffect(() => {
    if (threadId === null && threadList.length > 0) setThreadId(threadList[0].id);
  }, [threadId, threadList]);
  useEffect(() => () => abort.current?.abort(), []);

  const thread = useThreadQuery(projectId, workspace.id, threadId);
  const steps = useMemo(() => thread.data?.steps ?? [], [thread.data]);
  const selectedStep = steps.find((step) => step.id === selectedStepId) ?? null;

  const createThread = useCreateThreadMutation(projectId, workspace.id);
  const renameThread = useRenameThreadMutation(projectId, workspace.id);
  const deleteThread = useDeleteThreadMutation(projectId, workspace.id);

  const resetThreadView = (next: string | null) => {
    setThreadId(next);
    setSelectedStepId(null);
    setTabs([]);
    setActive(COLUMNS_TAB);
  };

  const openStep = (step: DataStep) => {
    setSelectedStepId(step.id);
    if (step.status !== "ok") return;
    setTabs((current) => (current.includes(step.id) ? current : [...current, step.id]));
    setActive(step.id);
  };

  const closeTab = (id: string) => {
    setTabs((current) => current.filter((item) => item !== id));
    setActive((current) => (current === id ? COLUMNS_TAB : current));
  };

  const ask = async (question: string) => {
    const controller = new AbortController();
    abort.current = controller;
    setPending({ parentId: selectedStep?.id ?? null, question });
    setRefused(false);
    try {
      let id = threadId;
      if (!id) {
        id = (await createThread.mutateAsync(undefined)).id;
        setThreadId(id);
      }
      const step = (
        await fetchDataThreads.ask(projectId, workspace.id, id, question, selectedStep?.id ?? null, controller.signal)
      ).data;
      await queryClient.invalidateQueries({ queryKey: threadsKey(projectId, workspace.id) });
      openStep(step);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && error.code === FORMULATOR_OFF) setOffline(true);
      if (error instanceof ApiError && NEEDS_CHECKS.includes(error.code)) setRefused(true);
      showApiError(error);
    } finally {
      setPending(null);
    }
  };

  const stop = () => {
    abort.current?.abort();
    setPending(null);
    void queryClient.invalidateQueries({ queryKey: threadsKey(projectId, workspace.id) });
  };

  const needsChecks = canWrite && !offline && (progress.data?.checked === false || refused);
  let disabledReason: string | null = null;
  if (offline) disabledReason = "Data Formulator is not enabled on the server";
  else if (!canWrite) disabledReason = "You have read-only access to this project, so you cannot ask questions.";
  else if (progress.isPending) disabledReason = "Loading the workspace status…";
  else if (needsChecks) disabledReason = "Run checks first";

  const openPrepare = (step: PrepareStep) => setPrepare((current) => ({ step, key: (current?.key ?? 0) + 1 }));
  const tabSteps = tabs.flatMap((id) => steps.filter((step) => step.id === id));

  return (
    <div
      className="grid min-w-0 gap-4 lg:h-[calc(100dvh-9.5rem)] lg:min-h-[32rem] lg:grid-cols-[22rem_minmax(0,1fr)]"
      style={affectTheme}
    >
      <aside className="flex min-h-[28rem] min-w-0 flex-col gap-4 rounded-xl border bg-background p-3 lg:min-h-0">
        <WorkspacePanel
          state={progress.data}
          loading={progress.isPending}
          canWrite={canWrite}
          selected={selectedStepId === null}
          onSelect={() => {
            setSelectedStepId(null);
            setActive(COLUMNS_TAB);
          }}
          onPrepare={() => openPrepare(progress.data?.checked && !progress.data.sealed ? "seal" : "data")}
        />
        <ThreadPanel
          threads={threadList}
          threadId={threadId}
          steps={steps}
          loading={threads.isPending || (threadId !== null && thread.isPending)}
          canWrite={canWrite}
          selectedStepId={selectedStepId}
          pending={pending}
          busy={createThread.isPending || renameThread.isPending || deleteThread.isPending}
          onSelectThread={resetThreadView}
          onNewThread={async () => {
            const created = await createThread.mutateAsync(undefined).catch(() => null);
            if (created) resetThreadView(created.id);
          }}
          onRename={async (id, title) =>
            void (await renameThread.mutateAsync({ threadId: id, title }).catch(() => null))
          }
          onDelete={async (id) => {
            await deleteThread.mutateAsync(id).catch(() => null);
            if (id === threadId) resetThreadView(null);
          }}
          onSelectStep={openStep}
        />
        <StudioComposer
          contextQuestion={selectedStep?.question ?? null}
          running={pending !== null}
          disabledReason={disabledReason}
          needsChecks={Boolean(needsChecks)}
          canPrepare={canWrite}
          onClearContext={() => setSelectedStepId(null)}
          onPrepare={() => openPrepare("data")}
          onSubmit={(question) => void ask(question)}
          onStop={stop}
        />
      </aside>

      <section
        className="flex min-h-[24rem] min-w-0 flex-col rounded-xl border bg-background lg:min-h-0"
        aria-label="Tables"
      >
        <div role="tablist" className="flex shrink-0 gap-1 overflow-x-auto border-b p-1.5">
          <TabButton selected={active === COLUMNS_TAB} onSelect={() => setActive(COLUMNS_TAB)}>
            Columns
          </TabButton>
          {tabSteps.map((step) => (
            <TabButton
              key={step.id}
              selected={active === step.id}
              onSelect={() => {
                setActive(step.id);
                setSelectedStepId(step.id);
              }}
              onClose={() => closeTab(step.id)}
            >
              <span className="block max-w-40 truncate">{step.question}</span>
            </TabButton>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4" role="tabpanel">
          {active === COLUMNS_TAB || !tabSteps.some((step) => step.id === active) ? (
            <ColumnsTab columns={dictionary.data} loading={dictionary.isPending} checked={checked} />
          ) : (
            tabSteps.filter((step) => step.id === active).map((step) => <StepResult key={step.id} step={step} />)
          )}
          {progress.isPending && <Skeleton className="mt-2 h-4 w-32" />}
        </div>
      </section>

      {prepare && (
        <DataWorkspaceDialog
          key={prepare.key}
          projectId={projectId}
          workspace={workspace}
          initialStep={prepare.step}
          open
          onOpenChange={(open) => {
            if (open) return;
            setPrepare(null);
            setRefused(false);
          }}
        />
      )}
    </div>
  );
}

function TabButton({
  selected,
  onSelect,
  onClose,
  children,
}: {
  selected: boolean;
  onSelect: () => void;
  onClose?: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex shrink-0 items-center rounded-md text-sm",
        selected ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-accent/50",
      )}
    >
      <button
        type="button"
        role="tab"
        aria-selected={selected}
        onClick={onSelect}
        className={cn(
          "rounded-md px-3 py-1.5 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
          onClose && "pr-1",
        )}
      >
        {children}
      </button>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="mr-1 rounded-sm p-0.5 hover:bg-background focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <X className="size-3.5" />
          <span className="sr-only">Close tab</span>
        </button>
      )}
    </div>
  );
}
