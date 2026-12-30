"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

import { TriangleAlert } from "lucide-react";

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
import { PlanDecisions, PlanReview, splitPlanPrompt } from "./plan-review";

type StageKey = "experiment_design" | "execution" | "writing";

const STAGE_COPY: Record<StageKey, { label: string; nextLabel: string; handoffBody: string; last?: boolean }> = {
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
  writing: {
    label: "Writing",
    nextLabel: "the end of the run",
    handoffBody:
      "Writing is complete: the package is exported. Accept it to finish the run. The paper is never submitted for you.",
    last: true,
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
  planReview: Record<string, unknown> | null;
  findingChoice: FindingChoice | null;
};

/** What the question of the findings carries beside its words: the reader's risks and the agent's reasons in full. */
type FindingChoice = { risks: { category: string; text: string }[]; reasons: string };

function readFindingChoice(raw: unknown): FindingChoice | null {
  const row = asRecord(raw);
  if (!row) return null;
  const risks = (Array.isArray(row.risks) ? row.risks : []).flatMap((item) => {
    const risk = asRecord(item);
    const text = asString(risk?.text);
    return text ? [{ category: asString(risk?.category) ?? "", text }] : [];
  });
  const reasons = asString(row.reasons) ?? "";
  return risks.length || reasons ? { risks, reasons } : null;
}

/** The reader's risks and the agent's whole reasons, shown under the question that names them. */
function FindingChoiceDetails({ choice }: { choice: FindingChoice }) {
  return (
    <div className="flex flex-col gap-3">
      {choice.risks.length > 0 && (
        <section className="flex flex-col gap-1.5 rounded-lg bg-amber-500/10 px-3.5 py-2.5">
          <h4 className="flex items-center gap-1.5 font-medium text-amber-900 text-xs dark:text-amber-200">
            <TriangleAlert aria-hidden className="size-3.5 text-amber-600 dark:text-amber-400" />
            What a reader of the exploration flagged
            <span className="font-normal text-amber-800/80 dark:text-amber-200/70">· a reading, not a result</span>
          </h4>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-amber-950 text-xs leading-relaxed dark:text-amber-100">
            {choice.risks.map((risk) => (
              <li key={risk.text} className="break-words">
                {risk.text}
              </li>
            ))}
          </ul>
        </section>
      )}
      {choice.reasons && (
        <section className="flex flex-col gap-1 border-l-2 pl-3">
          <h4 className="font-medium text-muted-foreground text-xs">Why the agent proposes these, in full</h4>
          <p className="break-words text-xs leading-relaxed">{choice.reasons}</p>
        </section>
      )}
    </div>
  );
}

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
    planReview: asRecord(asRecord(raw.data)?.plan_review),
    findingChoice: readFindingChoice(asRecord(raw.data)?.finding_choice),
  };
}

const GATE_LINE_LABEL = /^(Decision|The data shows):\s*/;
const REPORT_POINTER = /^The rest is in the report of this stage\.?$/;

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
  const plan = useMemo(() => (gate.planReview ? splitPlanPrompt(gate.prompt) : null), [gate.planReview, gate.prompt]);
  const parsed = useMemo(() => {
    const words = parseGatePrompt(plan ? plan.lead : gate.prompt);
    // the engine labels its lines for the model ("Decision:", "The data shows:"); a reader needs only what follows
    const paragraphs = words.paragraphs
      .map((paragraph) => paragraph.replace(GATE_LINE_LABEL, ""))
      .filter((paragraph) => !REPORT_POINTER.test(paragraph));
    return { ...words, paragraphs, pointsToReport: words.paragraphs.some((p) => REPORT_POINTER.test(p)) };
  }, [plan, gate.prompt]);
  const tail = useMemo(() => (plan?.tail ? parseGatePrompt(plan.tail) : null), [plan]);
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
      wide={Boolean(gate.planReview) || (parsed.isLong && (gate.options.length > 0 || Boolean(gate.selection)))}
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

            {gate.findingChoice && <FindingChoiceDetails choice={gate.findingChoice} />}

            {gate.planReview && plan && <PlanReview review={gate.planReview} agentReading={plan.reading} />}

            {tail && (tail.paragraphs.length > 0 || tail.bullets.length > 0) && (
              <div className="flex flex-col gap-1.5 border-t pt-3 text-xs leading-relaxed">
                {tail.paragraphs.map((paragraph) => (
                  <p key={paragraph} className="break-words">
                    {paragraph}
                  </p>
                ))}
                {tail.bullets.length > 0 && (
                  <ul className="flex list-disc flex-col gap-1 pl-4 text-muted-foreground">
                    {tail.bullets.map((bullet) => (
                      <li key={bullet} className="break-words">
                        {bullet}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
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
                              <Badge
                                variant={isNeutralDefault ? "secondary" : "outline"}
                                className={
                                  isNeutralDefault
                                    ? undefined
                                    : "border-emerald-600/30 bg-emerald-500/15 font-semibold text-emerald-700 dark:border-emerald-400/30 dark:text-emerald-300"
                                }
                              >
                                {isNeutralDefault ? "Default" : "Recommended"}
                              </Badge>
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

            {gate.planReview && <PlanDecisions review={gate.planReview} />}

            {parsed.pointsToReport && (
              <p className="text-muted-foreground text-xs">The rest is in the report of this stage.</p>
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

const STAGE_NAMES: Record<string, string> = {
  dataset: "Dataset",
  hypothesis: "Hypothesis",
  experiment_design: "Experiment design",
  execution: "Execution",
  writing: "Writing",
};

/** The platform's word that this stage's result cannot go on yet, and the stage that makes what is missing. */
type SendBackNeed = { target: string; text: string };

function sendBackNeed(
  events: readonly PipelineEnvelope[] | undefined,
  stageRunId: string | null | undefined,
): SendBackNeed | null {
  if (!events?.length || !stageRunId) return null;
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    if (event.type !== "attention.required" || event.payload.stage_run_id !== stageRunId) continue;
    const target = asString(event.payload.target_stage_key);
    if (event.payload.reason !== "next_stage_input_missing" || !target) return null;
    return { target, text: asString(event.payload.text) ?? "" };
  }
  return null;
}

function StageHandoffDialog({
  stageKey,
  projectId,
  runId,
  stageRunId,
  canWrite,
  notice,
  sendBack,
  onResolved,
}: {
  stageKey: StageKey;
  projectId: string;
  runId: string;
  stageRunId: string;
  canWrite: boolean;
  notice?: string | null;
  sendBack: SendBackNeed | null;
  onResolved(): void;
}) {
  const id = useId();
  const [minimized, setMinimized] = useState(false);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const copy = STAGE_COPY[stageKey];
  const targetLabel = sendBack ? (STAGE_NAMES[sendBack.target] ?? sendBack.target) : null;
  const title = targetLabel ? `Send ${copy.label} back to ${targetLabel}` : `Accept ${copy.label}`;

  async function sendBackNow() {
    if (!canWrite || submitting || !sendBack) return;
    setSubmitting(true);
    const trimmed = note.trim();
    const ok = await perform(
      () =>
        fetchRuns.sendBackStage(projectId, runId, stageRunId, {
          target_stage_key: sendBack.target,
          ...(trimmed ? { note: trimmed } : {}),
        }),
      `${copy.label} sent back to ${targetLabel}.`,
    );
    setSubmitting(false);
    if (ok) onResolved();
  }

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
      copy.last
        ? `${copy.label} accepted. The run is finished.`
        : `${copy.label} accepted. Advancing to ${copy.nextLabel}.`,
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
            {sendBack ? (
              <p className="leading-relaxed">
                {sendBack.text ||
                  `${copy.nextLabel} cannot start from this result yet. Send it back to ${targetLabel} to go on.`}
              </p>
            ) : (
              <p className="leading-relaxed">{copy.handoffBody}</p>
            )}
            {notice && (
              <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-amber-900 text-xs leading-relaxed dark:text-amber-200">
                <p className="font-semibold">Engineer note recorded before completion</p>
                <p className="mt-1">{notice}</p>
              </div>
            )}
            {canWrite ? (
              <Field>
                <FieldLabel htmlFor={`${id}-note`} className="text-xs">
                  {copy.last && !targetLabel ? "Optional note" : `Optional note for ${targetLabel ?? copy.nextLabel}`}
                </FieldLabel>
                <Textarea
                  id={`${id}-note`}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  disabled={submitting}
                  maxLength={2000}
                  rows={2}
                  placeholder={targetLabel ? "Add an optional note…" : "Add an optional handoff note…"}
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
            {canWrite &&
              (sendBack ? (
                <Button type="button" disabled={submitting} onClick={() => void sendBackNow()}>
                  {submitting ? "Sending back…" : `Send back to ${targetLabel}`}
                </Button>
              ) : (
                <Button type="button" disabled={submitting} onClick={() => void accept()}>
                  {submitting
                    ? "Accepting…"
                    : copy.last
                      ? "Accept & finish the run"
                      : `Accept & continue to ${copy.nextLabel}`}
                </Button>
              ))}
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
  handoffOnly = false,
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
  /** The stage's own screen answers its gates (the writing studio): only the handoff is asked here. */
  handoffOnly?: boolean;
  onResolved(): void;
}) {
  const effectiveOpenGate = useMemo(
    () => (handoffOnly ? null : (openGate ?? latestOpenGateFromEvents(events, stageKey, stageRunId))),
    [events, openGate, stageKey, stageRunId, handoffOnly],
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
  const sendBack = useMemo(() => sendBackNeed(events, stageRunId), [events, stageRunId]);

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
        sendBack={sendBack}
        onResolved={onResolved}
      />
    );
  }

  return null;
}
