"use client";

import { useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowRight, Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useApiMutation } from "@/hooks/use-api";
import { designKeys } from "@/lib/api/query-keys";
import { type StageRun, stageRuns } from "@/lib/api/services/stage-runs";
import { finishPlan, isOpenRun, type ProjectDesign, runGroup, runLabel } from "@/lib/design-runs";

import { RunStarter } from "../run-starter";
import { ListState } from "../workspace-ui";
import {
  dateLabel,
  HUB_COLUMNS,
  HUB_LIST,
  HubEmpty,
  HubListSkeleton,
  StatusBadge,
  TONES,
  type Tone,
} from "./design-hub-shared";
import { words } from "./design-labels";

/** Refresh what a started or finished run changes: the runs and every design list. */
function useRunChange<V>(projectId: string, workspaceId: string, change: (variables: V) => Promise<unknown>) {
  const queryClient = useQueryClient();
  const mutation = useApiMutation<unknown, V>(change, [
    ["stage-history", projectId],
    designKeys.list(projectId, workspaceId),
  ]);
  return {
    ...mutation,
    // a refused change may mean the page is behind: read the runs again
    mutate: (variables: V, onSuccess: () => void) =>
      mutation.mutate(variables, {
        onSuccess,
        onError: () => void queryClient.invalidateQueries({ queryKey: ["stage-history", projectId] }),
      }),
  };
}

export type RunFilter = "all" | "active" | "completed" | "ended";

const FILTERS: { value: RunFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "completed", label: "Completed" },
  { value: "ended", label: "Ended" },
];

export function runFilters(runs: readonly StageRun[]) {
  return FILTERS.map((item) => ({
    ...item,
    count: item.value === "all" ? runs.length : runs.filter((run) => runGroup(run.status) === item.value).length,
  }));
}

function runTone(status: StageRun["status"]): Tone {
  if (status === "running") return { ...TONES.sky, label: "Active", pulse: true };
  if (status === "completed") return { ...TONES.emerald, label: "Completed" };
  if (status === "failed") return { ...TONES.rose, label: "Failed" };
  if (status === "stopped") return { ...TONES.amber, label: "Stopped" };
  return { ...TONES.muted, label: words(status) };
}

const COLUMNS = "lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_6.5rem_6.25rem_12rem]";

/** Every run of the design workspace, open and finished, and how to finish one. */
export function DesignRuns({
  projectId,
  workspaceId,
  runs,
  designs,
  failedRuns,
  filter,
  search,
  pending,
  failed,
  retry,
  designsPending,
  canWrite,
  onStart,
  onShowDesigns,
}: {
  projectId: string;
  workspaceId: string;
  runs: readonly StageRun[];
  designs: readonly ProjectDesign[];
  failedRuns: ReadonlySet<string>;
  filter: RunFilter;
  search: string;
  pending: boolean;
  /** The runs could not be read. */
  failed: boolean;
  retry: () => unknown;
  designsPending: boolean;
  canWrite: boolean;
  onStart: () => void;
  onShowDesigns: (run: StageRun) => void;
}) {
  const [finishing, setFinishing] = useState<StageRun | null>(null);
  if (pending) return <HubListSkeleton label="Loading runs" />;
  if (failed) return <ListState pending={false} failed empty={false} title="Runs" retry={retry} />;

  const term = search.trim().toLocaleLowerCase();
  const narrowed = Boolean(term) || filter !== "all";
  const visible = runs.filter(
    (run) =>
      (filter === "all" || runGroup(run.status) === filter) &&
      (!term || [runLabel(run), run.title, run.purpose].join(" ").toLocaleLowerCase().includes(term)),
  );

  return (
    <>
      {runs.length > 0 && !runs.some(isOpenRun) && (
        <p className="text-muted-foreground text-sm">No run is open. A design and its assistant work inside a run.</p>
      )}
      {visible.length === 0 ? (
        <HubEmpty
          title={narrowed ? "No matching runs" : "No design runs yet"}
          description={
            narrowed
              ? "Try adjusting your search query or status filter."
              : "A design and its assistant work inside a run."
          }
        >
          {!narrowed && canWrite && (
            <Button size="sm" onClick={onStart}>
              <Plus data-icon="inline-start" />
              Start first run
            </Button>
          )}
        </HubEmpty>
      ) : (
        <div className={HUB_LIST}>
          <div className={cn(HUB_COLUMNS, COLUMNS)} aria-hidden>
            <span>Run</span>
            <span>Purpose</span>
            <span>Started</span>
            <span>Status</span>
            <span className="text-right">Action</span>
          </div>
          {visible.map((run) => {
            const count = designs.filter((d) => d.run?.id === run.id).length;
            const about =
              run.purpose?.trim() ||
              (failedRuns.has(run.id)
                ? "Designs could not be loaded"
                : `${count} ${count === 1 ? "design" : "designs"}`);
            return (
              <article
                key={run.id}
                className={cn("grid grid-cols-1 items-center gap-3 px-4 py-3 hover:bg-muted/25 lg:gap-4", COLUMNS)}
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{runLabel(run)}</span>
                  <h3 className="font-semibold text-[13px] leading-snug">
                    <button
                      type="button"
                      title={run.title}
                      onClick={() => onShowDesigns(run)}
                      className="cursor-pointer text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="line-clamp-2 break-words">{run.title || runLabel(run)}</span>
                    </button>
                  </h3>
                </div>
                <div className="min-w-0 text-muted-foreground text-xs">
                  <p className="line-clamp-2 break-words" title={about}>
                    {about}
                  </p>
                  {!isOpenRun(run) && <p className="text-[11px]">Designs are read-only</p>}
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 font-mono text-[10.5px] text-muted-foreground">
                  <span className="whitespace-nowrap">{dateLabel(run.started_at)}</span>
                  <RunStarter projectId={projectId} starterId={run.started_by} />
                </div>
                <div className="flex items-center">
                  <StatusBadge tone={runTone(run.status)} />
                </div>
                <div className="flex flex-wrap items-center justify-end gap-1.5 lg:flex-nowrap">
                  {canWrite && isOpenRun(run) && (
                    <Button size="xs" variant="ghost" className="h-6.5" onClick={() => setFinishing(run)}>
                      Finish run
                    </Button>
                  )}
                  <Button size="xs" variant="outline" className="h-6.5" onClick={() => onShowDesigns(run)}>
                    View designs
                    <ArrowRight data-icon="inline-end" className="size-3" />
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {finishing && (
        <FinishRunDialog
          projectId={projectId}
          workspaceId={workspaceId}
          run={finishing}
          designs={designs}
          unread={failedRuns.has(finishing.id)}
          pending={designsPending}
          onClose={() => setFinishing(null)}
        />
      )}
    </>
  );
}

export function StartRunDialog({
  projectId,
  workspaceId,
  onClose,
}: {
  projectId: string;
  workspaceId: string;
  onClose: () => void;
}) {
  const [title, setTitle] = useState("");
  const [purpose, setPurpose] = useState("");
  const start = useRunChange<{ title: string; purpose?: string }>(projectId, workspaceId, (body) =>
    stageRuns.start(projectId, workspaceId, body),
  );
  function submit() {
    const name = title.trim();
    if (!name) {
      toast.error("Give the run a title.");
      return;
    }
    start.mutate({ title: name, ...(purpose.trim() ? { purpose: purpose.trim() } : {}) }, () => {
      toast.success("Run started", { description: name });
      onClose();
    });
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Start run</DialogTitle>
          <DialogDescription>Designs are made and worked on inside a run.</DialogDescription>
        </DialogHeader>
        <FieldGroup className="gap-4">
          <Field className="gap-1.5">
            <FieldLabel htmlFor="run-title">Title</FieldLabel>
            <Input id="run-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field className="gap-1.5">
            <FieldLabel htmlFor="run-purpose">Purpose (optional)</FieldLabel>
            <Textarea
              id="run-purpose"
              rows={3}
              maxLength={2000}
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
            />
          </Field>
        </FieldGroup>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button onClick={submit} disabled={start.isPending}>
            {start.isPending ? "Starting..." : "Start run"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FinishRunDialog({
  projectId,
  workspaceId,
  run,
  designs,
  unread,
  pending,
  onClose,
}: {
  projectId: string;
  workspaceId: string;
  run: StageRun;
  designs: readonly ProjectDesign[];
  /** The designs of this run could not be read, so it cannot be said which are locked. */
  unread: boolean;
  pending: boolean;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const plan = finishPlan(designs, run.id);
  const stopped = plan.status === "stopped";
  const finish = useRunChange<void>(projectId, workspaceId, () =>
    stageRuns.finish(projectId, workspaceId, run.id, plan.status, stopped ? reason.trim() : undefined),
  );
  function submit() {
    if (unread) {
      toast.error("The designs of this run could not be loaded. Reload the page and try again.");
      return;
    }
    if (stopped && !reason.trim()) {
      toast.error("Say why the run is finished before every design is locked.");
      return;
    }
    finish.mutate(undefined, () => {
      toast.success(`${runLabel(run)} finished.`);
      onClose();
    });
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Finish {runLabel(run)}?</DialogTitle>
          <DialogDescription>Its designs become read-only. This cannot be undone.</DialogDescription>
        </DialogHeader>
        {stopped && (
          <>
            <div className="flex flex-col gap-1 rounded-lg bg-amber-500/10 p-3 text-sm">
              <p className="font-medium">
                {plan.unlocked.length === 1 ? "This design is" : "These designs are"} not locked yet:
              </p>
              <ul className="max-h-32 list-disc overflow-y-auto break-words pl-5">
                {plan.unlocked.map((d) => (
                  <li key={d.id}>{d.title}</li>
                ))}
              </ul>
            </div>
            <Field className="gap-1.5">
              <FieldLabel htmlFor="run-reason">Why finish now?</FieldLabel>
              <Textarea
                id="run-reason"
                rows={3}
                maxLength={2000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
          </>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button onClick={submit} disabled={pending || finish.isPending}>
            {finish.isPending ? "Finishing..." : "Finish run"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
