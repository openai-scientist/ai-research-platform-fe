"use client";

import { type FormEvent, type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { ArrowRight, ArrowUp, Database, Lightbulb, Paperclip, Plug, Square, Table2, Upload, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import type { ExploreSource } from "@/lib/api/services/fetch-explore";

import type { StudioErrorAction, StudioInlineError } from "../../workspaces/_components/data-studio/data-studio-errors";
import { StudioErrorAlert } from "../../workspaces/_components/data-studio/studio-error-alert";
import type { ComposerReason } from "../../workspaces/_components/data-studio/studio-model";
import { applySourceMentionToDraft, detectComposerSourceMention } from "./explore-model";
import { ExploreTablePickerList } from "./explore-source-picker";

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

/**
 * Data Formulator-style Explore composer used both centred in the entry state (`variant="entry"`)
 * and pinned at the bottom of the conversation rail (`variant="rail"`):
 * - Tab when empty asks what data are available to load (in entry state)
 * - Typing `@` or a dataset name opens the same compact inline table preview list above the composer
 * - Paperclip & tables counter open a Popover containing the same compact inline table preview list
 * - Context chip and follow-ups box when working inside a loaded session
 */
export function ExploreComposer({
  variant = "rail",
  projectId = "",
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
  sourcesLoading = false,
  loadedVersionIds = [],
  columnsByVersion,
  busyVersionId = null,
  pickerBusy = false,
  pickerOpen,
  onPickerOpenChange,
  canAsk = true,
  ideaActive = false,
  onClearContext,
  onErrorAction,
  onLoadVersion,
  onRemoveVersion,
  onUploadFile,
  onImportFromConnection,
  onTabPrompt,
  onIdeaClick,
  onSubmit,
  onStop,
}: {
  variant?: "entry" | "rail" | "floating";
  projectId?: string;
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
  sourcesLoading?: boolean;
  loadedVersionIds?: readonly string[];
  columnsByVersion?: ReadonlyMap<string, readonly string[]>;
  busyVersionId?: string | null;
  pickerBusy?: boolean;
  pickerOpen?: boolean;
  onPickerOpenChange?: (open: boolean) => void;
  canAsk?: boolean;
  ideaActive?: boolean;
  onClearContext: () => void;
  onErrorAction: (action: StudioErrorAction) => void;
  onLoadVersion?: (source: ExploreSource) => Promise<void> | void;
  onRemoveVersion?: (source: ExploreSource) => Promise<void> | void;
  onUploadFile?: () => void;
  onImportFromConnection?: () => void;
  onTabPrompt?: () => void;
  onIdeaClick?: () => void;
  onSubmit: (text: string) => void;
  onStop: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [dismissedForDraft, setDismissedForDraft] = useState<string | null>(null);
  const [localPickerOpen, setLocalPickerOpen] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const isPickerOpen = pickerOpen ?? localPickerOpen;
  const setPickerOpen = onPickerOpenChange ?? setLocalPickerOpen;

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
  const hasPickerActions = Boolean(onLoadVersion && onRemoveVersion);

  const mention = useMemo(() => {
    if (inputDisabled || !hasPickerActions || isPickerOpen || dismissedForDraft === draft) return null;
    return detectComposerSourceMention(draft, sources, loadedVersionIds);
  }, [dismissedForDraft, draft, hasPickerActions, inputDisabled, isPickerOpen, loadedVersionIds, sources]);

  const handleLoadFromMention = async (source: ExploreSource) => {
    if (!onLoadVersion) return;
    if (mention) {
      const nextDraft = applySourceMentionToDraft(draft, mention, source.dataset_name);
      setDraft(nextDraft);
      setDismissedForDraft(nextDraft);
    }
    await onLoadVersion(source);
    inputRef.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;

    if (mention && event.key === "Escape") {
      event.preventDefault();
      setDismissedForDraft(draft);
      return;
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
  const isFloating = variant === "floating";
  const followUpsHeading = selectedStepNumber ? "Follow-ups" : "Ideas";
  const followUpsVisible = showFollowUps && followUps.length > 0 && !blocked && !running;

  let placeholder = isEntry
    ? "Press Tab to ask what data are available to load"
    : "Ask about your data or type @ to add a table…";
  if (reason) placeholder = reason.text;
  else if (blockedByError) placeholder = "Data Formulator is not available right now.";

  const tableCount = loadedVersionIds.length;

  return (
    <div
      className={cn(
        "flex flex-col gap-2",
        isEntry || isFloating ? "w-full" : "border-t bg-background px-3 pt-2.5 pb-3",
      )}
    >
      {error && <StudioErrorAlert error={error} onAction={onErrorAction} />}

      {mention && onLoadVersion && onRemoveVersion && (
        <section
          aria-label="Matching project datasets"
          className="flex flex-col gap-1.5 rounded-xl bg-popover px-3 py-2.5 text-popover-foreground shadow-md ring-1 ring-border"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-[11px] text-muted-foreground">
              {mention.trigger === "@" ? "Add table to session" : "Matching project datasets"}
            </span>
            <button
              type="button"
              aria-label="Close dataset suggestions"
              onClick={() => setDismissedForDraft(draft)}
              className={cn(
                "inline-flex size-5 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                FOCUS,
              )}
            >
              <X className="size-3" />
            </button>
          </div>
          <ExploreTablePickerList
            projectId={projectId}
            sources={sources}
            loading={sourcesLoading}
            loadedVersionIds={loadedVersionIds}
            canAsk={canAsk}
            busyVersionId={busyVersionId}
            busy={pickerBusy}
            compact
            filterQuery={mention.query}
            maxHeightClass="max-h-64"
            columnsByVersion={columnsByVersion}
            onLoadVersion={handleLoadFromMention}
            onRemoveVersion={onRemoveVersion}
            onUploadFile={onUploadFile}
            onImportFromConnection={onImportFromConnection}
          />
        </section>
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
          "flex flex-col gap-2 rounded-2xl bg-card px-3.5 pt-2.5 pb-2 ring-1 ring-border transition-shadow focus-within:ring-2 focus-within:ring-ring/60",
          isFloating ? "shadow-md" : "shadow-xs",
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
                aria-label="New question on the whole table"
                title="New question on the whole table"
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
                className="h-7 whitespace-nowrap border border-destructive/25 bg-destructive/10 px-2.5 text-destructive hover:bg-destructive/20 hover:text-destructive"
              >
                <Square data-icon="inline-start" className="fill-current" />
                Stop
              </Button>
            ) : (
              <>
                {hasPickerActions && onLoadVersion && onRemoveVersion && (
                  <>
                    {canAsk && (onUploadFile || onImportFromConnection) ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            aria-label="Add data"
                            title="Add data"
                            disabled={blocked}
                            className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
                          >
                            <Paperclip />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent side="top" align="start" className="min-w-56">
                          {onUploadFile && (
                            <DropdownMenuItem onSelect={onUploadFile}>
                              <Upload />
                              Upload a file
                            </DropdownMenuItem>
                          )}
                          {onImportFromConnection && (
                            <DropdownMenuItem onSelect={onImportFromConnection}>
                              <Plug />
                              Import from a connection
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onSelect={() => setPickerOpen(true)}>
                            <Database />
                            Choose from project datasets
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : (
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Attach datasets"
                        title="Attach datasets"
                        disabled={blocked}
                        onClick={() => setPickerOpen(true)}
                        className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
                      >
                        <Paperclip />
                      </Button>
                    )}

                    <Popover open={isPickerOpen} onOpenChange={setPickerOpen}>
                      <PopoverTrigger asChild>
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          disabled={blocked}
                          className="h-7 gap-1 whitespace-nowrap px-2 font-normal text-muted-foreground text-xs hover:text-foreground"
                        >
                          <Database data-icon="inline-start" />
                          <span className="tabular-nums">
                            {tableCount} {tableCount === 1 ? "table" : "tables"}
                          </span>
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent side="top" align="start" className="w-[min(28rem,calc(100vw-2rem))] p-3">
                        <div className="mb-1 flex items-center justify-between gap-2">
                          <span className="font-medium text-foreground text-xs">Project datasets</span>
                          <button
                            type="button"
                            aria-label="Close dataset picker"
                            onClick={() => setPickerOpen(false)}
                            className={cn(
                              "inline-flex size-5 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                              FOCUS,
                            )}
                          >
                            <X className="size-3" />
                          </button>
                        </div>
                        <ExploreTablePickerList
                          projectId={projectId}
                          sources={sources}
                          loading={sourcesLoading}
                          loadedVersionIds={loadedVersionIds}
                          canAsk={canAsk}
                          busyVersionId={busyVersionId}
                          busy={pickerBusy}
                          compact
                          searchable
                          maxHeightClass="max-h-72"
                          columnsByVersion={columnsByVersion}
                          onLoadVersion={onLoadVersion}
                          onRemoveVersion={onRemoveVersion}
                          onUploadFile={
                            onUploadFile
                              ? () => {
                                  setPickerOpen(false);
                                  onUploadFile();
                                }
                              : undefined
                          }
                          onImportFromConnection={
                            onImportFromConnection
                              ? () => {
                                  setPickerOpen(false);
                                  onImportFromConnection();
                                }
                              : undefined
                          }
                        />
                      </PopoverContent>
                    </Popover>
                  </>
                )}

                {!hasPickerActions && !blocked && (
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
