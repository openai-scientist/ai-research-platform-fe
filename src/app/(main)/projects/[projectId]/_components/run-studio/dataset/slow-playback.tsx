import { FastForward, Pause, Play } from "lucide-react";

import { Button } from "@/components/ui/button";
import { type DatasetActivity, record, string, words } from "@/lib/run-stream/dataset-model";
import type { DatasetPacingSpeed } from "@/lib/run-stream/dataset-pacer";

export function playbackMilestoneLabel(event: DatasetActivity) {
  if (event.action) return words(event.action);
  if (event.type === "dataset.scan") {
    const payload = record(event.source?.payload);
    const scan = words(string(payload.task) ?? "dataset scan");
    const status = words(string(payload.state) ?? event.result ?? "recorded");
    return `${scan} · ${status}`;
  }
  if (event.type === "dataset.progress") return event.running ? "Step started" : "Step completed";
  if (event.type === "artifact.delivered") return "Artifact delivered";
  if (event.type === "run.gate_opened") return "A response is needed";
  if (event.type === "run.gate_closed") return "Response recorded";
  if (event.type === "run.failed") return "Run failed";
  if (event.type === "run.published") return "Dataset published";
  if (event.type === "review.completed") return "Review completed";
  if (event.type === "stage.status_changed")
    return event.milestone?.status
      ? `Run status · ${words(event.milestone.status.toLowerCase())}`
      : "Run status changed";
  if (event.type.startsWith("dataset.agent.")) return event.body ?? words(event.title);
  if (event.type === "dataset.item") return event.body ?? "Check outcome recorded";
  if (event.type === "dataset.public_search") return "Dataset search recorded";
  if (event.type === "dataset.public_import") return "Dataset import recorded";
  if (event.type === "dataset.span") return "Dataset activity recorded";
  return event.title ? words(event.title) : "Dataset activity recorded";
}

export function LivePacingControls({
  paused,
  queued,
  speed,
  compact = false,
  onTogglePaused,
  onToggleSpeed,
  onJumpToLive,
}: {
  paused: boolean;
  queued: number;
  speed: DatasetPacingSpeed;
  compact?: boolean;
  onTogglePaused: () => void;
  onToggleSpeed: () => void;
  onJumpToLive: () => void;
}) {
  if (compact) {
    const queueSuffix = queued > 0 ? ` (${queued} queued)` : "";
    return (
      <fieldset
        aria-label="Live stream playback controls"
        className="inline-flex h-8 shrink-0 items-center gap-0.5 rounded-md border bg-muted/35 px-1"
      >
        <span
          aria-hidden
          title={paused ? `Stream playback paused${queueSuffix}` : `Stepping through live stream${queueSuffix}`}
          className={
            paused
              ? "mx-1 size-1.5 shrink-0 rounded-full bg-amber-500"
              : "mx-1 size-1.5 shrink-0 rounded-full bg-sky-500 motion-safe:animate-pulse"
          }
        />
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          onClick={onTogglePaused}
          title={paused ? `Resume stream playback${queueSuffix}` : `Pause stream playback${queueSuffix}`}
          aria-label={paused ? "Resume stream playback" : "Pause stream playback"}
        >
          {paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
        </Button>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="h-6 min-w-7 px-1 font-mono text-[11px] tabular-nums"
          onClick={onToggleSpeed}
          title={`Playback speed: ${speed}x — click to switch to ${speed === 1 ? "2x" : "1x"}`}
          aria-label={`Switch stream pacing speed to ${speed === 1 ? "2x" : "1x"}`}
        >
          {speed}x
        </Button>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          onClick={onJumpToLive}
          title={`Jump to live${queueSuffix}`}
          aria-label={`Jump to live${queueSuffix}`}
        >
          <FastForward className="size-3.5" />
        </Button>
      </fieldset>
    );
  }

  return (
    <fieldset className="flex min-w-0 flex-wrap items-center gap-1.5" aria-label="Live stream pacing controls">
      <span className="mr-1 inline-flex items-center gap-1.5 text-muted-foreground text-xs tabular-nums">
        <span
          aria-hidden
          className={
            paused ? "size-2 rounded-full bg-amber-500" : "size-2 rounded-full bg-sky-500 motion-safe:animate-pulse"
          }
        />
        <span>{paused ? "Stream view paused" : "Stepping through live stream"}</span>
        {queued > 0 && <span>· {queued} queued</span>}
      </span>
      <Button size="xs" variant="outline" onClick={onTogglePaused}>
        {paused ? <Play data-icon="inline-start" /> : <Pause data-icon="inline-start" />}
        {paused ? "Resume" : "Pause"}
      </Button>
      <Button
        size="xs"
        variant="outline"
        aria-label={`Switch stream pacing speed to ${speed === 1 ? "2x" : "1x"}`}
        onClick={onToggleSpeed}
      >
        {speed}x
      </Button>
      <Button size="xs" variant="ghost" onClick={onJumpToLive}>
        <FastForward data-icon="inline-start" /> Jump to live
      </Button>
    </fieldset>
  );
}
