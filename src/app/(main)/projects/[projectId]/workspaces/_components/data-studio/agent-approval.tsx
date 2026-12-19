"use client";

import { useId, useState } from "react";

import { ArrowRight, Check, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";

import { dedupeDecisionContext } from "./sheet/sheet-model";
import type { ApprovalRequestItem } from "./timeline-reducer";

/**
 * Compact approval card rendered above the chat composer for pending agent approvals
 * and budget pauses. Keeps local prediction and rejection state across tab switches
 * when mounted keyed by `approval.callId`.
 */
export function AgentApproval({
  approval,
  canWrite,
  submittingCallId,
  onDecideApproval,
}: {
  approval: ApprovalRequestItem;
  canWrite: boolean;
  submittingCallId: string | null;
  onDecideApproval: (input: { callId: string; approve: boolean; prediction?: string; rejectReason?: string }) => void;
}) {
  const [prediction, setPrediction] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [pendingAction, setPendingAction] = useState<"approve" | "reject" | null>(null);

  const predictionId = useId();
  const rejectReasonId = useId();

  const submitting = submittingCallId === approval.callId;
  const busy = submittingCallId !== null;
  const inputsDisabled = !canWrite || busy;
  const isBudget = approval.reason === "budget";
  const title = isBudget ? "Turn paused: project budget reached" : approval.title;
  const tag = isBudget ? "budget pause" : approval.tool.replaceAll("_", " ").trim();
  const why = dedupeDecisionContext(title, approval.why);
  const metrics = approval.preview?.metrics ?? [];
  const fromPhase = approval.preview?.fromPhase;
  const toPhase = approval.preview?.toPhase;
  const hasBudgetInfo = isBudget && (approval.doneList.length > 0 || Boolean(approval.nextTitle));
  const approveDisabled = inputsDisabled || (approval.needsPrediction && !prediction.trim());
  const showApproveSpinner = submitting && pendingAction !== "reject";
  const showRejectSpinner = submitting && pendingAction === "reject";

  const handleApprove = () => {
    if (approveDisabled) return;
    setPendingAction("approve");
    onDecideApproval({
      callId: approval.callId,
      approve: true,
      prediction: prediction.trim() || undefined,
    });
  };

  const handleReject = () => {
    if (inputsDisabled) return;
    if (!rejecting) {
      setRejecting(true);
      return;
    }
    setPendingAction("reject");
    onDecideApproval({
      callId: approval.callId,
      approve: false,
      rejectReason: rejectReason.trim() || undefined,
    });
  };

  const handleCancelReject = () => {
    setRejecting(false);
    setRejectReason("");
  };

  return (
    <section
      id={`decision-${approval.callId}`}
      tabIndex={-1}
      aria-label={title}
      className="flex min-w-0 shrink-0 flex-col gap-2 rounded-xl bg-amber-500/10 p-3 text-sm [overflow-wrap:anywhere] focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="min-w-0 flex-1 font-medium text-foreground leading-snug">{title}</h3>
        {tag && (
          <Badge variant="outline" className="max-w-full truncate font-mono">
            {tag}
          </Badge>
        )}
      </div>

      {why && <p className="text-muted-foreground text-xs leading-relaxed">{why}</p>}

      {fromPhase && toPhase && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <Badge variant="secondary" className="font-mono">
            {fromPhase}
          </Badge>
          <ArrowRight className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
          <Badge variant="secondary" className="font-mono">
            {toPhase}
          </Badge>
        </div>
      )}

      {metrics.length > 0 && (
        <dl className="flex flex-wrap gap-1.5">
          {metrics.map((metric) => (
            <div
              key={`${metric.label}:${metric.value}`}
              className="flex items-baseline gap-1.5 rounded-lg border border-border/70 bg-background px-2 py-1 text-xs"
            >
              <dt className="text-muted-foreground">{metric.label}</dt>
              <dd className="font-medium text-foreground tabular-nums">{metric.value}</dd>
            </div>
          ))}
        </dl>
      )}

      {hasBudgetInfo && (
        <div className="flex flex-col gap-0.5 rounded-lg border border-border/70 bg-background p-2 text-xs">
          {approval.doneList.length > 0 && (
            <p className="text-muted-foreground">Done so far: {approval.doneList.join(", ")}</p>
          )}
          {approval.nextTitle && <p className="font-medium text-foreground">Next: {approval.nextTitle}</p>}
        </div>
      )}

      {(approval.needsPrediction || rejecting) && (
        <FieldGroup className="gap-2">
          {approval.needsPrediction && (
            <Field data-disabled={inputsDisabled || undefined}>
              <FieldLabel htmlFor={predictionId} className="text-[11px] text-muted-foreground">
                {approval.predictionPrompt?.trim() || "What do you expect to happen? (Guided mode)"}
              </FieldLabel>
              <Textarea
                id={predictionId}
                rows={2}
                value={prediction}
                disabled={inputsDisabled}
                maxLength={4000}
                placeholder="Write your expected outcome before approving…"
                onChange={(event) => setPrediction(event.target.value)}
                className="max-h-40 min-h-[68px] resize-y bg-background px-3 py-2 text-xs leading-relaxed"
              />
            </Field>
          )}
          {rejecting && (
            <Field data-disabled={inputsDisabled || undefined}>
              <FieldLabel htmlFor={rejectReasonId} className="sr-only">
                Reason for rejecting
              </FieldLabel>
              <Textarea
                id={rejectReasonId}
                rows={2}
                value={rejectReason}
                disabled={inputsDisabled}
                maxLength={4000}
                placeholder="Optional reason for rejecting…"
                onChange={(event) => setRejectReason(event.target.value)}
                className="max-h-36 min-h-[56px] resize-y bg-background px-3 py-2 text-xs leading-relaxed"
              />
            </Field>
          )}
        </FieldGroup>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" disabled={approveDisabled} onClick={handleApprove}>
          {showApproveSpinner ? <Spinner data-icon="inline-start" /> : <Check data-icon="inline-start" />}
          {isBudget ? "Continue" : "Approve"}
        </Button>

        <Button type="button" size="sm" variant="outline" disabled={inputsDisabled} onClick={handleReject}>
          {showRejectSpinner ? <Spinner data-icon="inline-start" /> : <X data-icon="inline-start" />}
          {rejecting ? "Confirm reject" : "Reject"}
        </Button>

        {rejecting && (
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={handleCancelReject}>
            Cancel
          </Button>
        )}
      </div>

      {!canWrite && <p className="text-muted-foreground text-xs">Read-only access.</p>}
    </section>
  );
}
