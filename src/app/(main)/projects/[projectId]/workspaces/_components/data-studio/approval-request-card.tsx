"use client";

import { useId, useState } from "react";

import { cn } from "cn";
import { ArrowRight, Check, ExternalLink, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

import { ProposedPapers } from "./proposed-papers";
import type { ApprovalRequestItem } from "./timeline-reducer";
import { PHASE_META_BY_KEY } from "./workflow/phase-status";
import type { WorkflowPhaseKey } from "./workflow/types";

/**
 * Amber approval card for data changes, workflow decisions, and budget pauses in the timeline.
 * Shows the backend impact preview before approving, enforces Guided-mode prediction input when
 * required, and supports Reject with an optional reason.
 */
export function ApprovalRequestCard({
  item,
  canWrite,
  submitting,
  onDecide,
  onOpenPhase,
}: {
  item: ApprovalRequestItem;
  canWrite: boolean;
  submitting: boolean;
  onDecide: (input: { callId: string; approve: boolean; prediction?: string; rejectReason?: string }) => void;
  onOpenPhase?: (phase: WorkflowPhaseKey, sourceId: string) => void;
}) {
  const predictionId = useId();
  const rejectReasonId = useId();
  const [prediction, setPrediction] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState("");

  const isOpen = item.state === "open";
  const isBudget = item.reason === "budget";
  const disabled = !canWrite || submitting;
  const approveDisabled = disabled || (item.needsPrediction && !prediction.trim());
  const phaseMeta = item.artifactPhase ? PHASE_META_BY_KEY[item.artifactPhase] : null;

  return (
    <div
      className={cn(
        "flex flex-col gap-2.5 rounded-xl bg-amber-500/10 p-3 text-left dark:bg-amber-400/10",
        isOpen ? "ring-2 ring-amber-500/70 dark:ring-amber-400/70" : "ring-1 ring-amber-500/30 dark:ring-amber-400/30",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-[13.5px] text-foreground leading-snug">
            {isBudget ? "Turn paused: project budget reached" : item.title}
          </p>
          {item.why && <p className="mt-0.5 text-muted-foreground text-xs leading-relaxed">{item.why}</p>}
        </div>
        {phaseMeta && onOpenPhase && (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => onOpenPhase(phaseMeta.key, item.id)}
            className="shrink-0 whitespace-nowrap text-sky-700 text-xs hover:text-sky-800 dark:text-sky-300"
          >
            Open
            <ExternalLink data-icon="inline-end" className="size-3" />
          </Button>
        )}
      </div>

      {isBudget && (
        <div className="flex flex-col gap-1 rounded-lg bg-background/80 p-2 text-xs ring-1 ring-border">
          {item.doneList.length > 0 && <p className="text-muted-foreground">Done so far: {item.doneList.join(", ")}</p>}
          {item.nextTitle && <p className="font-medium text-foreground">Next waiting: {item.nextTitle}</p>}
        </div>
      )}

      {item.preview && (
        <div className="flex flex-col gap-2 rounded-lg bg-background p-2.5 ring-1 ring-border">
          {item.preview.fromPhase && item.preview.toPhase && (
            <div className="flex flex-wrap items-center gap-1.5 font-medium text-foreground text-xs">
              <Badge variant="secondary" className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">
                {item.preview.fromPhase}
              </Badge>
              <ArrowRight className="size-3 text-muted-foreground" aria-hidden="true" />
              <Badge variant="secondary" className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">
                {item.preview.toPhase}
              </Badge>
              {item.preview.direction === "back" && (
                <span className="text-[11px] text-amber-700 dark:text-amber-300">(going back)</span>
              )}
            </div>
          )}

          {item.preview.papers && <ProposedPapers papers={item.preview.papers} />}

          {item.preview.metrics.length > 0 && (
            <div className="grid grid-cols-2 gap-1.5">
              {item.preview.metrics.map((metric) => (
                <div key={metric.label} className="flex flex-col rounded-md bg-muted/50 px-2 py-1">
                  <span className="text-[10.5px] text-muted-foreground">{metric.label}</span>
                  <span className="font-mono font-semibold text-foreground text-xs">{metric.value}</span>
                </div>
              ))}
            </div>
          )}

          {item.preview.openExits && item.preview.openExits.length > 0 && (
            <div className="flex flex-col gap-0.5 text-[11px] text-amber-800 dark:text-amber-200">
              <span className="font-medium">Unmet exit conditions (recorded as limitations):</span>
              <ul className="list-disc pl-4">
                {item.preview.openExits.map((exit) => (
                  <li key={exit}>{exit}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {isOpen ? (
        canWrite ? (
          <div className="flex flex-col gap-2">
            {item.needsPrediction && (
              <div className="flex flex-col gap-1">
                <label htmlFor={predictionId} className="font-medium text-foreground text-xs">
                  What do you expect to happen?{" "}
                  <span className="text-amber-700 dark:text-amber-300">(Guided mode)</span>
                </label>
                <Input
                  id={predictionId}
                  value={prediction}
                  disabled={disabled}
                  maxLength={4000}
                  placeholder="State your prediction before approving…"
                  onChange={(event) => setPrediction(event.target.value)}
                  className="h-8 bg-background text-xs"
                />
              </div>
            )}

            {rejecting && (
              <div className="flex flex-col gap-1">
                <label htmlFor={rejectReasonId} className="font-medium text-foreground text-xs">
                  Reason for rejecting (optional)
                </label>
                <Input
                  id={rejectReasonId}
                  value={rejectReason}
                  disabled={disabled}
                  maxLength={4000}
                  placeholder="Tell the agent why you rejected this change…"
                  onChange={(event) => setRejectReason(event.target.value)}
                  className="h-8 bg-background text-xs"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={approveDisabled}
                onClick={() =>
                  onDecide({
                    callId: item.callId,
                    approve: true,
                    prediction: prediction.trim() || undefined,
                  })
                }
                className="h-8 whitespace-nowrap px-3 text-xs"
              >
                {submitting ? <Spinner className="size-3" /> : <Check className="size-3.5" />}
                {isBudget ? "Continue" : "Approve"}
              </Button>

              {!rejecting ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={disabled}
                  onClick={() => setRejecting(true)}
                  className="h-8 whitespace-nowrap bg-background px-3 text-xs"
                >
                  <X className="size-3.5" />
                  Reject
                </Button>
              ) : (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={disabled}
                    onClick={() =>
                      onDecide({
                        callId: item.callId,
                        approve: false,
                        rejectReason: rejectReason.trim() || undefined,
                      })
                    }
                    className="h-8 whitespace-nowrap px-3 text-xs"
                  >
                    Confirm reject
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={disabled}
                    onClick={() => {
                      setRejecting(false);
                      setRejectReason("");
                    }}
                    className="h-8 whitespace-nowrap text-xs"
                  >
                    Cancel
                  </Button>
                </>
              )}
            </div>
          </div>
        ) : (
          <p className="text-[11.5px] text-muted-foreground">
            Read-only access: a project writer needs to approve or reject this change.
          </p>
        )
      ) : (
        <div
          className={cn(
            "flex flex-col gap-0.5 text-xs",
            item.state === "approved"
              ? "font-medium text-emerald-700 dark:text-emerald-300"
              : "font-medium text-destructive",
          )}
        >
          <span className="inline-flex items-center gap-1.5">
            {item.state === "approved" ? (
              <Check className="size-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <X className="size-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{item.state === "approved" ? "Approved" : "Rejected"}</span>
          </span>
          {item.predictionGiven && (
            <span className="font-normal text-muted-foreground text-[11.5px]">Prediction: {item.predictionGiven}</span>
          )}
        </div>
      )}
    </div>
  );
}
