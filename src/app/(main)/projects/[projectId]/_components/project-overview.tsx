"use client";

import Link from "next/link";

import { cn } from "cn";
import { BookOpenText, MessageCircleQuestionMark, RotateCcw, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { useApiQuery } from "@/hooks/use-api";
import { useDatasetsQuery } from "@/hooks/use-datasets-query";
import { useMembersQuery } from "@/hooks/use-members-query";
import { useProjectDetailQuery } from "@/hooks/use-projects-query";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { stageRuns } from "@/lib/api/services/stage-runs";
import { getProjectAccess } from "@/lib/auth/project-access";
import { projectUrl, stageUrl, withStageQuery } from "@/lib/projects/project-url";
import { ProjectStatus } from "@/types/enums";

import { ProjectStatusBadge } from "../../_components/project-status-badge";
import { useProjectInbox } from "../workspaces/_components/data-studio/use-project-inbox";
import { GettingStartedCard } from "./getting-started-card";
import { toProjectOverview, waitingRuns } from "./manager-dashboard-data";
import { OverviewCharts } from "./overview-charts";
import { OverviewNext } from "./overview-next";
import { OverviewStudies } from "./overview-studies";
import { RecentActivityCard } from "./recent-activity-card";
import { starterName } from "./run-starter-name";
import { OverviewBodySkeleton } from "./workspace-skeletons";

const MEMBERS = { limit: 100, status: "active" } as const;

export function ProjectOverview({ project: initialProject }: { readonly project: ProjectItem }) {
  const projectQuery = useProjectDetailQuery(initialProject.id);
  const history = useApiQuery(["stage-history", initialProject.id], (signal) =>
    stageRuns.history(initialProject.id, signal),
  );
  const inbox = useProjectInbox(initialProject.id);
  const datasets = useDatasetsQuery(initialProject.id, { limit: 100 }, { silentErrorCodes: ["DATASET_ACCESS_DENIED"] });
  const members = useMembersQuery(initialProject.id, MEMBERS);
  const project = projectQuery.data?.data ?? initialProject;
  const access = getProjectAccess(project.my_role, project.status);
  const baseUrl = projectUrl(project);
  if (!access.canRead) return null;
  const canWrite = !projectQuery.isError && access.canWrite;
  // A completed project can still take data, but a new run needs it reopened first.
  const completed = project.status === ProjectStatus.Completed;
  const objective = project.objective ?? project.description ?? "No objective provided.";

  const datasetList = datasets.data?.data;
  const datasetSummary = datasetList
    ? { total: datasetList.length, ready: datasetList.filter((dataset) => dataset.latest_version !== null).length }
    : null;

  // before an experiment ran, the report has no result to read
  const tested = history.data?.data.some((run) => run.workspace.kind === "execution") ?? false;

  // The heading and actions need only the project, so they show while the runs load.
  // The one black button is the next step below.
  const header = (
    <div className="flex flex-col items-start justify-between gap-4 lg:flex-row lg:items-end">
      <div className="flex min-w-0 max-w-full flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="wrap-anywhere min-w-0 font-heading text-3xl tracking-tight">{project.name}</h1>
          <ProjectStatusBadge status={project.status} />
        </div>
        <p className="line-clamp-2 max-w-3xl text-muted-foreground text-sm" title={objective}>
          {objective}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {tested && (
          <Button asChild variant="outline">
            <Link prefetch={false} href={`${baseUrl}/report`}>
              <BookOpenText data-icon="inline-start" />
              Read the report
            </Link>
          </Button>
        )}
        {canWrite && (
          <Button asChild variant="outline">
            <Link prefetch={false} href={`${baseUrl}/datasets#upload-dataset`}>
              <Upload data-icon="inline-start" />
              Upload dataset
            </Link>
          </Button>
        )}
        {canWrite && !completed && (
          <Button asChild variant="outline">
            <Link prefetch={false} href={withStageQuery(stageUrl(project, "question"), { new: "1" })}>
              <MessageCircleQuestionMark data-icon="inline-start" />
              New research question
            </Link>
          </Button>
        )}
        {completed && access.canAccessSettings && (
          <Button asChild>
            <Link prefetch={false} href={`${baseUrl}/settings`}>
              <RotateCcw data-icon="inline-start" />
              Reopen project
            </Link>
          </Button>
        )}
      </div>
    </div>
  );

  if (history.isPending) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <OverviewBodySkeleton />
      </div>
    );
  }
  if (!history.data) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Project overview</EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" onClick={() => void history.refetch()} disabled={history.isFetching}>
              Reload overview
            </Button>
          </EmptyContent>
        </Empty>
      </div>
    );
  }
  const nameOf = (id: string | null | undefined) =>
    starterName({ starterId: id, currentUserId: undefined, members: members.data?.data, complete: false });
  const waiting = waitingRuns(inbox.items, history.data.data, nameOf);
  const { stages, lead, others } = toProjectOverview(project, {
    runs: history.data.data,
    waiting,
    inbox: inbox.items,
  });
  const recentActivity = access.canViewActivity ? (
    <RecentActivityCard
      projectId={project.id}
      canOpenAll
      allHref={access.canAccessSettings ? `${baseUrl}/settings?tab=activity` : `${baseUrl}/activity`}
    />
  ) : null;

  // Before the first run every figure below would be a zero, so the page shows only the way to that run.
  if (history.data.data.length === 0) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <GettingStartedCard projectId={project.id} datasetCount={datasetSummary?.total ?? null} canWrite={canWrite} />
        {recentActivity}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {header}

      <GettingStartedCard projectId={project.id} datasetCount={datasetSummary?.total ?? null} canWrite={canWrite} />

      <OverviewNext
        lead={lead}
        others={others}
        checking={inbox.isPending && !inbox.isError}
        allHref={`${baseUrl}/needs-you`}
      />

      <OverviewCharts
        projectId={project.id}
        stages={stages}
        reportHref={`${baseUrl}/report`}
        spendingHref={access.canAccessSettings ? `${baseUrl}/settings?tab=spending` : undefined}
      />

      <div className={cn("grid gap-6", recentActivity && "xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]")}>
        <OverviewStudies project={project} waiting={waiting} canStart={canWrite && !completed} />
        {recentActivity}
      </div>
    </div>
  );
}
