"use client";

import { useEffect } from "react";

import { useRouter, useSearchParams } from "next/navigation";

import { toast } from "sonner";

import { fetchRuns } from "@/lib/api/services/fetch-runs";
import { projectUrl } from "@/lib/projects/project-url";
import { isActiveRun } from "@/lib/research-workspace";
import { useRunStudio } from "@/lib/run-stream/run-store";

import { RunStudio } from "./run-studio/run-studio";
import { openWritingRun } from "./run-studio/writing/live/open";
import { isWritingRun } from "./run-studio/writing/live/run";
import type { WorkspaceProps } from "./workspace-ui";

// Runs live on the backend; the workspace follows them through their events.
export function ExperimentsSection({ project, canWrite }: WorkspaceProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const selectedRun = searchParams.get("run");
  const attachRun = useRunStudio((s) => s.attachRun);
  const openWorkspace = useRunStudio((s) => s.openWorkspace);
  // `?run=` (from a notification or a link): the run opens in its workspace here.
  useEffect(() => {
    if (!selectedRun) return;
    let current = true;
    fetchRuns
      .getById(project.id, selectedRun)
      .then(({ data: run }) => {
        if (!current) return;
        // A writing run opens in the writing studio.
        if (isWritingRun(run)) openWritingRun(project.id, run);
        else {
          attachRun(project.id, run, isActiveRun(run.status));
          openWorkspace(run.id);
        }
        router.replace(projectUrl(project, "/experiments"));
      })
      .catch((error: unknown) => {
        if (!current) return;
        toast.error(error instanceof Error ? error.message : "Unable to open the run. Please try again.");
        router.replace(projectUrl(project, "/experiments"));
      });
    return () => {
      current = false;
    };
  }, [selectedRun, router, attachRun, openWorkspace, project]);
  if (selectedRun) return null;
  return <RunStudio projectId={project.id} canWrite={canWrite} />;
}
