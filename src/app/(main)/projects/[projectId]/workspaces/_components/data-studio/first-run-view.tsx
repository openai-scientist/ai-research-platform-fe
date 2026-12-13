"use client";

import { Lock } from "lucide-react";

import { Badge } from "@/components/ui/badge";

import { NewRunForm } from "./new-run-form";
import type { useWorkspaceDataset } from "./use-workspace-dataset";
import { WorkspaceCover } from "./workspace-cover";
import { formatCount, type WorkspaceSummary } from "./workspace-model";

/** A set-up workspace with no run: the dataset card and the first run's goal, review mode and plan. */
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
      <section aria-label="Dataset" className="flex overflow-hidden rounded-xl border bg-card">
        <WorkspaceCover profile={summary.profile} className="hidden w-40 shrink-0 sm:grid" />
        <div className="flex min-w-0 flex-col gap-2 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-medium">{dataset.info?.datasetName ?? summary.name}</h2>
            {summary.versionChip && <Badge variant="outline">{summary.versionChip}</Badge>}
            {summary.sealed && (
              <Badge variant="outline">
                <Lock data-icon="inline-start" />
                Sealed
              </Badge>
            )}
          </div>
          <p className="text-muted-foreground text-sm tabular-nums">
            {formatCount(summary.rows)} rows · {summary.columns ?? "—"} columns
          </p>
        </div>
      </section>
      <section aria-label="First run" className="flex flex-col gap-4 rounded-xl border bg-card p-5">
        <div>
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
