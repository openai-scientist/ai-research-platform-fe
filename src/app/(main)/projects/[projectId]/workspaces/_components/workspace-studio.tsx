"use client";

import { type ReactNode, useEffect } from "react";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";

import { RunAnswerGateProvider } from "@/components/run-answer-gate";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { useWorkspacesQuery } from "@/hooks/use-workspaces-query";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { isWorkspaceKind } from "@/lib/api/services/fetch-workspaces";
import { stageRuns } from "@/lib/api/services/stage-runs";
import { useAddressRunId } from "@/lib/projects/address-scope";
import { stageRunUrl, stageUrl, withStageQuery, workspaceUrl } from "@/lib/projects/project-url";
import { viewRun } from "@/lib/runs/viewed-run";

import { DesignRunRedirect } from "../../_components/design/design-run-redirect";
import { ExecutionStudio } from "../../_components/execution/execution-studio";
import { RunStarter } from "../../_components/run-starter";
import { DataStudioSkeleton } from "./data-studio/data-studio";
import { WorkspaceShell } from "./data-studio/workspace-shell";
import { QuestionStudio } from "./question-studio/question-studio";
import { useRunRights } from "./use-can-write";
import { FrozenRunActivity, LegacyWorkspaceActivity } from "./workspace-activity";

export function WorkspaceStudio({
  project,
  userId,
  workspaceId,
}: {
  project: ProjectItem;
  userId: string;
  workspaceId: string;
}) {
  const { canWrite, canDecide } = useRunRights(project);
  const router = useRouter();
  const params = useSearchParams();
  const runId = useAddressRunId();
  const oldView = params.get("view");
  // Run history and the other workspace-wide views live on the stage page, never inside a run's studio.
  const managementView =
    oldView === "runs" || oldView === "versions" || oldView === "handoffs" || oldView === "settings" ? oldView : null;
  const query = useWorkspacesQuery(project.id);
  const workspace = query.data?.find((item) => item.id === workspaceId);
  const kind = workspace && isWorkspaceKind(workspace.kind) ? workspace.kind : null;
  const stageHref = stageUrl(project, kind ?? "data");
  const approveParam = params.get("approve");
  const managementHref =
    managementView && kind
      ? withStageQuery(stageHref, { tab: managementView, owner: workspaceId, approve: approveParam })
      : null;
  const history = useQuery({
    queryKey: ["stage-history", project.id],
    queryFn: ({ signal }) => stageRuns.history(project.id, signal),
    enabled: Boolean(workspace && !runId && !managementView),
  });
  const runQuery = useQuery({
    queryKey: ["stage-run-detail", project.id, workspaceId, runId, 0],
    queryFn: ({ signal }) => stageRuns.detail(project.id, workspaceId, runId!, 0, signal),
    enabled: Boolean(runId && !managementView),
    refetchOnMount: "always",
  });
  useEffect(() => {
    if (managementHref) router.replace(managementHref);
  }, [managementHref, router]);
  useEffect(() => {
    const error = !runId ? history.error : runQuery.error;
    if (error && !(runId ? runQuery.data : history.data)) {
      toast.error(error instanceof Error ? error.message : "Could not load workspace activity.");
    }
  }, [history.data, history.error, runId, runQuery.data, runQuery.error]);

  useEffect(() => (runId ? viewRun(runId) : undefined), [runId]);

  if (
    query.isPending ||
    managementHref ||
    (!managementView && (runId ? runQuery.isPending : Boolean(workspace && history.isPending)))
  ) {
    return <DataStudioSkeleton />;
  }
  const fallback = (title: string, description: string) => (
    <div className="flex min-h-[24rem] items-center justify-center">
      <Empty className="max-w-md border bg-card">
        <EmptyHeader>
          <EmptyTitle>{title}</EmptyTitle>
          <EmptyDescription>{description}</EmptyDescription>
        </EmptyHeader>
        <Button asChild variant="outline">
          <Link href={stageHref}>Back to stage</Link>
        </Button>
      </Empty>
    </div>
  );
  if (!workspace) return fallback("Workspace unavailable", "This workspace could not be found in this project.");
  if (managementView) return fallback("Stage unavailable", "This workspace does not have a recognized stage.");
  if (!runId) {
    if (history.isError && !history.data) return fallback("Activity unavailable", "Return to the stage and try again.");
    const runs = (history.data?.data ?? []).filter((item) => item.workspace_id === workspace.id);
    const activeRuns = runs.filter((item) => item.status === "running");
    if (activeRuns.length === 1 && (kind === "data" || kind === "question")) {
      const active = activeRuns[0];
      return (
        <div className="flex min-h-[24rem] items-center justify-center">
          <Empty className="max-w-md border bg-card">
            <EmptyHeader>
              <EmptyTitle>Active run</EmptyTitle>
              <EmptyDescription>{active.title} is active in this workspace.</EmptyDescription>
            </EmptyHeader>
            <div className="flex flex-wrap justify-center gap-2">
              <Button asChild>
                <Link href={stageRunUrl(project, active)}>Open run</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href={stageHref}>Back to stage</Link>
              </Button>
            </div>
          </Empty>
        </div>
      );
    }
    if (activeRuns.length > 1 && (kind === "data" || kind === "question")) {
      return (
        <div className="flex min-h-[24rem] items-center justify-center p-4">
          <Empty className="w-full max-w-lg border bg-card">
            <EmptyHeader>
              <EmptyTitle>Select an active run</EmptyTitle>
              <EmptyDescription>
                {activeRuns.length} runs are active in this workspace. Choose which run to open.
              </EmptyDescription>
            </EmptyHeader>
            <ul className="flex w-full flex-col gap-2 text-left">
              {activeRuns.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-lg border bg-background px-3 py-2 text-sm"
                >
                  <div className="min-w-0">
                    <span className="font-mono text-muted-foreground text-xs">
                      #{String(item.number).padStart(3, "0")}
                    </span>
                    <p className="truncate font-medium text-foreground text-xs">{item.title}</p>
                    <RunStarter
                      projectId={project.id}
                      starterId={item.started_by}
                      className="text-muted-foreground text-xs"
                    />
                  </div>
                  <Button asChild size="xs" className="shrink-0">
                    <Link href={stageRunUrl(project, item)}>Open run</Link>
                  </Button>
                </li>
              ))}
            </ul>
            <Button asChild variant="outline" size="sm">
              <Link href={stageHref}>Back to stage</Link>
            </Button>
          </Empty>
        </div>
      );
    }
    if (runs.length) return fallback("Workspace runs", "Open a run's details from the stage.");
    return <LegacyWorkspaceActivity key={workspace.id} workspace={workspace} />;
  }
  const run = runQuery.data?.data;
  if (!run || run.id !== runId || run.workspace_id !== workspace.id) {
    return fallback("Run unavailable", "This run could not be found in this workspace.");
  }
  const forceActivity = oldView === "activity";
  const decides = canDecide(run.started_by);
  const effectiveCanWrite = run.status === "running" && decides;
  /** Every gate answer sent from a studio passes this check when someone else started the run. */
  const gated = (canAct: boolean, studio: ReactNode) => (
    <RunAnswerGateProvider
      key={`${workspace.id}:${run.id}`}
      projectId={project.id}
      runId={run.id}
      starterId={run.started_by}
      canAct={canAct}
      ended={run.status !== "running" && run.status !== "completed"}
    >
      {studio}
    </RunAnswerGateProvider>
  );
  if (kind === "execution" && !forceActivity) {
    return gated(
      effectiveCanWrite,
      <ExecutionStudio
        project={project}
        userId={userId}
        canWrite={decides}
        canAsk={canWrite}
        workspaceId={workspace.id}
        run={run}
      />,
    );
  }
  if (kind === "design" && !forceActivity && run.status === "running") {
    return <DesignRunRedirect project={project} workspaceId={workspace.id} run={run} />;
  }
  if (forceActivity || (kind !== "data" && kind !== "question")) {
    if (run.status !== "running") {
      return <FrozenRunActivity key={`${workspace.id}:${run.id}`} workspace={workspace} runId={run.id} />;
    }
    return fallback("Studio unavailable", "This stage has no studio yet. Open its run details from the stage.");
  }
  if (kind === "data") {
    return gated(
      effectiveCanWrite,
      <WorkspaceShell
        project={project}
        userId={userId}
        canWrite={effectiveCanWrite}
        canAsk={canWrite}
        workspace={workspace}
        run={run}
      />,
    );
  }
  return gated(
    effectiveCanWrite,
    <QuestionStudio
      project={project}
      userId={userId}
      canWrite={effectiveCanWrite}
      canAsk={canWrite}
      workspace={workspace}
      run={run}
    />,
  );
}
