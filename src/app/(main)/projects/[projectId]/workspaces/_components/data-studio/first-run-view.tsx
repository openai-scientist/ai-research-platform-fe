"use client";

import { Database, Lock } from "lucide-react";

import { Badge } from "@/components/ui/badge";

import { NewRunForm } from "./new-run-form";
import { dswTone } from "./studio-tone";
import type { useWorkspaceDataset } from "./use-workspace-dataset";
import { formatCount, type WorkspaceSummary } from "./workspace-model";

/** A set-up workspace with no run: the dataset summary bar and the first run's goal, review mode and plan. */
export function FirstRunView({
  projectId,
  summary,
  dataset,
  canWrite,
}: {
  projectId: string;
  summary: WorkspaceSummary;
  dataset: ReturnType<typeof useWorkspaceDataset>;
  canWrite: boolean;
}) {
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <section
        aria-label="Dataset"
        className="flex flex-wrap items-center justify-between gap-3 border-y bg-teal-500/5 px-3 py-3"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <Database aria-hidden className={`size-4 shrink-0 ${dswTone.dataIcon}`} />
          <h2 className="truncate font-medium">{dataset.info?.datasetName ?? summary.name}</h2>
          {summary.versionChip && (
            <Badge variant="outline" className={dswTone.data}>
              {summary.versionChip}
            </Badge>
          )}
          {summary.sealed && (
            <Badge variant="outline" className={dswTone.complete}>
              <Lock data-icon="inline-start" />
              Sealed
            </Badge>
          )}
        </div>
        <p className="text-muted-foreground text-sm tabular-nums">
          {formatCount(summary.rows)} rows · {summary.columns ?? "—"} columns
        </p>
      </section>
      <section aria-label="First run" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="font-heading text-xl tracking-tight">Ready for your first run</h2>
          <p className="text-muted-foreground text-sm">
            Tell Steward what to achieve. You review the plan before anything runs.
          </p>
        </div>
        <NewRunForm projectId={projectId} summary={summary} dataset={dataset} canWrite={canWrite} showVersion={false} />
      </section>
    </div>
  );
}
