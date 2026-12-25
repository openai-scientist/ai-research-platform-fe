"use client";

import { useState } from "react";

import Link from "next/link";

import { useQuery } from "@tanstack/react-query";
import { BookOpenText } from "lucide-react";

import { Button } from "@/components/ui/button";
import { shouldRetryApiQuery } from "@/hooks/use-api";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { stageRuns } from "@/lib/api/services/stage-runs";
import { stageRunUrl } from "@/lib/projects/project-url";

import { STAGE_NAME } from "../report/_components/report-model";
import { runNumber, studyUrl } from "../report/_components/study-model";
import { trailOf } from "./run-trail/trail-model";
import { useStudies } from "./run-trail/use-trail";

const SHOWN = 3;
const LINK =
  "rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const stateOf = (status: string) =>
  status === "running" ? "in progress" : status === "completed" ? "completed" : "stopped";

/** The data preparation runs that read this dataset, and what the project went on to make from each. */
export function DatasetUsage({ project, datasetId }: { project: ProjectItem; datasetId: string }) {
  const [all, setAll] = useState(false);
  const history = useQuery({
    queryKey: ["stage-history", project.id],
    queryFn: ({ signal }) => stageRuns.history(project.id, signal),
    retry: shouldRetryApiQuery,
  });
  const studies = useStudies(project.id);
  if (!history.data) return null;

  const runs = history.data.data
    .filter((run) => run.workspace.kind === "data")
    .flatMap((run) => {
      const read = run.datasets?.find((dataset) => dataset.dataset_id === datasetId);
      return read ? [{ run, version: read.number }] : [];
    });

  return (
    <section aria-labelledby="dataset-usage" className="flex flex-col gap-1 rounded-xl border bg-card px-4 py-3">
      <h2 id="dataset-usage" className="font-medium text-sm">
        Used in
      </h2>
      {runs.length === 0 ? (
        <p className="text-muted-foreground text-sm">No research run has read this dataset yet.</p>
      ) : (
        <ul className="divide-y">
          {(all ? runs : runs.slice(0, SHOWN)).map(({ run, version }) => {
            const trail = trailOf(studies.data, "data", run.id);
            const later = trail?.stops.slice(1).filter((stop) => stop.runs.length > 0) ?? [];
            return (
              <li
                key={run.id}
                className="flex flex-col gap-1 py-2 last:pb-0 md:flex-row md:items-baseline md:justify-between md:gap-6"
              >
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm">
                  <Link prefetch={false} href={stageRunUrl(project, run)} className={LINK}>
                    {STAGE_NAME.data} <span className="tabular-nums">{runNumber(run)}</span>
                  </Link>
                  <span className="min-w-0 text-muted-foreground text-xs [overflow-wrap:anywhere]">
                    {run.title} · v{version} · {stateOf(run.status)}
                  </span>
                </div>
                {later.length > 0 && (
                  <div className="flex shrink-0 flex-wrap items-baseline gap-x-3 gap-y-1 text-muted-foreground text-xs">
                    {later.map(({ kind, runs: made }) =>
                      made.length === 1 ? (
                        <Link key={kind} prefetch={false} href={stageRunUrl(project, made[0])} className={LINK}>
                          {STAGE_NAME[kind]} <span className="tabular-nums">{runNumber(made[0])}</span>
                        </Link>
                      ) : (
                        <span key={kind}>
                          {made.length} {STAGE_NAME[kind]} runs
                        </span>
                      ),
                    )}
                    {trail?.report && (
                      <Link prefetch={false} href={studyUrl(project, trail.report.study)} className={LINK}>
                        <BookOpenText className="mr-1 inline size-3 align-[-1px]" aria-hidden />
                        Report
                      </Link>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!all && runs.length > SHOWN && (
        <Button
          variant="ghost"
          size="sm"
          className="self-start px-0 text-muted-foreground"
          onClick={() => setAll(true)}
        >
          Show {runs.length - SHOWN} more
        </Button>
      )}
    </section>
  );
}
