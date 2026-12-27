"use client";

import Link from "next/link";

import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowRight, BookOpenText, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { shouldRetryApiQuery, useApiErrorToast } from "@/hooks/use-api";
import { useReportApprovals } from "@/hooks/use-report-feedback";
import { studyKeys } from "@/lib/api/query-keys";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { ReportApproval } from "@/lib/api/services/fetch-report-feedback";
import { fetchResearch, type Study } from "@/lib/api/services/fetch-research";
import { stageUrl } from "@/lib/projects/project-url";
import { STAGE_NAME } from "@/lib/projects/stage-name";

import { openRunState } from "../../_components/execution/execution-model";
import { Chip } from "../../_components/execution/step-parts";
import { useOpenExecutions } from "../../_components/execution/use-open-executions";
import { RunStarter } from "../../_components/run-starter";
import { INK } from "./paper-parts";
import {
  lineAtWork,
  resultOf,
  rootOf,
  runNumber,
  STAGES,
  type Standing,
  standingOf,
  statementsOf,
  studyUrl,
  tagsOf,
  titleOf,
} from "./study-model";
import { type TestRead, useTests } from "./use-tests";

function Progress({ standing }: { standing: Standing }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm">{STAGE_NAME[standing.kind]}</span>
        <Chip tone={standing.tone}>{standing.label}</Chip>
      </div>
      <div
        className="flex gap-1"
        role="img"
        aria-label={`${standing.passed} of ${STAGES.length} stages finished, now at ${STAGE_NAME[standing.kind]}`}
      >
        {STAGES.map((kind, i) => (
          <span
            key={kind}
            className={cn(
              "h-1 flex-1 rounded-full",
              "bg-muted",
              kind === standing.kind && "bg-sky-500/70",
              i < standing.passed && "bg-emerald-500/80",
            )}
          />
        ))}
      </div>
    </div>
  );
}

/** What every test of the question found: two tests may disagree, and the list must not hide it. */
function Results({ study, tests }: { study: Study; tests: Map<string, TestRead> }) {
  const runs = study.lines.flatMap((line) => line.execution ?? []);
  if (!runs.length) return <span className="text-muted-foreground text-sm">No result yet</span>;
  return (
    <ul className="flex flex-col gap-2">
      {runs.map((run) => {
        const test = tests.get(run.id);
        const { answers, worth } = resultOf(
          test?.state?.answers ?? [],
          test?.state && tagsOf(test.state),
          test?.state && statementsOf(test.state),
        );
        return (
          <li key={run.id} className="flex min-w-0 flex-col">
            {test?.pending ? (
              <Skeleton className="h-5 w-40" />
            ) : (
              <span className="text-sm">
                {answers.map((a, i) => (
                  <span key={a.label} className={cn("font-medium", INK[a.tone])}>
                    {i > 0 && " · "}
                    {a.tags.length > 0 && `${a.tags.join(", ")}: `}
                    {a.label}
                  </span>
                ))}
                {!answers.length && (
                  <span className="text-muted-foreground">
                    {test?.failed ? "Open the report to read it" : "No result yet"}
                  </span>
                )}
              </span>
            )}
            <span className="text-muted-foreground text-xs">
              {runs.length > 1 && `Execution ${runNumber(run)}`}
              {runs.length > 1 && worth && " · "}
              {worth?.label}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const columns = "@3xl:grid @3xl:grid-cols-[minmax(0,1fr)_14rem_17rem_1rem] @3xl:items-center @3xl:gap-6";

function StudyRow({
  project,
  study,
  standing,
  tests,
  approvals,
}: {
  project: ProjectItem;
  study: Study;
  standing: Standing;
  /** Those given to a report of this study. */
  approvals: readonly ReportApproval[];
  tests: Map<string, TestRead>;
}) {
  const root = rootOf(study);
  return (
    <li>
      <Link
        href={studyUrl(project, study)}
        className={cn(
          "group flex flex-col gap-3 px-4 py-4 outline-none transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          columns,
        )}
      >
        <div className="flex min-w-0 flex-col gap-1">
          <span className="font-(family-name:--font-lora) line-clamp-3 font-normal text-[17px] leading-snug [overflow-wrap:anywhere]">
            {titleOf(study)}
          </span>
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-muted-foreground text-xs">
            {root && (
              <span>
                {study.hypothesis ? "Hypothesis" : "Design"} {runNumber(root)}
              </span>
            )}
            {root && <RunStarter projectId={project.id} starterId={root.started_by} />}
            {approvals.length > 0 &&
              (approvals.some((a) => a.current) ? (
                <Chip tone="emerald">Approved</Chip>
              ) : (
                <Chip tone="amber">Changed since approval</Chip>
              ))}
          </span>
        </div>
        <Progress standing={standing} />
        <Results study={study} tests={tests} />
        <ArrowRight
          className="@max-3xl:hidden size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
          aria-hidden
        />
      </Link>
    </li>
  );
}

/** Every question of the project: how far it is and what came out. */
export function StudiesPage({ project, userId }: { project: ProjectItem; userId: string }) {
  const key = studyKeys.list(project.id);
  const found = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => fetchResearch.studies(project.id, signal),
    retry: shouldRetryApiQuery,
    // a run may have finished since the list was read
    refetchOnMount: "always",
  });
  useApiErrorToast(key, found.error);
  const approvals = useReportApprovals(project.id).data ?? [];
  const studies = found.data?.studies ?? [];
  const unused = found.data?.unused_data.length ?? 0;

  const runs = studies.flatMap((study) => study.lines.flatMap((line) => line.execution ?? []));
  const tests = useTests(project.id, runs);
  const open = new Map(
    useOpenExecutions(project.id, runs).runs.map(({ run, now }) => [
      run.id,
      now ? openRunState(now, run.started_by === userId) : undefined,
    ]),
  );

  return (
    <div className="@container flex w-full min-w-0 flex-col gap-6">
      <header className="flex min-w-0 flex-col gap-1">
        <h1 className="font-heading text-3xl tracking-tight">Research report</h1>
        <p className="max-w-3xl text-muted-foreground text-sm">
          Every question this project studies, how far it is, and what came out. Open one to read its report.
        </p>
      </header>

      {found.isPending && (
        <div className="divide-y divide-border/70 rounded-xl border bg-card" role="status" aria-label="Loading studies">
          {["a", "b", "c"].map((k) => (
            <div key={k} className={cn("flex flex-col gap-3 px-4 py-4", columns)}>
              <div className="flex flex-col gap-2">
                <Skeleton className="h-5 w-4/5" />
                <Skeleton className="h-3.5 w-40" />
              </div>
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-5 w-32 rounded-full" />
            </div>
          ))}
        </div>
      )}
      {found.isError && !found.data && (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <BookOpenText />
            </EmptyMedia>
            <EmptyTitle>The studies are not loaded</EmptyTitle>
            <EmptyDescription>Nothing is lost. Load them again.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" disabled={found.isFetching} onClick={() => void found.refetch()}>
              <RefreshCw data-icon="inline-start" /> Load again
            </Button>
          </EmptyContent>
        </Empty>
      )}
      {found.data && studies.length === 0 && (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <BookOpenText />
            </EmptyMedia>
            <EmptyTitle>No study yet</EmptyTitle>
            <EmptyDescription>
              A study starts with a question in Hypothesis. Its report then writes itself as the stages finish.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild>
              <Link href={stageUrl(project, unused ? "question" : "data")}>
                {unused ? "Go to Hypothesis" : "Go to Data preparation"}
              </Link>
            </Button>
          </EmptyContent>
        </Empty>
      )}
      {studies.length > 0 && (
        <div className="overflow-hidden rounded-xl border bg-card">
          <div
            className={cn("hidden border-b px-4 py-2.5 font-medium text-muted-foreground text-xs", columns)}
            aria-hidden
          >
            <span>Study</span>
            <span>Where it is</span>
            <span>What came out</span>
          </div>
          <ul className="divide-y divide-border/70">
            {studies.map((study) => {
              const line = lineAtWork(study);
              const run = line?.execution;
              return (
                <StudyRow
                  key={study.id}
                  project={project}
                  study={study}
                  standing={standingOf(study, line, run ? open.get(run.id) : undefined)}
                  tests={tests}
                  approvals={approvals.filter((a) => a.study_id === study.id)}
                />
              );
            })}
          </ul>
        </div>
      )}
      {studies.length > 0 && unused > 0 && (
        <p className="text-muted-foreground text-sm">
          {unused === 1 ? "1 data preparation run has" : `${unused} data preparation runs have`} no question yet, so{" "}
          {unused === 1 ? "it is" : "they are"} not listed here.{" "}
          <Link
            href={stageUrl(project, "data")}
            className="rounded-sm font-medium text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            See data preparation
          </Link>
        </p>
      )}
    </div>
  );
}
