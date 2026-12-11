"use client";

import { cn } from "cn";
import {
  Activity,
  AlertCircle,
  BarChart3,
  Code2,
  CornerDownRight,
  FileText,
  ListChecks,
  Search,
  Table2,
} from "lucide-react";

import type {
  ExploreProgressSource,
  ExploreReportProgressItem,
  ExploreReportProgressType,
} from "@/lib/api/services/fetch-explore";

const MAX_VISIBLE_PROGRESS_SOURCES = 4;

/** Maps backend progress event types (`route`, `retrieve`, `synthesize`, `code`, `explore`, `chart`, `summary`, `report`, `error`) to semantic icons. */
export function ProgressStepIcon({ type, className }: { type: ExploreReportProgressType; className?: string }) {
  switch (type) {
    case "route":
      return <CornerDownRight className={cn("size-3.5 shrink-0", className)} aria-hidden="true" />;
    case "retrieve":
    case "explore":
      return <Search className={cn("size-3.5 shrink-0", className)} aria-hidden="true" />;
    case "code":
      return <Code2 className={cn("size-3.5 shrink-0", className)} aria-hidden="true" />;
    case "chart":
      return <BarChart3 className={cn("size-3.5 shrink-0", className)} aria-hidden="true" />;
    case "synthesize":
    case "summary":
      return <ListChecks className={cn("size-3.5 shrink-0", className)} aria-hidden="true" />;
    case "report":
      return <FileText className={cn("size-3.5 shrink-0", className)} aria-hidden="true" />;
    case "error":
      return <AlertCircle className={cn("size-3.5 shrink-0 text-destructive", className)} aria-hidden="true" />;
    default:
      return <Activity className={cn("size-3.5 shrink-0", className)} aria-hidden="true" />;
  }
}

/** Compact chips for authorized sources actually handed to retrieval or analysis by the backend. */
export function ProgressSourceChips({ sources }: { sources: readonly ExploreProgressSource[] }) {
  if (sources.length === 0) return null;
  const visible = sources.slice(0, MAX_VISIBLE_PROGRESS_SOURCES);
  const hidden = sources.slice(MAX_VISIBLE_PROGRESS_SOURCES);

  return (
    <div className="flex flex-wrap items-center gap-1.5 pt-1" data-progress-sources="true">
      {visible.map((source) => (
        <span
          key={`${source.kind}:${source.id || source.label}`}
          title={source.label}
          className="inline-flex max-w-52 items-center gap-1.5 rounded-md border border-border/65 bg-muted/40 px-2 py-0.5 text-[11px] text-foreground/90"
        >
          {source.kind === "paper" ? (
            <FileText className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
          ) : (
            <Table2 className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
          )}
          <span className="truncate">{source.label}</span>
        </span>
      ))}
      {hidden.length > 0 && (
        <span
          title={hidden.map((item) => item.label).join(", ")}
          className="inline-flex items-center rounded-md px-1.5 py-0.5 font-medium text-[11px] text-muted-foreground tabular-nums"
        >
          +{hidden.length} more
        </span>
      )}
    </div>
  );
}

/** Vertical rail timeline rendering real backend progress events (live SSE or persisted step progress). */
export function ExploreProgressTimeline({
  items,
  activeLast = false,
  className,
}: {
  items: readonly ExploreReportProgressItem[];
  activeLast?: boolean;
  className?: string;
}) {
  if (items.length === 0) return null;

  return (
    <ul
      data-progress-timeline="true"
      className={cn(
        "relative flex min-w-0 flex-col gap-2 pl-4 text-xs before:absolute before:top-2 before:bottom-2 before:left-[4.5px] before:w-px before:bg-border/70",
        className,
      )}
    >
      {items.map((entry, index) => {
        const isLast = index === items.length - 1;
        const isActive = activeLast && isLast;
        const isError = entry.type === "error";

        let dotTone = "bg-muted-foreground/45";
        if (isError) {
          dotTone = "bg-destructive";
        } else if (isActive) {
          dotTone = "bg-primary";
        }

        let textTone = "text-muted-foreground";
        if (isError) {
          textTone = "text-destructive";
        } else if (isActive) {
          textTone = "font-medium text-foreground";
        }

        return (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: append-only progress log
            key={`${entry.at}-${entry.type}-${index}`}
            className={cn("explore-message-enter relative flex min-w-0 flex-col", textTone)}
          >
            <span
              aria-hidden="true"
              className={cn("absolute top-1.5 -left-4 size-2 rounded-full ring-2 ring-background", dotTone)}
            />
            <span className="flex min-w-0 items-start gap-2 leading-snug">
              <ProgressStepIcon
                type={entry.type}
                className={cn("mt-0.5", isActive ? "text-primary" : "text-muted-foreground/75")}
              />
              <span className="min-w-0 break-words">{entry.label}</span>
            </span>
            {entry.sources && entry.sources.length > 0 && <ProgressSourceChips sources={entry.sources} />}
          </li>
        );
      })}
    </ul>
  );
}
