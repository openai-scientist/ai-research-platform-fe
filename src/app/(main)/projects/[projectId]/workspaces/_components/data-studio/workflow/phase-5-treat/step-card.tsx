"use client";

import { useState } from "react";

import { cn } from "cn";
import { Check, ChevronDown, Eye, ShieldCheck, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import type { StepItem } from "@/lib/api/services/dsw";

import type { StudioInlineError } from "../../data-studio-errors";
import { StudioErrorAlert } from "../../studio-error-alert";
import { ImpactView } from "./impact-view";
import { TonePill } from "./tone-pill";
import {
  describeParams,
  type PreviewSummary,
  STEP_CLASS_LABELS,
  stepKindLabel,
  stepStateMeta,
  summarizeLocality,
  TONE_CLASS,
} from "./treat-model";

export interface StepCardProps {
  step: StepItem;
  canWrite: boolean;
  preview: PreviewSummary | null;
  previewing: boolean;
  busy: boolean;
  error: StudioInlineError | null;
  notice: string | null;
  onPreview: () => void;
  onApprove: (reason: string) => void;
  onReject: (reason: string) => void;
  onErrorAction: (kind: string) => void;
}

export function StepCard({
  step,
  canWrite,
  preview,
  previewing,
  busy,
  error,
  notice,
  onPreview,
  onApprove,
  onReject,
  onErrorAction,
}: StepCardProps) {
  const [open, setOpen] = useState(step.state === "proposed");
  const [mode, setMode] = useState<"approve" | "reject" | null>(null);
  const [reason, setReason] = useState("");
  const meta = stepStateMeta(step.state);
  const pending = step.state === "proposed";
  const locality = summarizeLocality(preview ? preview.locality : step.locality, step.step_class);
  const params = describeParams(step.params);

  const reasonRequired = mode === "reject" || Boolean(step.label) || Boolean(preview?.impact.outcomeTouched);
  const canSubmit = !busy && (!reasonRequired || reason.trim().length > 0);

  let reasonLabel = "Reason for rejecting (required)";
  if (mode === "approve")
    reasonLabel = reasonRequired ? "Reason for approving (required)" : "Reason for approving (optional)";

  const submit = () => {
    if (!canSubmit || !mode) return;
    if (mode === "approve") onApprove(reason.trim());
    else onReject(reason.trim());
  };

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className={cn("min-w-0 rounded-xl border bg-card", pending && "border-amber-500/40")}
    >
      <div className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-2 p-3.5">
        <CollapsibleTrigger
          className="flex min-w-0 flex-1 basis-60 items-start gap-2 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`${open ? "Collapse" : "Expand"} ${stepKindLabel(step.kind)} on ${step.columns.join(", ") || "table"}`}
        >
          <ChevronDown
            className={cn("mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform", !open && "-rotate-90")}
            aria-hidden="true"
          />
          <span className="flex min-w-0 flex-col gap-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-medium text-sm">{stepKindLabel(step.kind)}</span>
              <span className="inline-flex h-5 items-center rounded-md bg-muted px-1.5 text-[11px] text-muted-foreground">
                {STEP_CLASS_LABELS[step.step_class] ?? step.step_class}
              </span>
            </span>
            <span className="truncate font-mono text-muted-foreground text-xs">
              {step.columns.length > 0 ? step.columns.join(", ") : "whole table"}
            </span>
          </span>
        </CollapsibleTrigger>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {step.label && <TonePill tone="needs_you">{step.label}</TonePill>}
          <TonePill tone={meta.tone}>{meta.label}</TonePill>
        </div>
      </div>

      <CollapsibleContent>
        <div className="flex min-w-0 flex-col gap-3.5 border-t p-3.5">
          <dl className="grid gap-x-6 gap-y-2.5 text-xs sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-0.5 sm:col-span-2">
              <dt className="text-muted-foreground">What it changes</dt>
              <dd className="font-mono leading-relaxed">
                {stepKindLabel(step.kind)} on {step.columns.join(", ") || "the whole table"}
                {params.length > 0 && <span className="text-muted-foreground"> · {params.join(" · ")}</span>}
              </dd>
            </div>
            <div className="flex min-w-0 flex-col gap-0.5 sm:col-span-2">
              <dt className="text-muted-foreground">Why</dt>
              <dd className="leading-relaxed">
                {step.reason || "No reason recorded."}
                {step.findings.length > 0 && (
                  <span className="text-muted-foreground">
                    {" "}
                    · answers {step.findings.length} finding{step.findings.length === 1 ? "" : "s"}
                  </span>
                )}
              </dd>
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-muted-foreground">Proposed by</dt>
              <dd>{step.proposed_by}</dd>
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-muted-foreground">Reviewed by</dt>
              <dd>
                {step.reviewer ? step.reviewer : "Not reviewed yet"}
                {step.review_reason && <span className="text-muted-foreground"> · “{step.review_reason}”</span>}
              </dd>
            </div>
          </dl>

          <div className={cn("flex min-w-0 flex-col gap-0.5 rounded-lg px-3 py-2 text-xs", TONE_CLASS[locality.tone])}>
            <span className="inline-flex items-center gap-1.5 font-medium">
              <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
              {locality.title}
            </span>
            {locality.detail && <span className="opacity-90">{locality.detail}</span>}
          </div>

          {previewing && (
            <div className="flex items-center gap-2 text-muted-foreground text-xs" role="status">
              <Spinner className="size-3.5" />
              Measuring the effect of this step…
            </div>
          )}

          {preview && (
            <div className="flex min-w-0 flex-col gap-2 rounded-lg border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-sm">Impact preview</span>
                <span className="text-[11px] text-muted-foreground">
                  Measured on {preview.part === "exploration" ? "exploration rows only" : "all rows (no seal)"}
                </span>
              </div>
              <ImpactView impact={preview.impact} />
            </div>
          )}

          {notice && (
            <p role="status" className="text-emerald-700 text-xs dark:text-emerald-300">
              {notice}
            </p>
          )}
          {error && <StudioErrorAlert error={error} onAction={(action) => onErrorAction(action.kind)} />}

          {pending && canWrite && (
            <div className="flex min-w-0 flex-col gap-2.5">
              {mode === null ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" size="sm" variant="outline" disabled={previewing || busy} onClick={onPreview}>
                    {previewing ? <Spinner data-icon="inline-start" /> : <Eye data-icon="inline-start" />}
                    {preview ? "Preview again" : "Preview impact"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!preview || previewing || busy}
                    onClick={() => setMode("approve")}
                  >
                    <Check data-icon="inline-start" />
                    Approve…
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={previewing || busy}
                    onClick={() => setMode("reject")}
                  >
                    <X data-icon="inline-start" />
                    Reject…
                  </Button>
                  {!preview && (
                    <span className="text-muted-foreground text-xs">Preview the impact before approving.</span>
                  )}
                </div>
              ) : (
                <div className="flex min-w-0 flex-col gap-2 rounded-lg border bg-muted/20 p-3">
                  <label htmlFor={`reason-${step.id}`} className="font-medium text-xs">
                    {reasonLabel}
                  </label>
                  <Textarea
                    id={`reason-${step.id}`}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    rows={2}
                    className="text-xs"
                    placeholder={
                      mode === "approve"
                        ? "Why the impact above is acceptable"
                        : "Why this step should not enter the table"
                    }
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant={mode === "reject" ? "destructive" : "default"}
                      disabled={!canSubmit}
                      onClick={submit}
                    >
                      {busy && <Spinner data-icon="inline-start" />}
                      {mode === "approve" ? "Confirm approval" : "Confirm rejection"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        setMode(null);
                        setReason("");
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {pending && !canWrite && (
            <p className="text-muted-foreground text-xs">
              Read-only access: only a writer can preview, approve or reject a step.
            </p>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
