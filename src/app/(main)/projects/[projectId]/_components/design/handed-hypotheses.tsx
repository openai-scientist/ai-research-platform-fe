"use client";

import Link from "next/link";

import { useQuery } from "@tanstack/react-query";

import { Skeleton } from "@/components/ui/skeleton";
import { useProjectDesignsQuery } from "@/hooks/use-design-query";
import { fetchDesign } from "@/lib/api/services/fetch-design";
import type { WorkspaceLinkRecord } from "@/lib/api/services/hsw";
import { stageRuns } from "@/lib/api/services/stage-runs";
import { projectRefOf } from "@/lib/projects/project-ref";
import { stageRunUrl } from "@/lib/projects/project-url";

import { handoffCards } from "./new-run-model";

/** The question and the hypotheses a request hands to Design, and the run they come from. */
export function HandedHypotheses({ projectId, link }: { projectId: string; link: WorkspaceLinkRecord }) {
  const target = link.target?.workspace_id ?? "";
  // the hypotheses can be read here once they were accepted; before that the source run shows them
  const accepted = link.status === "accepted" && Boolean(target);
  const drafts = useQuery({
    queryKey: ["design-handoff-draft", projectId, target, link.id],
    queryFn: ({ signal }) => fetchDesign.handoffDraft(projectId, target, link.id, signal),
    enabled: accepted,
  });
  const { designs } = useProjectDesignsQuery(projectId, target || undefined);
  const history = useQuery({
    queryKey: ["stage-history", projectId],
    queryFn: ({ signal }) => stageRuns.history(projectId, signal),
  });
  const runs = history.data?.data ?? [];
  if (accepted && drafts.isPending) return <Skeleton className="h-28 w-full rounded-xl" />;

  const questions = (link.items ?? []).flatMap((item) =>
    typeof item.preview?.question_text === "string" ? [item.preview.question_text] : [],
  );
  const hypotheses = (drafts.data ?? []).flatMap((draft) => draft.hypotheses).filter((h) => h.statement);
  const source = runs.find((run) => run.id === link.source?.run_id);
  const numbers = new Set(handoffCards([link], designs).flatMap((card) => card.usedIn));
  const used = runs.filter((run) => run.workspace.id === target && numbers.has(run.number));
  if (questions.length === 0 && hypotheses.length === 0 && !source) return null;
  const project = projectRefOf(projectId);
  const number = (run: { number: number }) => `#${String(run.number).padStart(3, "0")}`;
  return (
    <section
      aria-label="What this hands over"
      className="flex flex-col gap-3 rounded-xl border border-border/80 p-3.5 text-[13px]"
    >
      {questions.map((question) => (
        <div key={question} className="flex flex-col gap-1">
          <h3 className="text-muted-foreground text-xs">Question</h3>
          <p className="font-medium leading-snug [overflow-wrap:anywhere]">{question}</p>
        </div>
      ))}
      {hypotheses.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-muted-foreground text-xs">{hypotheses.length === 1 ? "Hypothesis" : "Hypotheses"}</h3>
          <ul className="flex flex-col gap-2">
            {hypotheses.map((h, i) => (
              <li key={h.id} className="flex items-start gap-2.5 leading-snug">
                <span className="shrink-0 font-semibold tabular-nums">H{i + 1}</span>
                <span className="min-w-0 [overflow-wrap:anywhere]">{h.statement}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {(source || used.length > 0) && (
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {source && (
            <Link href={stageRunUrl(project, source)} className="underline underline-offset-4">
              Open Hypothesis {number(source)}
            </Link>
          )}
          {used.map((run) => (
            <Link key={run.id} href={stageRunUrl(project, run)} className="underline underline-offset-4">
              Open Design {number(run)}
            </Link>
          ))}
        </p>
      )}
    </section>
  );
}
