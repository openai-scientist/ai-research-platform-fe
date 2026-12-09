"use client";

import { type ReactNode, useState } from "react";

import Link from "next/link";

import { cn } from "cn";
import { AlertTriangle, ArrowUpRight, ChevronDown, ChevronRight, Lock, Plus, Table2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

import { datasetDetailHref } from "../../workspaces/_components/data-studio/data-studio-errors";
import {
  formatSourceDimensions,
  formatSourceUnreadableReason,
  getSourceSealInfo,
  type ResolvedThreadSource,
} from "./explore-model";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

function SessionTableCard({
  projectId,
  entry,
  columns,
  columnsLoading,
}: {
  projectId: string;
  entry: ResolvedThreadSource;
  columns: readonly string[];
  columnsLoading: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { versionId, source } = entry;

  if (!source) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg bg-destructive/8 px-3 py-2 text-destructive text-xs ring-1 ring-destructive/30">
        <span className="truncate font-mono">Missing version ({versionId})</span>
      </div>
    );
  }

  const dimensions = formatSourceDimensions(source);
  const sealInfo = getSourceSealInfo(source);
  const showUploadLink = source.reason === "DATASET_FILE_MISSING" || source.reason === "PARENT_UNREADABLE";

  let columnsBody: ReactNode;
  if (columnsLoading && columns.length === 0) {
    columnsBody = (
      <div className="flex flex-wrap gap-1.5" role="status" aria-label="Loading columns">
        <Skeleton className="h-5 w-16 rounded" />
        <Skeleton className="h-5 w-20 rounded" />
        <Skeleton className="h-5 w-14 rounded" />
      </div>
    );
  } else if (columns.length > 0) {
    columnsBody = (
      <div className="flex flex-col gap-1.5">
        <span className="font-medium text-[11px] text-muted-foreground">Columns ({columns.length})</span>
        <div className="flex flex-wrap gap-1">
          {columns.map((column) => (
            <span
              key={column}
              className="rounded bg-background px-1.5 py-0.5 font-mono text-[11px] text-foreground ring-1 ring-border"
            >
              {column}
            </span>
          ))}
        </div>
      </div>
    );
  } else {
    columnsBody = (
      <p className="text-[11px] text-muted-foreground">
        {source.columns > 0
          ? `${source.columns} ${source.columns === 1 ? "column" : "columns"} (names unavailable)`
          : "No column metadata available."}
      </p>
    );
  }

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className={cn(
        "flex flex-col rounded-lg bg-card ring-1 transition-colors",
        !source.readable || sealInfo.kind === "sealed_several" ? "ring-destructive/40" : "ring-border",
      )}
    >
      <CollapsibleTrigger
        type="button"
        className={cn(
          "flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-accent/40",
          FOCUS,
        )}
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          <ChevronRight
            className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")}
            aria-hidden="true"
          />
          <Table2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0 truncate font-medium text-foreground text-xs" title={source.dataset_name}>
            {source.dataset_name}
          </span>
          <span className="shrink-0 rounded bg-muted px-1.5 py-px font-mono text-[10.5px] text-muted-foreground">
            {source.version_label}
          </span>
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
                  {sealInfo.badge} · exploration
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
      </CollapsibleTrigger>

      <CollapsibleContent className="border-t bg-muted/20 px-3 py-2">
        {!source.readable && (
          <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px] text-destructive">
            <span>{formatSourceUnreadableReason(source.reason)}</span>
            {showUploadLink && (
              <Link
                href={datasetDetailHref(projectId, source.dataset_id)}
                className="inline-flex items-center gap-0.5 font-medium underline underline-offset-2"
              >
                Upload again
                <ArrowUpRight className="size-3" aria-hidden="true" />
              </Link>
            )}
          </div>
        )}

        {source.readable && sealInfo.kind === "sealed_one" && (
          <p className="mb-2 text-[11px] text-muted-foreground leading-snug">{sealInfo.explanation}</p>
        )}

        {source.readable && sealInfo.kind === "sealed_several" && (
          <p className="mb-2 text-[11px] text-destructive leading-snug">{sealInfo.explanation}</p>
        )}

        {columnsBody}
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * Workspace data panel showing the active session's loaded tables:
 * name, version, rows × cols, sealed/exploration badge, and expandable column list.
 * Collapses to a slim header bar when a result is open if the user wants more chart room.
 */
export function ExploreDataPanel({
  projectId,
  resolvedSources,
  columnsByVersion,
  columnsLoading,
  canAsk,
  busy,
  hasActiveResult,
  onManageData,
}: {
  projectId: string;
  resolvedSources: readonly ResolvedThreadSource[];
  columnsByVersion: ReadonlyMap<string, readonly string[]>;
  columnsLoading: boolean;
  canAsk: boolean;
  busy: boolean;
  hasActiveResult: boolean;
  onManageData: () => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const isExpanded = !hasActiveResult || expanded;

  return (
    <TooltipProvider>
      <section aria-label="Session tables" className="flex shrink-0 flex-col border-b bg-background">
        <div className="flex items-center justify-between gap-2 px-3 py-2 sm:px-4">
          <div className="flex min-w-0 items-center gap-2">
            {hasActiveResult ? (
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                aria-expanded={isExpanded}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-sm font-medium text-foreground text-xs transition-colors hover:text-foreground/80",
                  FOCUS,
                )}
              >
                <ChevronDown
                  className={cn("size-3.5 text-muted-foreground transition-transform", !isExpanded && "-rotate-90")}
                  aria-hidden="true"
                />
                <span>Session data</span>
              </button>
            ) : (
              <span className="font-medium text-foreground text-xs">Session data</span>
            )}
            <Badge variant="secondary" className="h-5 px-1.5 font-mono text-[10.5px] tabular-nums">
              {resolvedSources.length} {resolvedSources.length === 1 ? "table" : "tables"}
            </Badge>
          </div>

          {canAsk && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={busy}
              onClick={onManageData}
              className="h-6 whitespace-nowrap px-2 text-xs"
            >
              <Plus data-icon="inline-start" />
              Add data
            </Button>
          )}
        </div>

        {isExpanded && (
          <div className="flex max-h-56 flex-col gap-1.5 overflow-y-auto overscroll-contain px-3 pb-3 sm:px-4">
            {resolvedSources.map((entry) => (
              <SessionTableCard
                key={entry.versionId}
                projectId={projectId}
                entry={entry}
                columns={columnsByVersion.get(entry.versionId) ?? []}
                columnsLoading={columnsLoading}
              />
            ))}
          </div>
        )}
      </section>
    </TooltipProvider>
  );
}
