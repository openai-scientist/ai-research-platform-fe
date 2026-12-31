"use client";

import { useState } from "react";

import { cn } from "cn";
import { ArrowRight, Check, CircleDashed, CircleDot } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useApiQuery } from "@/hooks/use-api";
import { studyKeys } from "@/lib/api/query-keys";
import type { WorkspaceKind } from "@/lib/api/services/fetch-workspaces";
import { type RunClosing, stageRuns } from "@/lib/api/services/stage-runs";

import { IntervalPlot } from "../../_components/execution/interval-plot";
import { DetailsDialog } from "../../_components/execution/steps/details-dialog";
import { type ClosingStage, type ClosingView, closingView } from "./run-closing-model";

const FIRST = 3;
/** About what fits in the two lines a point is given. */
const SHORT = 160;

const TONE = {
  tested: "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  first: "border-sky-500/30 bg-sky-500/10 text-sky-800 dark:text-sky-300",
  none: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
} as const;

interface Place {
  kind: WorkspaceKind;
  projectId: string;
  workspaceId: string;
  runId: string;
}

function useClosing({ projectId, workspaceId, runId }: Place, enabled: boolean) {
  return useApiQuery(
    studyKeys.closing(projectId, workspaceId, runId),
    async (signal) => (await stageRuns.closing(projectId, workspaceId, runId, signal)).data,
    { enabled, staleTime: 5 * 60_000, retry: false },
  );
}

/** Of an ended run: the answer it leaves, and behind Details how far each stage got and what is missing. */
export function RunClosingCard({
  early = false,
  ...place
}: Place & { /** Ended before it was finished. */ early?: boolean }) {
  // the page of a run ended early is kept and quick to read; any other is gathered when it is asked for
  const closing = useClosing(place, early);
  const view = closing.data ? closingView(closing.data, place.kind) : null;
  return (
    <section
      aria-label="Where the question stands"
      className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-background px-3.5 py-3 shadow-2xs"
    >
      <div className="min-w-0">
        <h3 className="font-medium text-foreground text-xs">Where the question stands</h3>
        <p className="mt-0.5 text-[11.5px] text-muted-foreground leading-snug">
          {view ? view.standing : "The answer so far and what is missing"}
        </p>
      </div>
      <DetailsDialog
        title="Where the question stands"
        description="The answer this run leaves, how far the study got and what could change it."
      >
        <ClosingBody {...place} />
      </DetailsDialog>
    </section>
  );
}

function ClosingBody(place: Place) {
  const closing = useClosing(place, true);
  if (closing.data) return <ClosingPage closing={closing.data} kind={place.kind} />;
  if (closing.isError)
    return (
      <Button variant="outline" size="sm" className="self-start" onClick={() => void closing.refetch()}>
        Try again
      </Button>
    );
  return (
    <div className="flex flex-col gap-3" role="status">
      <p className="text-muted-foreground text-sm">Gathering what each stage holds. This can take a minute.</p>
      <Skeleton className="h-16 w-full rounded-xl" />
      <Skeleton className="h-32 w-full rounded-xl" />
      <Skeleton className="h-16 w-full rounded-xl" />
    </div>
  );
}

function ClosingPage({ closing, kind }: { closing: RunClosing; kind: WorkspaceKind }) {
  const view = closingView(closing, kind);
  return (
    <>
      <section className="flex flex-col items-start gap-2">
        {closing.question && (
          <h3 className="font-heading font-semibold text-base leading-snug [overflow-wrap:anywhere]">
            {closing.question}
          </h3>
        )}
        <Badge variant="outline" className={TONE[view.tone]}>
          {view.standing}
        </Badge>
        {view.why && <p className="text-sm">{view.why}</p>}
      </section>

      <Stages stages={view.stages} />

      {closing.answered && <Answer closing={closing} view={view} />}

      {closing.person_says.map((said) => (
        <Quote key={said.what + said.text} said={said} />
      ))}

      <Points title="What could change the answer" points={view.couldChange} />
      <Points title="Left open" points={view.open} />
    </>
  );
}

/** What a person wrote in the run, in their own words. */
function Quote({ said }: { said: RunClosing["person_says"][number] }) {
  const [all, setAll] = useState(said.text.length <= SHORT * 2);
  return (
    <div className="flex flex-col items-start gap-1">
      <blockquote className="border-l-2 pl-3 text-sm [overflow-wrap:anywhere]">
        <span className="block text-muted-foreground text-xs">
          {said.what === "conclusion" ? "Conclusion written in the run" : "Why the run was ended"}
        </span>
        <span className={all ? undefined : "line-clamp-3"}>{said.text}</span>
      </blockquote>
      {!all && (
        <Button variant="ghost" size="sm" onClick={() => setAll(true)}>
          Read in full
        </Button>
      )}
    </div>
  );
}

const STAGE_STATE = {
  done: { icon: Check, label: "Done", cls: "text-emerald-700 dark:text-emerald-400" },
  handed_on: { icon: Check, label: "Handed on", cls: "text-emerald-700 dark:text-emerald-400" },
  unfinished: { icon: CircleDot, label: "Not finished", cls: "text-amber-700 dark:text-amber-400" },
  later: { icon: ArrowRight, label: "After this run", cls: "text-muted-foreground" },
  not_reached: { icon: CircleDashed, label: "Not reached", cls: "text-muted-foreground" },
} as const;

function Stages({ stages }: { stages: ClosingStage[] }) {
  return (
    <ol aria-label="How far the study got" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {stages.map((stage) => {
        const { icon: Icon, label, cls } = STAGE_STATE[stage.state];
        return (
          <li
            key={stage.kind}
            className={cn(
              "flex flex-col gap-0.5 rounded-xl border px-3 py-2.5",
              stage.state === "not_reached" && "border-dashed",
            )}
          >
            <span className="font-medium text-xs">{stage.label}</span>
            <span className={cn("flex items-center gap-1 text-[11.5px]", cls)}>
              <Icon className="size-3 shrink-0" aria-hidden />
              {label}
            </span>
            {stage.steps.length > 0 && (
              <span className="text-[11px] text-muted-foreground leading-snug">{stage.steps.join(", ")}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function Answer({ closing, view }: { closing: RunClosing; view: ClosingView }) {
  const [full, setFull] = useState(view.numbers.length === 0);
  const looks = closing.other_looks.length;
  return (
    <section className="flex flex-col gap-3">
      <h4 className="font-medium text-sm">The answer so far</h4>
      {view.verdicts.map((verdict) => (
        <div key={verdict.claim} className="flex flex-col gap-0.5 [overflow-wrap:anywhere]">
          <p className="font-medium text-sm leading-snug">{verdict.says}</p>
          <p className="text-muted-foreground text-sm leading-snug">{verdict.claim}</p>
        </div>
      ))}
      {view.numbers.map((number) => (
        <div key={JSON.stringify(number.source)} className="flex flex-col gap-2">
          {number.claim && <p className="text-sm leading-relaxed [overflow-wrap:anywhere]">{number.claim}</p>}
          <IntervalPlot
            rows={[
              {
                label: number.label,
                estimate: number.estimate,
                low: number.low,
                high: number.high,
                faint: view.tone === "first",
              },
            ]}
            margin={number.size_that_matters}
            unit={number.unit ?? number.label.split(",")[0]}
          />
        </div>
      ))}
      {full ? (
        <p className="text-sm leading-relaxed [overflow-wrap:anywhere]">{view.full}</p>
      ) : (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => setFull(true)}>
          Read the answer in full
        </Button>
      )}
      {looks > 0 && (
        <p className="text-muted-foreground text-xs">
          {looks} other {looks === 1 ? "look" : "looks"} at the data {looks === 1 ? "is" : "are"} not part of this
          answer and may say otherwise.
        </p>
      )}
    </section>
  );
}

/** The first few in short; the button gives all of them, whole. */
function Points({ title, points }: { title: string; points: string[] }) {
  const [all, setAll] = useState(false);
  if (points.length === 0) return null;
  const cut = points.length > FIRST || points.some((point) => point.length > SHORT);
  return (
    <section className="flex flex-col gap-2">
      <h4 className="font-medium text-sm">
        {title} <span className="font-normal text-muted-foreground tabular-nums">{points.length}</span>
      </h4>
      <ul className="flex flex-col gap-1.5">
        {(all ? points : points.slice(0, FIRST)).map((point) => (
          <li key={point} className="flex gap-2 text-foreground/90 text-sm leading-snug">
            <span className="mt-2 size-1 shrink-0 rounded-full bg-muted-foreground" aria-hidden />
            <span className={cn("min-w-0 [overflow-wrap:anywhere]", !all && cut && "line-clamp-2")}>{point}</span>
          </li>
        ))}
      </ul>
      {!all && cut && (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => setAll(true)}>
          {points.length > FIRST ? `Read all ${points.length} in full` : "Read in full"}
        </Button>
      )}
    </section>
  );
}
