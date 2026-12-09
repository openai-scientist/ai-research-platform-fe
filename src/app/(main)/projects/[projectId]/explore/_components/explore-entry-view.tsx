"use client";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import Link from "next/link";

import { cn } from "cn";
import { AlertTriangle, ArrowUpRight, ChevronRight, Database, HelpCircle, Lock, Sparkles, Table2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { ExploreSource } from "@/lib/api/services/fetch-explore";

import {
  datasetDetailHref,
  datasetsListHref,
  type StudioErrorAction,
  type StudioInlineError,
} from "../../workspaces/_components/data-studio/data-studio-errors";
import { StudioErrorAlert } from "../../workspaces/_components/data-studio/studio-error-alert";
import {
  canSaveSourceSelection,
  type ExploreSourceGroup,
  formatSourceDimensions,
  getSourceDisabledReason,
  getSourceSealInfo,
  groupExploreSources,
  MAX_EXPLORE_SOURCES,
  toggleSourceSelection,
} from "./explore-model";

export interface EntryChatTurn {
  id: string;
  userPrompt: string;
  kind: "sources" | "help";
  assistantText: string;
  preselectedVersionIds?: string[];
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

function CompactChatSourceRow({
  projectId,
  source,
  selectedVersionIds,
  disabled,
  nested = false,
  onToggle,
}: {
  projectId: string;
  source: ExploreSource;
  selectedVersionIds: readonly string[];
  disabled: boolean;
  nested?: boolean;
  onToggle: (source: ExploreSource) => void;
}) {
  const checked = selectedVersionIds.includes(source.version_id);
  const disabledReason = getSourceDisabledReason(source, selectedVersionIds);
  const sealInfo = getSourceSealInfo(source);
  const dimensions = formatSourceDimensions(source);
  const rowDisabled = disabled || (disabledReason !== null && !checked);
  const checkboxId = `chat-source-${source.version_id}`;
  const showUploadLink = source.reason === "DATASET_FILE_MISSING" || source.reason === "PARENT_UNREADABLE";

  let rowTone = "bg-background ring-border hover:bg-accent/40";
  if (checked) rowTone = "bg-sky-500/8 ring-sky-500/50 dark:bg-sky-400/10";
  else if (rowDisabled) rowTone = "bg-muted/40 opacity-80 ring-border";

  return (
    <div
      className={cn(
        "flex items-start gap-2.5 rounded-lg px-2.5 py-2 ring-1 transition-colors",
        nested && "py-1.5",
        rowTone,
      )}
    >
      <Checkbox
        id={checkboxId}
        checked={checked}
        disabled={rowDisabled}
        onCheckedChange={() => {
          if (!disabled) onToggle(source);
        }}
        className="mt-0.5 shrink-0"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <label
          htmlFor={checkboxId}
          className={cn(
            "flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs",
            rowDisabled ? "cursor-not-allowed" : "cursor-pointer",
          )}
        >
          {!nested && (
            <span className="min-w-0 truncate font-medium text-foreground" title={source.dataset_name}>
              {source.dataset_name}
            </span>
          )}
          <span className="shrink-0 text-muted-foreground" aria-hidden="true">
            {nested ? "" : "·"}
          </span>
          <span className="shrink-0 rounded bg-muted px-1.5 py-px font-mono text-[10.5px] text-muted-foreground">
            {source.version_label}
          </span>
          {dimensions && (
            <>
              <span className="shrink-0 text-muted-foreground" aria-hidden="true">
                ·
              </span>
              <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">{dimensions}</span>
            </>
          )}
          {!source.readable && (
            <Badge variant="destructive" className="h-5 gap-1 px-1.5 text-[10.5px]">
              <AlertTriangle className="size-3" aria-hidden="true" />
              Unreadable
            </Badge>
          )}
          {source.readable && sealInfo.kind === "sealed_one" && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Badge variant="secondary" className="h-5 gap-1 px-1.5 font-normal text-[10.5px]">
                  <Lock className="size-3" aria-hidden="true" />
                  {sealInfo.badge}
                </Badge>
              </TooltipTrigger>
              <TooltipContent side="top" className="max-w-xs">
                {sealInfo.explanation}
              </TooltipContent>
            </Tooltip>
          )}
          {source.readable && sealInfo.kind === "sealed_several" && (
            <Badge variant="outline" className="h-5 gap-1 border-destructive/40 px-1.5 text-[10.5px] text-destructive">
              <Lock className="size-3" aria-hidden="true" />
              {sealInfo.badge}
            </Badge>
          )}
        </label>

        {disabledReason && (
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-destructive leading-snug">
            <span>{disabledReason}</span>
            {showUploadLink && (
              <Link
                href={datasetDetailHref(projectId, source.dataset_id)}
                className={cn(
                  "inline-flex items-center gap-0.5 font-medium underline underline-offset-2 hover:text-destructive/80",
                  FOCUS,
                )}
              >
                Upload again
                <ArrowUpRight className="size-3" aria-hidden="true" />
              </Link>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ChatSourceGroup({
  projectId,
  group,
  selectedVersionIds,
  disabled,
  onToggle,
}: {
  projectId: string;
  group: ExploreSourceGroup;
  selectedVersionIds: readonly string[];
  disabled: boolean;
  onToggle: (source: ExploreSource) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="flex flex-col gap-1">
      <CompactChatSourceRow
        projectId={projectId}
        source={group.primary}
        selectedVersionIds={selectedVersionIds}
        disabled={disabled}
        onToggle={onToggle}
      />
      {group.others.length > 0 && (
        <Collapsible open={open} onOpenChange={setOpen} className="pl-5">
          <CollapsibleTrigger
            type="button"
            className={cn(
              "inline-flex cursor-pointer items-center gap-1 rounded-sm px-1 py-0.5 text-[11px] text-muted-foreground transition-colors hover:text-foreground",
              FOCUS,
            )}
          >
            <ChevronRight className={cn("size-3 transition-transform", open && "rotate-90")} aria-hidden="true" />
            <span>Other versions ({group.others.length})</span>
          </CollapsibleTrigger>
          <CollapsibleContent className="mt-1 flex flex-col gap-1">
            {group.others.map((other) => (
              <CompactChatSourceRow
                key={other.version_id}
                projectId={projectId}
                source={other}
                selectedVersionIds={selectedVersionIds}
                disabled={disabled}
                nested
                onToggle={onToggle}
              />
            ))}
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}

/**
 * Compact selectable source list rendered inside an assistant reply when the user asks
 * what data are available to load (via Tab, suggestion button, or typing in the chat).
 */
export function InlineChatSourcePicker({
  projectId,
  sources,
  loading,
  canAsk,
  saving,
  initialSelectedIds = [],
  onLoadSources,
}: {
  projectId: string;
  sources: readonly ExploreSource[];
  loading: boolean;
  canAsk: boolean;
  saving: boolean;
  initialSelectedIds?: readonly string[];
  onLoadSources: (versionIds: string[]) => Promise<void> | void;
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>(() => [...initialSelectedIds]);
  const groups = useMemo(() => groupExploreSources(sources), [sources]);
  const validation = useMemo(() => canSaveSourceSelection(selectedIds, sources), [selectedIds, sources]);

  const handleToggle = (source: ExploreSource) => {
    setSelectedIds((current) => toggleSourceSelection(current, source));
  };

  if (loading) {
    return (
      <div role="status" aria-label="Loading datasets" className="flex flex-col gap-1.5 pt-1">
        <Skeleton className="h-10 w-full rounded-lg" />
        <Skeleton className="h-10 w-full rounded-lg" />
      </div>
    );
  }

  if (sources.length === 0) {
    return (
      <div className="flex flex-col gap-2 rounded-lg border border-dashed bg-muted/30 p-3 text-xs">
        <p className="text-muted-foreground">
          There are no platform-stored datasets in this project yet. Upload or import a dataset first, then return here
          to explore it.
        </p>
        <Button asChild size="xs" variant="outline" className="w-fit">
          <Link href={datasetsListHref(projectId)}>
            Open Datasets
            <ArrowUpRight data-icon="inline-end" />
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <TooltipProvider>
      <div className="flex flex-col gap-2 rounded-xl bg-card p-3 shadow-2xs ring-1 ring-border">
        <div className="flex max-h-64 flex-col gap-1.5 overflow-y-auto overscroll-contain pr-0.5">
          {groups.map((group) => (
            <ChatSourceGroup
              key={group.datasetId}
              projectId={projectId}
              group={group}
              selectedVersionIds={selectedIds}
              disabled={!canAsk || saving}
              onToggle={handleToggle}
            />
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            {selectedIds.length} / {MAX_EXPLORE_SOURCES} selected
          </span>
          {canAsk ? (
            <Button
              type="button"
              size="sm"
              disabled={!validation.ok || saving}
              onClick={() => void onLoadSources(selectedIds)}
              className="h-7 whitespace-nowrap text-xs"
            >
              {saving && <Spinner data-icon="inline-start" />}
              {selectedIds.length > 1 ? `Load ${selectedIds.length} datasets` : "Load into session"}
            </Button>
          ) : (
            <span className="text-[11px] text-muted-foreground">Read-only access</span>
          )}
        </div>
      </div>
    </TooltipProvider>
  );
}

/**
 * Entry state of Project Explore when the active session has no loaded datasets yet:
 * - Clean mostly-white canvas matching Microsoft Data Formulator
 * - Vertically centred empty prompt with mascot icon, two suggestion buttons, and link-style prompt
 * - Switches to a centred conversation stream when the user asks what data are available
 * - Composer centred at the bottom (max ~620px wide)
 */
export function ExploreEntryView({
  projectId,
  sources,
  sourcesLoading,
  sourcesError,
  turns,
  canAsk,
  saving,
  onErrorAction,
  onShowDatasets,
  onCompareDatasets,
  onWhatCanIAsk,
  onLoadSources,
  composer,
}: {
  projectId: string;
  sources: readonly ExploreSource[];
  sourcesLoading: boolean;
  sourcesError: StudioInlineError | null;
  turns: readonly EntryChatTurn[];
  canAsk: boolean;
  saving: boolean;
  onErrorAction: (action: StudioErrorAction) => void;
  onShowDatasets: () => void;
  onCompareDatasets: () => void;
  onWhatCanIAsk: () => void;
  onLoadSources: (versionIds: string[]) => Promise<void> | void;
  composer: ReactNode;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && turns.length > 0) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [turns.length]);

  const hasTurns = turns.length > 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      <div ref={scrollRef} className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
        {!hasTurns ? (
          <div className="mx-auto flex w-full max-w-[620px] flex-1 flex-col items-center justify-center gap-5 px-4 py-10 text-center">
            {sourcesError && (
              <div className="w-full text-left">
                <StudioErrorAlert error={sourcesError} onAction={onErrorAction} />
              </div>
            )}

            <div className="flex flex-col items-center gap-3">
              <span className="relative grid size-12 place-items-center rounded-2xl bg-muted/70 text-foreground ring-1 ring-border">
                <Table2 className="size-5 text-muted-foreground" aria-hidden="true" />
                <span className="absolute -top-1 -right-1 grid size-5 place-items-center rounded-full bg-background text-primary ring-1 ring-border">
                  <Sparkles className="size-3" aria-hidden="true" />
                </span>
              </span>

              <div className="flex flex-col items-center gap-1">
                <h1 className="font-semibold text-foreground text-lg tracking-tight">No data here yet</h1>
                <p className="max-w-md text-muted-foreground text-sm leading-relaxed">
                  Ask below to load a dataset from this project. It will appear here when it is ready.
                </p>
              </div>
            </div>

            <div className="flex w-full max-w-md flex-col items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onShowDatasets}
                className="h-auto w-full justify-start gap-2 whitespace-normal rounded-xl bg-card px-3.5 py-2.5 text-left font-normal text-foreground text-xs hover:bg-accent/50"
              >
                <Database data-icon="inline-start" className="text-muted-foreground" />
                <span>Show me the datasets in this project</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onCompareDatasets}
                className="h-auto w-full justify-start gap-2 whitespace-normal rounded-xl bg-card px-3.5 py-2.5 text-left font-normal text-foreground text-xs hover:bg-accent/50"
              >
                <Table2 data-icon="inline-start" className="text-muted-foreground" />
                <span>Compare two datasets side by side</span>
              </Button>

              <button
                type="button"
                onClick={onWhatCanIAsk}
                className={cn(
                  "mt-1 inline-flex cursor-pointer items-center gap-1 rounded-sm px-1.5 py-0.5 text-muted-foreground text-xs underline-offset-4 transition-colors hover:text-foreground hover:underline",
                  FOCUS,
                )}
              >
                <HelpCircle className="size-3.5" aria-hidden="true" />
                <span>What can I ask?</span>
              </button>
            </div>

            {!canAsk && (
              <p className="max-w-md text-muted-foreground text-xs">
                You have read-only access. Choose an existing session from the header menu to review saved results.
              </p>
            )}
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-[620px] flex-1 flex-col gap-4 px-4 py-6">
            {sourcesError && <StudioErrorAlert error={sourcesError} onAction={onErrorAction} />}

            {turns.map((turn) => (
              <div key={turn.id} className="explore-message-enter flex flex-col gap-2.5">
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl bg-muted px-3.5 py-2 text-foreground text-sm leading-relaxed">
                    {turn.userPrompt}
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-muted text-foreground ring-1 ring-border">
                    <Sparkles className="size-3" aria-hidden="true" />
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <p className="text-foreground text-sm leading-relaxed">{turn.assistantText}</p>

                    {turn.kind === "sources" ? (
                      <InlineChatSourcePicker
                        projectId={projectId}
                        sources={sources}
                        loading={sourcesLoading}
                        canAsk={canAsk}
                        saving={saving}
                        initialSelectedIds={turn.preselectedVersionIds}
                        onLoadSources={onLoadSources}
                      />
                    ) : (
                      <div className="flex flex-col gap-2 rounded-xl bg-card p-3 text-muted-foreground text-xs leading-relaxed ring-1 ring-border">
                        <ul className="flex list-disc flex-col gap-1 pl-4 text-foreground/90">
                          <li>Load 1 to {MAX_EXPLORE_SOURCES} platform datasets into an analysis session.</li>
                          <li>
                            Ask natural-language questions to produce interactive charts, typed tables, and Python code.
                          </li>
                          <li>Follow up on any result or branch into separate threads over the same tables.</li>
                          <li>
                            Sealed datasets read only their exploration rows and record each answer as a study look.
                          </li>
                        </ul>
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={onShowDatasets}
                          className="mt-1 w-fit whitespace-nowrap"
                        >
                          <Database data-icon="inline-start" />
                          Browse project datasets
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Centred bottom composer (max ~620px wide) */}
      <div className="shrink-0 bg-background px-4 pt-2 pb-5">
        <div className="mx-auto w-full max-w-[620px]">{composer}</div>
      </div>
    </div>
  );
}
