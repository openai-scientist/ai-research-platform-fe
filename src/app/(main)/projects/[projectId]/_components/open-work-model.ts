import type { StageRun } from "@/lib/api/services/stage-runs";
import type { ProjectRef } from "@/lib/projects/project-url";
import { projectUrl, stageRunUrl } from "@/lib/projects/project-url";
import { STAGE_NAME } from "@/lib/projects/stage-name";

import type { InboxItem } from "../workspaces/_components/data-studio/use-project-inbox";

export interface OpenWorkRow {
  id: string;
  label: string;
  title: string;
  href: string;
}

function requestLabel(item: InboxItem): string {
  if (item.kind === "tokens") return "A request for more tokens waits for an answer";
  if (item.kind !== "design") return "A handoff waits for an answer";
  if (item.id.startsWith("assigned:")) return "An assigned question waits for a design";
  return item.statusLabel === "Returned" ? "A returned design waits for changes" : "A design waits for approval";
}

/** What is still going on in a project: every open run, then the requests someone has to answer. */
export function openWork(project: ProjectRef, runs: readonly StageRun[], inbox: readonly InboxItem[]): OpenWorkRow[] {
  const stage = (kind: string | null) => STAGE_NAME[kind as keyof typeof STAGE_NAME];
  const open = runs
    .filter((run) => run.status === "running" && stage(run.workspace.kind))
    .map((run) => ({
      id: run.id,
      label: `${stage(run.workspace.kind)} #${String(run.number).padStart(3, "0")} is not finished`,
      title: run.title || "Untitled run",
      href: stageRunUrl(project, run),
    }));
  const requests = inbox
    // a finished run nobody handed on is a suggestion, not work left open
    .filter((item) => item.kind !== "decision" && !item.id.startsWith("handoff-run:"))
    .filter((item) => item.state === "open" || item.state === "pending")
    .map((item) => ({
      id: item.id,
      label: requestLabel(item),
      title: item.detail,
      href: projectUrl(project, "/needs-you"),
    }));
  return [...open, ...requests];
}
