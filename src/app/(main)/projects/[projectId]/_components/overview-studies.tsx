"use client";

import Link from "next/link";

import { cn } from "cn";
import { ArrowRight, RefreshCw } from "lucide-react";

import { type StageTone, StageTrack, type TrackStep } from "@/components/stage-track";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { Study, StudyRun } from "@/lib/api/services/fetch-research";
import { projectUrl, stageRunUrl, stageUrl, withStageQuery } from "@/lib/projects/project-url";

import { figuresOf } from "../report/_components/paper-model";
import {
  findingsOf,
  lineAtWork,
  resultOf,
  runNumber,
  STAGES,
  stageRunsOf,
  statementsOf,
  studyUrl,
  tagsOf,
  titleOf,
} from "../report/_components/study-model";
import { type TestRead, useTests } from "../report/_components/use-tests";
import { metricOf } from "./execution/execution-model";
import { IntervalPlot } from "./execution/interval-plot";
import { INK } from "./execution/step-parts";
import type { WaitingRun } from "./manager-dashboard-data";
import { useStudies } from "./use-studies";

/** The rest are one click away, in the Research report. */
const SHOWN = 4;

function stepOf(run: StudyRun, waiting: WaitingRun | undefined): { tone: StageTone; note: string } {
  if (run.status === "completed") return { tone: "done", note: "Done" };
  if (run.status === "failed") return { tone: "failed", note: "Failed" };
  if (run.status !== "running") return { tone: "stopped", note: "Stopped" };
  return waiting ? { tone: "waiting", note: waiting.label } : { tone: "working", note: "Running" };
}

/** What each test of the question found, in the words of the report. */
function Outcome({ study, tests }: { readonly study: Study; readonly tests: Map<string, TestRead> }) {
  const runs = study.lines.flatMap((line) => line.execution ?? []);
  if (runs.length === 0) return <span className="text-muted-foreground text-sm">No result yet</span>;
  return (
    <ul className="flex flex-col gap-1.5 sm:items-end">
      {runs.map((run) => {
        const test = tests.get(run.id);
        if (test?.pending) return <Skeleton key={run.id} className="h-5 w-36" />;
        const state = test?.state;
        const { answers, worth } = resultOf(state?.answers ?? [], state && tagsOf(state), state && statementsOf(state));
        return (
          <li key={run.id} className="flex flex-col text-sm sm:items-end sm:text-right">
            <span>
              {answers.map((answer, i) => (
                <span key={answer.label} className={cn("font-medium", INK[answer.tone])}>
                  {i > 0 && " · "}
                  {answer.tags.length > 0 && `${answer.tags.join(", ")}: `}
                  {answer.label}
                </span>
              ))}
              {answers.length === 0 && (
                <span className="text-muted-foreground">
                  {test?.failed ? "Open the report to read it" : "No result yet"}
                </span>
              )}
            </span>
            <span className="text-muted-foreground text-xs">
              {[runs.length > 1 && `Execution ${runNumber(run)}`, worth?.label].filter(Boolean).join(" · ")}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const FIGURE_ROWS = 3;

/** The numbers behind the answer: a confirmed test before a lead, else the newest that has any. */
function Figure({ study, tests }: { readonly study: Study; readonly tests: Map<string, TestRead> }) {
  const read = study.lines.flatMap(({ execution: run }) => {
    const test = run && tests.get(run.id);
    if (!run || !test?.state) return [];
    const [figure] = figuresOf(findingsOf(test.state, test.contents));
    return figure ? [{ run, figure, confirmed: test.state.answers.some((a) => a.level === "confirmation") }] : [];
  });
  const shown = read.find((entry) => entry.confirmed) ?? read.at(0);
  if (!shown) return null;
  const { run, figure } = shown;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-muted-foreground text-xs">
        What Execution {runNumber(run)} measured
        {read.length > 1 && ". The other tests are in the report"}
      </p>
      <IntervalPlot
        rows={figure.rows.slice(0, FIGURE_ROWS)}
        margin={figure.of.margin}
        unit={metricOf(figure.of.metric).short}
        higherIsBetter={figure.of.higherIsBetter}
      />
    </div>
  );
}

function StudyBlock({
  project,
  study,
  tests,
  waiting,
}: {
  readonly project: ProjectItem;
  readonly study: Study;
  readonly tests: Map<string, TestRead>;
  readonly waiting: ReadonlyMap<string, WaitingRun>;
}) {
  const runs = stageRunsOf(study, lineAtWork(study));
  const steps = STAGES.map((kind): TrackStep => {
    const run = runs[kind];
    if (!run) return { kind, tone: "none" };
    return { kind, number: runNumber(run), href: stageRunUrl(project, run), ...stepOf(run, waiting.get(run.id)) };
  });
  return (
    <li className="flex flex-col gap-5 px-5 py-5">
      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-8">
        <Link
          prefetch={false}
          href={studyUrl(project, study)}
          className="font-(family-name:--font-lora) line-clamp-3 min-w-0 rounded-sm text-[17px] leading-snug underline-offset-4 outline-none [overflow-wrap:anywhere] hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          {titleOf(study)}
        </Link>
        <div className="shrink-0 sm:max-w-56">
          <Outcome study={study} tests={tests} />
        </div>
      </div>
      <StageTrack label="How far this question is" steps={steps} />
      <Figure study={study} tests={tests} />
    </li>
  );
}

/** Every question of the project: the way it went through the four stages, and what came out. */
export function OverviewStudies({
  project,
  waiting,
  canStart,
}: {
  readonly project: ProjectItem;
  readonly waiting: ReadonlyMap<string, WaitingRun>;
  /** Whether the reader may start a run now. */
  readonly canStart: boolean;
}) {
  const found = useStudies(project.id);
  const studies = found.data?.studies ?? [];
  const shown = studies.slice(0, SHOWN);
  const unused = (found.data?.unused_data ?? []).slice(0, Math.max(0, SHOWN - shown.length));
  const tests = useTests(
    project.id,
    shown.flatMap((study) => study.lines.flatMap((line) => line.execution ?? [])),
    true,
  );

  return (
    <section
      aria-labelledby="overview-studies"
      className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10"
    >
      <header className="flex items-center justify-between gap-4 border-b px-5 py-3.5">
        <div className="flex min-w-0 flex-col">
          <h2 id="overview-studies" className="font-heading font-medium text-base">
            Research questions
          </h2>
          <p className="text-muted-foreground text-sm">How far each one is, and what came out.</p>
        </div>
        {studies.length > 0 && (
          <Button asChild variant="ghost" size="sm">
            <Link prefetch={false} href={projectUrl(project, "/report")}>
              {studies.length > SHOWN ? `All ${studies.length} reports` : "Reports"}
              <ArrowRight data-icon="inline-end" />
            </Link>
          </Button>
        )}
      </header>
      {found.isPending && (
        <div role="status" aria-label="Loading research questions" className="flex flex-col gap-5 p-5">
          <Skeleton className="h-6 w-4/5" />
          <Skeleton className="h-16 w-full" />
        </div>
      )}
      {found.isError && !found.data && (
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <p className="text-muted-foreground text-sm">The research questions are not loaded.</p>
          <Button variant="outline" size="sm" disabled={found.isFetching} onClick={() => void found.refetch()}>
            <RefreshCw data-icon="inline-start" /> Load again
          </Button>
        </div>
      )}
      <ul className="divide-y">
        {shown.map((study) => (
          <StudyBlock key={study.id} project={project} study={study} tests={tests} waiting={waiting} />
        ))}
        {unused.map((run) => (
          <li key={run.id} className="flex flex-col gap-5 px-5 py-5">
            <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-8">
              <p className="line-clamp-2 min-w-0 text-[15px] text-muted-foreground leading-snug">
                {run.title || "Data preparation"}: no question asked yet
              </p>
              {canStart && run.status === "completed" && (
                <Button asChild variant="outline" size="sm" className="self-end sm:self-auto">
                  <Link prefetch={false} href={withStageQuery(stageUrl(project, "question"), { new: "1" })}>
                    Ask a question
                  </Link>
                </Button>
              )}
            </div>
            <StageTrack
              label="How far this data is"
              steps={STAGES.map((kind) =>
                kind === "data"
                  ? {
                      kind,
                      number: runNumber(run),
                      href: stageRunUrl(project, run),
                      ...stepOf(run, waiting.get(run.id)),
                    }
                  : { kind, tone: "none" as const },
              )}
            />
          </li>
        ))}
      </ul>
      {found.data && shown.length + unused.length === 0 && (
        <p className="p-5 text-muted-foreground text-sm">
          No question yet. It appears here once a Hypothesis run has started.
        </p>
      )}
    </section>
  );
}
