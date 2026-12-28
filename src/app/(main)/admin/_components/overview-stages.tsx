import { RunsByStageChart } from "@/components/runs-by-stage-chart";
import { ShareDonut } from "@/components/share-donut";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { AdminOverviewData } from "@/lib/api/services/admin-monitoring-types";
import { PROJECT_STATUS_LABELS } from "@/lib/projects/project-status";
import { ProjectStatus } from "@/types/enums";

import { stageCounts } from "./overview-model";

/** How far research is on the whole platform: the runs of each stage. */
export function ResearchStages({ data, loading }: { readonly data?: AdminOverviewData; readonly loading: boolean }) {
  const stages = stageCounts(data);
  return (
    <Card className="h-full min-w-0">
      <CardHeader>
        <CardTitle>Runs by stage</CardTitle>
        <CardDescription>How far research is, in every project that is not archived.</CardDescription>
      </CardHeader>
      <CardContent className="flex-1">
        {loading && <Skeleton className="h-64 w-full" />}
        {!loading && !stages && (
          <p className="py-8 text-center text-muted-foreground text-sm">The runs are not available.</p>
        )}
        {!loading && stages && <RunsByStageChart stages={stages} className="h-64" />}
      </CardContent>
    </Card>
  );
}

/** The colours the projects' own badges use. */
const STATUS_COLOR: Record<ProjectStatus, string> = {
  [ProjectStatus.Researching]: "var(--color-violet-500)",
  [ProjectStatus.NeedsReview]: "var(--color-amber-400)",
  [ProjectStatus.DataReady]: "var(--color-sky-500)",
  [ProjectStatus.Completed]: "var(--color-emerald-500)",
  [ProjectStatus.Draft]: "var(--color-slate-500)",
  [ProjectStatus.Archived]: "var(--color-slate-400)",
};

export function ProjectsByStatus({ data, loading }: { readonly data?: AdminOverviewData; readonly loading: boolean }) {
  const items = data?.breakdowns.find((item) => item.key === "projects_by_status")?.items ?? [];
  const total = items.reduce((sum, item) => sum + item.value, 0);
  return (
    <Card className="h-full min-w-0">
      <CardHeader>
        <CardTitle>Projects by status</CardTitle>
        <CardDescription>Archived projects are left out.</CardDescription>
      </CardHeader>
      <CardContent className="flex-1">
        {loading ? (
          <Skeleton className="mx-auto size-44 rounded-full" />
        ) : (
          <ShareDonut
            center={total}
            caption={total === 1 ? "project" : "projects"}
            shares={items
              .toSorted((a, b) => b.value - a.value)
              .map((item) => ({
                key: item.id,
                label: PROJECT_STATUS_LABELS[item.id as ProjectStatus] ?? item.label,
                value: item.value,
                color: STATUS_COLOR[item.id as ProjectStatus] ?? "var(--color-slate-400)",
              }))}
          />
        )}
      </CardContent>
    </Card>
  );
}
