"use client";

import { type FormEvent, useState } from "react";

import { cn } from "cn";
import { ArrowRight, ArrowUp, Square, Table2, X } from "lucide-react";

import { Button } from "@/components/ui/button";

import type { StudioErrorAction, StudioInlineError } from "./data-studio-errors";
import { StudioErrorAlert } from "./studio-error-alert";
import type { ComposerReason } from "./studio-model";

/**
 * The composer pinned at the bottom of the left thread rail, with an optional dismissible
 * follow-ups box directly above it. Shows at most one reason when asking is blocked.
 */
export function StudioComposer({
  datasetLabel,
  selectedStepTitle,
  selectedStepNumber,
  followUps,
  showFollowUps,
  onHideFollowUps,
  running,
  reason,
  error,
  onClearContext,
  onErrorAction,
  onSubmit,
  onStop,
}: {
  datasetLabel: string;
  selectedStepTitle: string | null;
  selectedStepNumber: string | null;
  followUps: readonly string[];
  showFollowUps: boolean;
  onHideFollowUps: () => void;
  running: boolean;
  reason: ComposerReason | null;
  error: StudioInlineError | null;
  onClearContext: () => void;
  onErrorAction: (action: StudioErrorAction) => void;
  onSubmit: (question: string) => void;
  onStop: () => void;
}) {
  const [draft, setDraft] = useState("");
  const blockedByError = error?.code === "FORMULATOR_OFF";
  const blocked = Boolean(reason) || blockedByError;
  const sendDisabled = blocked || !draft.trim() || running;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const question = draft.trim();
    if (!question || blocked || running) return;
    setDraft("");
    onSubmit(question);
  };

  const ctxLabel = selectedStepTitle ?? `${datasetLabel} · whole table`;
  let composerHint = "";
  if (!blocked) {
    composerHint = selectedStepNumber ? `Follow-up on ${selectedStepNumber}` : "New question on the whole table";
  }

  return (
    <div className="flex flex-col gap-2 px-3.5 pb-3.5">
      {error && <StudioErrorAlert error={error} onAction={onErrorAction} />}

      {showFollowUps && selectedStepNumber && followUps.length > 0 && !blocked && !running && (
        <div className="flex flex-col gap-1 rounded-lg bg-card px-3 py-2.5 shadow-sm ring-1 ring-foreground/10">
          <div className="flex items-center justify-between gap-2 text-muted-foreground text-xs">
            <span>Follow-ups on {selectedStepNumber}</span>
            <button
              type="button"
              aria-label="Hide follow-ups"
              onClick={onHideFollowUps}
              className="inline-flex size-5 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <X className="size-3" />
            </button>
          </div>
          <div className="flex flex-col">
            {followUps.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => onSubmit(suggestion)}
                className="flex items-center gap-1.5 rounded-md py-1 text-left text-foreground text-xs transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <ArrowRight className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 truncate">{suggestion}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <form
        onSubmit={submit}
        className={cn(
          "flex flex-col rounded-xl bg-background ring-1 ring-border transition-shadow focus-within:ring-2 focus-within:ring-ring/50",
          blocked && "bg-muted/30",
        )}
      >
        <div className="flex min-w-0 items-center gap-1.5 px-2.5 pt-2">
          {reason && (
            <span
              className={cn(
                "text-xs leading-snug",
                reason.tone === "working" && "text-sky-700 dark:text-sky-300",
                reason.tone === "error" && "text-destructive",
                reason.tone === "muted" && "text-muted-foreground",
              )}
            >
              {reason.text}
            </span>
          )}
          {!reason && !blockedByError && (
            <span className="inline-flex h-5.5 min-w-0 max-w-full items-center gap-1.5 rounded-md bg-muted px-1.5 text-foreground text-xs">
              <Table2 className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="truncate">{ctxLabel}</span>
              {selectedStepTitle && (
                <button
                  type="button"
                  aria-label="Ask about the whole table instead"
                  onClick={onClearContext}
                  className="inline-flex size-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-background/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  <X className="size-3" />
                </button>
              )}
            </span>
          )}
        </div>

        <div className="px-2.5 py-1">
          <label className="block">
            <span className="sr-only">Question</span>
            <input
              type="text"
              value={draft}
              maxLength={4000}
              disabled={blocked || running}
              placeholder="Ask questions or describe what to explore"
              onChange={(event) => setDraft(event.target.value)}
              className="h-8.5 w-full bg-transparent text-foreground text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-60"
            />
          </label>
        </div>

        <div className="flex items-center justify-between gap-2 px-2.5 pb-2">
          <span className="truncate text-[11px] text-muted-foreground">{composerHint}</span>
          {running ? (
            <Button
              type="button"
              size="icon-sm"
              variant="secondary"
              aria-label="Stop"
              onClick={onStop}
              className="size-7.5 shrink-0 rounded-lg"
            >
              <Square className="size-3.5 fill-current" />
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon-sm"
              aria-label="Ask"
              disabled={sendDisabled}
              className="size-7.5 shrink-0 rounded-lg"
            >
              <ArrowUp className="size-4" />
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
