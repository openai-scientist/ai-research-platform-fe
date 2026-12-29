"use client";

import Link from "next/link";

import { cn } from "cn";
import { ArrowRight, ChevronRight, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { Study } from "@/lib/api/services/fetch-research";
import { projectUrl } from "@/lib/projects/project-url";
import { STAGE_NAME } from "@/lib/projects/stage-name";

import { resultOf, runNumber, STAGES, statementsOf, tagsOf } from "../report/_components/study-model";
import { type TestRead, useTests } from "../report/_components/use-tests";
import { timeAgo } from "./dataset-format";
import { INK } from "./execution/step-parts";
import type { WaitingRun } from "./manager-dashboard-data";
import { type QuestionRow, toRows } from "./overview-questions";
import { BOARD_DOT } from "./stage-board";
import { useStudies } from "./use-studies";

/** The rest are one click away, in the Research report. */
const SHOWN = 6;

const columns = "@2xl:grid @2xl:grid-cols-[minmax(0,1fr)_10rem_9rem_1rem] @2xl:items-center @2xl:gap-x-6";

/** The four stages as one bar: what is done, and the one the question is at. */
function Progress({ row }: { readonly row: QuestionRow }) {
  const { passed, tone, state } = row;
  const at = STAGES[passed];
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div
        role="img"
        aria-label={`${passed} of ${STAGES.length} stages done${at ? `, now ${STAGE_NAME[at]}` : ""}`}
        className="grid grid-cols-4 gap-1"
      >
        {STAGES.map((kind, i) => (
          <span
            key={kind}
            title={STAGE_NAME[kind]}
            className={cn(
              "h-1.5 rounded-full bg-foreground/10",
              i < passed && BOARD_DOT.emerald,
              i === passed && tone !== "muted" && BOARD_DOT[tone],
              i === passed && state === "Running" && "animate-pulse motion-reduce:animate-none",
            )}
          />
        ))}
      </div>
      <span className={cn("font-medium text-xs", INK[tone])}>{state}</span>
    </div>
  );
}

/** What each test of the question found, in the words of the report. */
function Result({ study, tests }: { readonly study: Study | null; readonly tests: Map<string, TestRead> }) {
  const runs = study?.lines.flatMap((line) => line.execution ?? []) ?? [];
  const read = runs.flatMap((run) => {
    const test = tests.get(run.id);
    if (test?.pending) return [<Skeleton key={run.id} className="h-5 w-28" />];
    const state = test?.state;
    const { answers, worth } = resultOf(state?.answers ?? [], state && tagsOf(state), state && statementsOf(state));
    if (answers.length === 0 && !test?.failed) return [];
    return [
      <span key={run.id} className="flex flex-col">
        <span className="text-sm">
          {answers.map((answer, i) => (
            <span key={answer.label} className={cn("font-medium", INK[answer.tone])}>
              {i > 0 && " · "}
              {answer.tags.length > 0 && `${answer.tags.join(", ")}: `}
              {answer.label}
            </span>
          ))}
          {test?.failed && <span className="text-muted-foreground">Open the report to read it</span>}
        </span>
        <span className="text-muted-foreground text-xs">
          {[runs.length > 1 && `Execution ${runNumber(run)}`, worth?.label].filter(Boolean).join(" · ")}
        </span>
      </span>,
    ];
  });
  if (read.length === 0) return <span className="text-muted-foreground text-sm @max-2xl:hidden">No result yet</span>;
  return <div className="flex min-w-0 flex-col gap-1.5">{read}</div>;
}

function Row({ row, tests }: { readonly row: QuestionRow; readonly tests: Map<string, TestRead> }) {
  return (
    <li className="border-t">
      <Link
        prefetch={false}
        href={row.href}
        className={cn(
          "group flex flex-col gap-3 px-4 py-4 outline-none transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none",
          columns,
        )}
      >
        <span className="flex min-w-0 flex-col gap-0.5">
          <span
            title={row.title}
            className={cn(
              "line-clamp-3 leading-snug [overflow-wrap:anywhere]",
              row.study ? "font-(family-name:--font-lora) text-base" : "text-muted-foreground text-sm",
            )}
          >
            {row.title}
          </span>
          <span className="text-muted-foreground text-xs">
            {row.source} · {timeAgo(row.at)}
          </span>
        </span>
        <Progress row={row} />
        <Result study={row.study} tests={tests} />
        <ChevronRight
          aria-hidden="true"
          className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 @max-2xl:hidden motion-reduce:transition-none"
        />
      </Link>
    </li>
  );
}

/** Every question of the project in a line: how far it is, and what came out of it. */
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
  const rows = found.data ? toRows(project, found.data, waiting, canStart) : [];
  const shown = rows.slice(0, SHOWN);
  const tests = useTests(
    project.id,
    shown.flatMap(({ study }) => study?.lines.flatMap((line) => line.execution ?? []) ?? []),
    true,
  );
  const reports = projectUrl(project, "/report");

  return (
    <section
      aria-labelledby="overview-studies"
      className="@container min-w-0 overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10"
    >
      <header className="flex items-start justify-between gap-4 p-4">
        <h2 id="overview-studies" className="font-heading font-medium text-base">
          Research questions
        </h2>
        {(found.data?.studies.length ?? 0) > 0 && (
          <Button asChild variant="ghost" size="sm">
            <Link prefetch={false} href={reports}>
              Reports
              <ArrowRight data-icon="inline-end" />
            </Link>
          </Button>
        )}
      </header>
      {found.isPending && (
        <div role="status" aria-label="Loading research questions" className="flex flex-col gap-3 px-4 pb-4">
          {["a", "b", "c"].map((key) => (
            <Skeleton key={key} className="h-14 w-full" />
          ))}
        </div>
      )}
      {found.isError && !found.data && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-4">
          <p className="text-muted-foreground text-sm">The research questions are not loaded.</p>
          <Button variant="outline" size="sm" disabled={found.isFetching} onClick={() => void found.refetch()}>
            <RefreshCw data-icon="inline-start" /> Load again
          </Button>
        </div>
      )}
      {found.data && rows.length === 0 && (
        <p className="px-4 pb-4 text-muted-foreground text-sm">Questions show here once a run has started.</p>
      )}
      {rows.length > 0 && (
        <>
          <div aria-hidden="true" className={cn("hidden px-4 pb-2 text-muted-foreground text-xs", columns)}>
            <span>Question</span>
            <span>Progress</span>
            <span>Result</span>
          </div>
          <ul>
            {shown.map((row) => (
              <Row key={row.id} row={row} tests={tests} />
            ))}
          </ul>
          {rows.length > SHOWN && (
            <Link
              prefetch={false}
              href={reports}
              className="block border-t px-4 py-3 text-muted-foreground text-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              {rows.length - SHOWN} more
            </Link>
          )}
        </>
      )}
    </section>
  );
}
