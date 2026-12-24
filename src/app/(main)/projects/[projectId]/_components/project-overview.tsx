"use client";

import Link from "next/link";

import { cn } from "cn";
import { MessageCircleQuestionMark, RotateCcw, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { useApiQuery } from "@/hooks/use-api";
import { useDatasetsQuery } from "@/hooks/use-datasets-query";
import { useManagerResearchQuery } from "@/hooks/use-manager-query";
import { useProjectDetailQuery } from "@/hooks/use-projects-query";
import { workspaceKeys } from "@/lib/api/query-keys";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { fetchWorkspaceSettings } from "@/lib/api/services/fetch-workspace-settings";
import { stageRuns } from "@/lib/api/services/stage-runs";
import { getProjectAccess } from "@/lib/auth/project-access";
import { ProjectStatus } from "@/types/enums";

import { ProjectStatusBadge } from "../../_components/project-status-badge";
import { useProjectInbox } from "../workspaces/_components/data-studio/use-project-inbox";
import { stageUrl } from "../workspaces/_components/workspace-links";
import { BudgetUsageCard } from "./budget-usage-card";
import { ExperimentActivityCard } from "./experiment-activity-card";
import { GettingStartedCard } from "./getting-started-card";
import { toManagerDashboard } from "./manager-dashboard-data";
import { ProjectKpiStrip } from "./project-kpi-strip";
import { RecentActivityCard } from "./recent-activity-card";
import { RecentExperimentsCard, WarningsCard } from "./research-highlights";
import { ResearchLoopCard } from "./research-loop-card";
import { OverviewBodySkeleton } from "./workspace-skeletons";

export function ProjectOverview({ project: initialProject }: { readonly project: ProjectItem }) {
  const projectQuery = useProjectDetailQuery(initialProject.id);
  const research = useManagerResearchQuery(initialProject.id);
  const history = useApiQuery(["stage-history", initialProject.id], (signal) =>
    stageRuns.history(initialProject.id, signal),
  );
  const inbox = useProjectInbox(initialProject.id);
  const datasets = useDatasetsQuery(initialProject.id, { limit: 100 }, { silentErrorCodes: ["DATASET_ACCESS_DENIED"] });
  const project = projectQuery.data?.data ?? initialProject;
  const access = getProjectAccess(project.my_role, project.status);
  // Spending is a project manager's; asking for it as another member only fails.
  const spending = useApiQuery(
    workspaceKeys.usage(initialProject.id),
    (signal) => fetchWorkspaceSettings.usage(initialProject.id, undefined, signal),
    { enabled: access.canAccessSettings },
  );
  const baseUrl = `/projects/${project.id}`;
  if (!access.canRead) return null;
  const canWrite = !projectQuery.isError && access.canWrite;
  // A completed project can still take data, but a new run needs it reopened first.
  const completed = project.status === ProjectStatus.Completed;
  const objective = project.objective ?? project.description ?? "No objective provided.";

  const datasetList = datasets.data?.data;
  const datasetSummary = datasetList
    ? { total: datasetList.length, ready: datasetList.filter((dataset) => dataset.latest_version !== null).length }
    : null;
  const spendingUsage = spending.isError ? null : spending.data?.data;

  // The heading and actions need only the project, so they show while the runs load.
  const header = (
    <div className="flex flex-col items-start justify-between gap-4 lg:flex-row lg:items-end">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-heading text-3xl tracking-tight">{project.name}</h1>
          <ProjectStatusBadge status={project.status} />
        </div>
        <p className="line-clamp-1 max-w-3xl text-muted-foreground text-sm" title={objective}>
          {objective}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {canWrite && (
          <Button asChild variant="outline">
            <Link prefetch={false} href={`${baseUrl}/datasets#upload-dataset`}>
              <Upload data-icon="inline-start" />
              Upload dataset
            </Link>
          </Button>
        )}
        {canWrite && !completed && (
          <Button asChild>
            <Link prefetch={false} href={stageUrl(project.id, "question")}>
              <MessageCircleQuestionMark data-icon="inline-start" />
              New research question
            </Link>
          </Button>
        )}
        {completed && access.canAccessSettings && (
          <Button asChild>
            <Link prefetch={false} href={`${baseUrl}/settings?tab=danger`}>
              <RotateCcw data-icon="inline-start" />
              Reopen project
            </Link>
          </Button>
        )}
      </div>
    </div>
  );

  if (research.isPending || history.isPending) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <OverviewBodySkeleton />
      </div>
    );
  }
  if (!research.data || !history.data) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Project overview</EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button
              variant="outline"
              onClick={() => void Promise.all([research.refetch(), history.refetch()])}
              disabled={research.isFetching || history.isFetching}
            >
              Reload overview
            </Button>
          </EmptyContent>
        </Empty>
      </div>
    );
  }
  const dashboard = toManagerDashboard(project, research.data, {
    runs: history.data.data,
    waitingRunIds: new Set(
      inbox.items
        // a design to approve or to revise holds its run up like a question of the agent does
        .filter(
          (item) => item.mine && (item.kind === "decision" || (item.kind === "design" && item.state === "pending")),
        )
        .map((item) => item.runId),
    ),
    pausedRunIds: new Set(inbox.pausedRuns.filter((run) => run.mine).map((run) => run.id)),
  });
  const runsHref = dashboard.runsHref ?? stageUrl(project.id, "question");
  // Runs of the stages have no budget of their own, so there is nothing to show beside the chart.
  const showBudget = dashboard.latestRunBudget !== null;

  return (
    <div className="flex flex-col gap-6">
      {header}

      <GettingStartedCard projectId={project.id} datasetCount={datasetSummary?.total ?? null} canWrite={canWrite} />

      <ProjectKpiStrip
        baseUrl={baseUrl}
        canOpenSettings={access.canAccessSettings}
        dashboard={dashboard}
        datasets={datasetSummary}
        spending={spendingUsage}
      />

      <div className="grid gap-4 xl:grid-cols-3">
        <div className={cn("min-w-0", showBudget ? "xl:col-span-2" : "xl:col-span-3")}>
          <ExperimentActivityCard activity={dashboard.experimentActivity} />
        </div>
        {showBudget && (
          <BudgetUsageCard
            budgets={dashboard.budgets}
            latestRun={dashboard.latestRunBudget}
            live
            settingsHref={access.canAccessSettings ? `${baseUrl}/settings?tab=spending` : undefined}
          />
        )}
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 xl:col-span-2">
          <ResearchLoopCard dashboard={dashboard} />
          <div className="flex-1">
            <RecentExperimentsCard allHref={runsHref} experiments={dashboard.recentExperiments} />
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <WarningsCard
            allHref={runsHref}
            baseUrl={baseUrl}
            checking={inbox.isPending && !inbox.isError}
            warnings={dashboard.warnings}
          />
          {access.canViewActivity && (
            <div className="flex-1">
              <RecentActivityCard
                projectId={project.id}
                canOpenAll
                allHref={access.canAccessSettings ? `${baseUrl}/settings?tab=activity` : `${baseUrl}/activity`}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
