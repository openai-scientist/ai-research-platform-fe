"use client";

import { AlertCircle, Check, Info, RotateCw, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";

import { ExploreAgentAvatar } from "./explore-agent-avatar";
import type { ExploreIngestJob } from "./explore-ingest";

/**
 * Renders active and completed drag-and-drop / upload / connection import jobs inline
 * as assistant lines in the Explore conversation (both entry state and left pane).
 */
export function ExploreIngestList({
  jobs,
  onRetry,
  onDismiss,
}: {
  jobs: readonly ExploreIngestJob[];
  onRetry: (job: ExploreIngestJob) => void;
  onDismiss: (jobId: string) => void;
}) {
  if (jobs.length === 0) return null;

  return (
    <section className="flex flex-col gap-2" aria-label="Dataset imports">
      {jobs.map((job) => {
        if (job.phase === "loaded" && job.loadedConfirmation) {
          return (
            <div
              key={job.id}
              className="explore-message-enter flex items-center gap-2 text-muted-foreground text-xs"
              role="status"
            >
              <Check className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span className="min-w-0 truncate">{job.loadedConfirmation}</span>
            </div>
          );
        }

        return (
          <div key={job.id} className="explore-message-enter flex items-start gap-2.5">
            <ExploreAgentAvatar size="xs" className="mt-0.5" />

            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              {job.phase === "uploading" && (
                <div className="flex flex-col gap-1.5 rounded-lg bg-card px-3 py-2 ring-1 ring-border">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="min-w-0 truncate font-medium text-foreground" title={job.fileName}>
                      Uploading {job.fileName}…
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                      {job.progress < 100 ? `${job.progress}%` : "Checking…"}
                    </span>
                  </div>
                  <Progress value={job.progress} className="h-1.5" aria-label={`Uploading ${job.fileName}`} />
                </div>
              )}

              {(job.phase === "waiting_version" || job.phase === "loading") && (
                <div
                  role="status"
                  className="flex items-center gap-2 rounded-lg bg-card px-3 py-2 text-muted-foreground text-xs ring-1 ring-border"
                >
                  <Spinner className="size-3.5 shrink-0" />
                  <span className="min-w-0 truncate">
                    {job.phase === "waiting_version"
                      ? `Preparing ${job.datasetName}…`
                      : `Loading ${job.datasetName} into this session…`}
                  </span>
                </div>
              )}

              {job.phase === "added_limit_reached" && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-lg bg-muted/40 px-3 py-2 text-muted-foreground text-xs ring-1 ring-border"
                >
                  <Info className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  <span className="min-w-0 flex-1 leading-relaxed">{job.message}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Dismiss notice"
                    onClick={() => onDismiss(job.id)}
                    className="-my-1 -mr-1 size-6 shrink-0 text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3" />
                  </Button>
                </div>
              )}

              {job.phase === "failed" && (
                <div
                  role="alert"
                  className="flex flex-col gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-destructive text-xs ring-1 ring-destructive/30"
                >
                  <div className="flex items-start gap-1.5">
                    <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1 leading-relaxed">
                      <span className="font-medium">{job.fileName}: </span>
                      {job.message}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => onRetry(job)}
                      className="h-6 border-destructive/40 bg-background text-destructive hover:bg-destructive/10 hover:text-destructive"
                    >
                      <RotateCw data-icon="inline-start" />
                      Try again
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => onDismiss(job.id)}
                      className="h-6 text-destructive hover:bg-destructive/10 hover:text-destructive"
                    >
                      Dismiss
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}
