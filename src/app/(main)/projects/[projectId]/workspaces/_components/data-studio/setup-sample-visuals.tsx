"use client";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";

import type { SetupFlow } from "./setup-flow";
import { dswTone } from "./studio-tone";

export function sampleHeldOut(rows: number, fraction: number, strategy: string, column = ""): Set<number> {
  const count = Math.round(rows * fraction);
  if (strategy === "group") {
    const groupSize = column === "course_id" ? 21 : column === "learner_id" ? 1 : 15;
    const groups = Math.ceil(rows / groupSize);
    const heldGroups = Math.round(groups * fraction);
    return new Set(
      Array.from({ length: rows }, (_, i) => i).filter((i) => Math.floor(i / groupSize) >= groups - heldGroups),
    );
  }
  if (strategy === "time") return new Set(Array.from({ length: rows }, (_, i) => i).filter((i) => i >= rows - count));
  const ordered = Array.from({ length: rows }, (_, i) => i).sort(
    (a, b) => ((a * 199 + 71) % (rows + 1)) - ((b * 199 + 71) % (rows + 1)) || a - b,
  );
  return new Set(ordered.slice(0, count));
}
export function SampleDistribution({ outcome }: { outcome: string }) {
  const values = outcome === "completed" ? [38, 62] : [12, 22, 30, 24, 12];
  return (
    <div className="space-y-2 text-xs">
      <p className="text-muted-foreground">Sample distribution · {outcome}</p>
      <div className="flex h-14 items-end gap-2" role="img" aria-label={`Synthetic distribution for ${outcome}`}>
        {values.map((value, index) => (
          <span
            key={`${index}-${value}`}
            className="w-8 rounded-t bg-teal-600/70 dark:bg-teal-400/70"
            style={{ height: `${(value / Math.max(...values)) * 100}%` }}
            title={`${value}%`}
          />
        ))}
      </div>
      {outcome === "completed" && <p>Not completed 38% · Completed 62%</p>}
    </div>
  );
}
export function SampleQualityMap({
  flow,
  reviewNames,
  onSelect,
}: {
  flow: SetupFlow;
  reviewNames: string[];
  onSelect: (name: string) => void;
}) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), 30);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium">Field quality · sample</span>
        <span className="text-muted-foreground">
          {flow.columns.length} fields · {reviewNames.length} review
        </span>
      </div>
      <fieldset className="grid grid-cols-12 gap-1 sm:grid-cols-16" aria-label="Field quality map">
        {flow.columns.map((column, index) => (
          <Button
            key={column.name}
            variant="ghost"
            size="icon-sm"
            className={`h-5 w-full rounded-sm p-0 transition-opacity motion-reduce:transition-none ${visible ? "opacity-100" : "opacity-30"} ${reviewNames.includes(column.name) ? "bg-amber-500/60 hover:bg-amber-500/80" : "bg-teal-500/25 hover:bg-teal-500/40"}`}
            style={{ transitionDelay: `${index * 8}ms` }}
            aria-label={`${column.name}: ${column.missing == null ? "missing unavailable" : `${(column.missing * 100).toFixed(1)}% missing`}${reviewNames.includes(column.name) ? ", needs review" : ""}`}
            title={`${column.name} · ${column.missing == null ? "unavailable" : `${(column.missing * 100).toFixed(1)}% missing`}`}
            onClick={() => onSelect(column.name)}
          />
        ))}
      </fieldset>
      <p className="text-muted-foreground text-xs">Select a field to inspect it in the table.</p>
    </div>
  );
}
export function SampleLockMap({ flow }: { flow: SetupFlow }) {
  const available = Math.max(0, flow.columns.length - flow.locks.length - Number(Boolean(flow.outcome)));
  return (
    <div className="space-y-2 text-xs">
      <p className="font-medium">Sample input flow</p>
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded border border-teal-500/40 bg-teal-500/10 px-3 py-2">{available} available fields</span>
        <span aria-hidden>→</span>
        <span className="rounded border px-3 py-2">
          {flow.outcome ? `Predict ${flow.outcome}` : "Explore patterns"}
        </span>
        <span className="rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2">
          {flow.locks.length} excluded
        </span>
      </div>
      {flow.locks.length > 0 && <p className="wrap-anywhere">Excluded by your selection: {flow.locks.join(", ")}</p>}
      <p className="text-muted-foreground">Selections are a sample and do not enforce run constraints.</p>
    </div>
  );
}
export function SampleSplitMap({ flow }: { flow: SetupFlow }) {
  const rows = flow.rows ?? 0;
  const needsColumn = flow.strategy !== "random";
  const held =
    needsColumn && !flow.splitColumn
      ? null
      : sampleHeldOut(rows, Number(flow.holdout) / 100, flow.strategy, flow.splitColumn);
  if (!held)
    return (
      <p className="text-muted-foreground text-sm">
        Target holdout: {flow.holdout}%. Choose a {flow.strategy === "group" ? "key" : "date"} column to preview
        membership.
      </p>
    );
  const actual = rows ? Math.round((held.size / rows) * 1000) / 10 : 0;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap justify-between gap-2 text-xs tabular-nums">
        <span className={dswTone.dataIcon}>Working · {rows - held.size} rows</span>
        <span className={dswTone.attentionIcon}>Held out · {held.size} rows</span>
      </div>
      <div
        className="flex flex-wrap gap-0.5"
        role="img"
        aria-label={`Sample split: ${rows - held.size} working rows and ${held.size} held out rows`}
      >
        {Array.from({ length: rows }, (_, i) => (
          <span
            key={i}
            className={`size-1.5 rounded-[1px] ${held.has(i) ? "bg-amber-500/80" : "bg-teal-600/65 dark:bg-teal-400/65"}`}
          />
        ))}
      </div>
      <p className="text-muted-foreground text-xs">
        Target {flow.holdout}% · Actual {actual}% ({held.size} of {rows}){needsColumn && ` · ${flow.splitColumn}`}
      </p>
      <p className="text-muted-foreground text-xs">
        Sample rows ·{" "}
        {flow.strategy === "group"
          ? "whole groups stay together"
          : flow.strategy === "time"
            ? "latest rows are held out"
            : "rows are mixed"}
      </p>
    </div>
  );
}
