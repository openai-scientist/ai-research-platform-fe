import type { ReactNode } from "react";

import Link from "next/link";

import { cn } from "cn";

import { Skeleton } from "@/components/ui/skeleton";
import type { ProjectItem, ProjectProgress } from "@/lib/api/services/fetch-project";
import { PROJECT_STATUS_LABELS } from "@/lib/projects/project-status";
import { projectUrl } from "@/lib/projects/project-url";
import { ProjectStatus } from "@/types/enums";

import { ProjectFolder, STAGE_COLOURS } from "./project-folder";
import { ProjectPeople } from "./project-people";
import { reachedStages, standing } from "./project-progress";

interface ProjectEntryProps {
  readonly project: ProjectItem;
  /** How far it is and who works in it; undefined while that loads, null when it could not be read. */
  readonly progress: ProjectProgress | null | undefined;
  /** How many things of it wait for the reader. */
  readonly waiting: number;
  readonly actions: ReactNode;
}

function updatedOn(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

/** The name opens the project from anywhere on the entry around it. */
function Name({ project, className }: { readonly project: ProjectItem; readonly className: string }) {
  return (
    <Link
      href={projectUrl(project)}
      prefetch={false}
      title={project.name}
      className={cn(
        "wrap-break-word font-semibold text-sm leading-snug outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring",
        className,
      )}
    >
      {project.name}
    </Link>
  );
}

function Waiting({
  project,
  count,
  className,
}: {
  readonly project: ProjectItem;
  readonly count: number;
  readonly className?: string;
}) {
  const words = `${count} ${count === 1 ? "thing waits" : "things wait"} for you`;
  return (
    <Link
      href={projectUrl(project, "/needs-you")}
      prefetch={false}
      title={words}
      aria-label={`${words} in ${project.name}`}
      className={cn(
        "z-10 inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-amber-400 px-2 font-semibold text-black text-xs tabular-nums outline-none hover:bg-amber-300 focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      {count}
    </Link>
  );
}

/** Where the project stands in words: its furthest stage, or that it is put away. */
function standingOf(project: ProjectItem, progress: ProjectProgress | null | undefined) {
  if (project.status === ProjectStatus.Archived) return "Archived";
  if (!progress) return null;
  const reached = reachedStages(progress);
  // no run yet, and the data is in place: the project says the same inside
  if (reached.length === 0 && project.status === ProjectStatus.DataReady) return PROJECT_STATUS_LABELS[project.status];
  return standing(reached);
}

/** A project as a folder with its name under it. */
export function ProjectCard({ project, progress, waiting, actions }: ProjectEntryProps) {
  const words = [standingOf(project, progress), updatedOn(project.updated_at)].filter(Boolean);
  return (
    <li
      className={cn(
        "group relative flex min-w-0 flex-col gap-3",
        project.status === ProjectStatus.Archived && "opacity-60",
      )}
    >
      <div className="relative">
        <ProjectFolder reached={progress ? reachedStages(progress) : null} />
        {waiting > 0 && <Waiting project={project} count={waiting} className="absolute right-3 bottom-3" />}
      </div>
      <div className="flex items-start gap-1">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <Name project={project} className="line-clamp-2" />
          {progress === undefined ? (
            <Skeleton className="my-0.5 h-3 w-28" />
          ) : (
            <p className="truncate text-muted-foreground text-xs">{words.join(" · ")}</p>
          )}
        </div>
        <div className="relative z-10 -mt-0.5">{actions}</div>
      </div>
    </li>
  );
}

const columns = "md:grid md:grid-cols-[minmax(0,1fr)_13rem_6rem_4rem_5rem_1.75rem] md:items-center md:gap-x-5";

export function ProjectRowsHeading() {
  return (
    <div aria-hidden="true" className={cn("hidden border-b pb-2 text-muted-foreground text-xs", columns)}>
      <span>Name</span>
      <span>Stage</span>
      <span>People</span>
      <span>Waiting</span>
      <span className="text-right">Updated</span>
    </div>
  );
}

/** The same project as one line of the list. */
export function ProjectRow({ project, progress, waiting, actions }: ProjectEntryProps) {
  const reached = progress ? reachedStages(progress) : [];
  return (
    <li
      className={cn(
        "relative flex items-center gap-3 border-b py-3 transition-colors hover:bg-muted/45",
        columns,
        project.status === ProjectStatus.Archived && "opacity-60",
      )}
    >
      <div className="min-w-0 flex-1">
        <Name project={project} className="line-clamp-2 md:line-clamp-1" />
        <p className="truncate text-muted-foreground text-xs md:hidden">
          {[standingOf(project, progress), updatedOn(project.updated_at)].filter(Boolean).join(" · ")}
        </p>
      </div>
      <div className="flex min-w-0 items-center gap-2 text-sm max-md:hidden">
        {progress === undefined && <Skeleton className="h-4 w-28" />}
        {reached.length > 0 && (
          <span aria-hidden="true" className="flex gap-1">
            {reached.map(({ kind }) => (
              <span key={kind} className={cn("size-2 rounded-full", STAGE_COLOURS[kind])} />
            ))}
          </span>
        )}
        <span className={cn("truncate", reached.length === 0 && "text-muted-foreground")}>
          {standingOf(project, progress)}
        </span>
      </div>
      <div className="max-md:hidden">
        {progress && <ProjectPeople people={progress.people} people_count={progress.people_count} />}
      </div>
      <div className={cn(waiting === 0 && "max-md:hidden")}>
        {waiting > 0 && <Waiting project={project} count={waiting} className="relative" />}
      </div>
      <span className="text-right text-muted-foreground text-xs max-md:hidden">{updatedOn(project.updated_at)}</span>
      <div className="relative z-10">{actions}</div>
    </li>
  );
}
