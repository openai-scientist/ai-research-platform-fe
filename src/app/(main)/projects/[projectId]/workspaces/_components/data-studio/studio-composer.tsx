"use client";

import { type FormEvent, type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";

import { cn } from "cn";
import { ArrowRight, ArrowUp, Square, Table2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

import type { StudioErrorAction, StudioInlineError } from "./data-studio-errors";
import { StudioErrorAlert } from "./studio-error-alert";
import type { ComposerReason } from "./studio-model";
import type { ComposerTarget } from "./timeline-reducer";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

/**
 * The Follow-ups box: a few "→ suggestion" lines attached on top of the composer when following up
 * on a Data Formulator Explore result.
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
      className="relative mb-2 rounded-lg bg-card px-2.5 py-1.5 shadow-2xs ring-1 ring-border"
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
 * Composer pinned at the bottom of the workspace timeline with two targets:
 * - "Data agent": starts a turn when idle (`POST /sessions/{sid}/turns`) or queues a message while running (`POST /sessions/{sid}/messages`).
 * - "Explore": asks Data Formulator on the side branch (`POST /data/threads/{tid}/ask`).
 * Shows at most one blocking reason at a time and renders errors inline via `StudioErrorAlert`.
 */
export function StudioComposer({
  target = "explore",
  onTargetChange,
  datasetLabel,
  selectedStepTitle,
  selectedStepNumber,
  followUps,
  showFollowUps,
  onHideFollowUps,
  running,
  canQueueWhileRunning = false,
  hasOpenDecision = false,
  reason,
  error,
  editRequest,
  onClearContext,
  onErrorAction,
  onSubmit,
  onStop,
}: {
  target?: ComposerTarget;
  onTargetChange?: (target: ComposerTarget) => void;
  datasetLabel: string;
  selectedStepTitle: string | null;
  selectedStepNumber: string | null;
  followUps: readonly string[];
  showFollowUps: boolean;
  onHideFollowUps: () => void;
  running: boolean;
  /** True for "Data agent" while a turn runs: messages are queued via POST /messages. */
  canQueueWhileRunning?: boolean;
  /** True when a decision is open on the sheet so composer invites a free-text answer. */
  hasOpenDecision?: boolean;
  reason: ComposerReason | null;
  error: StudioInlineError | null;
  editRequest?: { id: number; text: string } | null;
  onClearContext: () => void;
  onErrorAction: (action: StudioErrorAction) => void;
  onSubmit: (text: string) => void;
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

  const isExplore = target === "explore";
  const blockedByError =
    (isExplore && error?.code === "FORMULATOR_OFF") || (!isExplore && error?.code === "AGENT_UNAVAILABLE");
  const blocked = Boolean(reason) || blockedByError;
  const inputDisabled = blocked || (running && !canQueueWhileRunning);
  const sendDisabled = inputDisabled || !draft.trim();

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text || inputDisabled) return;
    setDraft("");
    onSubmit(text);
  };

  const ctxLabel = selectedStepTitle ?? `${datasetLabel} · whole table`;
  const hint = isExplore
    ? selectedStepNumber
      ? `Explore · follow-up on ${selectedStepNumber}`
      : "Explore · answers only, never raw rows · outside the workflow"
    : running && canQueueWhileRunning
      ? "Turn running · your message will be delivered before the next model call"
      : "Data agent · works through the phases, stops when a decision is yours";

  const followUpsVisible =
    isExplore && showFollowUps && Boolean(selectedStepNumber) && followUps.length > 0 && !blocked && !running;

  let placeholder = isExplore
    ? "Ask Data Formulator about the data…"
    : hasOpenDecision
      ? "Or answer in your own words, or ask the agent why…"
      : running && canQueueWhileRunning
        ? "Send a note while the data agent works…"
        : "Tell the data agent what to do, or ask why…";
  if (reason) placeholder = reason.text;
  else if (blockedByError)
    placeholder = isExplore ? "Asking is not available right now." : "No agent model configured.";

  return (
    <div className="flex flex-col gap-2 border-t bg-background px-3 pt-2.5 pb-3">
      {error && <StudioErrorAlert error={error} onAction={onErrorAction} />}

      {onTargetChange && (
        <fieldset aria-label="Who to ask" className="inline-flex w-fit items-center border-0 rounded-lg bg-muted p-0.5">
          <button
            type="button"
            aria-pressed={target === "agent"}
            onClick={() => onTargetChange("agent")}
            className={cn(
              "h-6.5 cursor-pointer whitespace-nowrap rounded-md px-2.5 text-xs transition-colors",
              FOCUS,
              target === "agent"
                ? "bg-background font-medium text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Data agent
          </button>
          <button
            type="button"
            aria-pressed={target === "explore"}
            onClick={() => onTargetChange("explore")}
            className={cn(
              "h-6.5 cursor-pointer whitespace-nowrap rounded-md px-2.5 text-xs transition-colors",
              FOCUS,
              target === "explore"
                ? "bg-background font-medium text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Explore
          </button>
        </fieldset>
      )}

      {followUpsVisible && <FollowUpsBox suggestions={followUps} onPick={onSubmit} onHide={onHideFollowUps} />}

      <form
        onSubmit={submit}
        className={cn(
          "flex flex-col gap-1.5 rounded-xl bg-background px-3 pt-2.5 pb-2 shadow-2xs ring-1 ring-border transition-shadow focus-within:ring-2 focus-within:ring-ring/60",
          blocked && "bg-muted/30",
        )}
      >
        {isExplore && !blocked && (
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
          <span className="sr-only">{isExplore ? "Question" : "Message"}</span>
          <textarea
            ref={inputRef}
            rows={1}
            value={draft}
            maxLength={4000}
            disabled={inputDisabled}
            placeholder={placeholder}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            className="block max-h-30 min-h-6 w-full resize-none bg-transparent text-foreground text-sm leading-6 outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-70"
          />
        </label>

        <div className="flex min-w-0 items-center justify-between gap-2">
          {running && !canQueueWhileRunning ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              aria-label="Stop"
              onClick={onStop}
              className="whitespace-nowrap text-muted-foreground"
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
            aria-label={running && !canQueueWhileRunning ? "Running" : isExplore ? "Ask" : "Send"}
            disabled={sendDisabled}
            className="size-7 shrink-0 rounded-full"
          >
            {running && !canQueueWhileRunning ? <Spinner className="size-3.5" /> : <ArrowUp className="size-4" />}
          </Button>
        </div>
      </form>
    </div>
  );
}
