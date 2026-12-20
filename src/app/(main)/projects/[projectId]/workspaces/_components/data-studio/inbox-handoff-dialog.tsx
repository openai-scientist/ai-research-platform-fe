"use client";

import { useQuery } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { WorkspaceRunScopeProvider } from "@/hooks/use-data-run-scope";
import { useHswRuns } from "@/hooks/use-hsw-workflow";
import { useWorkspacesQuery } from "@/hooks/use-workspaces-query";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";
import { type StageRun, stageRuns } from "@/lib/api/services/stage-runs";

import { HswHandoffDetailDialog } from "../question-studio/hsw-workspace-views";
import { HandoffDetailDialog } from "./handoffs-settings-views";
import { useDataWorkspaces } from "./use-data-workspaces";
import type { InboxItem } from "./use-project-inbox";
import { useWorkspaceDataset } from "./use-workspace-dataset";
import type { WorkspaceSummary } from "./workspace-model";

function LoadingHandoffDialog({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Loading published handoff details…</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3 py-2">
          <Skeleton className="h-20 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
        </div>
      </DialogContent>
    </Dialog>
  );
}

function UnavailableHandoffDialog({ title, href, onClose }: { title: string; href: string; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Could not load this handoff inline. Open the workspace Handoffs tab to inspect it directly.
          </DialogDescription>
        </DialogHeader>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
          <Button asChild size="sm">
            <a href={href}>Open Handoffs tab</a>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function DataHandoffDialogLoaded({
  projectId,
  summary,
  stageRunsList,
  runId,
  canWrite,
  onClose,
}: {
  projectId: string;
  summary: WorkspaceSummary;
  stageRunsList: readonly StageRun[];
  runId: string;
  canWrite: boolean;
  onClose: () => void;
}) {
  const dataset = useWorkspaceDataset(projectId, summary);
  return (
    <HandoffDetailDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      projectId={projectId}
      summary={summary}
      dataset={dataset}
      stageRunsList={stageRunsList}
      selectedId={runId}
      canWrite={canWrite}
    />
  );
}

function DataInboxHandoffDialog({
  projectId,
  item,
  stageRunsList,
  canWrite,
  onClose,
}: {
  projectId: string;
  item: InboxItem;
  stageRunsList: readonly StageRun[];
  canWrite: boolean;
  onClose: () => void;
}) {
  const { summaries, isPending } = useDataWorkspaces(projectId, item.workspaceId, item.runId);
  const summary = summaries.find((entry) => entry.home.id === item.workspaceId);

  if (!summary) {
    if (isPending) return <LoadingHandoffDialog title={item.title} onClose={onClose} />;
    return <UnavailableHandoffDialog title={item.title} href={item.href} onClose={onClose} />;
  }

  return (
    <DataHandoffDialogLoaded
      projectId={projectId}
      summary={summary}
      stageRunsList={stageRunsList}
      runId={item.runId}
      canWrite={canWrite}
      onClose={onClose}
    />
  );
}

function QuestionInboxHandoffDialog({
  projectId,
  item,
  workspace,
  stageRunsList,
  canWrite,
  onClose,
}: {
  projectId: string;
  item: InboxItem;
  workspace: ProjectWorkspace;
  stageRunsList: readonly StageRun[];
  canWrite: boolean;
  onClose: () => void;
}) {
  const runs = useHswRuns(projectId, workspace.id);
  const records = runs.data ?? [];
  const hasMatch = stageRunsList.some((run) => run.id === item.runId) || records.some((run) => run.id === item.runId);

  if (!hasMatch) {
    if (runs.isPending) return <LoadingHandoffDialog title={item.title} onClose={onClose} />;
    return <UnavailableHandoffDialog title={item.title} href={item.href} onClose={onClose} />;
  }

  return (
    <HswHandoffDetailDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      projectId={projectId}
      workspace={workspace}
      runs={records}
      stageRunsList={stageRunsList}
      progress={undefined}
      phases={undefined}
      canvas={undefined}
      evidence={undefined}
      handoff={undefined}
      doneCount={0}
      stepCount={0}
      selectedId={item.runId}
      canWrite={canWrite}
    />
  );
}

/** Opens the exact DSW or HSW handoff review dialog inline from Needs You without navigating away. */
export function InboxHandoffDialog({
  projectId,
  item,
  canWrite,
  onClose,
}: {
  projectId: string;
  item: InboxItem;
  canWrite: boolean;
  onClose: () => void;
}) {
  const history = useQuery({
    queryKey: ["stage-history", projectId],
    queryFn: ({ signal }) => stageRuns.history(projectId, signal),
    enabled: Boolean(projectId),
  });
  const workspaces = useWorkspacesQuery(projectId);

  if (history.isPending && !history.data) {
    return <LoadingHandoffDialog title={item.title} onClose={onClose} />;
  }

  const allRuns = history.data?.data ?? [];

  if (item.workspaceKind === "question") {
    const workspace = workspaces.data?.find((ws) => ws.id === item.workspaceId);
    if (!workspace) {
      if (workspaces.isPending) return <LoadingHandoffDialog title={item.title} onClose={onClose} />;
      return <UnavailableHandoffDialog title={item.title} href={item.href} onClose={onClose} />;
    }
    const questionRuns = allRuns.filter((run) => run.workspace.kind === "question");
    return (
      <WorkspaceRunScopeProvider projectId={projectId} workspaceId={item.workspaceId} runId={item.runId}>
        <QuestionInboxHandoffDialog
          projectId={projectId}
          item={item}
          workspace={workspace}
          stageRunsList={questionRuns}
          canWrite={canWrite}
          onClose={onClose}
        />
      </WorkspaceRunScopeProvider>
    );
  }

  const dataRuns = allRuns.filter((run) => run.workspace.kind === "data");
  return (
    <WorkspaceRunScopeProvider projectId={projectId} workspaceId={item.workspaceId} runId={item.runId}>
      <DataInboxHandoffDialog
        projectId={projectId}
        item={item}
        stageRunsList={dataRuns}
        canWrite={canWrite}
        onClose={onClose}
      />
    </WorkspaceRunScopeProvider>
  );
}
