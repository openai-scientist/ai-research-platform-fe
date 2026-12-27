"use client";

import { useState } from "react";

import Link from "next/link";

import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowRight, CircleCheck, FileText, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useWorkspacesQuery } from "@/hooks/use-workspaces-query";
import { routeRun, workspaceWritingPath } from "@/lib/api/request";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { fetchRuns, type RunItem } from "@/lib/api/services/fetch-runs";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";
import { fetchWriting, studiesOf, type WritingState } from "@/lib/api/services/fetch-writing";

import { PulseDot } from "../../../_components/run-studio/run-bits";
import { CreateWorkspaceDialog } from "../create-workspace-dialog";
import { useCanWrite } from "../use-can-write";
import { workspaceUrl } from "../workspace-links";
import { writingKey } from "./writing-studio";

/** The writing engine's steps, in the order it runs them, gathered into the stages a reader follows. */
const STAGES = [
  {
    label: "Read the record",
    steps: ["intake", "review_intake", "frame", "data_report", "evidence", "review_record"],
  },
  {
    label: "Build the argument",
    steps: ["axis", "review_statements", "debate", "toulmin", "review_argument", "graph", "evaluate"],
  },
  { label: "Plan the paper", steps: ["journal", "outline", "contracts"] },
  { label: "Write", steps: ["draft", "readback"] },
  { label: "Check and export", steps: ["journal_fit", "review", "revision", "signoff", "export"] },
];

type StageState = "done" | "needs" | "working" | "upcoming";

const STAGE_TONE: Record<StageState, { bar: string; word: string; text: string }> = {
  done: { bar: "bg-foreground", word: "Done", text: "text-muted-foreground" },
  needs: { bar: "bg-amber-500", word: "Needs you", text: "text-amber-700 dark:text-amber-300" },
  working: { bar: "bg-sky-500", word: "Working", text: "text-sky-700 dark:text-sky-300" },
  upcoming: { bar: "bg-muted", word: "Upcoming", text: "text-muted-foreground" },
};

type Status = "no_package" | "not_started" | "writing" | "needs_you" | "ready" | "failed" | "stopped";

const STATUS: Record<Status, { label: string; chip: string; dot: string }> = {
  no_package: { label: "No package", chip: "bg-muted text-muted-foreground", dot: "bg-muted-foreground" },
  not_started: { label: "Not started", chip: "bg-muted text-foreground/80", dot: "bg-foreground/50" },
  writing: { label: "Writing", chip: "bg-sky-500/15 text-sky-800 dark:text-sky-200", dot: "bg-sky-500" },
  needs_you: { label: "Needs you", chip: "bg-amber-500/15 text-amber-900 dark:text-amber-200", dot: "bg-amber-500" },
  ready: {
    label: "Paper ready",
    chip: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  failed: { label: "Failed", chip: "bg-rose-500/12 text-rose-800 dark:text-rose-300", dot: "bg-rose-500" },
  stopped: { label: "Stopped", chip: "bg-muted text-muted-foreground", dot: "bg-muted-foreground" },
};

function statusOf(state: WritingState | undefined, run: RunItem | undefined): Status {
  if (!state?.manuscript) return state?.package ? "not_started" : "no_package";
  const stage = run?.current_stage;
  if (!stage) return "writing";
  if (stage.status === "COMPLETED" || stage.status === "ACCEPTED") return "ready";
  if (stage.status === "FAILED") return "failed";
  if (stage.status === "STOPPED") return "stopped";
  return stage.open_gate ? "needs_you" : "writing";
}

function stagesOf(status: Status, step: string | null | undefined): StageState[] {
  if (status === "ready") return STAGES.map(() => "done");
  const at = step ? STAGES.findIndex((s) => s.steps.includes(step)) : -1;
  if (status === "no_package" || status === "not_started" || at === -1) return STAGES.map(() => "upcoming");
  return STAGES.map((_, i) => {
    if (i < at) return "done";
    if (i > at) return "upcoming";
    return status === "needs_you" ? "needs" : "working";
  });
}

function minutes(run: RunItem | undefined): string | null {
  if (!run?.started_at) return null;
  const end = run.finished_at ? Date.parse(run.finished_at) : Date.now();
  const m = Math.max(1, Math.round((end - Date.parse(run.started_at)) / 60_000));
  return run.finished_at ? `written in ${m} min` : `${m} min so far`;
}

/** What the paper is written from, in one line, and how long the writing took. */
function factsOf(state: WritingState | undefined, time: string | null): string {
  const chosen = state?.manuscript?.studies?.studies;
  if (chosen) return [`One paper from ${chosen.length} studies`, time].filter(Boolean).join(" · ");
  const pkg = state?.package;
  if (!pkg) return "Accept a research package from an Execution workspace to write from it.";
  return [
    `Research package v${pkg.version}`,
    `${pkg.results} ${pkg.results === 1 ? "result" : "results"}`,
    `${pkg.figures} ${pkg.figures === 1 ? "figure" : "figures"}`,
    time,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The Writing module: each workspace's paper, how far its writing has come, and what it is written from. */
export function WritingGallery({ project }: { project: ProjectItem }) {
  const canWrite = useCanWrite(project);
  const query = useWorkspacesQuery(project.id);
  const [creating, setCreating] = useState(false);
  const items: ProjectWorkspace[] = (query.data ?? []).filter((item) => item.kind === "writing");
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="font-heading text-3xl tracking-tight">Writing workspaces</h1>
          <p className="text-muted-foreground text-sm">Write the paper from the research package Execution froze.</p>
        </div>
        {canWrite && (
          <Button onClick={() => setCreating(true)}>
            <Plus data-icon="inline-start" />
            New workspace
          </Button>
        )}
      </header>
      {query.isPending && <Skeleton className="h-56 rounded-xl" />}
      {!query.isPending && items.length === 0 && (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileText />
            </EmptyMedia>
            <EmptyTitle>No writing workspace yet</EmptyTitle>
            <EmptyDescription>
              Create one, then accept the research package an Execution workspace froze. The paper is written from it.
            </EmptyDescription>
          </EmptyHeader>
          {canWrite && (
            <EmptyContent>
              <Button onClick={() => setCreating(true)}>
                <Plus data-icon="inline-start" />
                New workspace
              </Button>
            </EmptyContent>
          )}
        </Empty>
      )}
      {items.map((item) => (
        <WritingPanel key={item.id} projectId={project.id} workspace={item} />
      ))}
      {canWrite && (
        <CreateWorkspaceDialog projectId={project.id} kind="writing" open={creating} onOpenChange={setCreating} />
      )}
    </div>
  );
}

/** One writing workspace, shown the way the Design page shows its latest design. */
function WritingPanel({ projectId, workspace }: { projectId: string; workspace: ProjectWorkspace }) {
  const writing = useQuery({
    queryKey: writingKey(projectId, workspace.id),
    queryFn: ({ signal }) => fetchWriting.state(projectId, workspace.id, signal),
  });
  const runId = writing.data?.manuscript?.run_id ?? null;
  // the writing's state is read through the Workspace, as everything of a Workspace is
  if (runId) routeRun(runId, workspaceWritingPath(projectId, workspace.id));
  const run = useQuery({
    queryKey: ["projects", "detail", projectId, "runs", runId, "writing-status"],
    queryFn: ({ signal }) => fetchRuns.getById(projectId, runId ?? "", signal).then((r) => r.data),
    enabled: Boolean(runId),
    refetchInterval: (q) => (q.state.data?.current_stage?.status === "RUNNING" ? 15_000 : false),
  });
  if (writing.isPending) return <Skeleton className="h-56 rounded-xl" />;
  const state = writing.data;
  const status = statusOf(state, run.data);
  const stages = stagesOf(status, run.data?.current_stage?.step_key);
  const current = stages.findIndex((s) => s !== "done");
  const at = current === -1 ? stages.length - 1 : current;
  const pkg = state?.package;
  const facts = factsOf(state, minutes(run.data));
  return (
    <section className="flex flex-col gap-4 rounded-xl bg-card p-5 ring-1 ring-foreground/10">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <span className="font-semibold text-sm">{workspace.name}</span>
        <span
          className={cn(
            "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 font-medium text-xs",
            STATUS[status].chip,
          )}
        >
          {status === "ready" ? (
            <CircleCheck className="size-3" aria-hidden />
          ) : (
            <PulseDot className={STATUS[status].dot} pulse={status === "writing" || status === "needs_you"} />
          )}
          {STATUS[status].label}
        </span>
        <Button asChild size="sm" variant="outline" className="ml-auto">
          <Link href={workspaceUrl(projectId, workspace.id)}>
            {status === "ready" ? "Read the paper" : "Open"}
            <ArrowRight data-icon="inline-end" />
          </Link>
        </Button>
      </div>
      <p className="font-(family-name:--font-lora) text-[21px] leading-snug">
        {studiesOf(state) ?? pkg?.title ?? "Waiting for a research package"}
      </p>
      <div className="flex flex-col gap-2">
        <div className="flex justify-between gap-3 text-muted-foreground text-xs">
          <span>Writing stages</span>
          <span className="truncate">
            Stage {at + 1} of {STAGES.length} · <b className="font-medium text-foreground">{STAGES[at].label}</b>
          </span>
        </div>
        <ol className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {STAGES.map((s, i) => (
            <li key={s.label} className="flex min-w-0 flex-col gap-1.5">
              <span className={cn("h-1 rounded-full", STAGE_TONE[stages[i]].bar)} />
              <span className="flex items-center gap-1.5 text-sm">
                {stages[i] === "done" && <CircleCheck className="size-3.5 shrink-0 text-emerald-600" aria-hidden />}
                <span className={cn("truncate", stages[i] === "upcoming" ? "text-muted-foreground" : "font-medium")}>
                  {s.label}
                </span>
              </span>
              <span className={cn("text-xs", STAGE_TONE[stages[i]].text)}>{STAGE_TONE[stages[i]].word}</span>
            </li>
          ))}
        </ol>
      </div>
      <p className="text-muted-foreground text-sm">{facts}</p>
    </section>
  );
}
