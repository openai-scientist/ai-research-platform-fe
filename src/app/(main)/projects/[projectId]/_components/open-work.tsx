"use client";

import Link from "next/link";

import { useQuery } from "@tanstack/react-query";

import { Skeleton } from "@/components/ui/skeleton";
import { stageRuns } from "@/lib/api/services/stage-runs";
import type { ProjectRef } from "@/lib/projects/project-url";

import { useProjectInbox } from "../workspaces/_components/data-studio/use-project-inbox";
import { openWork } from "./open-work-model";

const SHOWN = 5;

const AFTER = {
  complete: "You can complete the project anyway. This work stays open and can still be finished.",
  archive: "You can archive the project anyway. Nobody can go on with this work until the project is restored.",
};

/** The runs and requests still open, read before a project is completed or archived. They do not stop it. */
export function OpenWork({ project, before }: { project: ProjectRef; before: keyof typeof AFTER }) {
  const history = useQuery({
    queryKey: ["stage-history", project.id],
    queryFn: ({ signal }) => stageRuns.history(project.id, signal),
  });
  const inbox = useProjectInbox(project.id);
  if (history.isPending || inbox.isPending) return <Skeleton className="h-16 w-full rounded-lg" />;
  // an addition to the question: when it cannot be read, the question stands without it
  if (history.isError || inbox.isError) return null;

  const rows = openWork(project, history.data.data, inbox.items);
  if (rows.length === 0) return <p className="text-muted-foreground text-sm">No run or request is open.</p>;
  return (
    <section aria-label="Still open" className="flex min-w-0 flex-col gap-2 rounded-lg bg-muted/50 p-3 text-left">
      <h3 className="font-medium text-sm">Still open ({rows.length})</h3>
      <ul className="flex min-w-0 flex-col gap-2">
        {rows.slice(0, SHOWN).map((row) => (
          <li key={row.id} className="min-w-0 text-sm">
            <Link href={row.href} className="block truncate underline-offset-4 hover:underline">
              {row.title}
            </Link>
            <span className="text-muted-foreground text-xs">{row.label}</span>
          </li>
        ))}
      </ul>
      {rows.length > SHOWN && <p className="text-muted-foreground text-xs">and {rows.length - SHOWN} more</p>}
      <p className="text-muted-foreground text-xs">{AFTER[before]}</p>
    </section>
  );
}
