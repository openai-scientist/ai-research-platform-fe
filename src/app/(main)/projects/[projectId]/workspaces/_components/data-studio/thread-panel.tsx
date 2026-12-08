"use client";

import { type FormEvent, useState } from "react";

import { cn } from "cn";
import {
  AlertCircle,
  ChartColumn,
  Check,
  ChevronDown,
  GitBranch,
  MessageSquare,
  MessageSquarePlus,
  Pencil,
  Table2,
  Trash2,
} from "lucide-react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Badge } from "@/components/ui/badge";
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
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { DataStep, DataThread } from "@/lib/api/services/fetch-data-threads";

import { buildStepTree, canFollowUpStep, type StepNode } from "./thread-tree";

export interface PendingStep {
  parentId: string | null;
  question: string;
}

const count = new Intl.NumberFormat("en-US");

function StepChainNode({
  step,
  selected,
  hasChildren,
  onSelect,
}: {
  step: DataStep;
  selected: boolean;
  hasChildren: boolean;
  onSelect: () => void;
}) {
  const answerable = canFollowUpStep(step);
  if (!answerable) {
    return (
      <div className="flex flex-col">
        <div className="flex flex-col gap-1 rounded-lg border border-destructive/40 bg-destructive/5 px-2.5 py-2 text-xs">
          <div className="flex items-start gap-1.5">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-destructive" />
            <span className="wrap-break-word line-clamp-3 min-w-0 font-medium text-foreground">{step.question}</span>
          </div>
          {step.message && <p className="pl-5 text-destructive leading-relaxed">{step.message}</p>}
        </div>
      </div>
    );
  }

  const ResultIcon = step.chart ? ChartColumn : Table2;
  const rowsCount = count.format(step.row_count ?? step.rows.length);

  return (
    <div className="flex flex-col">
      <button
        type="button"
        onClick={onSelect}
        className={cn(
          "flex items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-start text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
          selected
            ? "border-primary/40 bg-primary/5 text-foreground"
            : "border-border/80 bg-muted/35 text-foreground/90 hover:bg-muted/65",
        )}
      >
        <MessageSquare className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
        <span className="wrap-break-word line-clamp-3 min-w-0 leading-snug">{step.question}</span>
      </button>

      <div className="ml-3.5 h-2 w-px bg-border" aria-hidden />

      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className={cn(
          "flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-start text-xs transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
          selected
            ? "border-primary bg-primary/10 font-medium text-foreground shadow-2xs ring-1 ring-primary/35"
            : "border-border bg-card text-muted-foreground hover:bg-accent/60 hover:text-foreground",
        )}
      >
        <ResultIcon className={cn("size-3.5 shrink-0", selected ? "text-primary" : "text-muted-foreground")} />
        <span className="min-w-0 flex-1 truncate tabular-nums">
          {rowsCount} rows · {step.columns.length} cols
        </span>
        {step.with_outcome && step.label && (
          <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
            {step.label}
          </Badge>
        )}
      </button>

      {hasChildren && <div className="ml-3.5 h-2 w-px bg-border" aria-hidden />}
    </div>
  );
}

function PendingChainNode({ question }: { question: string }) {
  return (
    <div className="flex flex-col" role="status" aria-live="polite">
      <div className="flex items-start gap-1.5 rounded-lg border border-dashed bg-muted/30 px-2.5 py-1.5 text-xs">
        <MessageSquare className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
        <span className="wrap-break-word line-clamp-3 min-w-0 leading-snug">{question}</span>
      </div>
      <div className="ml-3.5 h-2 w-px bg-border" aria-hidden />
      <div className="flex items-center gap-2 rounded-lg border border-dashed bg-card px-2.5 py-1.5 text-muted-foreground text-xs">
        <Spinner className="size-3.5 shrink-0" />
        <span>writing Python code…</span>
      </div>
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
  const childCount = node.children.length + (pendingHere ? 1 : 0);
  const hasChildren = childCount > 0;

  return (
    <div className="flex flex-col">
      <StepChainNode
        step={node.step}
        selected={selectedId === node.step.id}
        hasChildren={hasChildren}
        onSelect={() => onSelect(node.step)}
      />
      {hasChildren && (
        <div className="ml-3.5 flex flex-col gap-2.5 border-border border-l pl-3">
          {childCount > 1 && (
            <span className="flex items-center gap-1 pt-0.5 text-[11px] text-muted-foreground">
              <GitBranch className="size-3" />
              {childCount} branches
            </span>
          )}
          {node.children.map((child) => (
            <Branch key={child.step.id} node={child} selectedId={selectedId} pending={pending} onSelect={onSelect} />
          ))}
          {pendingHere && pending && <PendingChainNode question={pending.question} />}
        </div>
      )}
    </div>
  );
}

function ThreadEmptyState() {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed bg-muted/20 px-3 py-6 text-center">
      <div className="flex items-center gap-1.5 text-muted-foreground text-xs">
        <span className="inline-flex items-center gap-1 rounded-md border bg-card px-2 py-0.5">
          <Table2 className="size-3" />
          Table
        </span>
        <span aria-hidden>→</span>
        <span className="inline-flex items-center gap-1 rounded-md border bg-card px-2 py-0.5">
          <ChartColumn className="size-3" />
          Result
        </span>
      </div>
      <p className="max-w-56 text-muted-foreground text-xs leading-relaxed">
        Ask a question below to derive a table or chart. Select any result node to branch a follow-up from it.
      </p>
    </div>
  );
}

/** The THREAD section: the thread switcher with labelled actions and the Data Formulator step chain. */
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
  const [renameError, setRenameError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const roots = buildStepTree(steps);

  const submitRename = async (event: FormEvent) => {
    event.preventDefault();
    if (!current || !title.trim()) return;
    setRenameError(null);
    try {
      await onRename(current.id, title.trim());
      setRenaming(false);
    } catch (error) {
      setRenameError(error instanceof Error ? error.message : "Could not rename thread. Please try again.");
    }
  };

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-2" aria-label="Thread">
      <div className="flex shrink-0 items-center justify-between gap-2">
        <h2 className="font-semibold text-muted-foreground text-xs tracking-wide">Thread</h2>
        {canWrite && (
          <TooltipProvider>
            <div className="flex items-center gap-0.5">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button size="xs" variant="ghost" disabled={busy} onClick={onNewThread}>
                    <MessageSquarePlus data-icon="inline-start" />
                    New
                  </Button>
                </TooltipTrigger>
                <TooltipContent>New exploration thread</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label="Rename thread"
                    disabled={!current || busy}
                    onClick={() => {
                      setTitle(current?.title ?? "");
                      setRenameError(null);
                      setRenaming(true);
                    }}
                  >
                    <Pencil />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Rename thread</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label="Delete thread"
                    disabled={!current || busy}
                    onClick={() => setDeleting(true)}
                  >
                    <Trash2 />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Delete thread</TooltipContent>
              </Tooltip>
            </div>
          </TooltipProvider>
        )}
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className="w-full shrink-0 justify-between"
            disabled={threads.length === 0}
          >
            <span className="truncate">{current?.title ?? "No threads yet"}</span>
            <ChevronDown data-icon="inline-end" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-56">
          <DropdownMenuGroup>
            {threads.map((thread) => {
              const active = thread.id === current?.id;
              return (
                <DropdownMenuItem key={thread.id} onSelect={() => onSelectThread(thread.id)}>
                  <Check className={cn("size-3.5 shrink-0", active ? "opacity-100" : "opacity-0")} />
                  <span className="min-w-0 flex-1 truncate">{thread.title}</span>
                  <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
                    {thread.step_count} {thread.step_count === 1 ? "step" : "steps"}
                  </span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
        {loading && (
          <div role="status" className="flex flex-col gap-2" aria-label="Loading thread">
            <Skeleton className="h-10 w-full rounded-lg" />
            <Skeleton className="h-8 w-4/5 rounded-lg" />
          </div>
        )}
        {!loading && roots.length === 0 && !pending && <ThreadEmptyState />}
        {!loading &&
          roots.map((root) => (
            <Branch
              key={root.step.id}
              node={root}
              selectedId={selectedStepId}
              pending={pending}
              onSelect={onSelectStep}
            />
          ))}
        {pending && pending.parentId === null && <PendingChainNode question={pending.question} />}
      </div>

      <Dialog open={renaming} onOpenChange={setRenaming}>
        <DialogContent className="sm:max-w-sm">
          <form onSubmit={submitRename} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Rename thread</DialogTitle>
              <DialogDescription>Give this exploration thread a clear name.</DialogDescription>
            </DialogHeader>
            <Input
              value={title}
              maxLength={200}
              aria-label="Thread name"
              aria-invalid={Boolean(renameError) || undefined}
              autoComplete="off"
              onChange={(event) => {
                setTitle(event.target.value);
                setRenameError(null);
              }}
            />
            {renameError && (
              <p role="alert" className="text-destructive text-xs">
                {renameError}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setRenaming(false)}>
                Cancel
              </Button>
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
