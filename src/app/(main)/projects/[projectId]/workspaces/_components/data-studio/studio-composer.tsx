"use client";

import { type FormEvent, type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";

import { cn } from "cn";
import { ArrowUp, Square, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";

import type { StudioErrorAction, StudioInlineError } from "./data-studio-errors";
import { StudioErrorAlert } from "./studio-error-alert";
import type { ComposerReason } from "./studio-model";

/**
 * Data agent composer pinned at the bottom of the workspace timeline:
 * starts a turn when idle (`POST /sessions/{sid}/turns`) or queues a message while running
 * (`POST /sessions/{sid}/messages`). Shows at most one blocking reason at a time and renders
 * errors inline via `StudioErrorAlert`.
 */
export function StudioComposer({
  context,
  canWrite,
  mode,
  setMode,
  running,
  canQueueWhileRunning = false,
  canAnswer = false,
  hasOpenDecision = false,
  reason,
  error,
  onErrorAction,
  onSubmit,
  onStop,
}: {
  context: string;
  canWrite: boolean;
  mode: string;
  setMode: (value: string) => void;
  running: boolean;
  /** True while a turn runs: messages are queued via POST /messages. */
  canQueueWhileRunning?: boolean;
  /** True when a decision is open so the composer invites a free-text answer. */
  canAnswer?: boolean;
  hasOpenDecision?: boolean;
  reason: ComposerReason | null;
  error: StudioInlineError | null;
  onErrorAction: (action: StudioErrorAction) => void;
  onSubmit: (text: string) => void;
  onStop: () => void;
}) {
  const [attach, setAttach] = useState(true);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure whenever the draft changes
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [draft]);

  const blockedByError = error?.code === "AGENT_UNAVAILABLE";
  const blocked = mode === "guide" ? Boolean(reason) || blockedByError || canAnswer : mode !== "ask" && !canWrite;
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
    onSubmit(attach && mode !== "answer" ? text + "\nView: " + context : text);
  };

  const hint =
    running && canQueueWhileRunning
      ? "Turn running · your message will be delivered before the next model call"
      : "Data agent · works through the phases, stops when a decision is yours";

  let placeholder = "Tell the data agent what to do, or ask why…";
  if (mode === "ask") placeholder = "Ask about this run…";
  else if (mode === "branch") placeholder = "What should the new run do differently?";
  else if (mode === "change") placeholder = "Describe your alternative…";
  else if (reason) placeholder = reason.text;
  else if (blockedByError) placeholder = "No agent model configured.";
  else if (hasOpenDecision) placeholder = "Or answer in your own words, or ask the agent why…";
  else if (running && canQueueWhileRunning) placeholder = "Send a note while the data agent works…";

  return (
    <div className="flex flex-col gap-2 border-t bg-sidebar px-3 pt-2.5 pb-3">
      {error && <StudioErrorAlert error={error} onAction={onErrorAction} />}

      <form
        onSubmit={submit}
        className={cn(
          "flex flex-col gap-1.5 rounded-2xl bg-card px-3.5 pt-3 pb-2 shadow-xs ring-1 ring-border transition-shadow focus-within:ring-2 focus-within:ring-ring/40",
          blocked && "bg-muted/30",
        )}
      >
        <div className="flex flex-wrap items-center gap-1">
          {attach ? (
            <Badge variant="outline" className="h-auto max-w-full gap-1 pr-0">
              <span className="truncate">@ {context}</span>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Remove current view"
                type="button"
                onClick={() => setAttach(false)}
              >
                <X />
              </Button>
            </Badge>
          ) : (
            <Button variant="ghost" size="xs" type="button" onClick={() => setAttach(true)}>
              + Add current view
            </Button>
          )}
          <Select value={mode} onValueChange={(value) => setMode(value)}>
            <SelectTrigger size="sm" aria-label="Message mode" className="min-w-0 max-w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="start">
              <SelectGroup>
                <SelectItem value="ask">Ask · read only</SelectItem>
                {canWrite && (
                  <>
                    {canAnswer ? (
                      <SelectItem value="answer">Answer question</SelectItem>
                    ) : (
                      <SelectItem value="guide">Guide · next step</SelectItem>
                    )}
                    <SelectItem value="branch">Branch a new run</SelectItem>
                    {hasOpenDecision && <SelectItem value="change">Change proposal</SelectItem>}
                  </>
                )}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
        <label className="block">
          <span className="sr-only">Message</span>
          <textarea
            aria-label="Message"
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
            <span className="min-w-0 truncate text-[11px] text-muted-foreground">
              {mode === "branch"
                ? "New run with phase instructions"
                : mode === "ask"
                  ? "Local run summary"
                  : blocked
                    ? ""
                    : hint}
            </span>
          )}
          <Button
            type="submit"
            size="icon-sm"
            aria-label={running && !canQueueWhileRunning ? "Running" : "Send"}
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
