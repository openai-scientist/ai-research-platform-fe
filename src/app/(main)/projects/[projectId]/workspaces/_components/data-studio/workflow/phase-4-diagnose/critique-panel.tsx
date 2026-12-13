"use client";

import { useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  Scale,
  ShieldAlert,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldLabel } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { invalidateDswWorkspace } from "@/hooks/use-dsw-workflow";
import {
  type CritiqueDecisionChoice,
  type CritiqueDisagreement,
  type CritiqueResponse,
  dswFindingsCoverageCardsCritique,
} from "@/lib/api/services/dsw";

import type { StudioInlineError } from "../../data-studio-errors";
import { StudioErrorAlert } from "../../studio-error-alert";
import {
  describeDiagnoseError,
  formatDisagreementKind,
  readDisagreementReplays,
  summarizeCritique,
} from "./diagnose-model";

const CHOICE_OPTIONS: { value: CritiqueDecisionChoice; label: string; hint: string }[] = [
  { value: "assistant", label: "Keep assistant", hint: "Retain the assistant's treatment and record why." },
  {
    value: "critic",
    label: "Adopt critic",
    hint: "Favor the critic's position (any data step still requires approval in Phase 5).",
  },
  { value: "neither", label: "Neither", hint: "Set both aside and record your own rationale." },
];

function DisagreementStatusPill({ disagreement }: { disagreement: CritiqueDisagreement }) {
  if (disagreement.resolved) {
    return (
      <Badge
        variant="outline"
        className="border-emerald-600/30 bg-emerald-500/12 text-[10px] capitalize text-emerald-800 dark:text-emerald-300"
      >
        <Check className="mr-1 size-3" aria-hidden="true" />
        Decided: {disagreement.resolved.choice}
      </Badge>
    );
  }
  if (disagreement.status === "open") {
    return (
      <Badge
        variant="outline"
        className="border-amber-600/35 bg-amber-500/15 text-[10px] text-amber-900 dark:text-amber-200"
      >
        Needs decision
      </Badge>
    );
  }
  if (disagreement.status === "unreproduced") {
    return (
      <Badge variant="outline" className="text-[10px] text-muted-foreground">
        Not reproduced
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-[10px] text-muted-foreground">
      Rejected by guardrail
    </Badge>
  );
}

function EvidenceColumn({ label, ids, replays }: { label: string; ids: string[]; replays: Record<string, string> }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-md border bg-muted/20 p-2.5">
      <span className="font-medium text-[11px] text-muted-foreground">{label}</span>
      {ids.length === 0 ? (
        <span className="text-[11px] text-muted-foreground">None cited</span>
      ) : (
        <ul className="flex flex-wrap gap-1.5">
          {ids.map((id) => {
            const replay = replays[id];
            return (
              <li key={id}>
                <Badge variant="outline">
                  <code className="font-mono text-[10px] text-foreground">{id}</code>
                  {replay && (
                    <span
                      className={
                        replay === "reproduced"
                          ? "text-[10px] text-emerald-700 dark:text-emerald-300"
                          : "text-[10px] text-amber-700 dark:text-amber-300"
                      }
                    >
                      ({replay})
                    </span>
                  )}
                </Badge>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function DisagreementCard({
  disagreement,
  index,
  projectId,
  workspaceId,
  datasetId,
  canWrite,
  critiqueDone,
  onErrorAction,
}: {
  disagreement: CritiqueDisagreement;
  index: number;
  projectId: string;
  workspaceId: string;
  datasetId?: string | null;
  canWrite: boolean;
  critiqueDone: boolean;
  onErrorAction: (action: { kind: string }) => void;
}) {
  const queryClient = useQueryClient();
  const [choice, setChoice] = useState<CritiqueDecisionChoice>("assistant");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [inlineError, setInlineError] = useState<StudioInlineError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const replays = readDisagreementReplays(disagreement);
  const canDecide = canWrite && critiqueDone && disagreement.status === "open" && !disagreement.resolved;

  const handleDecide = async () => {
    if (!canDecide || submitting || !reason.trim()) return;
    setSubmitting(true);
    setInlineError(null);
    setNotice(null);
    try {
      await dswFindingsCoverageCardsCritique.decideDisagreement(projectId, workspaceId, index, {
        choice,
        reason: reason.trim(),
      });
      setNotice(`Decision recorded: ${choice}.`);
      setReason("");
      await invalidateDswWorkspace(queryClient, projectId, workspaceId);
    } catch (error) {
      setInlineError(describeDiagnoseError(error, { area: "decision", projectId, datasetId }));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-card p-3.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-muted-foreground text-xs">#{index + 1}</span>
          <Badge variant="secondary" className="text-[10px]">
            {formatDisagreementKind(disagreement.kind)}
          </Badge>
          <DisagreementStatusPill disagreement={disagreement} />
        </div>
      </div>

      <p className="text-foreground text-xs leading-relaxed">{disagreement.text}</p>

      {disagreement.reason && (
        <p className="text-[11px] text-muted-foreground">
          <strong className="font-medium text-foreground">Verification note:</strong> {disagreement.reason}
        </p>
      )}

      {disagreement.unsourced_numbers && disagreement.unsourced_numbers.length > 0 && (
        <div className="flex items-start gap-1.5 rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-900 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>
            Numbers not backed by cited evidence:{" "}
            <code className="font-mono">{disagreement.unsourced_numbers.join(", ")}</code>
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <EvidenceColumn label="Critic evidence" ids={disagreement.critic_evidence} replays={replays} />
        <EvidenceColumn label="Assistant evidence" ids={disagreement.assistant_evidence} replays={replays} />
      </div>

      {disagreement.resolved && (
        <div className="rounded-md border border-emerald-600/30 bg-emerald-500/10 px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5 font-medium text-emerald-900 dark:text-emerald-200">
            <CheckCircle2 className="size-3.5" aria-hidden="true" />
            <span>Resolved in favor of {disagreement.resolved.choice}</span>
          </div>
          <p className="mt-1 text-foreground/90">{disagreement.resolved.reason}</p>
        </div>
      )}

      {notice && (
        <p role="status" className="text-emerald-700 text-xs dark:text-emerald-300">
          {notice}
        </p>
      )}

      {inlineError && <StudioErrorAlert error={inlineError} onAction={onErrorAction} />}

      {canDecide && (
        <div className="flex flex-col gap-3 rounded-lg border bg-muted/25 p-3">
          <div className="flex flex-col gap-1.5">
            <span className="font-medium text-foreground text-xs">Your decision</span>
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              spacing={0}
              value={choice}
              onValueChange={(value) => {
                if (value === "assistant" || value === "critic" || value === "neither") setChoice(value);
              }}
              aria-label={`Decision for disagreement ${index + 1}`}
              className="w-fit"
            >
              {CHOICE_OPTIONS.map((opt) => (
                <ToggleGroupItem key={opt.value} value={opt.value} className="text-xs">
                  {opt.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <span className="text-[11px] text-muted-foreground">
              {CHOICE_OPTIONS.find((o) => o.value === choice)?.hint}
            </span>
          </div>

          <Field>
            <FieldLabel htmlFor={`critique-decision-reason-${index}`}>Reason (required)</FieldLabel>
            <Textarea
              id={`critique-decision-reason-${index}`}
              rows={2}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Explain why you kept this side. Any data change still goes through preview & approval."
              disabled={submitting}
            />
          </Field>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="xs" disabled={submitting || !reason.trim()} onClick={() => void handleDecide()}>
              {submitting && <Spinner data-icon="inline-start" />}
              Record decision
            </Button>
          </div>
        </div>
      )}

      {!canWrite && disagreement.status === "open" && !disagreement.resolved && (
        <p className="text-[11px] text-muted-foreground">Write access required to resolve open disagreements.</p>
      )}
    </div>
  );
}

export function CritiquePanel({
  critique,
  isLoading,
  isError,
  error,
  projectId,
  workspaceId,
  datasetId,
  canWrite,
  onErrorAction,
}: {
  critique: CritiqueResponse | undefined;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  projectId: string;
  workspaceId: string;
  datasetId?: string | null;
  canWrite: boolean;
  onErrorAction: (action: { kind: string }) => void;
}) {
  const queryClient = useQueryClient();
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<StudioInlineError | null>(null);
  const [blindOpen, setBlindOpen] = useState(false);

  const summary = summarizeCritique(critique);
  const isRunning = summary.state === "running";
  const detail = critique && critique.state !== "running" ? critique : null;
  const disagreements = detail?.critique.disagreements ?? [];
  const blindFindings = detail?.critique.findings ?? [];

  const handleStartCritique = async () => {
    if (!canWrite || starting || isRunning) return;
    setStarting(true);
    setStartError(null);
    try {
      await dswFindingsCoverageCardsCritique.startCritique(projectId, workspaceId);
      await invalidateDswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      setStartError(describeDiagnoseError(err, { area: "critique", projectId, datasetId }));
    } finally {
      setStarting(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
            <Scale className="size-4 text-muted-foreground" aria-hidden="true" />
            <span>Independent critique review</span>
            {detail && (
              <Badge variant="secondary" className="font-mono text-[10px]">
                v{detail.version}
              </Badge>
            )}
            {detail?.critique.model && (
              <Badge variant="outline" className="font-mono text-[10px]">
                model: {detail.critique.model}
              </Badge>
            )}
          </CardTitle>
          <CardDescription>
            A separate critic model analyzes the dataset blind first, then compares against the assistant. Every cited
            run is replayed; both sides reproduced becomes a disagreement you decide here.
          </CardDescription>
        </div>

        {canWrite && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={starting || isRunning}
            onClick={() => void handleStartCritique()}
          >
            {starting || isRunning ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
            {isRunning ? "Critique running…" : detail ? "Re-run critique" : "Run independent critique"}
          </Button>
        )}
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {startError && <StudioErrorAlert error={startError} onAction={onErrorAction} />}

        {isLoading && (
          <div className="flex flex-col gap-2" role="status" aria-label="Loading independent critique">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        )}

        {!isLoading && isError && (
          <StudioErrorAlert
            error={describeDiagnoseError(error, { area: "critique", projectId, datasetId })}
            onAction={onErrorAction}
          />
        )}

        {!isLoading && !isError && isRunning && (
          <div role="status" className="flex items-center gap-2.5 rounded-lg border bg-sky-500/10 px-3.5 py-3 text-xs">
            <Spinner />
            <div className="flex flex-col gap-0.5">
              <span className="font-medium text-sky-900 dark:text-sky-200">
                Independent critique is running in the background…
              </span>
              <span className="text-sky-800/90 dark:text-sky-300/90">
                Phase 1 runs a blind analysis on the critic model, then Phase 2 compares and replays cited runs. This
                panel refreshes automatically.
              </span>
            </div>
          </div>
        )}

        {!isLoading && !isError && summary.state === "none" && (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>No independent critique recorded yet</EmptyTitle>
              <EmptyDescription>
                Start an independent critique now to stress-test findings and cleaning proposals, or run Phase 7 Verify
                (which triggers it automatically).
              </EmptyDescription>
            </EmptyHeader>
            {canWrite && (
              <Button type="button" size="sm" disabled={starting} onClick={() => void handleStartCritique()}>
                {starting && <Spinner data-icon="inline-start" />}
                Run independent critique
              </Button>
            )}
          </Empty>
        )}

        {!isLoading && !isError && detail && (
          <>
            {detail.state === "not_independent" && (
              <Alert className="border-amber-500/35 bg-amber-500/10">
                <ShieldAlert className="text-amber-700 dark:text-amber-300" />
                <AlertTitle className="text-amber-950 dark:text-amber-100">Critique not independent</AlertTitle>
                <AlertDescription className="text-amber-900/90 text-xs dark:text-amber-200/90">
                  {detail.critique.reason === "same_model"
                    ? "The configured critic model matches the assistant model, so this run is logged as a limitation."
                    : "No separate critic model is configured on the server; recorded as a limitation."}
                  {detail.critique.limitation ? ` (${detail.critique.limitation})` : ""}
                </AlertDescription>
              </Alert>
            )}

            {detail.state === "stale" && (
              <Alert className="border-amber-500/35 bg-amber-500/10">
                <AlertTriangle className="text-amber-700 dark:text-amber-300" />
                <AlertTitle className="text-amber-950 dark:text-amber-100">Critique is stale</AlertTitle>
                <AlertDescription className="text-amber-900/90 text-xs dark:text-amber-200/90">
                  A newer dataset version or recipe revision superseded this critique. Re-run the critique before
                  deciding disagreements.
                </AlertDescription>
              </Alert>
            )}

            {detail.state === "done" && (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="flex flex-col gap-0.5 rounded-lg border bg-amber-500/10 px-3 py-2 text-xs">
                  <span className="text-amber-900 dark:text-amber-200">Open (needs you)</span>
                  <span className="font-mono font-semibold text-base text-amber-900 dark:text-amber-200">
                    {summary.openUndecided}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-emerald-500/10 px-3 py-2 text-xs">
                  <span className="text-emerald-900 dark:text-emerald-200">Decided</span>
                  <span className="font-mono font-semibold text-base text-emerald-900 dark:text-emerald-200">
                    {summary.resolvedCount}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-muted/40 px-3 py-2 text-xs">
                  <span className="text-muted-foreground">Not reproduced</span>
                  <span className="font-mono font-semibold text-base text-foreground">{summary.unreproducedCount}</span>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-muted/40 px-3 py-2 text-xs">
                  <span className="text-muted-foreground">Guardrail rejected</span>
                  <span className="font-mono font-semibold text-base text-foreground">{summary.rejectedCount}</span>
                </div>
              </div>
            )}

            {/* Disagreements list */}
            {detail.state !== "not_independent" && (
              <div className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold text-foreground text-xs">Disagreements ({disagreements.length})</h3>
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted-foreground">
                    {Array.isArray(detail.critique.runs) && <span>{detail.critique.runs.length} critic runs</span>}
                    {typeof detail.critique.looks === "number" && <span>{detail.critique.looks} looks</span>}
                    {Array.isArray(detail.critique.steps) && detail.critique.steps.length > 0 && (
                      <span>{detail.critique.steps.length} critic-proposed steps</span>
                    )}
                  </div>
                </div>

                {disagreements.length === 0 ? (
                  <Empty className="border">
                    <EmptyHeader>
                      <EmptyTitle>No disagreements recorded</EmptyTitle>
                      <EmptyDescription>
                        The independent critic did not record any reproduced disagreements with the assistant’s work.
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <div className="flex flex-col gap-3">
                    {disagreements.map((item, idx) => (
                      <DisagreementCard
                        key={`${item.kind}-${idx}-${item.text.slice(0, 24)}`}
                        disagreement={item}
                        index={idx}
                        projectId={projectId}
                        workspaceId={workspaceId}
                        datasetId={datasetId}
                        canWrite={canWrite}
                        critiqueDone={detail.state === "done"}
                        onErrorAction={onErrorAction}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Collapsible critic blind-analysis notes & summary */}
            {(blindFindings.length > 0 || detail.critique.text) && (
              <Collapsible open={blindOpen} onOpenChange={setBlindOpen} className="rounded-lg border bg-muted/20 p-3">
                <CollapsibleTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    type="button"
                    className="h-auto justify-start whitespace-normal flex w-full items-center justify-between text-left font-medium text-foreground text-xs"
                  >
                    <span>
                      Blind analysis notes & comparison summary ({blindFindings.length} critic finding
                      {blindFindings.length === 1 ? "" : "s"})
                    </span>
                    {blindOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                  </Button>
                </CollapsibleTrigger>

                <CollapsibleContent className="mt-3 flex flex-col gap-3 border-t pt-3 text-xs">
                  {detail.critique.text && (
                    <div className="flex flex-col gap-1">
                      <span className="font-medium text-[11px] text-muted-foreground">Comparison summary</span>
                      <p className="whitespace-pre-wrap text-foreground/90 leading-relaxed">{detail.critique.text}</p>
                    </div>
                  )}

                  {blindFindings.length > 0 && (
                    <div className="flex flex-col gap-2">
                      <span className="font-medium text-[11px] text-muted-foreground">Locked blind findings</span>
                      <ul className="flex flex-col gap-2">
                        {blindFindings.map((note, idx) => {
                          const name = typeof note.name === "string" ? note.name : `Finding ${idx + 1}`;
                          const noteReason = typeof note.reason === "string" ? note.reason : "";
                          const treatment = typeof note.treatment === "string" ? note.treatment : "";
                          const cols = Array.isArray(note.columns)
                            ? note.columns.filter((c): c is string => typeof c === "string")
                            : [];
                          return (
                            <li key={`${name}-${idx}`} className="rounded-md border bg-background p-2.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-medium text-foreground">{name}</span>
                                {cols.map((col) => (
                                  <code key={col} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">
                                    {col}
                                  </code>
                                ))}
                              </div>
                              {noteReason && <p className="mt-1 text-foreground/90">{noteReason}</p>}
                              {treatment && (
                                <p className="mt-1 text-muted-foreground">
                                  <strong className="font-medium text-foreground">Suggested treatment:</strong>{" "}
                                  {treatment}
                                </p>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </CollapsibleContent>
              </Collapsible>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
