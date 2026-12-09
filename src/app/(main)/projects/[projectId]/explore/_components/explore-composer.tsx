"use client";

import { type FormEvent, type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUp,
  Check,
  Database,
  Lightbulb,
  Lock,
  Paperclip,
  Square,
  SquarePen,
  Table2,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { ExploreSource } from "@/lib/api/services/fetch-explore";

import type { StudioErrorAction, StudioInlineError } from "../../workspaces/_components/data-studio/data-studio-errors";
import { StudioErrorAlert } from "../../workspaces/_components/data-studio/studio-error-alert";
import type { ComposerReason } from "../../workspaces/_components/data-studio/studio-model";
import {
  applySourceMentionToDraft,
  type ComposerSourceMention,
  detectComposerSourceMention,
  formatSourceDimensions,
  getSourceDisabledReason,
  getSourceSealInfo,
} from "./explore-model";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

/** A few "→ suggestion" lines attached on top of the composer when following up on a result or browsing ideas. */
function FollowUpsBox({
  heading,
  suggestions,
  onPick,
  onHide,
}: {
  heading: string;
  suggestions: readonly string[];
  onPick: (suggestion: string) => void;
  onHide: () => void;
}) {
  return (
    <section
      aria-label={heading}
      className="relative mb-1 rounded-lg bg-card px-2.5 py-1.5 shadow-2xs ring-1 ring-border"
    >
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-[11px] text-muted-foreground uppercase tracking-wider">{heading}</h3>
        <button
          type="button"
          aria-label={`Hide ${heading.toLowerCase()}`}
          onClick={onHide}
          className={cn(
            "inline-flex size-5 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
            FOCUS,
          )}
        >
          <X className="size-3" />
        </button>
      </div>
      <ul className="flex max-h-[5.5rem] flex-col overflow-y-auto">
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

/** Inline dataset picker popup triggered by `@` or typing a dataset name in the composer. */
function InlineSourceMentionMenu({
  mention,
  loadedVersionIds,
  highlightedIndex,
  onHighlight,
  onPick,
  onOpenFullPicker,
  onDismiss,
}: {
  mention: ComposerSourceMention;
  loadedVersionIds: readonly string[];
  highlightedIndex: number;
  onHighlight: (index: number) => void;
  onPick: (source: ExploreSource) => void;
  onOpenFullPicker?: () => void;
  onDismiss: () => void;
}) {
  return (
    <div
      role="listbox"
      aria-label="Project datasets"
      className="flex flex-col gap-1.5 rounded-xl bg-popover p-2 text-popover-foreground shadow-md ring-1 ring-border"
    >
      <div className="flex items-center justify-between gap-2 px-1">
        <span className="font-medium text-[11px] text-muted-foreground">
          {mention.trigger === "@" ? "Add dataset to session" : "Matching datasets"}
        </span>
        <div className="flex items-center gap-1">
          {onOpenFullPicker && (
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={onOpenFullPicker}
              className={cn(
                "cursor-pointer rounded-sm px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                FOCUS,
              )}
            >
              Browse all
            </button>
          )}
          <button
            type="button"
            aria-label="Close dataset suggestions"
            onMouseDown={(event) => event.preventDefault()}
            onClick={onDismiss}
            className={cn(
              "inline-flex size-5 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
              FOCUS,
            )}
          >
            <X className="size-3" />
          </button>
        </div>
      </div>

      {mention.matches.length === 0 ? (
        <p className="px-2 py-2 text-muted-foreground text-xs">No datasets match &ldquo;{mention.query}&rdquo;.</p>
      ) : (
        <ul className="flex max-h-52 flex-col gap-0.5 overflow-y-auto overscroll-contain">
          {mention.matches.slice(0, 8).map((source, index) => {
            const loaded = loadedVersionIds.includes(source.version_id);
            const disabledReason = getSourceDisabledReason(source, loadedVersionIds);
            const sealInfo = getSourceSealInfo(source);
            const dimensions = formatSourceDimensions(source);
            const disabled = disabledReason !== null && !loaded;
            const active = index === highlightedIndex;
            let itemTone = "cursor-pointer hover:bg-accent/60";
            if (disabled) itemTone = "cursor-not-allowed opacity-60";
            else if (active) itemTone = "cursor-pointer bg-accent text-accent-foreground";

            return (
              <li key={source.version_id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={loaded}
                  disabled={disabled}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => onHighlight(index)}
                  onClick={() => onPick(source)}
                  className={cn(
                    "flex w-full min-w-0 flex-col gap-0.5 rounded-lg px-2 py-1.5 text-left text-xs transition-colors",
                    itemTone,
                  )}
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    {loaded ? (
                      <Check className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                    ) : (
                      <Database className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    )}
                    <span className="min-w-0 truncate font-medium text-foreground">{source.dataset_name}</span>
                    <span className="shrink-0 rounded bg-muted px-1 py-px font-mono text-[10px] text-muted-foreground">
                      {source.version_label}
                    </span>
                    {dimensions && (
                      <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                        {dimensions}
                      </span>
                    )}
                    {!source.readable && (
                      <Badge variant="destructive" className="h-4.5 gap-1 px-1 text-[10px]">
                        <AlertTriangle className="size-2.5" aria-hidden="true" />
                        Unreadable
                      </Badge>
                    )}
                    {source.readable && sealInfo.kind === "sealed_one" && (
                      <Badge variant="secondary" className="h-4.5 gap-1 px-1 font-normal text-[10px]">
                        <Lock className="size-2.5" aria-hidden="true" />
                        {sealInfo.badge}
                      </Badge>
                    )}
                    {source.readable && sealInfo.kind === "sealed_several" && (
                      <Badge
                        variant="outline"
                        className="h-4.5 gap-1 border-destructive/40 px-1 text-[10px] text-destructive"
                      >
                        <Lock className="size-2.5" aria-hidden="true" />
                        {sealInfo.badge}
                      </Badge>
                    )}
                  </div>
                  {disabledReason && (
                    <span className="pl-5 text-[11px] text-destructive leading-snug">{disabledReason}</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/**
 * Data Formulator-style Explore composer used both centred in the entry state (`variant="entry"`)
 * and pinned at the bottom of the conversation rail (`variant="rail"`):
 * - Tab when empty asks what data are available to load (in entry state)
 * - Typing `@` or a dataset name offers project sources inline
 * - Paperclip + tables counter on the left, New thread / Ideas bulb / Send arrow on the right
 * - Context chip and follow-ups box when working inside a loaded session
 */
export function ExploreComposer({
  variant = "rail",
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
  sources = [],
  loadedVersionIds = [],
  ideaActive = false,
  onClearContext,
  onErrorAction,
  onOpenSourcePicker,
  onQuickAddSource,
  onTabPrompt,
  onIdeaClick,
  onNewThread,
  onSubmit,
  onStop,
}: {
  variant?: "entry" | "rail";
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
  sources?: readonly ExploreSource[];
  loadedVersionIds?: readonly string[];
  ideaActive?: boolean;
  onClearContext: () => void;
  onErrorAction: (action: StudioErrorAction) => void;
  onOpenSourcePicker?: () => void;
  onQuickAddSource?: (source: ExploreSource) => void;
  onTabPrompt?: () => void;
  onIdeaClick?: () => void;
  onNewThread?: () => void;
  onSubmit: (text: string) => void;
  onStop: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [dismissedForDraft, setDismissedForDraft] = useState<string | null>(null);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!editRequest) return;
    setDraft(editRequest.text);
    setDismissedForDraft(null);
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

  const mention = useMemo(() => {
    if (inputDisabled || !onQuickAddSource || dismissedForDraft === draft) return null;
    return detectComposerSourceMention(draft, sources, loadedVersionIds);
  }, [dismissedForDraft, draft, inputDisabled, loadedVersionIds, onQuickAddSource, sources]);

  const visibleMatches = useMemo(() => mention?.matches.slice(0, 8) ?? [], [mention]);
  const activeHighlightIndex = highlightedIndex < visibleMatches.length ? highlightedIndex : 0;

  const handlePickMention = (source: ExploreSource) => {
    if (!mention || !onQuickAddSource) return;
    const loaded = loadedVersionIds.includes(source.version_id);
    if (!loaded && getSourceDisabledReason(source, loadedVersionIds) !== null) return;
    const nextDraft = applySourceMentionToDraft(draft, mention, source.dataset_name);
    setDraft(nextDraft);
    setDismissedForDraft(nextDraft);
    setHighlightedIndex(0);
    onQuickAddSource(source);
    inputRef.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;

    if (mention && visibleMatches.length > 0) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setHighlightedIndex((prev) => (prev + 1) % visibleMatches.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setHighlightedIndex((prev) => (prev - 1 + visibleMatches.length) % visibleMatches.length);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setDismissedForDraft(draft);
        return;
      }
      if (event.key === "Enter" && !event.shiftKey && mention.trigger === "@") {
        const chosen = visibleMatches[activeHighlightIndex];
        if (chosen) {
          event.preventDefault();
          handlePickMention(chosen);
          return;
        }
      }
    }

    if (event.key === "Tab" && !event.shiftKey && draft.length === 0 && !inputDisabled && onTabPrompt) {
      event.preventDefault();
      onTabPrompt();
      return;
    }

    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text || inputDisabled) return;
    setDraft("");
    setDismissedForDraft(null);
    onSubmit(text);
  };

  const isEntry = variant === "entry";
  const followUpsHeading = selectedStepNumber ? "Follow-ups" : "Ideas";
  const followUpsVisible = showFollowUps && followUps.length > 0 && !blocked && !running;

  let placeholder = isEntry
    ? "Press Tab to ask what data are available to load"
    : "Ask about your data or type @ to add a table…";
  if (reason) placeholder = reason.text;
  else if (blockedByError) placeholder = "Data Formulator is not available right now.";

  const tableCount = loadedVersionIds.length;

  return (
    <div className={cn("flex flex-col gap-2", isEntry ? "w-full" : "border-t bg-background px-3 pt-2.5 pb-3")}>
      {error && <StudioErrorAlert error={error} onAction={onErrorAction} />}

      {mention && (
        <InlineSourceMentionMenu
          mention={mention}
          loadedVersionIds={loadedVersionIds}
          highlightedIndex={activeHighlightIndex}
          onHighlight={setHighlightedIndex}
          onPick={handlePickMention}
          onOpenFullPicker={onOpenSourcePicker}
          onDismiss={() => setDismissedForDraft(draft)}
        />
      )}

      {!mention && followUpsVisible && (
        <FollowUpsBox
          heading={followUpsHeading}
          suggestions={followUps}
          onPick={(suggestion) => {
            setDraft("");
            onSubmit(suggestion);
          }}
          onHide={onHideFollowUps}
        />
      )}

      <form
        onSubmit={submit}
        className={cn(
          "flex flex-col gap-2 rounded-2xl bg-card px-3.5 pt-2.5 pb-2 shadow-xs ring-1 ring-border transition-shadow focus-within:ring-2 focus-within:ring-ring/60",
          blocked && "bg-muted/30",
        )}
      >
        {!isEntry && !blocked && (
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
            onChange={(event) => {
              setDraft(event.target.value);
              setHighlightedIndex(0);
              if (dismissedForDraft !== null) setDismissedForDraft(null);
            }}
            onKeyDown={onKeyDown}
            className="block max-h-30 min-h-6 w-full resize-none bg-transparent text-foreground text-sm leading-6 outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-70"
          />
        </label>

        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1">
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
              <>
                {onOpenSourcePicker && (
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Attach datasets"
                    title="Attach datasets"
                    disabled={blocked}
                    onClick={onOpenSourcePicker}
                    className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
                  >
                    <Paperclip />
                  </Button>
                )}

                {onOpenSourcePicker && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={blocked}
                    onClick={onOpenSourcePicker}
                    className="h-7 gap-1 whitespace-nowrap px-2 font-normal text-muted-foreground text-xs hover:text-foreground"
                  >
                    <Database data-icon="inline-start" />
                    <span className="tabular-nums">
                      {tableCount} {tableCount === 1 ? "table" : "tables"}
                    </span>
                  </Button>
                )}

                {!onOpenSourcePicker && !blocked && (
                  <span className="min-w-0 truncate text-[11px] text-muted-foreground">
                    {selectedStepNumber
                      ? `Follow-up on ${selectedStepNumber}`
                      : "Exploratory answers · outside every workflow"}
                  </span>
                )}
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {onNewThread && !running && (
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label="New thread"
                title="New thread"
                disabled={blocked}
                onClick={onNewThread}
                className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
              >
                <SquarePen />
              </Button>
            )}

            {onIdeaClick && !running && (
              <Button
                type="button"
                size="icon-sm"
                variant={ideaActive ? "secondary" : "ghost"}
                aria-label="Prompt ideas"
                title="Prompt ideas"
                aria-pressed={ideaActive}
                disabled={blocked}
                onClick={onIdeaClick}
                className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
              >
                <Lightbulb />
              </Button>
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
        </div>
      </form>
    </div>
  );
}
