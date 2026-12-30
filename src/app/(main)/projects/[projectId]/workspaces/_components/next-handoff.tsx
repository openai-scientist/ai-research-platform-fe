"use client";

import { type ReactNode, useState } from "react";

import Link from "next/link";

import { ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { StageRun } from "@/lib/api/services/stage-runs";
import { projectRefOf } from "@/lib/projects/project-ref";
import { stageUrl, withStageQuery } from "@/lib/projects/project-url";

import { type NextStage, useNextStage } from "../../_components/run-trail/use-trail";
import { InboxHandoffDialog } from "./data-studio/inbox-handoff-dialog";
import { useRunRights } from "./use-can-write";

/**
 * Where a finished run leads, with its handoff opened in place: the dialog belongs to the page, so the person
 * never has to look for it in another tab.
 */
export function useNextHandoff(
  project: ProjectItem,
  kind: "data" | "question",
  /** `finishing`: its last decision was taken and the page is about to complete it. */
  run: { id: string; workspaceId: string; title: string; finishing?: boolean },
): { next: NextStage & { onOpen?: () => void }; dialog: ReactNode } {
  const stage = useNextStage(project, kind, run.id, run.finishing);
  const { canWrite } = useRunRights(project);
  const [open, setOpen] = useState(false);
  if (!stage.handoff) return { next: stage, dialog: null };
  return {
    next: { ...stage, onOpen: () => setOpen(true) },
    dialog: open ? (
      <InboxHandoffDialog
        projectId={project.id}
        item={{
          id: `handoff-run:${run.id}`,
          kind: "approval",
          workspaceId: run.workspaceId,
          workspaceName: "",
          workspaceKind: kind,
          runId: run.id,
          runTag: "",
          title: run.title,
          detail: "",
          href: withStageQuery(stageUrl(projectRefOf(project.id), kind), {
            tab: "handoffs",
            owner: run.workspaceId,
            approve: run.id,
          }),
          state: "pending",
          mine: true,
        }}
        canWrite={canWrite}
        onClose={() => setOpen(false)}
      />
    ) : null,
  };
}

/** The next step of a finished run on its stage's page: one sentence and one button. */
export function RunNextStep({
  project,
  kind,
  run,
}: {
  project: ProjectItem;
  kind: "data" | "question";
  run: StageRun;
}) {
  const { next, dialog } = useNextHandoff(project, kind, {
    id: run.id,
    workspaceId: run.workspace_id,
    title: run.title || "Handoff",
  });
  const icon = <ArrowRight data-icon="inline-end" />;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t pt-3.5">
      <p className="min-w-0 flex-1 basis-56 text-sm">
        <span className="text-muted-foreground">Next step: </span>
        {next.text}
      </p>
      {next.onOpen ? (
        <Button size="sm" variant={next.handoff?.waiting ? "outline" : "default"} onClick={next.onOpen}>
          {next.label}
          {icon}
        </Button>
      ) : (
        <Button asChild size="sm" variant={next.made ? "outline" : "default"}>
          <Link href={next.href}>
            {next.label}
            {icon}
          </Link>
        </Button>
      )}
      {dialog}
    </div>
  );
}
