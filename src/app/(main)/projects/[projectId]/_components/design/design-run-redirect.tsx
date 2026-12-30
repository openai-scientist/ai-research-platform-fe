"use client";

import { useEffect } from "react";

import { useRouter } from "next/navigation";

import { useProjectDesignsQuery } from "@/hooks/use-design-query";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { StageRun } from "@/lib/api/services/stage-runs";
import { runLabel } from "@/lib/design-runs";
import { listedDesignUrl, stageUrl, withStageQuery } from "@/lib/projects/project-url";

import { DataStudioSkeleton } from "../../workspaces/_components/data-studio/data-studio";

/** A design run has no studio of its own: its work is read in its first design, or listed on the Design page. */
export function DesignRunRedirect({
  project,
  workspaceId,
  run,
}: {
  project: ProjectItem;
  workspaceId: string;
  run: StageRun;
}) {
  const router = useRouter();
  const { designs, isPending } = useProjectDesignsQuery(project.id, workspaceId);
  const first = designs.find((design) => design.run?.id === run.id);
  const to = first
    ? listedDesignUrl(project, first, designs)
    : withStageQuery(stageUrl(project, "design"), { tab: "runs", find: runLabel(run) });
  useEffect(() => {
    if (!isPending) router.replace(to);
  }, [isPending, router, to]);
  return <DataStudioSkeleton />;
}
