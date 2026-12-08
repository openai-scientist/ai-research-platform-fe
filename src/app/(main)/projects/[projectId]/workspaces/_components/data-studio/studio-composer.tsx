"use client";

import { type FormEvent, useState } from "react";

import { cn } from "cn";
import { ArrowUp, GitBranch, Square, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

import type { StudioErrorAction, StudioInlineError } from "./data-studio-errors";
import { StudioErrorAlert } from "./studio-error-alert";

/**
 * The composer pinned at the bottom of the left column: asks a follow-up of the selected `ok` step,
 * or a fresh question of the workspace table. Shows at most one reason when disabled.
 */
export function StudioComposer({
  contextQuestion,
  running,
  disabledReason,
  error,
  onClearContext,
  onErrorAction,
  onSubmit,
  onStop,
}: {
  /** The question of the selected `ok` step; null when the workspace table is selected. */
  contextQuestion: string | null;
  running: boolean;
  /** Shown as a single explanation above the input when asking is disabled (unless `error` is shown). */
  disabledReason: string | null;
  error: StudioInlineError | null;
  onClearContext: () => void;
  onErrorAction: (action: StudioErrorAction) => void;
  onSubmit: (question: string) => void;
  onStop: () => void;
}) {
  const [text, setText] = useState("");
  const blockedByError = error?.code === "FORMULATOR_OFF";
  const disabled = Boolean(disabledReason) || blockedByError || running;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const question = text.trim();
    if (!question || disabled) return;
    setText("");
    onSubmit(question);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      {error ? (
        <StudioErrorAlert error={error} onAction={onErrorAction} />
      ) : (
        disabledReason && (
          <p className="rounded-lg border bg-muted/40 px-2.5 py-1.5 text-muted-foreground text-xs leading-snug">
            {disabledReason}
          </p>
        )
      )}

      {contextQuestion && !running && (
        <div className="flex items-center gap-1.5 rounded-lg border border-primary/25 bg-primary/5 px-2.5 py-1 text-xs">
          <GitBranch className="size-3 shrink-0 text-primary" />
          <span className="shrink-0 text-muted-foreground">Follow-up on</span>
          <span className="min-w-0 flex-1 truncate font-medium text-foreground">{contextQuestion}</span>
          <button
            type="button"
            onClick={onClearContext}
            className="rounded-sm p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <X className="size-3.5" />
            <span className="sr-only">Ask about the workspace table instead</span>
          </button>
        </div>
      )}

      {running && (
        <div className="flex items-center gap-1.5 px-1 text-muted-foreground text-xs" role="status">
          <Spinner className="size-3" />
          <span>Agent is working… writing Python code…</span>
        </div>
      )}

      <div
        className={cn(
          "flex items-end gap-2 rounded-xl border bg-background p-1.5 shadow-2xs transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30",
          (Boolean(disabledReason) || blockedByError) && "opacity-60",
        )}
      >
        <textarea
          value={text}
          rows={2}
          maxLength={4000}
          disabled={disabled}
          aria-label="Your question"
          placeholder={
            contextQuestion ? "Ask a follow-up on the selected result…" : "Ask a question about the workspace table…"
          }
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          className="max-h-28 min-h-11 flex-1 resize-none bg-transparent px-2 py-1 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
        />
        {running ? (
          <Button type="button" size="icon-sm" variant="secondary" className="shrink-0 rounded-lg" onClick={onStop}>
            <Square className="fill-current" />
            <span className="sr-only">Stop</span>
          </Button>
        ) : (
          <Button type="submit" size="icon-sm" className="shrink-0 rounded-lg" disabled={disabled || !text.trim()}>
            <ArrowUp />
            <span className="sr-only">Ask</span>
          </Button>
        )}
      </div>
    </form>
  );
}
