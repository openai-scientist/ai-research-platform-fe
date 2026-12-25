"use client";

import Link from "next/link";

import { cn } from "cn";
import { BookOpenText, ChevronDown, ChevronRight } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { StudyRun } from "@/lib/api/services/fetch-research";
import type { WorkspaceKind } from "@/lib/api/services/fetch-workspaces";
import { projectUrl, stageRunUrl } from "@/lib/projects/project-url";

import { STAGE_NAME } from "../../report/_components/report-model";
import { runNumber, studyUrl } from "../../report/_components/study-model";
import type { Trail, TrailStop } from "./trail-model";
import { useTrail } from "./use-trail";

const BAR = "flex min-h-8 shrink-0 items-center border-b bg-muted/30 px-3 max-sm:px-2.5 md:px-4";
const LINK =
  "inline-flex items-center gap-1 rounded-sm px-1 py-0.5 outline-none max-sm:gap-0.5 max-sm:px-0.5 transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

/** "Data preparation" is cut to "Data" where the line is short. */
function StageLabel({ kind }: { kind: WorkspaceKind }) {
  if (kind !== "data") return STAGE_NAME[kind];
  return (
    <span>
      Data<span className="max-sm:sr-only"> preparation</span>
    </span>
  );
}

function Stop({ project, stop, here, runId }: { project: ProjectItem; stop: TrailStop; here: boolean; runId: string }) {
  const { kind, runs } = stop;
  if (here) {
    const run = runs.find((item) => item.id === runId);
    return (
      <span
        aria-current="page"
        className="inline-flex items-center gap-1 px-1 font-medium text-foreground max-sm:px-0.5"
      >
        <StageLabel kind={kind} />
        {run && <span className="tabular-nums">{runNumber(run)}</span>}
      </span>
    );
  }
  if (runs.length === 0) {
    return (
      <span className="px-1 text-muted-foreground/60 max-sm:px-0.5" title="Not started">
        <StageLabel kind={kind} />
        <span className="sr-only">, not started</span>
      </span>
    );
  }
  if (runs.length === 1) {
    return (
      <Link prefetch={false} href={stageRunUrl(project, runs[0])} className={LINK} title={runs[0].title ?? undefined}>
        <StageLabel kind={kind} />
        <span className="tabular-nums max-sm:sr-only">{runNumber(runs[0])}</span>
      </Link>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn(LINK, "cursor-pointer")}>
        <StageLabel kind={kind} />
        <span className="max-sm:sr-only">· {runs.length} runs</span>
        <ChevronDown className="size-3" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-80 max-w-[calc(100vw-2rem)]">
        <DropdownMenuLabel>{STAGE_NAME[kind]} runs of this study</DropdownMenuLabel>
        {runs.map((run: StudyRun) => (
          <DropdownMenuItem key={run.id} asChild>
            <Link prefetch={false} href={stageRunUrl(project, run)}>
              <span className="shrink-0 text-muted-foreground tabular-nums">{runNumber(run)}</span>
              <span className="min-w-0 truncate">{run.title ?? "Untitled run"}</span>
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function reportHref(project: ProjectItem, trail: Trail): string | null {
  if (trail.report) return studyUrl(project, trail.report.study, trail.report.line ?? undefined);
  return trail.studyCount > 1 ? projectUrl(project, "/report") : null;
}

/** The runs a run belongs with, from its data to its report: one click to where it came from or went. */
export function RunTrail({ project, kind, runId }: { project: ProjectItem; kind: WorkspaceKind; runId: string }) {
  const { trail, isPending } = useTrail(project.id, kind, runId);
  if (isPending) {
    return (
      <div className={BAR} role="status" aria-label="Loading the runs of this study">
        <Skeleton className="h-3.5 w-72 max-w-full" />
      </div>
    );
  }
  if (!trail) return null;
  const report = reportHref(project, trail);
  return (
    <nav aria-label="Runs of this study" className={BAR}>
      <ol className="flex min-w-0 flex-wrap items-center gap-x-0.5 text-muted-foreground text-xs max-sm:gap-x-0 max-sm:text-[11px]">
        {trail.stops.map((stop) => (
          <li key={stop.kind} className="inline-flex items-center gap-0.5 max-sm:gap-0">
            <Stop project={project} stop={stop} here={stop.kind === kind} runId={runId} />
            <ChevronRight className="size-3 shrink-0 text-muted-foreground/50" aria-hidden />
          </li>
        ))}
        <li className="inline-flex items-center">
          {report ? (
            <Link prefetch={false} href={report} className={LINK}>
              <BookOpenText className="size-3 max-sm:hidden" aria-hidden />
              Report
            </Link>
          ) : (
            <span className="px-1 text-muted-foreground/60 max-sm:px-0.5" title="Starts with the first hypothesis">
              Report
              <span className="sr-only">, not started</span>
            </span>
          )}
        </li>
      </ol>
    </nav>
  );
}

/** The address of the report that tells of a run; null while there is none. */
export function useReportHref(project: ProjectItem, kind: WorkspaceKind, runId: string): string | null {
  const { trail } = useTrail(project.id, kind, runId);
  return trail && reportHref(project, trail);
}
