"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { fetchRuns, type StageGateAnswer } from "@/lib/api/services/fetch-runs";
import type { PipelineEnvelope } from "@/lib/run-stream/pipeline-adapter";

import { perform } from "../../workspace-ui";
import { GateFrame } from "../gate-frame";
import { parseGatePrompt, splitBulletLead } from "../gate-prompt";

type StageKey = "experiment_design" | "execution";

const STAGE_COPY: Record<StageKey, { label: string; nextLabel: string; handoffBody: string }> = {
  experiment_design: {
    label: "Experiment design",
    nextLabel: "Execution",
    handoffBody: "Experiment design is complete. Accept it to pass the locked analysis plan to Execution.",
  },
  execution: {
    label: "Execution",
    nextLabel: "Writing",
    handoffBody: "Execution is complete. Accept it to carry the recorded evidence and results forward to Writing.",
  },
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

type ParsedOpenGate = {
  id: string;
  kind: string;
  header: string | null;
  prompt: string;
  recommended: string | null;
  digest: string | null;
  options: { id: string; label: string; description: string | null; recommended: boolean }[];
  selection: { key: string; ids: string[] } | null;
};

function parseOpenGate(raw: Record<string, unknown>): ParsedOpenGate | null {
  const id = asString(raw.gate_id) ?? asString(raw.id);
  if (!id) return null;
  const kind = asString(raw.kind) ?? "question";
  const defaultOptionId = asString(raw.default_option_id);
  const rawOptions = Array.isArray(raw.options) ? raw.options : [];
  const options = rawOptions.flatMap((item) => {
    const row = asRecord(item);
    if (!row) return [];
    const optId = asString(row.option_id) ?? asString(row.id);
    const label = asString(row.label);
    if (!optId || !label) return [];
    const recommended = typeof row.recommended === "boolean" ? row.recommended : optId === defaultOptionId;
    return [
      {
        id: optId,
        label,
        description: asString(row.description),
        recommended,
      },
    ];
  });
  const sel = asRecord(raw.selection);
  const selKey = asString(sel?.key);
  const selIds = Array.isArray(sel?.ids) ? sel.ids.flatMap((item) => asString(item) ?? []) : [];
  return {
    id,
    kind,
    header: asString(raw.header),
    prompt: typeof raw.prompt === "string" ? raw.prompt : "",
    recommended: defaultOptionId ?? options.find((opt) => opt.recommended)?.id ?? null,
    digest: asString(raw.digest),
    options,
    selection: selKey && selIds.length > 0 ? { key: selKey, ids: selIds } : null,
  };
}

function StageGateDialog({
  stageKey,
  projectId,
  runId,
  stageRunId,
  gate,
  canWrite,
  onResolved,
}: {
  stageKey: StageKey;
  projectId: string;
  runId: string;
  stageRunId: string;
  gate: ParsedOpenGate;
  canWrite: boolean;
  onResolved(): void;
}) {
  const id = useId();
  const [minimized, setMinimized] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [choice, setChoice] = useState(() =>
    gate.options.some((opt) => opt.id === gate.recommended) ? (gate.recommended ?? "") : (gate.options[0]?.id ?? ""),
  );
  const [note, setNote] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const copy = STAGE_COPY[stageKey];
  const isQuestion = gate.kind === "question";
  const title = gate.header ?? (isQuestion ? `${copy.label} decision` : `Review ${copy.label} output`);
  const parsed = useMemo(() => parseGatePrompt(gate.prompt), [gate.prompt]);
  const text = note.trim();
  const needsOption = isQuestion && gate.options.length > 0;
  const needsOtherText = choice === "other" && !text;
  const needsFreeText = isQuestion && gate.options.length === 0 && !text;
  const disabled = !canWrite || submitting;
  const submitDisabled = disabled || (needsOption && !choice) || needsOtherText || needsFreeText;

  async function submit() {
    if (submitDisabled) return;
    setSubmitting(true);
    const params = gate.selection ? { [gate.selection.key]: selected } : undefined;
    const answer: StageGateAnswer = {
      ...(isQuestion
        ? { action: "answer" as const, ...(choice ? { option_id: choice } : {}) }
        : { action: "approve" as const }),
      ...(text ? { text } : {}),
      ...(params ? { params } : {}),
      ...(gate.digest ? { gate_digest: gate.digest } : {}),
    };
    const ok = await perform(
      () => fetchRuns.answerStageGate(projectId, runId, stageRunId, gate.id, answer),
      "Decision recorded.",
    );
    setSubmitting(false);
    if (ok) onResolved();
  }

  return (
    <GateFrame
      title={title}
      detail={`${copy.label} · Researcher decision`}
      badge={canWrite ? "Your turn" : "Awaiting a decision"}
      minimizedLabel={canWrite ? "Waiting for you:" : "Awaiting a decision:"}
      reopenLabel={canWrite ? "Answer" : "View"}
      minimized={minimized}
      onMinimize={setMinimized}
      wide={parsed.isLong && (gate.options.length > 0 || Boolean(gate.selection))}
    >
      {(header) => (
        <>
          <div className="flex shrink-0 flex-col gap-2 border-b px-5 pt-4 pb-3">{header}</div>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4 text-sm">
            {parsed.paragraphs.length > 0 ? (
              <div className="flex flex-col gap-2">
                {parsed.paragraphs.map((paragraph, index) => (
                  <p key={index} className="break-words leading-relaxed">
                    {paragraph}
                  </p>
                ))}
              </div>
            ) : (
              gate.prompt && <p className="whitespace-pre-wrap break-words leading-relaxed">{gate.prompt}</p>
            )}

            {parsed.bullets.length > 0 && (
              <ul className="flex flex-col gap-1.5 rounded-lg bg-muted/40 px-3.5 py-2.5">
                {parsed.bullets.map((bullet, index) => {
                  const { lead, body } = splitBulletLead(bullet);
                  return (
                    <li
                      key={index}
                      className="grid grid-cols-[6px_minmax(0,1fr)] items-start gap-2.5 text-muted-foreground text-xs leading-relaxed"
                    >
                      <span aria-hidden className="mt-1.5 size-1.5 rounded-full bg-muted-foreground/50" />
                      <span className="min-w-0 break-words">
                        {lead ? (
                          <>
                            <span className="font-medium text-foreground">{lead}:</span> {body}
                          </>
                        ) : (
                          body
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}

            {needsOption && (
              <RadioGroup aria-label={title} value={choice} onValueChange={setChoice} disabled={disabled}>
                {gate.options.map((option, index) => {
                  const inputId = `${id}-opt-${index}`;
                  const isNeutralDefault = ["other", "unknown", "one_by_one"].includes(option.id);
                  const cleanLabel = option.recommended
                    ? option.label.replace(/\s*\(recommended\)\s*$/i, "")
                    : option.label;
                  return (
                    <FieldLabel key={option.id} htmlFor={inputId} className="whitespace-normal">
                      <Field orientation="horizontal">
                        <RadioGroupItem id={inputId} aria-labelledby={`${inputId}-label`} value={option.id} />
                        <FieldContent>
                          <FieldTitle id={`${inputId}-label`} className="flex-wrap gap-x-2 gap-y-1">
                            <span>{cleanLabel}</span>
                            {option.recommended && (
                              <Badge variant="secondary">{isNeutralDefault ? "Default" : "Recommended"}</Badge>
                            )}
                          </FieldTitle>
                          {option.description && <FieldDescription>{option.description}</FieldDescription>}
                        </FieldContent>
                      </Field>
                    </FieldLabel>
                  );
                })}
              </RadioGroup>
            )}

            {gate.selection && (
              <FieldSet className="rounded-lg border p-3" disabled={disabled}>
                <FieldLegend variant="label" className="px-1 text-xs">
                  Choose what to carry forward
                </FieldLegend>
                <div className="flex flex-col gap-2">
                  {gate.selection.ids.map((item) => (
                    <FieldLabel className="flex items-center" key={item}>
                      <Checkbox
                        checked={selected.includes(item)}
                        onCheckedChange={(checked) =>
                          setSelected((prev) => (checked ? [...prev, item] : prev.filter((x) => x !== item)))
                        }
                      />
                      <span className="break-all">{item}</span>
                    </FieldLabel>
                  ))}
                </div>
              </FieldSet>
            )}

            {canWrite && (
              <Field>
                <FieldLabel htmlFor={`${id}-answer`}>
                  {choice === "other" || (isQuestion && gate.options.length === 0)
                    ? "Your answer"
                    : choice === "reject" || choice === "send_back"
                      ? "What should the agent change?"
                      : "Note for the agent (optional)"}
                </FieldLabel>
                <Textarea
                  id={`${id}-answer`}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  disabled={disabled}
                  maxLength={4000}
                  placeholder={
                    choice === "reject" || choice === "send_back"
                      ? "Describe what to revise before the agent tries again…"
                      : "Add guidance, a revision note, or your own summary sentence…"
                  }
                />
              </Field>
            )}

            {!canWrite && (
              <p className="text-muted-foreground text-xs">
                A researcher or project manager answers this decision. You have read-only access.
              </p>
            )}
          </div>

          <div className="flex justify-end gap-2 border-t px-5 py-3">
            <Button type="button" variant="ghost" onClick={() => setMinimized(true)}>
              Later
            </Button>
            {canWrite && (
              <Button type="button" disabled={submitDisabled} onClick={() => void submit()}>
                {submitting ? "Sending…" : isQuestion ? "Confirm decision" : "Approve"}
              </Button>
            )}
          </div>
        </>
      )}
    </GateFrame>
  );
}

function StageHandoffDialog({
  stageKey,
  projectId,
  runId,
  stageRunId,
  canWrite,
  notice,
  onResolved,
}: {
  stageKey: StageKey;
  projectId: string;
  runId: string;
  stageRunId: string;
  canWrite: boolean;
  notice?: string | null;
  onResolved(): void;
}) {
  const id = useId();
  const [minimized, setMinimized] = useState(false);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const copy = STAGE_COPY[stageKey];
  const title = `Accept ${copy.label}`;

  async function accept() {
    if (!canWrite || submitting) return;
    setSubmitting(true);
    const trimmed = note.trim();
    const ok = await perform(
      () =>
        fetchRuns.acceptStage(projectId, runId, stageRunId, {
          selection: {},
          ...(trimmed ? { note: trimmed } : {}),
        }),
      `${copy.label} accepted. Advancing to ${copy.nextLabel}.`,
    );
    setSubmitting(false);
    if (ok) onResolved();
  }

  return (
    <GateFrame
      title={title}
      detail={`${copy.label} · Stage handoff`}
      badge={canWrite ? "Your turn" : "Awaiting a decision"}
      minimizedLabel={canWrite ? "Waiting for you:" : "Awaiting a decision:"}
      reopenLabel={canWrite ? "Review" : "View"}
      minimized={minimized}
      onMinimize={setMinimized}
    >
      {(header) => (
        <>
          <div className="flex flex-col gap-3.5 overflow-y-auto px-5 pt-4.5 pb-4 text-sm">
            {header}
            <p className="leading-relaxed">{copy.handoffBody}</p>
            {notice && (
              <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-amber-900 text-xs leading-relaxed dark:text-amber-200">
                <p className="font-semibold">Engineer note recorded before completion</p>
                <p className="mt-1">{notice}</p>
              </div>
            )}
            {canWrite ? (
              <Field>
                <FieldLabel htmlFor={`${id}-note`} className="text-xs">
                  Optional note for {copy.nextLabel}
                </FieldLabel>
                <Textarea
                  id={`${id}-note`}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  disabled={submitting}
                  maxLength={2000}
                  rows={2}
                  placeholder="Add an optional handoff note…"
                />
              </Field>
            ) : (
              <p className="text-muted-foreground text-xs">
                A researcher or project manager accepts this stage to advance the run. You have read-only access.
              </p>
            )}
          </div>
          <div className="flex justify-end gap-2 border-t px-5 py-3">
            <Button type="button" variant="ghost" onClick={() => setMinimized(true)}>
              Later
            </Button>
            {canWrite && (
              <Button type="button" disabled={submitting} onClick={() => void accept()}>
                {submitting ? "Accepting…" : `Accept & continue to ${copy.nextLabel}`}
              </Button>
            )}
          </div>
        </>
      )}
    </GateFrame>
  );
}

function latestOpenGateFromEvents(
  events: readonly PipelineEnvelope[] | undefined,
  stageKey: StageKey,
  stageRunId: string | null | undefined,
): Record<string, unknown> | null {
  if (!events?.length) return null;
  const gateEvents = events.filter(
    (event) =>
      event.stage_key === stageKey &&
      (!stageRunId || event.stage_run_id === stageRunId) &&
      (event.type === "run.gate_opened" || event.type === "run.gate_closed"),
  );
  const last = gateEvents.at(-1);
  if (!last || last.type !== "run.gate_opened") return null;
  return last.payload;
}

/** Let recent stage visuals settle before sliding a decision dialog over the scene. */
const STAGE_GATE_SETTLE_MS = 1600;
const STAGE_GATE_MAX_WAIT_MS = 4000;

function useSettledDecision(decisionKey: string | null, activitySeq: number, ready: boolean): boolean {
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const firstSeenRef = useRef<{ key: string; at: number } | null>(null);

  useEffect(() => {
    void activitySeq;
    if (!decisionKey || !ready) {
      firstSeenRef.current = null;
      return;
    }
    if (settledKey === decisionKey) return;
    const now = Date.now();
    if (!firstSeenRef.current || firstSeenRef.current.key !== decisionKey) {
      firstSeenRef.current = { key: decisionKey, at: now };
    }
    const elapsed = now - firstSeenRef.current.at;
    const remainingCap = Math.max(0, STAGE_GATE_MAX_WAIT_MS - elapsed);
    const delay = Math.min(STAGE_GATE_SETTLE_MS, remainingCap);
    const timer = window.setTimeout(() => {
      setSettledKey(decisionKey);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [activitySeq, decisionKey, ready, settledKey]);

  return Boolean(decisionKey && ready && settledKey === decisionKey);
}

export function StageDecisionOverlay({
  stageKey,
  projectId,
  runId,
  stageRunId,
  stageStatus,
  awaitingReview,
  openGate,
  events,
  ready = true,
  canWrite,
  notice,
  onResolved,
}: {
  stageKey: StageKey;
  projectId: string;
  runId: string;
  stageRunId: string | null | undefined;
  stageStatus: string | null | undefined;
  awaitingReview: boolean;
  openGate: Record<string, unknown> | null | undefined;
  events?: readonly PipelineEnvelope[];
  ready?: boolean;
  canWrite: boolean;
  notice?: string | null;
  onResolved(): void;
}) {
  const effectiveOpenGate = useMemo(
    () => openGate ?? latestOpenGateFromEvents(events, stageKey, stageRunId),
    [events, openGate, stageKey, stageRunId],
  );
  const parsedGate = useMemo(() => (effectiveOpenGate ? parseOpenGate(effectiveOpenGate) : null), [effectiveOpenGate]);
  const latestStageSeq = useMemo(() => {
    if (!events?.length) return 0;
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const event = events[i];
      if (
        event.stage_key === stageKey &&
        (!stageRunId || event.stage_run_id === stageRunId) &&
        event.type !== "run.gate_opened"
      ) {
        return event.seq;
      }
    }
    return 0;
  }, [events, stageKey, stageRunId]);

  const decisionKey = !stageRunId
    ? null
    : parsedGate
      ? `${stageRunId}:gate:${parsedGate.id}`
      : awaitingReview && stageStatus?.toUpperCase() === "COMPLETED"
        ? `${stageRunId}:handoff`
        : null;
  const settled = useSettledDecision(decisionKey, latestStageSeq, ready);

  if (!stageRunId || !settled) return null;

  if (parsedGate) {
    return (
      <StageGateDialog
        key={`${stageRunId}:${parsedGate.id}`}
        stageKey={stageKey}
        projectId={projectId}
        runId={runId}
        stageRunId={stageRunId}
        gate={parsedGate}
        canWrite={canWrite}
        onResolved={onResolved}
      />
    );
  }

  if (awaitingReview && stageStatus?.toUpperCase() === "COMPLETED") {
    return (
      <StageHandoffDialog
        key={`${stageRunId}:handoff`}
        stageKey={stageKey}
        projectId={projectId}
        runId={runId}
        stageRunId={stageRunId}
        canWrite={canWrite}
        notice={notice}
        onResolved={onResolved}
      />
    );
  }

  return null;
}
