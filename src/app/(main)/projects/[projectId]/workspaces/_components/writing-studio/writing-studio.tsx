"use client";

import { useEffect, useState } from "react";

import Link from "next/link";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, FileText, PanelRight, PenLine } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { FieldError } from "@/components/ui/field";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { routeRun, workspaceWritingPath } from "@/lib/api/request";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { fetchRuns } from "@/lib/api/services/fetch-runs";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";
import { fetchWriting, type StudiesChoice, studiesOf, type WritingState } from "@/lib/api/services/fetch-writing";
import { RunStatus } from "@/types/enums";

import { WritingStage } from "../../../_components/run-studio/writing/live/stage-entry";
import { workspacesUrl } from "../workspace-links";
import { StudyChooser } from "./study-chooser";

/** A run that ended without a finished paper: the workspace can start another. */
const ENDED_EARLY = new Set<RunStatus>([RunStatus.Stopped, RunStatus.Failed, RunStatus.BudgetExceeded]);

export const writingKey = (projectId: string, workspaceId: string) =>
  ["projects", "detail", projectId, "workspaces", workspaceId, "writing"] as const;

/**
 * The Writing Workspace: the paper written from the research package an Execution workspace froze. The writing
 * itself is the writing studio (its steps, its questions, the paper as pages); this screen starts it and holds it.
 */
export function WritingStudio({
  project,
  workspace,
  canWrite,
}: {
  project: ProjectItem;
  workspace: ProjectWorkspace;
  canWrite: boolean;
}) {
  const client = useQueryClient();
  const key = writingKey(project.id, workspace.id);
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => fetchWriting.state(project.id, workspace.id, signal),
  });
  const [asideOpen, setAsideOpen] = useState(true);
  const [choosing, setChoosing] = useState(false);
  // The run the researcher starts over from: the screen goes back to the start until a new run takes its place.
  const [leftRun, setLeftRun] = useState<string | null>(null);
  const state = query.data;
  const lastRun = state?.manuscript?.run_id ?? null;
  const runId = lastRun === leftRun ? null : lastRun;
  const studies = studiesOf(state);
  const source = studies ?? (state?.package && `${state.package.title}, package version ${state.package.version}`);

  /** Start the writing; the answer is why it could not start, null when it did. */
  const start = (choice?: StudiesChoice) =>
    fetchWriting.manuscript(project.id, workspace.id, choice).then(
      (next) => {
        client.setQueryData<WritingState>(key, next);
        setChoosing(false);
        toast.success("Writing started.");
        return null;
      },
      (error: unknown) => (error instanceof Error ? error.message : "The writing could not be started. Try again."),
    );

  let body = (
    <Start state={state ?? null} canWrite={canWrite} onStart={() => start()} onChoose={() => setChoosing(true)} />
  );
  if (query.isPending)
    body = (
      <div className="flex flex-1 items-center justify-center">
        <Spinner className="size-5 text-muted-foreground" />
      </div>
    );
  else if (runId)
    body = (
      <Manuscript
        projectId={project.id}
        workspaceId={workspace.id}
        runId={runId}
        asideOpen={asideOpen}
        onAgain={canWrite ? () => setLeftRun(runId) : undefined}
      />
    );
  else if (choosing && canWrite)
    body = (
      <StudyChooser
        projectId={project.id}
        workspaceId={workspace.id}
        onBack={() => setChoosing(false)}
        onStart={start}
      />
    );

  return (
    <section
      aria-label={`${workspace.name} writing workspace`}
      data-workspace-studio=""
      className="fixed inset-0 z-50 flex min-h-0 flex-col overflow-hidden bg-background"
    >
      <header className="flex min-h-14 items-center gap-x-2.5 border-b px-3 py-2 md:pr-4">
        <Button asChild variant="ghost" size="sm">
          <Link href={workspacesUrl(project.id)}>
            <ChevronLeft />
            Workspaces
          </Link>
        </Button>
        <Separator orientation="vertical" className="h-5 max-md:hidden" />
        <div className="flex min-w-0 flex-1 items-baseline gap-2.5">
          <b className="truncate font-semibold text-sm">{workspace.name}</b>
          {source && <span className="truncate text-muted-foreground text-sm max-md:hidden">{source}</span>}
        </div>
        {runId && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="max-lg:hidden"
            onClick={() => setAsideOpen((open) => !open)}
            aria-label={asideOpen ? "Hide the side panel" : "Show the side panel"}
            aria-pressed={asideOpen}
          >
            <PanelRight />
          </Button>
        )}
      </header>

      {body}
    </section>
  );
}

/** Before the first word: what the paper will be written from, and the one action that starts it. */
function Start({
  state,
  canWrite,
  onStart,
  onChoose,
}: {
  state: WritingState | null;
  canWrite: boolean;
  onStart: () => Promise<string | null>;
  onChoose: () => void;
}) {
  const [starting, setStarting] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const pkg = state?.package;
  return (
    <div className="flex flex-1 items-center justify-center overflow-y-auto p-4">
      <Empty className="max-w-lg">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FileText />
          </EmptyMedia>
          <EmptyTitle>{pkg ? "Write the paper" : "No research package yet"}</EmptyTitle>
          <EmptyDescription>
            {pkg
              ? `The paper is written from “${pkg.title}”: ${pkg.results} results and ${pkg.figures} figures, frozen by Execution. You choose the journal, then answer the questions the writing asks on the way.`
              : "Accept a research package from an Execution workspace, or write one paper from several approved studies."}
          </EmptyDescription>
        </EmptyHeader>
        {canWrite && (
          <EmptyContent>
            {pkg && (
              <Button
                disabled={starting}
                onClick={() => {
                  setStarting(true);
                  void onStart()
                    .then(setRefused)
                    .finally(() => setStarting(false));
                }}
              >
                {starting ? <Spinner data-icon="inline-start" /> : <PenLine data-icon="inline-start" />}
                Write the paper
              </Button>
            )}
            <Button variant="outline" disabled={starting} onClick={onChoose}>
              Write from several studies
            </Button>
            {refused && <FieldError>{refused}</FieldError>}
          </EmptyContent>
        )}
      </Empty>
    </div>
  );
}

/** The writing run of this workspace, shown as the writing studio: its steps, its questions and the paper. */
function Manuscript({
  projectId,
  workspaceId,
  runId,
  asideOpen,
  onAgain,
}: {
  projectId: string;
  workspaceId: string;
  runId: string;
  asideOpen: boolean;
  /** Start over in this workspace, offered once the run ended without a paper. */
  onAgain?: () => void;
}) {
  // The writing is read and answered through the Workspace: set before any reader below asks.
  routeRun(runId, workspaceWritingPath(projectId, workspaceId));
  useEffect(() => () => routeRun(runId, null), [runId]);
  const run = useQuery({
    queryKey: ["projects", "detail", projectId, "runs", runId, "writing-status"],
    queryFn: ({ signal }) => fetchRuns.getById(projectId, runId, signal).then((r) => r.data),
    refetchInterval: (q) => (q.state.data?.current_stage?.status === "RUNNING" ? 10_000 : 30_000),
  });
  const stage = run.data?.current_stage;
  const status = stage?.stage_key === "writing" ? stage.status : undefined;
  const ended = run.data && ENDED_EARLY.has(run.data.status);
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      {ended && onAgain && (
        <div className="flex items-center justify-between gap-3 border-b px-4 py-2 text-sm">
          <span>This writing ended before the paper was finished.</span>
          <Button size="sm" onClick={onAgain}>
            <PenLine data-icon="inline-start" />
            Write again
          </Button>
        </div>
      )}
      <WritingStage projectId={projectId} runId={runId} status={status} asideOpen={asideOpen} />
    </div>
  );
}
