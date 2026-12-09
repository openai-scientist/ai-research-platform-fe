"use client";

import { type FormEvent, type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";

import { cn } from "cn";
import { ArrowRight, ArrowUp, Square, Table2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

import type { StudioErrorAction, StudioInlineError } from "../../workspaces/_components/data-studio/data-studio-errors";
import { StudioErrorAlert } from "../../workspaces/_components/data-studio/studio-error-alert";
import type { ComposerReason } from "../../workspaces/_components/data-studio/studio-model";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

/** A few "→ suggestion" lines attached on top of the composer when following up on a result. */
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
                "flex w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-sm px-1 py-0.5 text-left text-foreground text-xs transition-colors hover:bg-muted",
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
 * Explore composer pinned at the bottom of the thread rail:
 * - Follow-ups box above when a step is selected
 * - Context chip showing the selected result or `<n> datasets · whole tables`
 * - Inline error alert preserving backend code/message + actions
 * - Single disabled reason when read-only, no datasets selected, or Data Formulator is off
 */
export function ExploreComposer({
  contextLabel,
  hasSelectedStep,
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
  contextLabel: string;
  hasSelectedStep: boolean;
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

  const blockedByError = error?.code === "FORMULATOR_OFF";
  const blocked = Boolean(reason) || blockedByError;
  const inputDisabled = blocked || running;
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

  const hint = selectedStepNumber
    ? `Follow-up on ${selectedStepNumber}`
    : "Exploratory answers · outside every workflow";

  const followUpsVisible = showFollowUps && Boolean(selectedStepNumber) && followUps.length > 0 && !blocked && !running;

  let placeholder = "Ask anything about the selected datasets…";
  if (reason) placeholder = reason.text;
  else if (blockedByError) placeholder = "Data Formulator is not available right now.";

  return (
    <div className="flex flex-col gap-2 border-t bg-background px-3 pt-2.5 pb-3">
      {error && <StudioErrorAlert error={error} onAction={onErrorAction} />}

      {followUpsVisible && <FollowUpsBox suggestions={followUps} onPick={onSubmit} onHide={onHideFollowUps} />}

      <form
        onSubmit={submit}
        className={cn(
          "flex flex-col gap-1.5 rounded-xl bg-background px-3 pt-2.5 pb-2 shadow-2xs ring-1 ring-border transition-shadow focus-within:ring-2 focus-within:ring-ring/60",
          blocked && "bg-muted/30",
        )}
      >
        {!blocked && (
          <span className="inline-flex h-6 w-fit min-w-0 max-w-full items-center gap-1.5 rounded-md bg-sky-500/10 px-1.5 text-foreground text-xs ring-1 ring-sky-500/20 dark:bg-sky-400/10">
            <Table2 className="size-3 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span className="truncate" title={contextLabel}>
              {contextLabel}
            </span>
            {hasSelectedStep && (
              <button
                type="button"
                aria-label="Ask about whole tables instead"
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
            disabled={inputDisabled}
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
