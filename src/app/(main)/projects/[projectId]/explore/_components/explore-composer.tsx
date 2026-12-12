"use client";

import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { cn } from "cn";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUp,
  CornerDownRight,
  Database,
  FileText,
  Lightbulb,
  Lock,
  Package,
  Paperclip,
  Plug,
  Plus,
  Square,
  Table2,
  Upload,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { ExploreSource, ExploreSuggestionItem } from "@/lib/api/services/fetch-explore";
import type { ExploreAskScope, PaperIndexItem } from "@/lib/api/services/fetch-papers";

import type { StudioErrorAction, StudioInlineError } from "../../workspaces/_components/data-studio/data-studio-errors";
import { StudioErrorAlert } from "../../workspaces/_components/data-studio/studio-error-alert";
import type { ComposerReason } from "../../workspaces/_components/data-studio/studio-model";
import { resolveSourceMention } from "./explore-mention";
import {
  getSourceSealInfo,
  isPackageExploreSource,
  isSourceSelectable,
  isUncombinedCollectionSource,
  type ResolvedThreadSource,
  resolveAutoSelectedCollectionResource,
} from "./explore-model";
import { formatCheckedSourcesPlaceholder, getPaperDisplayTitle, isPaperSelectable } from "./explore-papers";
import { ExploreTablePickerList } from "./explore-source-picker";
import { formatWorkingElapsed } from "./explore-timer";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";
const MAX_INLINE_COMPOSER_SOURCES = 2;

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
      className="explore-collapsible-enter relative mb-1 rounded-xl border border-border/75 bg-card px-3 py-2 shadow-2xs"
    >
      <div className="flex items-center justify-between">
        <h3 className="font-medium text-muted-foreground text-xs">{heading}</h3>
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
      <ul className="flex max-h-36 flex-col overflow-y-auto">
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
              <span className="min-w-0 break-words">{suggestion}</span>
            </button>
          </li>
        ))}
      </ul>
      <span aria-hidden="true" className="absolute -bottom-1 left-6 size-2 rotate-45 border-r border-b bg-card" />
    </section>
  );
}

/**
 * Julius-style Explore composer used both centred in the empty session view (`variant="entry"`)
 * and pinned at the bottom of the conversation column (`variant="floating"`):
 * - Integrated `"Working 0:22"` status strip + Stop button while an ask is running
 * - Follow-up context chip when asking about a specific step (`parent_step_id`)
 * - Typing `@` or a dataset name opens inline dataset suggestions
 * - Paperclip & tables counter open Sources / dataset picker
 */
export function ExploreComposer({
  variant = "floating",
  draft: controlledDraft,
  onDraftChange,
  draftRevisionRef,
  papers = [],
  onMentionPaper,
  onMentionDataset,
  projectId = "",
  contextLabel,
  hasSelectedStep,
  selectedStepNumber,
  followUps,
  showFollowUps,
  showSuggestions = true,
  onHideFollowUps,
  running,
  runningStartedAtMs = null,
  stopping = false,
  reason,
  error,
  editRequest,
  focusToken = 0,
  sources = [],
  sourcesLoading = false,
  loadedVersionIds = [],
  datasetResources,
  loadedPaperCount = 0,
  resolvedSources,
  loadedPapers,
  sourcesOpen = false,
  papersEnabled = false,
  suggestions = [],
  columnsByVersion,
  busyVersionId = null,
  pickerBusy = false,
  pickerOpen,
  onPickerOpenChange,
  canAsk = true,
  ideaActive = false,
  workspaceModeSelector,
  askScope = "data",
  showScopeSelector = false,
  onScopeChange,
  onPickSuggestion,
  onOpenSources,
  onClearContext,
  onErrorAction,
  onLoadVersion,
  onRemoveVersion,
  onRemovePaper,
  onUploadFile,
  onUploadPaper,
  onImportFromConnection,
  onTabPrompt,
  onIdeaClick,
  onSubmit,
  onStop,
}: {
  variant?: "entry" | "rail" | "floating";
  draft?: string;
  onDraftChange?: (draft: string) => void;
  draftRevisionRef?: { current: number };
  papers?: readonly PaperIndexItem[];
  onMentionPaper?: (paper: PaperIndexItem) => Promise<boolean | undefined>;
  onMentionDataset?: (source: ExploreSource) => Promise<boolean | undefined>;
  projectId?: string;
  contextLabel: string;
  hasSelectedStep: boolean;
  selectedStepNumber: string | null;
  followUps: readonly string[];
  showFollowUps: boolean;
  showSuggestions?: boolean;
  onHideFollowUps: () => void;
  running: boolean;
  runningStartedAtMs?: number | null;
  stopping?: boolean;
  reason: ComposerReason | null;
  error: StudioInlineError | null;
  editRequest?: { id: number; text: string } | null;
  focusToken?: number;
  sources?: readonly ExploreSource[];
  sourcesLoading?: boolean;
  loadedVersionIds?: readonly string[];
  datasetResources?: Record<string, string[]>;
  loadedPaperCount?: number;
  resolvedSources?: readonly ResolvedThreadSource[];
  loadedPapers?: readonly PaperIndexItem[];
  sourcesOpen?: boolean;
  papersEnabled?: boolean;
  suggestions?: readonly ExploreSuggestionItem[];
  columnsByVersion?: ReadonlyMap<string, readonly string[]>;
  busyVersionId?: string | null;
  pickerBusy?: boolean;
  pickerOpen?: boolean;
  onPickerOpenChange?: (open: boolean) => void;
  canAsk?: boolean;
  ideaActive?: boolean;
  workspaceModeSelector?: ReactNode;
  askScope?: ExploreAskScope;
  showScopeSelector?: boolean;
  onScopeChange?: (scope: ExploreAskScope) => void;
  onPickSuggestion?: (text: string) => void;
  onOpenSources?: (mode?: "open" | "toggle") => void;
  onClearContext: () => void;
  onErrorAction: (action: StudioErrorAction) => void;
  onLoadVersion?: (source: ExploreSource) => Promise<void> | void;
  onRemoveVersion?: (source: ExploreSource) => Promise<void> | void;
  onRemovePaper?: (paper: PaperIndexItem) => Promise<void> | void;
  onUploadFile?: () => void;
  onUploadPaper?: () => void;
  onImportFromConnection?: () => void;
  onTabPrompt?: () => void;
  onIdeaClick?: () => void;
  onSubmit: (text: string) => void;
  onStop: () => void;
}) {
  const [localDraft, setLocalDraft] = useState("");
  const draft = controlledDraft ?? localDraft;
  const localRevisionRef = useRef(0);
  const revisionRef = draftRevisionRef ?? localRevisionRef;
  const setDraft = useCallback(
    (value: string) => {
      revisionRef.current += 1;
      (onDraftChange ?? setLocalDraft)(value);
    },
    [onDraftChange, revisionRef],
  );
  const [caret, setCaret] = useState(0);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [dismissedForDraft, setDismissedForDraft] = useState<string | null>(null);
  const [localPickerOpen, setLocalPickerOpen] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => runningStartedAtMs ?? Date.now());
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const pendingOpenSourcesRef = useRef<boolean>(false);
  const wasSourcesOpenRef = useRef(false);

  useEffect(() => {
    if (!sourcesOpen && wasSourcesOpenRef.current) inputRef.current?.focus();
    wasSourcesOpenRef.current = sourcesOpen;
  }, [sourcesOpen]);

  const isPickerOpen = pickerOpen ?? localPickerOpen;
  const setPickerOpen = onPickerOpenChange ?? setLocalPickerOpen;

  useEffect(() => {
    if (!running || runningStartedAtMs === null) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [running, runningStartedAtMs]);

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
  }, [editRequest, setDraft]);

  useEffect(() => {
    if (focusToken <= 0) return;
    inputRef.current?.focus();
  }, [focusToken]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure whenever the draft changes
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [draft]);

  const blockedByError = error?.code === "FORMULATOR_OFF";
  const blocked = Boolean(reason) || blockedByError;
  const inputDisabled = !canAsk || blockedByError || running;
  const sendDisabled = inputDisabled || blocked || !draft.trim();
  const hasPickerActions = Boolean(onLoadVersion && onRemoveVersion);

  const mention = useMemo(() => {
    if (inputDisabled || sourcesOpen || dismissedForDraft === draft) return null;
    const match = /(^|\s)@([^\n@]{0,64})$/.exec(draft.slice(0, caret));
    if (!match) return null;
    const query = match[2].trim().toLowerCase();
    const datasets = sources
      .filter((source) => isSourceSelectable(source) && source.dataset_name.toLowerCase().includes(query))
      .map((source) => ({
        kind: "dataset" as const,
        source,
        title: source.dataset_name,
        detail: source.version_label,
      }));
    const documents = papers
      .filter(
        (paper) =>
          isPaperSelectable(paper) &&
          (getPaperDisplayTitle(paper).toLowerCase().includes(query) ||
            (paper.filename ?? "").toLowerCase().includes(query)),
      )
      .map((paper) => ({
        kind: "paper" as const,
        paper,
        title: getPaperDisplayTitle(paper),
        detail: paper.filename ?? "",
      }));
    return { start: match.index + match[1].length, end: caret, options: [...datasets, ...documents].slice(0, 20) };
  }, [caret, dismissedForDraft, draft, inputDisabled, papers, sources, sourcesOpen]);

  const selectMention = async (option: NonNullable<typeof mention>["options"][number]) => {
    if (!mention || pickerBusy) return;
    if (
      option.kind === "dataset" &&
      isUncombinedCollectionSource(option.source) &&
      !resolveAutoSelectedCollectionResource(option.source)
    ) {
      onOpenSources?.("open");
      return;
    }
    const result = await resolveSourceMention({
      draft,
      start: mention.start,
      end: mention.end,
      title: option.title,
      revision: revisionRef.current,
      currentRevision: () => revisionRef.current,
      select: () =>
        option.kind === "dataset"
          ? (onMentionDataset?.(option.source) ?? Promise.resolve(false))
          : (onMentionPaper?.(option.paper) ?? Promise.resolve(false)),
    });
    if (!result) return;
    setDraft(result.draft);
    setDismissedForDraft(result.draft);
    setCaret(result.caret);
    const nextCaret = result.caret;
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(nextCaret, nextCaret);
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;

    if (mention && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      if (mention.options.length)
        setMentionIndex(
          (index) => (index + (event.key === "ArrowDown" ? 1 : -1) + mention.options.length) % mention.options.length,
        );
      return;
    }
    if (mention && event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      const option = mention.options[Math.min(mentionIndex, mention.options.length - 1)];
      if (option) void selectMention(option);
      return;
    }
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
    if (!text || sendDisabled) return;
    setDraft("");
    setDismissedForDraft(null);
    onSubmit(text);
  };

  const isEntry = variant === "entry";
  const isFloating = variant === "floating";
  const isPaperScope = askScope === "papers";
  const checkedDatasetCount = loadedVersionIds.length;
  const attachDisabled = blockedByError || !canAsk;
  const sourcesTriggerDisabled = blockedByError;
  const followUpsHeading = selectedStepNumber ? "Follow-ups" : "Ideas";
  const followUpsVisible = showFollowUps && followUps.length > 0 && !blocked && !running;
  const suggestionsVisible =
    showSuggestions && !mention && !followUpsVisible && !blocked && !running && suggestions.length > 0;
  const ideasExpanded = !mention && (followUpsVisible || suggestionsVisible);
  let ideaLabel = "Prompt ideas";
  if (isFloating) ideaLabel = ideasExpanded ? "Hide suggested questions" : "Show suggested questions";
  const showWorkingStrip = running && runningStartedAtMs !== null && !isPaperScope;
  const elapsedText = showWorkingStrip ? formatWorkingElapsed(runningStartedAtMs, nowMs) : null;

  type InlineSourceChip =
    | { kind: "dataset"; key: string; entry: ResolvedThreadSource }
    | { kind: "paper"; key: string; paper: PaperIndexItem };

  const inlineSourceChips = useMemo<InlineSourceChip[]>(() => {
    const items: InlineSourceChip[] = [];
    for (const entry of resolvedSources ?? []) {
      items.push({ kind: "dataset", key: `ds:${entry.versionId}`, entry });
    }
    for (const paper of loadedPapers ?? []) {
      items.push({ kind: "paper", key: `paper:${paper.project_file_id}`, paper });
    }
    return items;
  }, [loadedPapers, resolvedSources]);

  const hasInlineSourcesBar = Boolean(onOpenSources) && inlineSourceChips.length > 0;
  const visibleInlineChips = inlineSourceChips.slice(0, MAX_INLINE_COMPOSER_SOURCES);
  const overflowInlineSourceCount = Math.max(0, inlineSourceChips.length - visibleInlineChips.length);

  let placeholder = formatCheckedSourcesPlaceholder({
    datasetCount: checkedDatasetCount,
    paperCount: loadedPaperCount,
    mode: "answer",
  });
  if (reason) placeholder = reason.text;
  else if (blockedByError) placeholder = "Data Formulator is not available right now.";

  return (
    <div
      className={cn(
        "flex flex-col gap-2",
        isEntry || isFloating ? "w-full" : "border-t bg-background px-3 pt-2.5 pb-3",
      )}
    >
      {error && <StudioErrorAlert error={error} onAction={onErrorAction} />}

      {mention && (
        <section
          aria-label="Matching sources"
          className="rounded-xl border bg-popover p-2 text-popover-foreground shadow-md"
        >
          <div
            id="source-mention-list"
            role="listbox"
            aria-label="Source mentions"
            className="flex max-h-48 flex-col overflow-y-auto"
          >
            {mention.options.map((option, index) => (
              <button
                key={option.kind === "dataset" ? option.source.version_id : option.paper.project_file_id}
                id={`source-mention-${index}`}
                type="button"
                role="option"
                aria-selected={index === mentionIndex}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => void selectMention(option)}
                className={cn(
                  "flex min-w-0 flex-col rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted",
                  index === mentionIndex && "bg-muted",
                )}
              >
                <span className="truncate font-medium">{option.title}</span>
                <span className="truncate text-muted-foreground">
                  {option.kind === "dataset" ? "Dataset" : "Paper"} · {option.detail}
                </span>
              </button>
            ))}
            {mention.options.length === 0 && (
              <span className="p-2 text-muted-foreground text-xs">No matching sources</span>
            )}
          </div>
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

      {suggestionsVisible && (
        <section aria-label="Suggested questions" data-composer-suggestions="true" className="flex flex-col gap-1">
          {isFloating && (
            <div className="flex items-center justify-between">
              <h3 className="font-medium text-muted-foreground text-xs">Suggested questions</h3>
              <button
                type="button"
                aria-label="Hide suggested questions"
                onClick={onHideFollowUps}
                className={cn(
                  "inline-flex size-5 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground",
                  FOCUS,
                )}
              >
                <X className="size-3" />
              </button>
            </div>
          )}
          {suggestions.slice(0, 4).map((item) => (
            <Button
              key={item.text}
              type="button"
              variant="outline"
              size="xs"
              disabled={inputDisabled}
              title={item.text}
              onClick={() => {
                setDraft("");
                if (onPickSuggestion) onPickSuggestion(item.text);
                else onSubmit(item.text);
              }}
              className="h-auto min-h-7 w-full justify-start whitespace-normal px-2 py-1 text-left font-normal text-xs"
            >
              <span>{item.text}</span>
            </Button>
          ))}
        </section>
      )}

      <form
        onSubmit={submit}
        className={cn(
          "flex flex-col overflow-hidden rounded-2xl border border-border bg-card transition-[border-color,box-shadow,background-color] focus-within:border-foreground/35 focus-within:ring-2 focus-within:ring-ring/20 dark:border-border/80 dark:focus-within:border-foreground/25 dark:focus-within:ring-0",
          isFloating ? "shadow-sm" : "shadow-xs",
          blocked && "border-border/75 bg-muted/40 shadow-none dark:border-border/65 dark:bg-muted/20",
        )}
      >
        {showWorkingStrip && (
          <div
            role="status"
            aria-live="polite"
            className="explore-collapsible-enter flex items-center justify-between gap-2 border-border/60 border-b bg-muted/30 px-4 py-1.5 text-xs"
          >
            <span className="flex items-center gap-2 font-medium text-sky-700 dark:text-sky-300">
              <span className="relative flex size-2 shrink-0" aria-hidden="true">
                <span className="absolute inline-flex size-full rounded-full bg-sky-500 opacity-60 motion-safe:animate-ping" />
                <span className="relative inline-flex size-2 rounded-full bg-sky-500" />
              </span>
              {!isPaperScope && <span>{stopping ? "Stopping…" : "Working"}</span>}
            </span>
            <span className="flex items-center gap-2.5 text-muted-foreground text-xs">
              {!stopping && (
                <span className="hidden items-center gap-1 text-[11px] sm:inline-flex">
                  <kbd className="rounded border border-border/75 bg-background/80 px-1 py-px font-mono text-[10px] text-foreground/80">
                    Esc
                  </kbd>
                  <span>to stop</span>
                </span>
              )}
              <span className="font-mono tabular-nums">{elapsedText}</span>
            </span>
          </div>
        )}

        <div className="flex flex-col gap-2.5 px-4 pt-3 pb-2.5">
          {hasInlineSourcesBar && (
            <div data-composer-sources-bar="true" className="flex min-w-0 flex-wrap items-center gap-1.5">
              {!isEntry && !blocked && hasSelectedStep && (
                <span className="inline-flex h-6 w-fit min-w-0 max-w-full items-center gap-1.5 rounded-full border border-primary/25 bg-primary/8 px-2.5 text-foreground text-xs">
                  <CornerDownRight className="size-3 shrink-0 text-primary" aria-hidden="true" />
                  <span className="truncate" title={contextLabel}>
                    Ask about: {contextLabel}
                  </span>
                  <button
                    type="button"
                    aria-label="New question on the whole table"
                    title="New question on the whole table"
                    onClick={onClearContext}
                    className={cn(
                      "inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-background/70 hover:text-foreground",
                      FOCUS,
                    )}
                  >
                    <X className="size-3" />
                  </button>
                </span>
              )}

              {visibleInlineChips.map((chip) => {
                if (chip.kind === "dataset") {
                  const { versionId, source } = chip.entry;
                  if (!source) {
                    return (
                      <button
                        key={chip.key}
                        type="button"
                        disabled={sourcesTriggerDisabled}
                        data-composer-source-chip="true"
                        aria-haspopup="dialog"
                        aria-expanded={sourcesOpen}
                        onClick={() => onOpenSources?.("toggle")}
                        className={cn(
                          "inline-flex h-6 max-w-full cursor-pointer items-center gap-1.5 rounded-full border border-destructive/35 bg-destructive/10 px-2.5 text-destructive text-xs transition-colors hover:bg-destructive/15 disabled:pointer-events-none disabled:opacity-60",
                          FOCUS,
                        )}
                      >
                        <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
                        <span className="max-w-40 truncate font-mono text-[11px]">Missing ({versionId})</span>
                      </button>
                    );
                  }

                  const isPackage = isPackageExploreSource(source);
                  const sealInfo = getSourceSealInfo(source);
                  const unavailable = !isSourceSelectable(source);
                  const showRemove = canAsk && !running && Boolean(onRemoveVersion);

                  return (
                    <div
                      key={chip.key}
                      className={cn(
                        "inline-flex h-6 min-w-0 max-w-full items-center gap-0.5 rounded-full border text-xs transition-colors",
                        showRemove ? "pr-1 pl-2" : "px-2",
                        unavailable
                          ? "border-destructive/40 bg-destructive/8 text-destructive hover:border-destructive/55"
                          : "border-teal-500/25 bg-teal-500/10 text-teal-900 hover:border-teal-500/40 hover:bg-teal-500/15 dark:border-teal-500/30 dark:bg-teal-500/15 dark:text-teal-200 dark:hover:border-teal-500/45 dark:hover:bg-teal-500/22",
                      )}
                    >
                      <button
                        type="button"
                        disabled={sourcesTriggerDisabled}
                        data-composer-source-chip="true"
                        aria-haspopup="dialog"
                        aria-expanded={sourcesOpen}
                        title={`${isPackage ? "Dataset package" : "Dataset"} · ${source.dataset_name}`}
                        onClick={() => onOpenSources?.("toggle")}
                        className={cn(
                          "inline-flex min-w-0 cursor-pointer items-center gap-1.5 rounded-full text-left disabled:pointer-events-none disabled:opacity-60",
                          FOCUS,
                        )}
                      >
                        {isPackage ? (
                          <Package
                            className={cn(
                              "size-3 shrink-0",
                              unavailable ? "text-destructive" : "text-teal-600 dark:text-teal-400",
                            )}
                            aria-hidden="true"
                          />
                        ) : (
                          <Table2
                            className={cn(
                              "size-3 shrink-0",
                              unavailable ? "text-destructive" : "text-teal-600 dark:text-teal-400",
                            )}
                            aria-hidden="true"
                          />
                        )}
                        <span className="min-w-0 max-w-44 truncate font-medium">
                          {source.dataset_name}
                          {datasetResources?.[source.version_id]?.[0]
                            ? ` · ${datasetResources[source.version_id][0]}`
                            : ""}
                        </span>
                        {sealInfo.kind !== "unsealed" && (
                          <Lock className="size-2.5 shrink-0 text-muted-foreground" aria-label={sealInfo.badge} />
                        )}
                      </button>

                      {showRemove && onRemoveVersion && (
                        <button
                          type="button"
                          disabled={pickerBusy}
                          aria-label={`Remove ${source.dataset_name} from session`}
                          onClick={() => void onRemoveVersion(source)}
                          className={cn(
                            "inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-50",
                            FOCUS,
                          )}
                        >
                          <X className="size-2.5" />
                        </button>
                      )}
                    </div>
                  );
                }

                const { paper } = chip;
                const title = getPaperDisplayTitle(paper);
                const notReady = !isPaperSelectable(paper);
                const showRemove = canAsk && !running && Boolean(onRemovePaper);

                return (
                  <div
                    key={chip.key}
                    className={cn(
                      "inline-flex h-6 min-w-0 max-w-full items-center gap-0.5 rounded-full border text-xs transition-colors",
                      showRemove ? "pr-1 pl-2" : "px-2",
                      notReady
                        ? "border-amber-500/30 bg-amber-500/10 text-amber-900 hover:border-amber-500/45 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-200"
                        : "border-blue-500/25 bg-blue-500/10 text-blue-900 hover:border-blue-500/40 hover:bg-blue-500/15 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-200 dark:hover:border-blue-500/45 dark:hover:bg-blue-500/22",
                    )}
                  >
                    <button
                      type="button"
                      disabled={sourcesTriggerDisabled}
                      data-composer-source-chip="true"
                      aria-haspopup="dialog"
                      aria-expanded={sourcesOpen}
                      title={`Manage sources · ${title}`}
                      onClick={() => onOpenSources?.("toggle")}
                      className={cn(
                        "inline-flex min-w-0 cursor-pointer items-center gap-1.5 rounded-full text-left disabled:pointer-events-none disabled:opacity-60",
                        FOCUS,
                      )}
                    >
                      <FileText
                        className={cn(
                          "size-3 shrink-0",
                          notReady ? "text-amber-600 dark:text-amber-400" : "text-blue-600 dark:text-blue-400",
                        )}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 max-w-44 truncate font-medium">{title}</span>
                      {notReady && (
                        <span className="shrink-0 font-mono text-[10px] text-muted-foreground capitalize">
                          {paper.status}
                        </span>
                      )}
                    </button>

                    {showRemove && onRemovePaper && (
                      <button
                        type="button"
                        disabled={pickerBusy}
                        aria-label={`Remove ${title} from session`}
                        onClick={() => void onRemovePaper(paper)}
                        className={cn(
                          "inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-50",
                          FOCUS,
                        )}
                      >
                        <X className="size-2.5" />
                      </button>
                    )}
                  </div>
                );
              })}

              {!running && (
                <button
                  type="button"
                  disabled={sourcesTriggerDisabled}
                  data-composer-sources-trigger="true"
                  aria-haspopup="dialog"
                  aria-expanded={sourcesOpen}
                  aria-label="Manage sources"
                  onClick={() => onOpenSources?.("toggle")}
                  className={cn(
                    "inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border border-border/90 border-dashed bg-background px-2 font-normal text-foreground/75 text-xs transition-[background-color,border-color,color,transform] duration-150 hover:border-foreground/35 hover:bg-secondary/75 hover:text-foreground active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 motion-reduce:transform-none dark:border-border/70 dark:bg-transparent dark:text-muted-foreground dark:hover:border-border dark:hover:bg-muted/55 dark:hover:text-foreground",
                    FOCUS,
                  )}
                >
                  {overflowInlineSourceCount > 0 ? (
                    <>
                      <Database className="size-3 shrink-0" aria-hidden="true" />
                      <span className="tabular-nums">+{overflowInlineSourceCount} · Sources</span>
                    </>
                  ) : (
                    <>
                      <Plus className="size-3 shrink-0" aria-hidden="true" />
                      <span>Sources</span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}

          {!hasInlineSourcesBar && !isEntry && !blocked && (
            <span
              className={cn(
                "inline-flex h-6 w-fit min-w-0 max-w-full items-center gap-1.5 rounded-full border px-2.5 text-xs",
                hasSelectedStep
                  ? "border-primary/25 bg-primary/8 text-foreground"
                  : "border-border/60 bg-muted/45 text-muted-foreground",
              )}
            >
              {hasSelectedStep && <CornerDownRight className="size-3 shrink-0 text-primary" aria-hidden="true" />}
              {!hasSelectedStep && isPaperScope && (
                <FileText className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
              )}
              {!hasSelectedStep && !isPaperScope && (
                <Table2 className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
              )}
              <span className="truncate" title={contextLabel}>
                {hasSelectedStep ? `Ask about: ${contextLabel}` : contextLabel}
              </span>
              {hasSelectedStep && (
                <button
                  type="button"
                  aria-label="New question on the whole table"
                  title="New question on the whole table"
                  onClick={onClearContext}
                  className={cn(
                    "inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-background/70 hover:text-foreground",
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
                setCaret(event.target.selectionStart);
                setMentionIndex(0);
                if (dismissedForDraft !== null) setDismissedForDraft(null);
              }}
              onKeyDown={onKeyDown}
              onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
              aria-autocomplete="list"
              aria-controls={mention ? "source-mention-list" : undefined}
              aria-activedescendant={
                mention?.options.length
                  ? `source-mention-${Math.min(mentionIndex, mention.options.length - 1)}`
                  : undefined
              }
              className={cn(
                "block max-h-35 w-full resize-none bg-transparent text-foreground text-sm leading-6 outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-75",
                isEntry ? "min-h-14" : "min-h-7",
              )}
            />
          </label>

          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1">
              {!running && hasPickerActions && onLoadVersion && onRemoveVersion && (
                <>
                  {canAsk && (onUploadFile || onUploadPaper || onImportFromConnection) ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          aria-label={papersEnabled ? "Add sources" : "Add data"}
                          title={papersEnabled ? "Add sources" : "Add data"}
                          disabled={attachDisabled}
                          className="size-7 shrink-0 rounded-lg text-foreground/70 hover:bg-secondary hover:text-foreground dark:text-muted-foreground dark:hover:bg-muted/60 dark:hover:text-foreground"
                        >
                          <Paperclip />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        side="top"
                        align="start"
                        className="w-max min-w-60"
                        onCloseAutoFocus={(event) => {
                          if (!pendingOpenSourcesRef.current) return;
                          event.preventDefault();
                          pendingOpenSourcesRef.current = false;
                          if (onOpenSources) onOpenSources("open");
                          else setPickerOpen(true);
                        }}
                      >
                        <DropdownMenuGroup>
                          {onUploadFile && (
                            <DropdownMenuItem onSelect={onUploadFile} className="whitespace-nowrap">
                              <Upload />
                              {onUploadPaper ? "Upload a dataset" : "Upload a file"}
                            </DropdownMenuItem>
                          )}
                          {onUploadPaper && (
                            <DropdownMenuItem onSelect={onUploadPaper} className="whitespace-nowrap">
                              <FileText />
                              Upload a document
                            </DropdownMenuItem>
                          )}
                          {onImportFromConnection && (
                            <DropdownMenuItem onSelect={onImportFromConnection} className="whitespace-nowrap">
                              <Plug />
                              Import from a connection
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuGroup>
                        <DropdownMenuSeparator />
                        <DropdownMenuGroup>
                          <DropdownMenuItem
                            className="whitespace-nowrap"
                            onSelect={() => {
                              pendingOpenSourcesRef.current = true;
                            }}
                          >
                            <Database />
                            {papersEnabled ? "Choose from project sources" : "Choose from project datasets"}
                          </DropdownMenuItem>
                        </DropdownMenuGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : (
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Choose sources"
                      title="Choose sources"
                      data-composer-sources-trigger="true"
                      aria-haspopup={onOpenSources ? "dialog" : undefined}
                      aria-expanded={onOpenSources ? sourcesOpen : isPickerOpen}
                      disabled={onOpenSources ? sourcesTriggerDisabled : attachDisabled}
                      onClick={() => {
                        if (onOpenSources) onOpenSources("toggle");
                        else setPickerOpen(true);
                      }}
                      className="size-7 shrink-0 rounded-lg text-muted-foreground hover:text-foreground"
                    >
                      <Paperclip />
                    </Button>
                  )}

                  {!onOpenSources && (
                    <Popover open={isPickerOpen} onOpenChange={setPickerOpen}>
                      <PopoverAnchor />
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
                  )}
                </>
              )}

              {!running && !hasPickerActions && onOpenSources && (
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  disabled={sourcesTriggerDisabled}
                  data-composer-sources-trigger="true"
                  aria-label="Choose sources"
                  title="Choose sources"
                  aria-haspopup="dialog"
                  aria-expanded={sourcesOpen}
                  onClick={() => onOpenSources("toggle")}
                  className="size-7 shrink-0 rounded-lg text-muted-foreground hover:text-foreground"
                >
                  <Paperclip />
                </Button>
              )}

              {!running && !hasPickerActions && !onOpenSources && !blocked && (
                <span className="min-w-0 truncate text-[11px] text-muted-foreground">
                  {selectedStepNumber
                    ? `Follow-up on ${selectedStepNumber}`
                    : "Exploratory answers · outside every workflow"}
                </span>
              )}

              {!running && !blocked && showScopeSelector && onScopeChange && (
                <div className="flex shrink-0 items-center gap-1.5" data-scope-routing-control="true">
                  <ToggleGroup
                    type="single"
                    size="sm"
                    spacing={0}
                    value={askScope}
                    onValueChange={(value) => {
                      if (value === "auto" || value === "data" || value === "papers") {
                        onScopeChange(value);
                      }
                    }}
                    aria-label="Answer source scope"
                    className="h-7 rounded-lg bg-secondary/90 p-0.5 ring-1 ring-border/70 dark:bg-muted/55 dark:ring-0"
                  >
                    <ToggleGroupItem
                      value="auto"
                      disabled={blocked}
                      className="h-6 whitespace-nowrap rounded-md px-2 font-medium text-[11px] text-foreground/70 hover:text-foreground data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-xs data-[state=on]:ring-1 data-[state=on]:ring-border/60 dark:text-muted-foreground dark:data-[state=on]:bg-background dark:data-[state=on]:ring-0"
                    >
                      Auto
                    </ToggleGroupItem>
                    <ToggleGroupItem
                      value="data"
                      disabled={blocked}
                      className="h-6 whitespace-nowrap rounded-md px-2 font-medium text-[11px] text-foreground/70 hover:text-foreground data-[state=on]:bg-card data-[state=on]:text-teal-700 data-[state=on]:shadow-xs data-[state=on]:ring-1 data-[state=on]:ring-teal-500/30 dark:text-muted-foreground dark:data-[state=on]:bg-background dark:data-[state=on]:text-teal-300 dark:data-[state=on]:ring-teal-500/35"
                    >
                      Data
                    </ToggleGroupItem>
                    <ToggleGroupItem
                      value="papers"
                      disabled={blocked}
                      className="h-6 whitespace-nowrap rounded-md px-2 font-medium text-[11px] text-foreground/70 hover:text-foreground data-[state=on]:bg-card data-[state=on]:text-blue-700 data-[state=on]:shadow-xs data-[state=on]:ring-1 data-[state=on]:ring-blue-500/30 dark:text-muted-foreground dark:data-[state=on]:bg-background dark:data-[state=on]:text-blue-300 dark:data-[state=on]:ring-blue-500/35"
                    >
                      Papers
                    </ToggleGroupItem>
                  </ToggleGroup>
                </div>
              )}

              {workspaceModeSelector}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {onIdeaClick && !running && !blocked && (
                <Button
                  type="button"
                  size="icon-sm"
                  variant={ideaActive ? "secondary" : "ghost"}
                  aria-label={ideaLabel}
                  title={ideaLabel}
                  aria-expanded={isFloating ? ideasExpanded : undefined}
                  aria-pressed={isFloating ? undefined : ideaActive}
                  disabled={blocked}
                  onClick={onIdeaClick}
                  className="size-7 shrink-0 rounded-lg text-muted-foreground hover:text-foreground"
                >
                  <Lightbulb />
                </Button>
              )}

              {running ? (
                <Button
                  type="button"
                  size="xs"
                  variant="default"
                  aria-label={stopping ? "Stopping" : "Stop"}
                  title={stopping ? "Stopping…" : "Stop (Esc)"}
                  disabled={stopping}
                  onClick={onStop}
                  className="h-8 shrink-0 gap-1.5 whitespace-nowrap rounded-full px-3 font-medium text-xs transition-[background-color,transform] duration-150 active:scale-[0.97] motion-reduce:transform-none"
                >
                  <Square className="size-2.5 fill-current" aria-hidden="true" />
                  <span>{stopping ? "Stopping…" : "Stop"}</span>
                </Button>
              ) : (
                <Button
                  type="submit"
                  size="icon-sm"
                  aria-label="Ask"
                  disabled={sendDisabled}
                  className="size-8 shrink-0 rounded-full transition-[background-color,transform] duration-150 active:scale-[0.96] motion-reduce:transform-none"
                >
                  <ArrowUp className="size-4" />
                </Button>
              )}
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
