"use client";

import { useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Gavel,
  Handshake,
  RefreshCw,
  Shield,
  ShieldAlert,
  Swords,
} from "lucide-react";
import { motion } from "motion/react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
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

import { AgentAvatar } from "../../../../../_components/run-studio/run-bits";
import { LiveAgentStrip } from "../../../../../_components/run-studio/scenes/stage-live-ui";
import type { StudioInlineError } from "../../data-studio-errors";
import { StudioErrorAlert } from "../../studio-error-alert";
import { dswTone } from "../../studio-tone";
import { describeDiagnoseError, formatDisagreementKind, summarizeCritique } from "./diagnose-model";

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
      <Badge variant="outline" className={`text-[10px] capitalize ${dswTone.complete}`}>
        <Check className="mr-1 size-3" aria-hidden="true" />
        Decided: {disagreement.resolved.choice}
      </Badge>
    );
  }
  if (disagreement.status === "open") {
    return (
      <Badge variant="outline" className={`text-[10px] ${dswTone.attention}`}>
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

function summarizeEvidence(ids: string[]): string | null {
  if (ids.length === 0) return null;
  const counts = new Map<string, number>();
  for (const id of ids) {
    const prefix = id.split(/[-:~]/)[0]?.toLowerCase() || "record";
    const label =
      prefix === "finding"
        ? "finding"
        : prefix === "constraint"
          ? "constraint"
          : prefix === "limitation"
            ? "limitation"
            : prefix === "step"
              ? "cleaning step"
              : prefix === "run"
                ? "run"
                : "record";
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const parts = Array.from(counts.entries()).map(([label, n]) => `${n} ${label}${n === 1 ? "" : "s"}`);
  return `Cited ${parts.join(", ")}`;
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

  const criticCited = summarizeEvidence(disagreement.critic_evidence);
  const assistantCited = summarizeEvidence(disagreement.assistant_evidence);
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
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, delay: Math.min(index, 6) * 0.04, ease: [0.16, 1, 0.3, 1] }}
      className="flex flex-col gap-3 py-4 text-xs"
    >
      {/* Thread title bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            #{String(index + 1).padStart(2, "0")}
          </span>
          <span className="font-semibold text-foreground text-xs">{formatDisagreementKind(disagreement.kind)}</span>
        </div>
        <DisagreementStatusPill disagreement={disagreement} />
      </div>

      {/* Comment-style debate thread with agent avatars inside */}
      <div className="flex flex-col gap-3 rounded-xl border bg-muted/15 p-3.5">
        {/* Turn 1: Independent Critic challenges */}
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, delay: 0.04, ease: [0.16, 1, 0.3, 1] }}
          className="grid grid-cols-[auto_minmax(0,1fr)] gap-3"
        >
          <div className="flex flex-col items-center">
            <AgentAvatar agent="skeptic" size="md" />
            <span className="mt-1.5 w-px flex-1 bg-border" aria-hidden />
          </div>
          <div className="flex min-w-0 flex-col gap-1 pb-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-foreground text-xs">Independent Critic</span>
              <span className="inline-flex h-4.5 items-center gap-1 rounded-full bg-orange-500/12 px-1.5 font-medium text-[10.5px] text-orange-700 dark:text-orange-300">
                <Swords className="size-2.5" aria-hidden="true" />
                Challenges
              </span>
              {criticCited && <span className="text-[11px] text-muted-foreground">· {criticCited}</span>}
            </div>
            <p className="max-w-3xl text-foreground/95 text-[13px] leading-relaxed">{disagreement.text}</p>
            {disagreement.unsourced_numbers && disagreement.unsourced_numbers.length > 0 && (
              <div className="mt-1 flex items-start gap-1.5 border-l-2 border-amber-500/70 py-0.5 pl-2.5 text-[11px] text-amber-900 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Numbers not backed by cited evidence:{" "}
                  <code className="font-mono">{disagreement.unsourced_numbers.join(", ")}</code>
                </span>
              </div>
            )}
          </div>
        </motion.div>

        {/* Turn 2: Data agent position / verification note */}
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, delay: 0.22, ease: [0.16, 1, 0.3, 1] }}
          className="grid grid-cols-[auto_minmax(0,1fr)] gap-3"
        >
          <div className="flex flex-col items-center">
            <AgentAvatar agent="methodologist" size="md" />
            {(Boolean(disagreement.resolved) || canDecide) && (
              <span className="mt-1.5 w-px flex-1 bg-border" aria-hidden />
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-1 pb-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-foreground text-xs">Data agent</span>
              <span className="inline-flex h-4.5 items-center gap-1 rounded-full bg-indigo-500/12 px-1.5 font-medium text-[10.5px] text-indigo-700 dark:text-indigo-300">
                <Shield className="size-2.5" aria-hidden="true" />
                Defends
              </span>
              {assistantCited && <span className="text-[11px] text-muted-foreground">· {assistantCited}</span>}
            </div>
            <p className="max-w-3xl text-muted-foreground text-xs leading-relaxed">
              {disagreement.reason?.trim()
                ? disagreement.reason
                : assistantCited
                  ? `Stands by the current treatment (${assistantCited.toLowerCase()}).`
                  : "No counter-evidence recorded by the Data agent."}
            </p>
          </div>
        </motion.div>

        {/* Turn 3: User ruling (if already decided) */}
        {disagreement.resolved && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, delay: 0.36, ease: [0.16, 1, 0.3, 1] }}
            className="grid grid-cols-[auto_minmax(0,1fr)] gap-3"
          >
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
              <Gavel className="size-3.5" aria-hidden="true" />
            </span>
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="font-semibold text-emerald-800 text-xs dark:text-emerald-300">
                Your ruling · in favor of {disagreement.resolved.choice}
              </span>
              <p className="text-foreground/90 leading-relaxed">{disagreement.resolved.reason}</p>
            </div>
          </motion.div>
        )}

        {notice && (
          <p role="status" className="pl-10 text-emerald-700 text-xs dark:text-emerald-300">
            {notice}
          </p>
        )}

        {inlineError && <StudioErrorAlert error={inlineError} onAction={onErrorAction} />}

        {/* Turn 3: Interactive ruling form when open */}
        {canDecide && (
          <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 pt-1">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
              <Gavel className="size-3.5" aria-hidden="true" />
            </span>
            <div className="flex min-w-0 flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <span className="font-semibold text-foreground text-xs">Your ruling</span>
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
                <Button
                  type="button"
                  size="xs"
                  disabled={submitting || !reason.trim()}
                  onClick={() => void handleDecide()}
                >
                  {submitting ? <Spinner data-icon="inline-start" /> : <Gavel data-icon="inline-start" />}
                  Record ruling
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>

      {!canWrite && disagreement.status === "open" && !disagreement.resolved && (
        <p className="text-[11px] text-muted-foreground">Write access required to resolve open disagreements.</p>
      )}
    </motion.div>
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
    <section className="flex flex-col gap-3.5 border-t pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <div className="flex items-center -space-x-1.5">
            <AgentAvatar agent="methodologist" size="sm" className="ring-2 ring-background" />
            <AgentAvatar agent="skeptic" size="sm" className="ring-2 ring-background" />
          </div>
          <h3 className="font-semibold text-sm">Agent debate · Critic vs Data agent</h3>
          {detail && (
            <Badge variant="secondary" className="font-mono text-[10px]">
              v{detail.version}
            </Badge>
          )}
          {detail?.critique.model && (
            <span className="font-mono text-[11px] text-muted-foreground">{detail.critique.model}</span>
          )}
        </div>

        {canWrite && !isRunning && (
          <Button
            type="button"
            variant={detail ? "ghost" : "outline"}
            size="xs"
            disabled={starting}
            onClick={() => void handleStartCritique()}
            className={detail ? "text-muted-foreground hover:text-foreground" : undefined}
          >
            {starting ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
            {starting ? "Starting…" : detail ? "Re-run" : "Run critique"}
          </Button>
        )}
      </div>

      <div className="flex flex-col gap-4">
        {startError && <StudioErrorAlert error={startError} onAction={onErrorAction} />}

        {isLoading && (
          <div className="flex flex-col gap-2" role="status" aria-label="Loading independent critique">
            <Skeleton className="h-12 w-full rounded-xl" />
          </div>
        )}

        {!isLoading && isError && (
          <StudioErrorAlert
            error={describeDiagnoseError(error, { area: "critique", projectId, datasetId })}
            onAction={onErrorAction}
          />
        )}

        {!isLoading && !isError && isRunning && (
          <LiveAgentStrip
            agent="skeptic"
            actorLabel="Independent critic"
            action="Reviewing dataset blind and replaying cited runs"
            detail="Runs in the background — disagreements appear here automatically when finished."
            working
            orbStep="review"
          />
        )}

        {!isLoading && !isError && summary.state === "none" && (
          <p className="text-muted-foreground text-xs leading-relaxed">
            No independent critique recorded yet. A separate critic model checks the dataset blind and replays cited
            runs automatically during validation.
          </p>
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
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-y py-2.5 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-orange-700 dark:text-orange-300">
                  <Swords className="size-3.5" aria-hidden />
                  <span className="font-mono tabular-nums">{summary.openUndecided}</span> open objection
                  {summary.openUndecided === 1 ? "" : "s"}
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-300">
                  <Handshake className="size-3.5" aria-hidden />
                  <span className="font-mono tabular-nums">{summary.resolvedCount}</span> resolved
                </span>
                {summary.unreproducedCount > 0 && (
                  <span className="text-muted-foreground">
                    <span className="font-mono tabular-nums">{summary.unreproducedCount}</span> not reproduced
                  </span>
                )}
                {summary.rejectedCount > 0 && (
                  <span className="text-muted-foreground">
                    <span className="font-mono tabular-nums">{summary.rejectedCount}</span> guardrail rejected
                  </span>
                )}
              </div>
            )}

            {/* Disagreements debate threads */}
            {detail.state !== "not_independent" && (
              <div className="flex flex-col gap-2">
                {disagreements.length === 0 ? (
                  <div className="flex items-center gap-2 border-l-2 border-emerald-500/60 py-1.5 pl-3 text-muted-foreground text-xs">
                    <Handshake className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                    <span>Critic and Data agent are in agreement — no reproduced disagreements recorded.</span>
                  </div>
                ) : (
                  <div className="divide-y border-b">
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
      </div>
    </section>
  );
}
