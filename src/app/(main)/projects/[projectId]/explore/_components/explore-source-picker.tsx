"use client";

import { useEffect, useMemo, useState } from "react";

import Link from "next/link";

import { cn } from "cn";
import { AlertTriangle, ArrowUpRight, ChevronRight, Database, Lock, Search } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { ExploreSource } from "@/lib/api/services/fetch-explore";

import { datasetDetailHref, datasetsListHref } from "../../workspaces/_components/data-studio/data-studio-errors";
import {
  canSaveSourceSelection,
  type FilteredExploreSourceGroup,
  filterExploreSourceGroups,
  formatSourceDimensions,
  getSourceDisabledReason,
  getSourceSealInfo,
  groupExploreSources,
  MAX_EXPLORE_SOURCES,
  toggleSourceSelection,
} from "./explore-model";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

function SourceVersionRow({
  projectId,
  source,
  selectedVersionIds,
  disabled,
  compact = false,
  onChange,
}: {
  projectId: string;
  source: ExploreSource;
  selectedVersionIds: readonly string[];
  disabled: boolean;
  compact?: boolean;
  onChange: (nextVersionIds: string[]) => void;
}) {
  const checked = selectedVersionIds.includes(source.version_id);
  const disabledReason = getSourceDisabledReason(source, selectedVersionIds);
  const sealInfo = getSourceSealInfo(source);
  const dimensions = formatSourceDimensions(source);
  const isLockedByLimit = disabledReason !== null && !checked;
  const rowDisabled = disabled ? true : isLockedByLimit;
  const checkboxId = `explore-source-${source.version_id}`;
  const showUploadLink = source.reason === "DATASET_FILE_MISSING" || source.reason === "PARENT_UNREADABLE";

  let rowTone = "bg-card ring-border hover:bg-accent/40";
  if (checked) rowTone = "bg-sky-500/8 ring-sky-500/50 dark:bg-sky-400/10";
  else if (rowDisabled) rowTone = "bg-muted/40 opacity-80 ring-border";

  return (
    <div
      className={cn(
        "flex items-start gap-2.5 text-left transition-colors",
        compact ? "rounded-md px-2.5 py-2 ring-1" : "rounded-lg p-2.5 ring-1",
        rowTone,
      )}
    >
      <Checkbox
        id={checkboxId}
        checked={checked}
        disabled={rowDisabled}
        onCheckedChange={() => {
          if (disabled) return;
          onChange(toggleSourceSelection(selectedVersionIds, source));
        }}
        className="mt-0.5 shrink-0"
      />

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {!compact ? (
            <label
              htmlFor={checkboxId}
              className={cn(
                "min-w-0 truncate font-medium text-foreground text-xs",
                rowDisabled ? "cursor-not-allowed" : "cursor-pointer",
              )}
              title={source.dataset_name}
            >
              {source.dataset_name}
            </label>
          ) : null}
          <label
            htmlFor={checkboxId}
            className={cn(
              "shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground",
              rowDisabled ? "cursor-not-allowed" : "cursor-pointer",
              compact && "font-medium text-foreground",
            )}
          >
            {source.version_label}
          </label>
          {dimensions && (
            <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">{dimensions}</span>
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
        </div>

        {source.readable && sealInfo.kind === "sealed_one" && (
          <p className="text-[11px] text-muted-foreground leading-snug">{sealInfo.explanation}</p>
        )}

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

function SourceGroupItem({
  projectId,
  group,
  selectedVersionIds,
  disabled,
  onChange,
}: {
  projectId: string;
  group: FilteredExploreSourceGroup;
  selectedVersionIds: readonly string[];
  disabled: boolean;
  onChange: (nextVersionIds: string[]) => void;
}) {
  const hasSelectedOther = group.others.some((other) => selectedVersionIds.includes(other.version_id));
  const [manualOpen, setManualOpen] = useState(false);
  const open = manualOpen || hasSelectedOther || group.autoExpandOthers;

  return (
    <div className="flex flex-col gap-1">
      <SourceVersionRow
        projectId={projectId}
        source={group.primary}
        selectedVersionIds={selectedVersionIds}
        disabled={disabled}
        onChange={onChange}
      />

      {group.others.length > 0 && (
        <Collapsible open={open} onOpenChange={setManualOpen} className="pl-5">
          <CollapsibleTrigger
            type="button"
            className={cn(
              "inline-flex cursor-pointer items-center gap-1 rounded-sm px-1 py-0.5 text-[11.5px] text-muted-foreground transition-colors hover:text-foreground",
              FOCUS,
            )}
          >
            <ChevronRight
              className={cn("size-3 shrink-0 transition-transform", open && "rotate-90")}
              aria-hidden="true"
            />
            <span>Other versions ({group.others.length})</span>
          </CollapsibleTrigger>
          <CollapsibleContent className="mt-1 flex flex-col gap-1">
            {group.others.map((other) => (
              <SourceVersionRow
                key={other.version_id}
                projectId={projectId}
                source={other}
                selectedVersionIds={selectedVersionIds}
                disabled={disabled}
                compact
                onChange={onChange}
              />
            ))}
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}

/**
 * Searchable picker over `GET /explore/sources` grouped by dataset:
 * - Shows each dataset's latest readable version first and places remaining versions (e.g. raw/intake siblings
 *   or older uploads) under a collapsible "Other versions" disclosure.
 * - Lists platform-stored versions only (local-storage versions are omitted by the backend).
 * - Shows rows × cols, unreadable reasons (with "Upload again" link), "Sealed in <workspace>" badge explaining
 *   exploration-only reads + recorded looks, and disables versions sealed in several workspaces with the reason.
 */
export function ExploreSourcePickerList({
  projectId,
  sources,
  loading,
  selectedVersionIds,
  disabled = false,
  maxHeightClass = "max-h-72",
  onChange,
}: {
  projectId: string;
  sources: readonly ExploreSource[];
  loading: boolean;
  selectedVersionIds: readonly string[];
  disabled?: boolean;
  maxHeightClass?: string;
  onChange: (nextVersionIds: string[]) => void;
}) {
  const [query, setQuery] = useState("");
  const groups = useMemo(() => groupExploreSources(sources), [sources]);
  const filteredGroups = useMemo(() => filterExploreSourceGroups(groups, query), [groups, query]);

  return (
    <TooltipProvider>
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center gap-2">
          <InputGroup className="flex-1">
            <InputGroupAddon align="inline-start">
              <Search aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search datasets or versions…"
              aria-label="Search datasets"
            />
          </InputGroup>
          <Badge variant="secondary" className="shrink-0 font-mono tabular-nums">
            {selectedVersionIds.length} / {MAX_EXPLORE_SOURCES}
          </Badge>
        </div>

        <div className={cn("flex flex-col gap-2 overflow-y-auto overscroll-contain pr-0.5", maxHeightClass)}>
          {loading && (
            <div role="status" aria-label="Loading datasets" className="flex flex-col gap-2 py-1">
              <Skeleton className="h-14 w-full rounded-lg" />
              <Skeleton className="h-14 w-full rounded-lg" />
              <Skeleton className="h-14 w-full rounded-lg" />
            </div>
          )}

          {!loading && sources.length === 0 && (
            <Empty className="rounded-xl border bg-card p-6">
              <EmptyHeader>
                <Database className="size-6 text-muted-foreground" aria-hidden="true" />
                <EmptyTitle>No platform datasets available</EmptyTitle>
                <EmptyDescription className="text-xs">
                  Upload or import a dataset to platform storage in the project library first, then return here to
                  explore it.
                </EmptyDescription>
              </EmptyHeader>
              <Button asChild size="sm" variant="outline">
                <Link href={datasetsListHref(projectId)}>
                  Open Datasets
                  <ArrowUpRight data-icon="inline-end" />
                </Link>
              </Button>
            </Empty>
          )}

          {!loading && sources.length > 0 && filteredGroups.length === 0 && (
            <p className="rounded-lg border border-dashed px-3 py-5 text-center text-muted-foreground text-xs">
              No dataset versions match &ldquo;{query.trim()}&rdquo;.
            </p>
          )}

          {!loading &&
            filteredGroups.map((group) => (
              <SourceGroupItem
                key={group.datasetId}
                projectId={projectId}
                group={group}
                selectedVersionIds={selectedVersionIds}
                disabled={disabled}
                onChange={onChange}
              />
            ))}
        </div>
      </div>
    </TooltipProvider>
  );
}

/** Modal picker opened from "Add data" in the thread rail to attach 1–5 dataset versions. */
export function ExploreSourcePickerDialog({
  projectId,
  open,
  sources,
  loading,
  initialSelectedIds,
  saving = false,
  onOpenChange,
  onSave,
}: {
  projectId: string;
  open: boolean;
  sources: readonly ExploreSource[];
  loading: boolean;
  initialSelectedIds: readonly string[];
  saving?: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (versionIds: string[]) => Promise<void> | void;
}) {
  const [draft, setDraft] = useState<string[]>([...initialSelectedIds]);

  useEffect(() => {
    if (open) {
      setDraft([...initialSelectedIds]);
    }
  }, [open, initialSelectedIds]);

  const validation = useMemo(() => canSaveSourceSelection(draft, sources), [draft, sources]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Choose datasets for this session</DialogTitle>
          <DialogDescription>
            Pick 1 to {MAX_EXPLORE_SOURCES} platform-stored dataset versions. Sealed versions read only their
            exploration rows and record each answer as a look.
          </DialogDescription>
        </DialogHeader>

        <ExploreSourcePickerList
          projectId={projectId}
          sources={sources}
          loading={loading}
          selectedVersionIds={draft}
          disabled={saving}
          maxHeightClass="max-h-80"
          onChange={setDraft}
        />

        {!validation.ok && validation.reason && <p className="text-muted-foreground text-xs">{validation.reason}</p>}

        <DialogFooter>
          <Button type="button" variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={!validation.ok || saving} onClick={() => void onSave(draft)}>
            {saving && <Spinner data-icon="inline-start" />}
            Apply datasets
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
