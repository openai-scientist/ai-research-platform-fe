"use client";

import { useState } from "react";

import { cn } from "cn";
import { Check, ChevronDown, ChevronUp, CircleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";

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
  const totalTimeLabel = formatToolDuration(totalMs);

  const headerText = isRunning
    ? `Using tools… ${runningTool?.tool ?? ""}`
    : `Used ${tools.length} ${tools.length === 1 ? "tool" : "tools"}${totalTimeLabel ? ` · ${totalTimeLabel}` : ""}`;

  return (
    <div className="overflow-hidden rounded-xl bg-card ring-1 ring-border">
      <Button
        variant="ghost"
        size="sm"
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={isOpen}
        className="h-auto justify-start whitespace-normal flex w-full cursor-pointer items-center gap-2 bg-muted/45 px-2.5 py-2 text-left text-xs text-foreground transition-colors hover:bg-muted/70"
      >
        {isRunning ? (
          <span
            aria-hidden="true"
            className="size-3 shrink-0 animate-spin rounded-full border-2 border-sky-500/30 border-t-sky-500"
          />
        ) : hasFailure ? (
          <CircleAlert className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        ) : (
          <Check className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
        )}

        <span className={cn("min-w-0 flex-1 truncate font-medium", isRunning && "ds-shimmer")}>{headerText}</span>

        {!isRunning && (
          <span className="shrink-0 text-muted-foreground" aria-hidden="true">
            {isOpen ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          </span>
        )}
      </Button>

      {isOpen && (
        <div className="divide-y divide-border/60 border-t border-border/70">
          {tools.map((tool) => {
            const done = tool.status === "ran";
            const failed = tool.status === "failed";
            const warned = tool.status === "refused" || tool.status === "withheld";
            const selected = selectedSourceId === tool.id;
            const timeLabel = formatToolDuration(tool.durationMs);
            const canOpen = tool.clickable && Boolean(tool.artifactPhase);

            return (
              <Button
                variant="ghost"
                size="sm"
                key={tool.id}
                type="button"
                disabled={!canOpen}
                onClick={() => {
                  if (canOpen && tool.artifactPhase) {
                    onSelectPhaseCard(tool.artifactPhase, tool.id);
                  }
                }}
                className={cn(
                  "h-auto justify-start whitespace-normal grid w-full grid-cols-[16px_minmax(0,1fr)_auto] items-center gap-2 px-2.5 py-1.5 text-left text-xs transition-colors",
                  canOpen ? "cursor-pointer hover:bg-accent/50" : "cursor-default",
                  selected && "bg-sky-500/10",
                )}
              >
                <span className="flex justify-center">
                  {tool.status === "running" ? (
                    <span className="ds-pulse-dot size-2 rounded-full bg-sky-500" aria-hidden="true" />
                  ) : done ? (
                    <Check className="size-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  ) : failed ? (
                    <CircleAlert className="size-3 text-destructive" aria-hidden="true" />
                  ) : warned ? (
                    <CircleAlert className="size-3 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  ) : (
                    <Check className="size-3 text-muted-foreground" aria-hidden="true" />
                  )}
                </span>

                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-mono text-[11.5px] text-foreground">{tool.tool || tool.title}</span>
                  <span className="truncate text-[11px] text-muted-foreground">
                    {tool.status === "running" ? "running…" : tool.subtitle || tool.title}
                  </span>
                </span>

                <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                  {timeLabel || (canOpen ? "Open" : "")}
                </span>
              </Button>
            );
          })}
        </div>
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
    <div
      className={cn(
        "flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs ring-1",
        isFailed
          ? "bg-destructive/10 text-destructive ring-destructive/30"
          : "bg-muted/45 text-muted-foreground ring-border",
      )}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        {isQueued && (
          <span
            aria-hidden="true"
            className="size-3 shrink-0 animate-spin rounded-full border-2 border-sky-500/30 border-t-sky-500"
          />
        )}
        {item.status === "finished" && (
          <Check className="size-3 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
        )}
        {isFailed && <CircleAlert className="size-3 shrink-0" aria-hidden="true" />}
        <span className={cn("truncate font-medium text-foreground/90", isQueued && "ds-shimmer")}>{item.label}</span>
        {item.detail && <span className="truncate text-[11px] opacity-80">· {item.detail}</span>}
      </span>
      {item.artifactPhase && (
        <Button
          variant="ghost"
          size="sm"
          type="button"
          onClick={() => onSelectPhaseCard(item.artifactPhase as WorkflowPhaseKey, item.id)}
          className="h-auto justify-start whitespace-normal shrink-0 cursor-pointer font-medium text-[11px] text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
        >
          Open
        </Button>
      )}
    </div>
  );
}
