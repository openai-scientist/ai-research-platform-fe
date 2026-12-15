"use client";

import { useState } from "react";

import { cn } from "cn";
import { Check, CheckCircle2, ChevronDown, CircleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";

import { ChatProgressToggle } from "../../../_components/chat-primitives";
import type { SystemJobItem, TimelineItem, ToolCardItem } from "./timeline-reducer";
import type { WorkflowPhaseKey } from "./workflow/types";

export type GroupedTimelineEntry =
  | { kind: "single"; item: TimelineItem; repeats?: number }
  | { kind: "tool_group"; id: string; actor: ToolCardItem["actor"]; phase?: WorkflowPhaseKey; tools: ToolCardItem[] };

/**
 * Collapses consecutive `tool_card` items from the same actor into one affectUI ToolCallGroup
 * so the timeline reads cleanly ("Using tools…" -> "✓ Used N tools · 5.1s").
 */
export function groupTimelineEntries(items: readonly TimelineItem[]): GroupedTimelineEntry[] {
  const result: GroupedTimelineEntry[] = [];
  for (const item of items) {
    const prev = result.at(-1);
    if (prev?.kind === "single" && prev.item.phase === item.phase && prev.item.actor === item.actor) {
      const prior = prev.item;
      const sameJob =
        prior.kind === "system_job" &&
        item.kind === "system_job" &&
        prior.jobKind === item.jobKind &&
        prior.label === item.label &&
        prior.detail === item.detail &&
        prior.status === item.status;
      const sameNote =
        prior.kind === "decision_note" &&
        item.kind === "decision_note" &&
        prior.title === item.title &&
        prior.detail === item.detail &&
        prior.tone === item.tone;
      if (sameJob || sameNote) {
        prev.repeats = (prev.repeats ?? 1) + 1;
        prev.item = item;
        continue;
      }
    }
    if (item.kind === "tool_card") {
      if (prev && prev.kind === "tool_group" && prev.actor === item.actor && prev.phase === item.phase) {
        prev.tools.push(item);
        if (item.phase) prev.phase = item.phase;
        continue;
      }
      result.push({
        kind: "tool_group",
        id: `tg-${item.id}`,
        actor: item.actor,
        phase: item.phase,
        tools: [item],
      });
    } else {
      result.push({ kind: "single", item });
    }
  }
  return result;
}

export function formatToolDuration(ms: number | undefined): string {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return "";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

/** Use the human description when available; identifiers are a fallback, not a second label. */
export function toolActionLabel(tool: Pick<ToolCardItem, "title" | "subtitle" | "tool">): string {
  const title = tool.title.trim();
  const subtitle = tool.subtitle.trim();
  const humanTitle = title && title !== tool.tool && !/^[a-z0-9]+(?:_[a-z0-9]+)+$/i.test(title);
  if (humanTitle) return title;
  if (subtitle && !/^(running|completed|ran|failed|refused|withheld)[….]*$/i.test(subtitle)) return subtitle;
  const words = (tool.tool || title).replace(/[_-]+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : "Working";
}

/**
 * affectUI-styled Tool Call Group card matching Studio4:
 * - While running: shimmering "Using tools… <tool>" with animated indicator, expanded by default
 * - Once complete: "✓ Used N tools · 5.1s" collapsible pill, clicking a row opens its phase on the sheet
 */
export function ToolCallGroup({
  tools,
  selectedSourceId,
  onSelectPhaseCard,
}: {
  tools: readonly ToolCardItem[];
  selectedSourceId?: string | null;
  onSelectPhaseCard: (phase: WorkflowPhaseKey, sourceId: string) => void;
}) {
  const runningTool = tools.find((t) => t.status === "running");
  const isRunning = Boolean(runningTool);
  const hasFailure = tools.some((t) => t.status === "failed");
  const [expanded, setExpanded] = useState(false);
  const isOpen = isRunning || expanded;

  const totalMs = tools.reduce((sum, t) => sum + (t.durationMs ?? 0), 0);
  const totalTimeLabel = tools.every((tool) => typeof tool.durationMs === "number") ? formatToolDuration(totalMs) : "";

  const headerText = isRunning
    ? runningTool
      ? toolActionLabel(runningTool)
      : "Working…"
    : `${tools.length} ${tools.length === 1 ? "step" : "steps"}${totalTimeLabel ? ` · ${totalTimeLabel}` : ""}`;

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <ChatProgressToggle
        onClick={() => setExpanded((v) => !v)}
        expanded={isOpen}
        className={cn(
          "h-auto w-fit max-w-full justify-start gap-1.5 whitespace-normal rounded-md px-1 py-0.5 text-left text-xs transition-colors hover:bg-muted/50 hover:text-foreground",
          isRunning ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {isRunning ? (
          <span
            aria-hidden="true"
            className="size-3 shrink-0 animate-spin rounded-full border-2 border-sky-500/30 border-t-sky-500"
          />
        ) : hasFailure ? (
          <CircleAlert className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        ) : (
          <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
        )}

        <span className={cn("min-w-0 truncate font-medium tabular-nums", isRunning && "explore-title-shimmer")}>
          {headerText}
        </span>

        {!isRunning && (
          <ChevronDown
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground transition-transform duration-150",
              !isOpen && "-rotate-90",
            )}
            aria-hidden="true"
          />
        )}
      </ChatProgressToggle>

      {isOpen && tools.some((tool) => tool !== runningTool) && (
        <ol className="explore-collapsible-enter ml-2.5 flex min-w-0 flex-col gap-1.5 border-l border-border/70 py-0.5 pl-3 text-xs">
          {tools
            .filter((tool) => tool !== runningTool)
            .map((tool) => {
              const done = tool.status === "ran";
              const failed = tool.status === "failed";
              const warned = tool.status === "refused" || tool.status === "withheld";
              const selected = selectedSourceId === tool.id;
              const timeLabel = formatToolDuration(tool.durationMs);
              const canOpen = tool.clickable && Boolean(tool.artifactPhase);

              return (
                <li
                  key={tool.id}
                  className={cn(
                    "flex min-w-0 items-center justify-between gap-2 rounded-md py-0.5",
                    selected && "-mx-1.5 bg-sky-500/10 px-1.5",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "size-1.5 shrink-0 rounded-full",
                        done ? "bg-emerald-500" : failed || warned ? "bg-destructive" : "bg-muted-foreground/50",
                      )}
                    />
                    <span className="min-w-0 truncate text-muted-foreground">{toolActionLabel(tool)}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {timeLabel && (
                      <span className="text-[11px] text-muted-foreground/80 tabular-nums">{timeLabel}</span>
                    )}
                    {canOpen && (
                      <Button
                        variant="ghost"
                        size="xs"
                        type="button"
                        aria-label={`Open ${toolActionLabel(tool)}`}
                        onClick={() => {
                          if (canOpen && tool.artifactPhase) {
                            onSelectPhaseCard(tool.artifactPhase, tool.id);
                          }
                        }}
                        className="h-auto px-1 py-0 font-medium text-[11px] text-muted-foreground hover:text-foreground"
                      >
                        Open
                      </Button>
                    )}
                  </span>
                </li>
              );
            })}
        </ol>
      )}
    </div>
  );
}

/** Compact Steward system job row rendered in the same affectUI tool style. */
export function SystemJobRow({
  item,
  onSelectPhaseCard,
}: {
  item: SystemJobItem;
  onSelectPhaseCard: (phase: WorkflowPhaseKey, sourceId: string) => void;
}) {
  const isQueued = item.status === "queued";
  const isFailed = item.status === "failed";
  return (
    <div className={cn("flex flex-col gap-0.5 py-1 text-xs", isFailed ? "text-destructive" : "text-muted-foreground")}>
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5">
          {isQueued && (
            <span
              aria-hidden="true"
              className="size-3 shrink-0 animate-spin rounded-full border-2 border-sky-500/30 border-t-sky-500"
            />
          )}
          {item.status === "finished" && (
            <Check className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          )}
          {isFailed && <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />}
          <span className={cn("min-w-0 truncate font-medium text-foreground/90", isQueued && "ds-shimmer")}>
            {item.label}
          </span>
        </span>
        {item.artifactPhase && (
          <Button
            variant="ghost"
            size="xs"
            type="button"
            onClick={() => onSelectPhaseCard(item.artifactPhase as WorkflowPhaseKey, item.id)}
            className="h-auto shrink-0 cursor-pointer px-1 py-0 font-medium text-[11px] text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
          >
            Open
          </Button>
        )}
      </div>
      {item.detail && (
        <span
          className={cn("pl-5 text-[11.5px] leading-snug", isFailed ? "text-destructive/90" : "text-muted-foreground")}
        >
          {item.detail}
        </span>
      )}
    </div>
  );
}
