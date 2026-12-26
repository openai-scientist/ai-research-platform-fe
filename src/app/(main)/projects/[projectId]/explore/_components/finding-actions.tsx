"use client";

import Link from "next/link";

import { ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useExploreSourcesQuery } from "@/hooks/use-explore";
import { useProjectDetailQuery } from "@/hooks/use-projects-query";
import type { ExploreStep } from "@/lib/api/services/fetch-explore";
import { projectRefOf } from "@/lib/projects/project-ref";
import { stageUrl, withStageQuery } from "@/lib/projects/project-url";
import { ProjectStatus } from "@/types/enums";

import { findingParam } from "./explore-finding";

/** From an answer to research: a data run that prepares its dataset, or a hypothesis run that tests it. */
export function FindingActions({ projectId, step }: { projectId: string; step: ExploreStep }) {
  const sources = useExploreSourcesQuery(projectId);
  const project = useProjectDetailQuery(projectId).data?.data;
  const versionId = step.tables?.[0]?.dataset_version_id;
  const dataset = sources.data?.find((source) => source.version_id === versionId)?.dataset_id;
  if (step.kind !== "answer" || step.status !== "ok" || !versionId) return null;
  // a completed project starts no new run
  if (project?.status === ProjectStatus.Completed) return null;

  const href = (stage: "data" | "question") =>
    withStageQuery(stageUrl(projectRefOf(projectId), stage), { new: "1", dataset, finding: findingParam(step) });
  return (
    <section
      aria-label="Use this in research"
      className="flex flex-wrap items-center justify-between gap-3 border-border/75 border-t pt-4"
    >
      <div className="min-w-0 flex-1 basis-56">
        <h3 className="font-medium text-sm">Worth testing?</h3>
        <p className="text-muted-foreground text-xs leading-relaxed">
          An answer here is an idea. A research run checks whether it holds.
        </p>
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button asChild variant="outline" size="sm">
          <Link href={href("data")}>Prepare the data</Link>
        </Button>
        <Button asChild size="sm">
          <Link href={href("question")}>
            Test as a hypothesis
            <ArrowRight data-icon="inline-end" />
          </Link>
        </Button>
      </div>
    </section>
  );
}
