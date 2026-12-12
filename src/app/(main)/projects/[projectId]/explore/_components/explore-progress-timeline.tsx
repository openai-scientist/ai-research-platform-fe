"use client";

import { Fragment } from "react";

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
const PROGRESS_INLINE_MD_RE = /`([^`]+)`|\*\*([^*]+)\*\*|(?<!\*)\*([^*]+)\*(?!\*)/g;

/** Strips inline markdown emphasis/code delimiters for plain-text status labels and ARIA attributes. */
export function stripProgressLabelMarkdown(label: string): string {
  return label
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
}

/**
 * Renders explicit inline markdown (`**bold**`, `*italic*`, `` `code` ``) inside progress step labels
 * without auto-bolding plain numbers or exposing raw markdown syntax.
 */
function ProgressStepLabel({ text }: { readonly text: string }) {
  if (!text.includes("*") && !text.includes("`")) {
    return <>{text}</>;
  }

  const nodes: Array<{ kind: "text" | "bold" | "italic" | "code"; value: string }> = [];
  let cursor = 0;
  PROGRESS_INLINE_MD_RE.lastIndex = 0;
  let match: RegExpExecArray | null = PROGRESS_INLINE_MD_RE.exec(text);

  while (match !== null) {
    if (match.index > cursor) {
      nodes.push({ kind: "text", value: text.slice(cursor, match.index) });
    }
    if (match[1] !== undefined) {
      nodes.push({ kind: "code", value: match[1] });
    } else if (match[2] !== undefined) {
      nodes.push({ kind: "bold", value: match[2] });
    } else if (match[3] !== undefined) {
      nodes.push({ kind: "italic", value: match[3] });
    }
    cursor = match.index + match[0].length;
    match = PROGRESS_INLINE_MD_RE.exec(text);
  }
  if (cursor < text.length) {
    nodes.push({ kind: "text", value: text.slice(cursor) });
  }

  return (
    <>
      {nodes.map((node, index) => {
        if (node.kind === "code") {
          return (
            <code
              // biome-ignore lint/suspicious/noArrayIndexKey: static parsed progress label segments
              key={index}
              className="rounded bg-muted px-1 py-px font-mono text-[11px] text-foreground"
            >
              {node.value}
            </code>
          );
        }
        if (node.kind === "bold") {
          return (
            <strong
              // biome-ignore lint/suspicious/noArrayIndexKey: static parsed progress label segments
              key={index}
              className="font-medium text-foreground"
            >
              {node.value}
            </strong>
          );
        }
        if (node.kind === "italic") {
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: static parsed progress label segments
            <em key={index} className="italic">
              {node.value}
            </em>
          );
        }
        // biome-ignore lint/suspicious/noArrayIndexKey: static parsed progress label segments
        return <Fragment key={index}>{node.value}</Fragment>;
      })}
    </>
  );
}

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
    case "verify":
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
      {visible.map((source) => {
        const isPaper = source.kind === "paper";
        return (
          <span
            key={`${source.kind}:${source.id || source.label}`}
            title={source.label}
            className={cn(
              "inline-flex max-w-52 items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px]",
              isPaper
                ? "border-blue-500/25 bg-blue-500/10 text-blue-900 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-200"
                : "border-teal-500/25 bg-teal-500/10 text-teal-900 dark:border-teal-500/30 dark:bg-teal-500/15 dark:text-teal-200",
            )}
          >
            {isPaper ? (
              <FileText className="size-3 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            ) : (
              <Table2 className="size-3 shrink-0 text-teal-600 dark:text-teal-400" aria-hidden="true" />
            )}
            <span className="truncate">{source.label}</span>
          </span>
        );
      })}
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
    <ul data-progress-timeline="true" className={cn("flex min-w-0 flex-col text-xs", className)}>
      {items.map((entry, index) => {
        const isFirst = index === 0;
        const isLast = index === items.length - 1;
        const isActive = activeLast && isLast;
        const isError = entry.type === "error";

        let dotTone = "bg-emerald-500";
        if (isError) {
          dotTone = "bg-destructive";
        } else if (isActive) {
          dotTone = "bg-sky-500";
        }

        let textTone = "text-muted-foreground";
        if (isError) {
          textTone = "text-destructive";
        } else if (isActive) {
          textTone = "font-medium text-sky-700 dark:text-sky-300";
        }

        return (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: append-only progress log
            key={`${entry.at}-${entry.type}-${index}`}
            className={cn("explore-message-enter flex min-w-0 items-stretch gap-2.5", textTone)}
          >
            <span
              aria-hidden="true"
              data-progress-rail-gutter="true"
              className="relative flex w-3 shrink-0 flex-col items-center"
            >
              {!isFirst && <span className="absolute top-0 left-1/2 h-[5px] w-px -translate-x-1/2 bg-border/80" />}
              <span className={cn("relative z-10 mt-[5px] size-2 shrink-0 rounded-full", dotTone)} />
              {!isLast && <span className="w-px flex-1 bg-border/80" />}
            </span>

            <div className={cn("flex min-w-0 flex-1 flex-col", !isLast && "pb-2.5")}>
              <span className="flex min-w-0 items-start gap-2 leading-[18px]">
                <span className="flex h-[18px] shrink-0 items-center">
                  <ProgressStepIcon
                    type={entry.type}
                    className={isActive ? "text-sky-600 dark:text-sky-400" : "text-muted-foreground/80"}
                  />
                </span>
                <span className="min-w-0 break-words">
                  <ProgressStepLabel text={entry.label} />
                </span>
              </span>
              {entry.sources && entry.sources.length > 0 && <ProgressSourceChips sources={entry.sources} />}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
