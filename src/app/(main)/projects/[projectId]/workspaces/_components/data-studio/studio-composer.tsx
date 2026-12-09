"use client";

import { type FormEvent, type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";

import { cn } from "cn";
import { ArrowUp, Square, Table2, X } from "lucide-react";

import { Button } from "@/components/ui/button";

import type { StudioErrorAction, StudioInlineError } from "./data-studio-errors";
import { StudioErrorAlert } from "./studio-error-alert";
import type { ComposerReason } from "./studio-model";

/**
 * The composer pinned at the bottom of the thread rail: one compact card with dismissible follow-up chips on top,
 * an auto-growing input, and a single line holding the context chip, the hint and the send button. Shows at most one
 * reason when asking is blocked.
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
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure whenever the draft changes
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [draft]);
  const blockedByError = error?.code === "FORMULATOR_OFF";
  const blocked = Boolean(reason) || blockedByError;
  const sendDisabled = blocked || !draft.trim() || running;

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  };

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

  const chipsVisible = showFollowUps && Boolean(selectedStepNumber) && followUps.length > 0 && !blocked && !running;

  return (
    <div className="flex flex-col gap-2 px-3 pb-3">
      {error && <StudioErrorAlert error={error} onAction={onErrorAction} />}

      <form
        onSubmit={submit}
        className={cn(
          "flex flex-col rounded-xl bg-background ring-1 ring-border transition-shadow focus-within:ring-2 focus-within:ring-ring/50",
          blocked && "bg-muted/30",
        )}
      >
        {chipsVisible && (
          <div className="flex items-start gap-1.5 px-2.5 pt-2">
            <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
              {followUps.slice(0, 3).map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => onSubmit(suggestion)}
                  title={suggestion}
                  className="max-w-full truncate rounded-full bg-muted/60 px-2.5 py-1 text-foreground text-xs ring-1 ring-border transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  {suggestion}
                </button>
              ))}
            </div>
            <button
              type="button"
              aria-label="Hide follow-ups"
              onClick={onHideFollowUps}
              className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <X className="size-3" />
            </button>
          </div>
        )}

        <label className="block px-3 pt-2">
          <span className="sr-only">Question</span>
          <textarea
            ref={inputRef}
            rows={1}
            value={draft}
            maxLength={4000}
            disabled={blocked || running}
            placeholder="Ask questions or describe what to explore"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            className="block max-h-30 min-h-6 w-full resize-none bg-transparent text-foreground text-sm leading-6 outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-60"
          />
        </label>

        <div className="flex min-w-0 items-center gap-2 px-2 pt-1 pb-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {reason && (
              <span
                className={cn(
                  "min-w-0 truncate text-xs leading-snug",
                  reason.tone === "working" && "text-sky-700 dark:text-sky-300",
                  reason.tone === "error" && "text-destructive",
                  reason.tone === "muted" && "text-muted-foreground",
                )}
              >
                {reason.text}
              </span>
            )}
            {!reason && !blockedByError && (
              <>
                <span className="inline-flex h-6 min-w-0 shrink items-center gap-1.5 rounded-md bg-muted px-1.5 text-foreground text-xs">
                  <Table2 className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="truncate" title={ctxLabel}>
                    {ctxLabel}
                  </span>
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
                <span className="hidden shrink-0 whitespace-nowrap text-[11px] text-muted-foreground sm:inline">
                  {composerHint}
                </span>
              </>
            )}
          </div>
          {running ? (
            <Button
              type="button"
              size="icon-sm"
              variant="secondary"
              aria-label="Stop"
              onClick={onStop}
              className="size-7 shrink-0 rounded-lg"
            >
              <Square className="size-3.5 fill-current" />
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon-sm"
              aria-label="Ask"
              disabled={sendDisabled}
              className="size-7 shrink-0 rounded-lg"
            >
              <ArrowUp className="size-4" />
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
