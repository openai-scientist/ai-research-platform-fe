"use client";

import { Suspense } from "react";

import { Database, Lock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";
import type { RunDetail } from "@/lib/api/services/stage-runs";
import { stageUrl } from "@/lib/projects/project-url";
import { workspaceLabel } from "@/lib/projects/stage-name";

import { dataSteps, StudioSteps } from "../studio-steps";
import { publishedVersionOf } from "./card-schema";
import { DataStudio, DataStudioSkeleton } from "./data-studio";

export function WorkspaceShell({
  project,
  userId,
  canWrite,
  canAsk = canWrite,
  workspace,
  run,
}: {
  project: ProjectItem;
  userId: string;
  canWrite: boolean;
  canAsk?: boolean;
  workspace: ProjectWorkspace;
  run: Pick<
    RunDetail,
    | "id"
    | "number"
    | "title"
    | "status"
    | "purpose"
    | "goal_review"
    | "datasets"
    | "plan"
    | "outputs"
    | "started_by"
    | "finished_by"
    | "reason"
  >;
}) {
  const stageHref = stageUrl(project, "data");
  const runTag = `#${String(run.number).padStart(3, "0")}`;
  const isRunning = run.status === "running";
  const isCompleted = run.status === "completed";
  const isFailed = run.status === "failed";
  const isStopped = run.status === "stopped" || run.status === "abandoned";

  return (
    <TooltipProvider>
      <Suspense fallback={<DataStudioSkeleton />}>
        <DataStudio
          key={`${workspace.id}:${run.id}`}
          project={project}
          userId={userId}
          workspace={workspace}
          homeWorkspace={workspace}
          runId={run.id}
          runLabel={`Run ${runTag}`}
          runTitle={run.title}
          runStatus={run.status}
          runDatasets={run.datasets}
          publishedVersionId={publishedVersionOf(run)}
          runPlan={run.plan}
          runStartedBy={run.started_by}
          runFinishedBy={run.finished_by}
          runReason={run.reason}
          researchGoal={run.purpose}
          goalReview={run.status === "running" ? run.goal_review : null}
          historyHref={stageHref}
          galleryHref={stageHref}
          canWrite={canWrite}
          canAsk={canAsk}
          renderSidebar={(active, states, select) => (
            <nav aria-label="Run steps" className="flex min-h-0 flex-1 flex-col bg-sidebar">
              <div className="flex shrink-0 flex-col gap-1.5 border-border/70 border-b px-2 pt-2.5 pb-2.5">
                <div className="flex items-center gap-2 rounded-lg px-1.5 py-1">
                  <span className="grid size-7 shrink-0 place-items-center rounded-md border border-teal-700/25 bg-teal-500/10 text-teal-800 dark:border-teal-400/30 dark:text-teal-300">
                    <Database aria-hidden className="size-3.5" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <b className="truncate font-semibold text-[13px] leading-tight">
                      {workspaceLabel("data", workspace.name)}
                    </b>
                    <span className="truncate text-[11px] text-muted-foreground">Data studio</span>
                  </span>
                </div>
                <div className="flex items-center gap-1.5 px-2 py-1 text-xs">
                  <span className="relative flex size-1.5 shrink-0" aria-hidden>
                    {isRunning && (
                      <span className="absolute inline-flex size-full animate-ping rounded-full bg-sky-500 opacity-75" />
                    )}
                    <span
                      className={
                        isRunning
                          ? "relative inline-flex size-1.5 rounded-full bg-sky-500"
                          : isCompleted
                            ? "relative inline-flex size-1.5 rounded-full bg-emerald-500"
                            : isFailed
                              ? "relative inline-flex size-1.5 rounded-full bg-rose-500"
                              : isStopped
                                ? "relative inline-flex size-1.5 rounded-full bg-muted-foreground/60"
                                : "relative inline-flex size-1.5 rounded-full bg-amber-500"
                      }
                    />
                  </span>
                  <span className="shrink-0 font-mono text-muted-foreground">{runTag}</span>
                  <span className="min-w-0 flex-1 truncate font-medium text-foreground">{run.title}</span>
                  {isFailed ? (
                    <Badge
                      variant="outline"
                      className="h-4.5 shrink-0 border-rose-500/35 bg-rose-500/10 px-1.5 text-[10px] text-rose-800 dark:border-rose-400/35 dark:text-rose-300"
                    >
                      Failed
                    </Badge>
                  ) : !isRunning ? (
                    <Badge variant="outline" className="h-4.5 shrink-0 gap-1 px-1.5 text-[10px] text-muted-foreground">
                      <Lock className="size-2.5" aria-hidden />
                      Read-only
                    </Badge>
                  ) : null}
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto">
                <StudioSteps foldable compact steps={dataSteps(states)} active={active} onSelect={select} />
              </div>
            </nav>
          )}
        />
      </Suspense>
    </TooltipProvider>
  );
}
