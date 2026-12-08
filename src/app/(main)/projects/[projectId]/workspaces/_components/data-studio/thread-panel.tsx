"use client";

import { type FormEvent, useState } from "react";

import { cn } from "cn";
import { AlertCircle, ChevronDown, MessageSquarePlus, Pencil, Table2, Trash2 } from "lucide-react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import type { DataStep, DataThread } from "@/lib/api/services/fetch-data-threads";

import { buildStepTree, type StepNode } from "./thread-tree";

export interface PendingStep {
  parentId: string | null;
  question: string;
}

const count = new Intl.NumberFormat("en-US");

function StepCard({ step, selected, onSelect }: { step: DataStep; selected: boolean; onSelect: () => void }) {
  const failed = step.status === "error";
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className={cn(
          "flex flex-col gap-1 rounded-lg border bg-card px-3 py-2 text-start text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
          selected && "border-primary ring-1 ring-primary",
          failed && "border-destructive/60 bg-destructive/5",
        )}
      >
        <span className="flex items-start gap-1.5">
          {failed && <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />}
          <span className="wrap-break-word line-clamp-3 min-w-0">{step.question}</span>
        </span>
        {failed && step.message && <span className="text-destructive text-xs">{step.message}</span>}
      </button>
      {!failed && (
        <button
          type="button"
          onClick={onSelect}
          className="ml-3 flex items-center gap-1.5 rounded-md px-2 py-1 text-muted-foreground text-xs hover:bg-accent focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <Table2 className="size-3.5" />
          {count.format(step.row_count ?? step.rows.length)} rows · {step.columns.length} columns
        </button>
      )}
    </div>
  );
}

function PendingCard({ question }: { question: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-dashed bg-card px-3 py-2 text-sm" role="status">
      <span className="wrap-break-word line-clamp-3">{question}</span>
      <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
        <Spinner className="size-3" />
        writing Python code…
      </span>
    </div>
  );
}

function Branch({
  node,
  selectedId,
  pending,
  onSelect,
}: {
  node: StepNode;
  selectedId: string | null;
  pending: PendingStep | null;
  onSelect: (step: DataStep) => void;
}) {
  const pendingHere = pending?.parentId === node.step.id;
  return (
    <div className="flex flex-col gap-2">
      <StepCard step={node.step} selected={selectedId === node.step.id} onSelect={() => onSelect(node.step)} />
      {(node.children.length > 0 || pendingHere) && (
        <div className="ml-3 flex flex-col gap-2 border-l pl-3">
          {node.children.map((child) => (
            <Branch key={child.step.id} node={child} selectedId={selectedId} pending={pending} onSelect={onSelect} />
          ))}
          {pendingHere && pending && <PendingCard question={pending.question} />}
        </div>
      )}
    </div>
  );
}

/** The THREAD section: the thread switcher and the steps as a chain of questions with their result tables. */
export function ThreadPanel({
  threads,
  threadId,
  steps,
  loading,
  canWrite,
  selectedStepId,
  pending,
  busy,
  onSelectThread,
  onNewThread,
  onRename,
  onDelete,
  onSelectStep,
}: {
  threads: DataThread[];
  threadId: string | null;
  steps: DataStep[];
  loading: boolean;
  canWrite: boolean;
  selectedStepId: string | null;
  pending: PendingStep | null;
  busy: boolean;
  onSelectThread: (id: string) => void;
  onNewThread: () => void;
  onRename: (id: string, title: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onSelectStep: (step: DataStep) => void;
}) {
  const current = threads.find((thread) => thread.id === threadId);
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState("");
  const [deleting, setDeleting] = useState(false);
  const roots = buildStepTree(steps);

  const submitRename = async (event: FormEvent) => {
    event.preventDefault();
    if (!current || !title.trim()) return;
    await onRename(current.id, title.trim());
    setRenaming(false);
  };

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-2" aria-label="Thread">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">Thread</h3>
        <div className="flex items-center gap-0.5">
          {canWrite && (
            <>
              <Button size="icon" variant="ghost" className="size-7" disabled={busy} onClick={onNewThread}>
                <MessageSquarePlus />
                <span className="sr-only">New thread</span>
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="size-7"
                disabled={!current || busy}
                onClick={() => {
                  setTitle(current?.title ?? "");
                  setRenaming(true);
                }}
              >
                <Pencil />
                <span className="sr-only">Rename thread</span>
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="size-7"
                disabled={!current || busy}
                onClick={() => setDeleting(true)}
              >
                <Trash2 />
                <span className="sr-only">Delete thread</span>
              </Button>
            </>
          )}
        </div>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="w-full justify-between" disabled={threads.length === 0}>
            <span className="truncate">{current?.title ?? "No threads yet"}</span>
            <ChevronDown data-icon="inline-end" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-56">
          {threads.map((thread) => (
            <DropdownMenuItem key={thread.id} onSelect={() => onSelectThread(thread.id)}>
              <span className="min-w-0 flex-1 truncate">{thread.title}</span>
              <span className="text-muted-foreground text-xs">{thread.step_count}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1">
        {loading ? (
          <Skeleton className="h-16 w-full" aria-label="Loading thread" />
        ) : roots.length === 0 && !pending ? (
          <p className="px-1 py-4 text-center text-muted-foreground text-sm">
            No questions yet. Ask one below to start the thread.
          </p>
        ) : (
          roots.map((root) => (
            <Branch
              key={root.step.id}
              node={root}
              selectedId={selectedStepId}
              pending={pending}
              onSelect={onSelectStep}
            />
          ))
        )}
        {pending && pending.parentId === null && <PendingCard question={pending.question} />}
      </div>

      <Dialog open={renaming} onOpenChange={setRenaming}>
        <DialogContent className="sm:max-w-sm">
          <form onSubmit={submitRename} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Rename thread</DialogTitle>
              <DialogDescription>Give the thread a name you will recognise.</DialogDescription>
            </DialogHeader>
            <Input
              value={title}
              maxLength={200}
              aria-label="Thread name"
              autoComplete="off"
              onChange={(event) => setTitle(event.target.value)}
            />
            <DialogFooter>
              <Button type="submit" disabled={!title.trim()}>
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title="Delete this thread?"
        description="The thread and all of its steps are removed. This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => current && void onDelete(current.id)}
      />
    </section>
  );
}
