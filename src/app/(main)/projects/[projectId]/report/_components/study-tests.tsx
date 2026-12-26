"use client";

import Link from "next/link";

import { cn } from "cn";
import { ArrowRight } from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { Study, StudyLine } from "@/lib/api/services/fetch-research";
import { stageRunUrl } from "@/lib/projects/project-url";

import { inSentence, metricOf, sharedEdges, verdict } from "../../_components/execution/execution-model";
import { IntervalPlot, type IntervalRow } from "../../_components/execution/interval-plot";
import { focusRing, INK } from "./paper-parts";
import { type Finding, findingsOf, resultOf, runNumber, statementsOf, studyUrl, tagsOf } from "./study-model";
import type { TestRead } from "./use-tests";

const link = cn(
  "font-medium underline decoration-foreground/30 underline-offset-4 hover:decoration-foreground",
  focusRing,
);

/** The sentences first, then one figure for all the comparisons that share a measure and a margin. */
function Findings({ findings, edges }: { findings: Finding[]; edges: Map<string, number> }) {
  const figures = new Map<string, { of: Finding["comparison"]; rows: IntervalRow[] }>();
  for (const { comparison: c, reading } of findings) {
    const d = reading.decision;
    if (!d || d.estimate === null) continue;
    const key = `${c.metric}|${c.margin}|${c.higherIsBetter}`;
    const figure = figures.get(key) ?? { of: c, rows: [] };
    figure.rows.push({
      label: `${c.compared} against ${inSentence(c.reference)}`,
      estimate: d.estimate,
      low: d.interval?.[0] ?? null,
      high: d.interval?.[1] ?? null,
    });
    figures.set(key, figure);
  }
  return (
    <>
      {findings.map(({ comparison: c, reading, tags }) => (
        <p key={c.id} className="[overflow-wrap:anywhere]">
          {tags.length > 0 && <strong className="font-semibold">{tags.join(", ")}: </strong>}
          {verdict(c, reading)}
        </p>
      ))}
      {[...figures].map(([key, { of, rows }]) => (
        <div key={key} className="font-sans">
          <IntervalPlot
            rows={rows}
            margin={of.margin}
            unit={metricOf(of.metric).short}
            edge={edges.get(of.metric)}
            higherIsBetter={of.higherIsBetter}
          />
        </div>
      ))}
    </>
  );
}

/** Every time the question was put to the data, each with what it compared, so two results are never confused. */
export function Tests({
  project,
  study,
  reading,
  tests,
}: {
  project: ProjectItem;
  study: Study;
  /** The line the rest of the paper follows. */
  reading: StudyLine;
  tests: Map<string, TestRead>;
}) {
  const several = study.lines.length > 1;
  const found = new Map(
    [...tests].map(([id, test]) => [id, test.state ? findingsOf(test.state, test.contents) : []] as const),
  );
  // one axis for all of them, so two tests can be compared by eye
  const edges = sharedEdges(
    [...found.values()].flat().map(({ comparison, reading: read }) => ({
      metric: comparison.metric,
      margin: comparison.margin,
      values: [read.decision?.estimate, ...(read.decision?.interval ?? [])],
    })),
  );
  return study.lines.map((line) => {
    const run = line.execution;
    const test = run ? tests.get(run.id) : undefined;
    if (!run) {
      return (
        <p key={line.id} className="text-muted-foreground">
          <Link href={stageRunUrl(project, line.design)} className={link}>
            Design {runNumber(line.design)}
          </Link>{" "}
          has not been run yet.
        </p>
      );
    }
    const { answers, worth } = resultOf(
      test?.state?.answers ?? [],
      test?.state && tagsOf(test.state),
      test?.state && statementsOf(test.state),
    );
    return (
      <div
        key={line.id}
        className="flex min-w-0 flex-col gap-3 border-border/70 border-t pt-4 first-of-type:border-t-0"
      >
        <div className="flex flex-col gap-0.5">
          <h3 className="font-semibold text-base leading-snug">
            {answers.length === 0 && (test?.pending ? "Reading the result" : "No result yet")}
            {answers.map((a, i) => (
              <span key={a.label} className={INK[a.tone]}>
                {i > 0 && " · "}
                {a.tags.length > 0 && `${a.tags.join(", ")}: `}
                {a.label}
              </span>
            ))}
          </h3>
          <p className="font-sans text-muted-foreground text-sm">
            <Link href={stageRunUrl(project, run)} className={link}>
              Execution {runNumber(run)}
            </Link>
            , from Design {runNumber(line.design)}
            {worth && ` · ${worth.label}`}
            {run.status === "running" && " · not finished yet"}
          </p>
        </div>
        {test?.pending && <Skeleton className="h-28 w-full rounded-lg" />}
        {test?.failed && (
          <p className="text-muted-foreground">Its numbers could not be loaded. Open the run to read them.</p>
        )}
        {test?.state && <Findings findings={found.get(run.id) ?? []} edges={edges} />}
        {several && line !== reading && (
          <Link
            href={studyUrl(project, study, line)}
            className={cn(
              "inline-flex items-center gap-1.5 self-start font-medium font-sans text-sm hover:underline",
              focusRing,
            )}
          >
            Read the report of this test <ArrowRight className="size-4" aria-hidden />
          </Link>
        )}
      </div>
    );
  });
}
