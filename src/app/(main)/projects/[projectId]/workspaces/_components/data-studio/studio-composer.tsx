"use client";

import { type FormEvent, useState } from "react";

import { cn } from "cn";
import { ArrowUp, Square, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

/** The composer pinned under the thread: asks a follow-up of the selected step, or a fresh question of the table. */
export function StudioComposer({
  contextQuestion,
  running,
  disabledReason,
  needsChecks,
  canPrepare,
  onClearContext,
  onPrepare,
  onSubmit,
  onStop,
}: {
  /** The question of the selected step; null when the workspace table is selected. */
  contextQuestion: string | null;
  running: boolean;
  disabledReason: string | null;
  /** Checks have not run: a Prepare button sits beside the reason. */
  needsChecks: boolean;
  canPrepare: boolean;
  onClearContext: () => void;
  onPrepare: () => void;
  onSubmit: (question: string) => void;
  onStop: () => void;
}) {
  const [text, setText] = useState("");
  const disabled = Boolean(disabledReason) || running;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const question = text.trim();
    if (!question || disabled) return;
    setText("");
    onSubmit(question);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-1.5">
      {needsChecks && (
        <div className="flex items-center justify-between gap-2 rounded-md bg-muted px-3 py-2 text-sm">
          <span>Run checks first</span>
          {canPrepare && (
            <Button type="button" size="sm" onClick={onPrepare}>
              Prepare
            </Button>
          )}
        </div>
      )}
      {contextQuestion && !running && (
        <div className="flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs">
          <span className="shrink-0 text-muted-foreground">Following up on</span>
          <span className="min-w-0 flex-1 truncate">{contextQuestion}</span>
          <button
            type="button"
            onClick={onClearContext}
            className="rounded-sm p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <X className="size-3.5" />
            <span className="sr-only">Ask about the workspace table instead</span>
          </button>
        </div>
      )}
      {running && (
        <div className="flex items-center gap-1.5 px-1 text-muted-foreground text-xs" role="status">
          <Spinner className="size-3" />
          Agent is working… writing Python code…
        </div>
      )}
      <div
        className={cn(
          "flex items-end gap-2 rounded-2xl border bg-card p-2 shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/30",
          disabledReason && "opacity-60",
        )}
      >
        <textarea
          value={text}
          rows={1}
          maxLength={4000}
          disabled={disabled}
          aria-label="Your question"
          placeholder={
            disabledReason ??
            (contextQuestion ? "Ask a follow-up of the selected step" : "Ask about the workspace table")
          }
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          className="max-h-32 min-h-9 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
        />
        {running ? (
          <Button
            type="button"
            size="icon"
            variant="secondary"
            className="size-9 shrink-0 rounded-full"
            onClick={onStop}
          >
            <Square className="fill-current" />
            <span className="sr-only">Stop</span>
          </Button>
        ) : (
          <Button
            type="submit"
            size="icon"
            className="size-9 shrink-0 rounded-full"
            disabled={disabled || !text.trim()}
          >
            <ArrowUp />
            <span className="sr-only">Ask</span>
          </Button>
        )}
      </div>
    </form>
  );
}
