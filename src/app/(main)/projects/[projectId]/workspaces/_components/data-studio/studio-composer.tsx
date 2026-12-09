"use client";

import { type FormEvent, type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";

import { cn } from "cn";
import { ArrowRight, ArrowUp, Square, Table2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

import type { StudioErrorAction, StudioInlineError } from "./data-studio-errors";
import { StudioErrorAlert } from "./studio-error-alert";
import type { ComposerReason } from "./studio-model";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

/**
 * The Follow-ups box: a few "→ suggestion" lines in a small box with a tail pointing down at the composer card it is
 * attached to. Choosing one asks it of the selected result.
 */
function FollowUpsBox({
  suggestions,
  onPick,
  onHide,
}: {
  suggestions: readonly string[];
  onPick: (suggestion: string) => void;
  onHide: () => void;
}) {
  return (
    <section
      aria-label="Follow-ups"
      className="relative mb-2.5 rounded-lg bg-card px-2.5 py-1.5 shadow-2xs ring-1 ring-border"
    >
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-[11px] text-muted-foreground uppercase tracking-wider">Follow-ups</h3>
        <button
          type="button"
          aria-label="Hide follow-ups"
          onClick={onHide}
          className={cn(
            "inline-flex size-5 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
            FOCUS,
          )}
        >
          <X className="size-3" />
        </button>
      </div>
      <ul className="flex max-h-[4.5rem] flex-col overflow-y-auto">
        {suggestions.slice(0, 3).map((suggestion) => (
          <li key={suggestion}>
            <button
              type="button"
              onClick={() => onPick(suggestion)}
              title={suggestion}
              className={cn(
                "flex w-full min-w-0 items-center gap-1.5 rounded-sm px-1 py-0.5 text-left text-foreground text-xs transition-colors hover:bg-muted",
                FOCUS,
              )}
            >
              <ArrowRight className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 truncate">{suggestion}</span>
            </button>
          </li>
        ))}
      </ul>
      <span aria-hidden="true" className="absolute -bottom-1 left-6 size-2 rotate-45 border-r border-b bg-card" />
    </section>
  );
}

/**
 * The composer pinned at the bottom of the thread rail: the Follow-ups box attached on top, then one rounded card
 * holding the selected-table chip, an auto-growing input, and a line with the hint and the round send button. Shows
 * at most one reason when asking is blocked.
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
  editRequest,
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
  editRequest?: { id: number; text: string } | null;
  onClearContext: () => void;
  onErrorAction: (action: StudioErrorAction) => void;
  onSubmit: (question: string) => void;
  onStop: () => void;
}) {
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!editRequest) return;
    setDraft(editRequest.text);
    const el = inputRef.current;
    if (el) {
      el.focus();
      const end = editRequest.text.length;
      el.setSelectionRange(end, end);
    }
  }, [editRequest]);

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
  const hint = selectedStepNumber ? `Follow-up on ${selectedStepNumber}` : "New question on the whole table";
  const followUpsVisible = showFollowUps && Boolean(selectedStepNumber) && followUps.length > 0 && !blocked && !running;

  let placeholder = "Ask questions or describe what to explore";
  if (reason) placeholder = reason.text;
  else if (blockedByError) placeholder = "Asking is not available right now.";

  return (
    <div className="flex flex-col px-3 pt-2 pb-3">
      {error && (
        <div className="mb-2">
          <StudioErrorAlert error={error} onAction={onErrorAction} />
        </div>
      )}

      {followUpsVisible && <FollowUpsBox suggestions={followUps} onPick={onSubmit} onHide={onHideFollowUps} />}

      <form
        onSubmit={submit}
        className={cn(
          "flex flex-col gap-1.5 rounded-2xl bg-background px-3 pt-2.5 pb-2 shadow-2xs ring-1 ring-border transition-shadow focus-within:ring-2 focus-within:ring-ring/60",
          blocked && "bg-muted/30",
        )}
      >
        {!blocked && (
          <span className="inline-flex h-6 w-fit min-w-0 max-w-full items-center gap-1.5 rounded-md bg-sky-500/10 px-1.5 text-foreground text-xs ring-1 ring-sky-500/20 dark:bg-sky-400/10">
            <Table2 className="size-3 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span className="truncate" title={ctxLabel}>
              {ctxLabel}
            </span>
            {selectedStepTitle && (
              <button
                type="button"
                aria-label="Ask about the whole table instead"
                onClick={onClearContext}
                className={cn(
                  "inline-flex size-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-background/70 hover:text-foreground",
                  FOCUS,
                )}
              >
                <X className="size-3" />
              </button>
            )}
          </span>
        )}

        <label className="block">
          <span className="sr-only">Question</span>
          <textarea
            ref={inputRef}
            rows={1}
            value={draft}
            maxLength={4000}
            disabled={blocked || running}
            placeholder={placeholder}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            className="block max-h-30 min-h-6 w-full resize-none bg-transparent text-foreground text-sm leading-6 outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-70"
          />
        </label>

        <div className="flex min-w-0 items-center justify-between gap-2">
          {running ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              aria-label="Stop"
              onClick={onStop}
              className="text-muted-foreground"
            >
              <Square data-icon="inline-start" className="fill-current" />
              Stop
            </Button>
          ) : (
            <span className="min-w-0 truncate text-[11px] text-muted-foreground">{blocked ? "" : hint}</span>
          )}
          <Button
            type="submit"
            size="icon-sm"
            aria-label={running ? "Running" : "Ask"}
            disabled={sendDisabled}
            className="size-7 shrink-0 rounded-full"
          >
            {running ? <Spinner className="size-3.5" /> : <ArrowUp className="size-4" />}
          </Button>
        </div>
      </form>
    </div>
  );
}
