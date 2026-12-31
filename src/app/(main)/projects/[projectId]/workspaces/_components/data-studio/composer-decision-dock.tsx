"use client";

import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";

import { cn } from "cn";
import { ArrowRight, ChevronRight } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import { RunAnswerNotice } from "@/components/run-answer-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { ApprovalSteps } from "./approval-steps";
import { AskBasis, hasBasis, SeveralOptions } from "./ask-basis";
import { ProposedPapers } from "./proposed-papers";
import {
  type DockedDecisionOption,
  type DockedDecisionSpec,
  SheetDecisionPanel,
  SheetGateBody,
} from "./sheet/sheet-decision-panel";
import { dedupeDecisionContext, type SheetHoverPreview } from "./sheet/sheet-model";
import { dswTone } from "./studio-tone";
import {
  type ApprovalRequestItem,
  type AskQuestionItem,
  type ChangeCard,
  type QuestionChoiceChallenge,
  type QuestionChoicePreview,
  stripInternalIdsFromCopy,
  summarizeQuestionRefs,
} from "./timeline-reducer";

const ComposerDockContext = createContext(false);

/** True when `StudioComposer` is rendered inside the unified expanding decision dock. */
export function useComposerDocked(): boolean {
  return useContext(ComposerDockContext);
}

const noopHoverPreview = () => undefined;

const askCounter = (ask: AskQuestionItem) => {
  if (!ask.options.length) return "Reply needed";
  return ask.several ? "Choose all that apply" : "Choose an answer";
};

function actorDisplayName(actor: AskQuestionItem["actor"] | ApprovalRequestItem["actor"], agentLabel: string): string {
  if (actor === "steward") return "Steward";
  if (actor === "critic") return "Skeptic";
  return agentLabel;
}

function normalizeCopyForCompare(text: string | null | undefined): string {
  return (text ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const CORRECTION_FIELD_LABELS: Record<string, string> = {
  text: "Question wording",
  question: "Question wording",
  done_when: "Completion criteria",
  unit: "Unit of analysis",
  population: "Population",
  targets: "Variables",
  threats: "Threats to validity",
  rivals: "Rival explanations",
  family: "Question family",
  kind: "Question kind",
  ceiling: "Claim scope",
};

const VARIABLE_GROUP_LABELS: Record<string, string> = {
  target: "Target",
  y: "Outcome",
  outcome: "Outcome",
  predictors: "Predictors",
  x: "Predictors",
  adjustments: "Adjustments",
  controls: "Controls",
  group: "Group",
  unit: "Unit",
};

function formatCorrectionFieldLabel(key: string): string {
  const lower = key.toLowerCase();
  if (CORRECTION_FIELD_LABELS[lower]) return CORRECTION_FIELD_LABELS[lower];
  return key.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase());
}

function formatVariableGroupLabel(key: string): string {
  const lower = key.toLowerCase();
  return VARIABLE_GROUP_LABELS[lower] ?? key.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase());
}

function isStringArrayRecord(value: unknown): value is Record<string, string[]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return false;
  return entries.every(([, v]) => Array.isArray(v) && v.every((item) => typeof item === "string"));
}

function collectAllStrings(value: unknown): Set<string> {
  const set = new Set<string>();
  if (isStringArrayRecord(value)) {
    for (const arr of Object.values(value)) {
      for (const s of arr) set.add(s);
    }
  } else if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === "string") set.add(item);
    }
  }
  return set;
}

function canonicalizeForDiff(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (isStringArrayRecord(value)) {
    const normalized = Object.keys(value)
      .sort()
      .map((k) => [k, [...value[k]].sort()]);
    return JSON.stringify(normalized);
  }
  if (Array.isArray(value)) return JSON.stringify(value);
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    const sorted = Object.keys(rec)
      .sort()
      .map((k) => [k, rec[k]]);
    return JSON.stringify(sorted);
  }
  return String(value ?? "");
}

function renderCorrectionFieldValue(value: unknown, peerValue: unknown, side: "current" | "proposed"): ReactNode {
  if (typeof value === "string") {
    return <p className="whitespace-pre-wrap text-foreground/95 leading-relaxed [overflow-wrap:anywhere]">{value}</p>;
  }

  if (isStringArrayRecord(value)) {
    const peerItems = collectAllStrings(peerValue);
    return (
      <div className="flex flex-col gap-1.5">
        {Object.entries(value).map(([group, cols]) => (
          <div key={group} className="flex flex-wrap items-center gap-1">
            <span className="mr-0.5 font-medium text-[11px] text-muted-foreground">
              {formatVariableGroupLabel(group)}:
            </span>
            {cols.map((col) => {
              const onlyHere = peerItems.size > 0 && !peerItems.has(col);
              return (
                <code
                  key={`${group}-${col}`}
                  className={cn(
                    "rounded border px-1.5 py-px font-mono text-[11px]",
                    onlyHere && side === "current"
                      ? "border-rose-500/35 bg-rose-500/10 text-rose-800 line-through dark:border-rose-400/35 dark:text-rose-300"
                      : onlyHere && side === "proposed"
                        ? "border-teal-600/35 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                        : "border-border/75 bg-muted/45 text-foreground/90",
                  )}
                >
                  {col}
                </code>
              );
            })}
          </div>
        ))}
      </div>
    );
  }

  if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
    return (
      <ul className="list-disc space-y-1 pl-4 text-foreground/90">
        {value.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    );
  }

  return (
    <pre className="overflow-x-auto rounded-md bg-muted/40 p-2 font-mono text-[11px] text-foreground/85">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

/** What each part of the plan was, and what it becomes. */
function ChangeRows({ changes }: { changes: ChangeCard["changes"] }) {
  return (
    <ul className="flex flex-col gap-2">
      {changes.map((c) => (
        <li key={c.what} className="flex flex-col gap-1 rounded-lg bg-muted/40 px-3 py-2.5 text-xs">
          <span className="font-medium text-foreground">{c.what}</span>
          <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 [overflow-wrap:anywhere]">
            <span className="text-muted-foreground line-through">{c.from}</span>
            <ArrowRight className="size-3 shrink-0 self-center text-muted-foreground" aria-label="becomes" />
            <span className="font-medium text-foreground">{c.to}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function QuestionCorrectionPreviewBlock({
  current,
  proposed,
}: {
  current: string | Record<string, unknown>;
  proposed: string | Record<string, unknown>;
}) {
  if (typeof current === "string" || typeof proposed === "string") {
    return (
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        {(
          [
            ["Current question", current, "current"],
            ["Proposed correction", proposed, "proposed"],
          ] as const
        ).map(([label, value, side]) => (
          <section
            key={label}
            aria-label={label}
            className={cn(
              "flex min-w-0 flex-col gap-2 rounded-xl border p-3.5",
              side === "proposed" ? "border-teal-600/30 bg-teal-500/[0.03] dark:border-teal-400/30" : "bg-background",
            )}
          >
            <h4 className="font-semibold text-foreground text-xs">{label}</h4>
            <p className="whitespace-pre-wrap text-foreground/90 text-xs leading-relaxed [overflow-wrap:anywhere]">
              {typeof value === "string" ? value : JSON.stringify(value, null, 2)}
            </p>
          </section>
        ))}
      </div>
    );
  }

  const allKeys = Array.from(new Set([...Object.keys(current), ...Object.keys(proposed)]));
  const changedKeys = allKeys.filter((k) => canonicalizeForDiff(current[k]) !== canonicalizeForDiff(proposed[k]));
  const unchangedKeys = allKeys.filter((k) => canonicalizeForDiff(current[k]) === canonicalizeForDiff(proposed[k]));
  const primaryKeys = changedKeys.length > 0 ? changedKeys : allKeys;

  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        {(
          [
            ["Current question", current, proposed, "current"],
            ["Proposed correction", proposed, current, "proposed"],
          ] as const
        ).map(([label, value, peer, side]) => (
          <section
            key={label}
            aria-label={label}
            className={cn(
              "flex min-w-0 flex-col gap-2.5 rounded-xl border p-3.5",
              side === "proposed"
                ? "border-teal-600/30 bg-teal-500/[0.03] dark:border-teal-400/30"
                : "border-border/80 bg-background",
            )}
          >
            <div className="flex items-center justify-between gap-2 border-border/60 border-b pb-2">
              <h4 className="font-semibold text-foreground text-xs">{label}</h4>
              {changedKeys.length > 0 && (
                <span
                  className={cn(
                    "font-mono text-[10.5px]",
                    side === "proposed" ? "text-teal-700 dark:text-teal-300" : "text-muted-foreground",
                  )}
                >
                  {changedKeys.length} {changedKeys.length === 1 ? "change" : "changes"}
                </span>
              )}
            </div>
            <dl className="flex flex-col gap-3 text-xs">
              {primaryKeys.map((key) => {
                const entry = value[key];
                if (entry === undefined || entry === null) return null;
                return (
                  <div key={key} className="min-w-0 space-y-1">
                    <dt className="font-mono text-[10.5px] text-muted-foreground uppercase tracking-wider">
                      {formatCorrectionFieldLabel(key)}
                    </dt>
                    <dd className="min-w-0">{renderCorrectionFieldValue(entry, peer[key], side)}</dd>
                  </div>
                );
              })}
            </dl>
          </section>
        ))}
      </div>

      {unchangedKeys.length > 0 && changedKeys.length > 0 && (
        <Collapsible className="group rounded-lg border border-border/75 bg-muted/20 text-xs">
          <CollapsibleTrigger className="flex w-full cursor-pointer text-left outline-none items-center gap-1.5 rounded-lg px-3 py-2 font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            <ChevronRight
              className="size-3.5 shrink-0 transition-transform group-data-[state=open]:rotate-90"
              aria-hidden
            />
            <span>Unchanged fields</span>
            <Badge variant="secondary" className="ml-0.5 h-4.5 px-1.5 font-mono text-[10px]">
              {unchangedKeys.length}
            </Badge>
            <span className="truncate font-normal text-[11px] opacity-80">
              · {unchangedKeys.map(formatCorrectionFieldLabel).join(", ")}
            </span>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <dl className="divide-y divide-border/60 border-border/70 border-t px-3 py-1">
              {unchangedKeys.map((key) => (
                <div key={key} className="grid grid-cols-1 gap-1 py-2 sm:grid-cols-[8.5rem_1fr]">
                  <dt className="font-mono text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    {formatCorrectionFieldLabel(key)}
                  </dt>
                  <dd className="min-w-0 text-muted-foreground">
                    {renderCorrectionFieldValue(proposed[key] ?? current[key], current[key], "proposed")}
                  </dd>
                </div>
              ))}
            </dl>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}

function QuestionEvidence({ refs, challenge }: { refs: string[]; challenge: QuestionChoiceChallenge | null }) {
  const sources = summarizeQuestionRefs(refs);
  const score = challenge?.score;
  if (sources.length === 0 && !score) return null;

  return (
    <div className="flex flex-col gap-1.5">
      {score && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
          {Object.entries({
            Data: score.data,
            Literature: score.literature,
            Testability: score.testable,
            Purpose: score.purpose,
            Novelty: score.novelty,
          }).map(([label, value]) => (
            <span key={label} className="inline-flex items-center gap-1 tabular-nums">
              <span>{label}</span>
              <strong className="font-mono font-semibold text-foreground">{value}/10</strong>
            </span>
          ))}
        </div>
      )}
      {sources.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
          <span className="mr-0.5">Sources:</span>
          {sources.map((source) => (
            <span
              key={source}
              className="rounded border border-border/75 bg-muted/40 px-1.5 py-px text-[10.5px] text-foreground/85"
            >
              {source}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function QuestionChoicePreviewBlock({
  choice,
  parentContext,
}: {
  choice: QuestionChoicePreview;
  parentContext?: string | null;
}) {
  const { proposed, alternatives } = choice;
  const points = proposed.challenge?.points ?? [];
  const scoreWhy = proposed.challenge?.score?.why?.trim() ?? null;
  const showScoreWhy =
    Boolean(scoreWhy) && normalizeCopyForCompare(scoreWhy) !== normalizeCopyForCompare(parentContext);

  return (
    <div className="flex min-w-0 flex-col gap-2 text-xs leading-relaxed">
      <div className="flex flex-col gap-2 rounded-xl border border-teal-600/25 bg-background p-3.5 dark:border-teal-400/25">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline" className="border-teal-600/25 bg-teal-500/10 text-teal-800 dark:text-teal-300">
            Proposed primary question
          </Badge>
          {proposed.family && (
            <Badge variant="secondary" className="capitalize">
              {proposed.family}
            </Badge>
          )}
          {proposed.ceiling && (
            <Badge variant="outline" className="capitalize">
              {proposed.ceiling}
            </Badge>
          )}
          {proposed.papersCount > 0 && (
            <Badge variant="outline">
              {proposed.papersCount} {proposed.papersCount === 1 ? "study" : "studies"}
            </Badge>
          )}
        </div>
        <p className="font-semibold text-foreground text-sm leading-snug">{proposed.text}</p>
        {showScoreWhy && <p className="text-muted-foreground leading-relaxed">{scoreWhy}</p>}
        <QuestionEvidence refs={proposed.refs} challenge={proposed.challenge} />
      </div>

      {points.length > 0 && (
        <Collapsible className="group rounded-lg border border-amber-500/30 bg-amber-500/[0.04]">
          <CollapsibleTrigger className="flex w-full cursor-pointer text-left outline-none items-center gap-1.5 rounded-lg px-3 py-2 font-medium text-amber-950 focus-visible:ring-2 focus-visible:ring-ring dark:text-amber-100">
            <ChevronRight
              className="size-3.5 shrink-0 text-amber-700 transition-transform group-data-[state=open]:rotate-90 dark:text-amber-300"
              aria-hidden
            />
            <span>Key concerns</span>
            <Badge
              variant="outline"
              className="ml-0.5 h-4.5 border-amber-500/35 bg-amber-500/10 px-1.5 font-mono text-[10px] text-amber-800 dark:text-amber-300"
            >
              {points.length}
            </Badge>
            <span className="min-w-0 flex-1 truncate font-normal text-[11px] text-muted-foreground">
              · {points[0]?.text}
            </span>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ol className="divide-y divide-border/60 border-amber-500/20 border-t px-3 py-1">
              {points.map((point, index) => (
                <li key={point.text} className="flex items-start gap-2 py-2 text-foreground/90">
                  <span className="mt-0.5 grid size-4.5 shrink-0 place-items-center rounded-full bg-amber-500/15 font-mono font-semibold text-[10px] text-amber-900 tabular-nums dark:text-amber-200">
                    {index + 1}
                  </span>
                  <span className="min-w-0 leading-relaxed">{point.text}</span>
                </li>
              ))}
            </ol>
          </CollapsibleContent>
        </Collapsible>
      )}

      {alternatives.length > 0 && (
        <Collapsible className="group rounded-lg border bg-muted/20">
          <CollapsibleTrigger className="flex w-full cursor-pointer text-left outline-none items-center gap-1.5 rounded-lg px-3 py-2 font-medium focus-visible:ring-2 focus-visible:ring-ring">
            <ChevronRight
              className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-90"
              aria-hidden
            />
            <span>Other open questions</span>
            <Badge variant="secondary" className="ml-0.5 h-4.5 px-1.5 font-mono text-[10px]">
              {alternatives.length}
            </Badge>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="divide-y border-t">
              {alternatives.map((alt) => (
                <li key={alt.id} className="flex min-w-0 flex-col gap-2 p-3">
                  <p className="font-medium">
                    {alt.text}
                    {alt.papersCount > 0 && (
                      <Badge className="ml-1" variant="outline">
                        {alt.papersCount} {alt.papersCount === 1 ? "study" : "studies"}
                      </Badge>
                    )}
                  </p>
                  {alt.whyNot && <p className="text-muted-foreground">{alt.whyNot}</p>}
                  <QuestionEvidence refs={alt.refs} challenge={alt.challenge} />
                </li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}

      {choice.untakenPapersCount > 0 && (
        <p className="font-mono text-[10.5px] text-muted-foreground">
          {choice.untakenPapersCount} kept {choice.untakenPapersCount === 1 ? "study is" : "studies are"} not yet
          covered by any open question.
        </p>
      )}
    </div>
  );
}

/**
 * Unified bottom composer shell that expands smoothly upward whenever the agent
 * asks the user a question, requests approval, or surfaces a phase decision.
 *
 * The decision tray and the composer share one continuous framed container so
 * picking an option or typing a free-text reply below feels like a single control.
 */
export function ComposerDecisionDock({
  agentLabel = "Data agent",
  questionWorkflow = false,
  activeDecision,
  openAsk,
  openApproval,
  approveSays,
  skepticNote,
  gateNote,
  canWrite,
  submittingCallId,
  setupChat = false,
  inCanvas = false,
  reviewStep,
  selectedOptionId,
  onSelectOption,
  onHoverPreview,
  onAnswerAsk,
  onDecideApproval,
  composer,
}: {
  agentLabel?: string;
  questionWorkflow?: boolean;
  activeDecision: DockedDecisionSpec | null;
  openAsk: AskQuestionItem | null;
  openApproval: ApprovalRequestItem | null;
  /** What approving does, when it does more than apply the change. */
  approveSays?: string | null;
  skepticNote?: string | null;
  /** Why this gate is here now, when it is not plain from the gate itself. */
  gateNote?: string | null;
  canWrite: boolean;
  submittingCallId: string | null;
  setupChat?: boolean;
  inCanvas?: boolean;
  reviewStep?: string;
  selectedOptionId?: string;
  onSelectOption?: (value: string) => void;
  onHoverPreview?: (preview: SheetHoverPreview | null) => void;
  onAnswerAsk: (
    callId: string,
    payload: { response: "choose" | "answer" | "clarify"; answer: string } | { response: "delegate" | "defer" },
  ) => void;
  onDecideApproval: (input: { callId: string; approve: boolean; rejectReason?: string }) => void;
  composer: ReactNode;
}) {
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [customAnswer, setCustomAnswer] = useState({ id: "", text: "" });
  const [several, setSeveral] = useState<{ id: string; chosen: string[] }>({ id: "", chosen: [] });

  const fallbackApprovalId = !activeDecision && !openAsk ? (openApproval?.callId ?? null) : null;
  useEffect(() => {
    void fallbackApprovalId;
    setRejecting(false);
    setRejectReason("");
  }, [fallbackApprovalId]);

  const resolvedDecision = useMemo<DockedDecisionSpec | null>(() => {
    if (activeDecision) return activeDecision;

    if (openAsk) {
      const submitting = submittingCallId === openAsk.callId;
      const allowsDelegate = openAsk.responses.includes("delegate");
      const allowsDefer = openAsk.responses.includes("defer");
      const cleanAskQuestion = stripInternalIdsFromCopy(openAsk.question) || openAsk.question;
      const cleanContextSeen = openAsk.contextSeen ? stripInternalIdsFromCopy(openAsk.contextSeen) : null;
      const cleanExplanation = openAsk.explanation ? stripInternalIdsFromCopy(openAsk.explanation) : null;
      const opts: DockedDecisionOption[] = openAsk.options.map((opt, idx) => ({
        id: `ask-opt-${idx}`,
        label: stripInternalIdsFromCopy(opt.label) || opt.label,
        consequence: opt.consequence ? stripInternalIdsFromCopy(opt.consequence) : undefined,
        recommended: opt.recommended,
        onPick: () => onAnswerAsk(openAsk.callId, { response: "choose", answer: opt.label }),
      }));
      const inlineAnswer = questionWorkflow && openAsk.responses.includes("answer");
      const answerText = customAnswer.id === openAsk.callId ? customAnswer.text : "";
      const chosen =
        several.id === openAsk.callId
          ? several.chosen
          : openAsk.options.flatMap((o) => (o.recommended ? [o.label] : []));
      const manyOptions = openAsk.several ? (
        <SeveralOptions
          options={openAsk.options}
          chosen={chosen}
          disabled={!canWrite || submitting}
          onChange={(next) => setSeveral({ id: openAsk.callId, chosen: next })}
          onSend={() => onAnswerAsk(openAsk.callId, { response: "choose", answer: chosen.join("; ") })}
        />
      ) : undefined;

      return {
        id: openAsk.callId,
        kicker: `${actorDisplayName(openAsk.actor, agentLabel)} asks you`,
        counter: reviewStep ? askCounter(openAsk) : undefined,
        question: cleanAskQuestion,
        context: dedupeDecisionContext(cleanAskQuestion, cleanContextSeen, cleanExplanation),
        extraControls: hasBasis(openAsk) ? <AskBasis ask={openAsk} /> : undefined,
        options: manyOptions ? [] : opts,
        optionInput: inlineAnswer ? (
          <>
            {manyOptions}
            <form
              className="flex min-w-0 items-center gap-2.5 rounded-xl border bg-card px-2.5 py-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (canWrite && !submitting && answerText.trim()) {
                  onAnswerAsk(openAsk.callId, { response: "answer", answer: answerText.trim() });
                }
              }}
            >
              {!manyOptions && (
                <span
                  className={cn(
                    "grid size-5 shrink-0 place-items-center rounded-md border font-mono text-[11px]",
                    dswTone.analysis,
                  )}
                  aria-hidden="true"
                >
                  {opts.length + 1}
                </span>
              )}
              <Input
                aria-label="Your answer"
                placeholder="Type your own answer…"
                value={answerText}
                disabled={!canWrite || submitting}
                className="border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
                onChange={(event) => setCustomAnswer({ id: openAsk.callId, text: event.target.value })}
              />
              <Button type="submit" size="sm" disabled={!canWrite || submitting || !answerText.trim()}>
                Send
              </Button>
            </form>
          </>
        ) : (
          manyOptions
        ),
        hint: manyOptions
          ? "Choose all that apply"
          : opts.length > 0
            ? inCanvas
              ? `Keys 1–${Math.min(opts.length, 9)}`
              : `Keys 1–${Math.min(opts.length, 9)} or reply below`
            : "Reply below",
        submitting,
        footerActions:
          allowsDelegate || allowsDefer ? (
            <>
              {allowsDelegate && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={!canWrite || submitting}
                  title={openAsk.safeDefault ? `Safe default: ${openAsk.safeDefault}` : undefined}
                  onClick={() => onAnswerAsk(openAsk.callId, { response: "delegate" })}
                >
                  I don&apos;t know
                </Button>
              )}
              {allowsDefer && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={!canWrite || submitting}
                  onClick={() => onAnswerAsk(openAsk.callId, { response: "defer" })}
                >
                  Later
                </Button>
              )}
            </>
          ) : undefined,
      };
    }

    if (openApproval) {
      const submitting = submittingCallId === openApproval.callId;
      const isBudget = openApproval.reason === "budget";
      const rawQuestion = isBudget ? "Turn paused: project budget reached" : openApproval.title;
      const question = stripInternalIdsFromCopy(rawQuestion) || rawQuestion;
      const change = openApproval.preview?.change;
      const why = change?.why ?? openApproval.why;
      const cleanWhy = why ? stripInternalIdsFromCopy(why) : null;

      const opts: DockedDecisionOption[] = [
        {
          id: "approve",
          label: isBudget ? "Continue" : "Approve",
          consequence: isBudget
            ? "Resume the agent turn"
            : (change?.approve ?? approveSays ?? "Apply this change and continue"),
          recommended: change
            ? change.recommended === "approve"
            : questionWorkflow
              ? openApproval.recommended === true
              : true,
          onPick: () =>
            onDecideApproval({
              callId: openApproval.callId,
              approve: true,
            }),
        },
        {
          id: "reject",
          label: rejecting ? "Confirm reject" : "Reject",
          consequence: rejecting
            ? "Reject and tell the agent why"
            : (change?.decline ?? "Keep the current state unchanged"),
          recommended: change?.recommended === "decline",
          tone: "destructive",
          onPick: () => {
            if (!rejecting) {
              setRejecting(true);
              return;
            }
            onDecideApproval({
              callId: openApproval.callId,
              approve: false,
              rejectReason: rejectReason.trim() || undefined,
            });
          },
        },
      ];

      const hasPhasePreview = Boolean(openApproval.preview?.fromPhase && openApproval.preview?.toPhase);
      const questionChoice = openApproval.preview?.questionChoice;
      const correction = questionWorkflow ? openApproval.preview?.questionCorrection : undefined;
      const papers = openApproval.preview?.papers ?? [];
      const steps = openApproval.preview?.steps ?? [];
      const hasBudgetInfo = isBudget && (openApproval.doneList.length > 0 || openApproval.nextTitle);
      const hasExtra =
        rejecting ||
        Boolean(change) ||
        hasPhasePreview ||
        Boolean(questionChoice) ||
        Boolean(correction) ||
        papers.length > 0 ||
        steps.length > 0 ||
        hasBudgetInfo;

      const resolvedContext = dedupeDecisionContext(question, cleanWhy ?? questionChoice?.reason ?? null);
      const normContext = normalizeCopyForCompare(resolvedContext);
      const filteredMetrics = (openApproval.preview?.metrics ?? []).filter((metric) => {
        if (!normContext) return true;
        const labelLower = metric.label.trim().toLowerCase();
        if (labelLower !== "reason" && labelLower !== "why" && labelLower !== "rationale") return true;
        const normVal = normalizeCopyForCompare(metric.value);
        return Boolean(normVal) && normVal !== normContext && !normContext.includes(normVal);
      });

      return {
        id: openApproval.callId,
        kicker: `${actorDisplayName(openApproval.actor, agentLabel)} asks you`,
        counter: isBudget ? "Budget pause" : "Approval needed",
        question,
        context: resolvedContext,
        metrics: filteredMetrics,
        options: opts,
        submitting,
        extraControls: hasExtra ? (
          <div className="flex flex-col gap-2">
            {hasPhasePreview && openApproval.preview?.fromPhase && openApproval.preview?.toPhase && (
              <div className="flex flex-wrap items-center gap-1.5 font-medium text-foreground text-xs">
                <Badge variant="secondary" className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">
                  {openApproval.preview.fromPhase}
                </Badge>
                <ArrowRight className="size-3 text-muted-foreground" aria-hidden="true" />
                <Badge variant="secondary" className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">
                  {openApproval.preview.toPhase}
                </Badge>
              </div>
            )}
            {change && <ChangeRows changes={change.changes} />}
            {questionChoice && <QuestionChoicePreviewBlock choice={questionChoice} parentContext={resolvedContext} />}
            {correction && (
              <QuestionCorrectionPreviewBlock current={correction.current} proposed={correction.proposed} />
            )}
            {steps.length > 0 && <ApprovalSteps steps={steps} />}
            {papers.length > 0 && <ProposedPapers papers={papers} />}
            {hasBudgetInfo && (
              <div className="flex flex-col gap-0.5 rounded-lg bg-muted/40 p-2 text-xs">
                {openApproval.doneList.length > 0 && (
                  <p className="text-muted-foreground">Done so far: {openApproval.doneList.join(", ")}</p>
                )}
                {openApproval.nextTitle && (
                  <p className="font-medium text-foreground">Next: {openApproval.nextTitle}</p>
                )}
              </div>
            )}
            {rejecting && (
              <Textarea
                rows={2}
                autoFocus={Boolean(reviewStep) || Boolean(questionChoice)}
                value={rejectReason}
                disabled={!canWrite || submitting}
                maxLength={4000}
                placeholder="Optional reason for rejecting…"
                aria-label="Reason for rejecting"
                onChange={(event) => setRejectReason(event.target.value)}
                className="max-h-36 min-h-[56px] resize-y bg-background px-3 py-2 text-xs leading-relaxed"
              />
            )}
          </div>
        ) : undefined,
        footerActions: rejecting ? (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => {
              setRejecting(false);
              setRejectReason("");
            }}
          >
            Cancel reject
          </Button>
        ) : undefined,
      };
    }

    return null;
  }, [
    questionWorkflow,
    agentLabel,
    approveSays,
    reviewStep,
    activeDecision,
    canWrite,
    customAnswer,
    inCanvas,
    onAnswerAsk,
    onDecideApproval,
    openApproval,
    openAsk,
    several,
    rejectReason,
    rejecting,
    submittingCallId,
  ]);

  const reducedMotion = useReducedMotion();
  const hasDockedDecision = resolvedDecision !== null;
  const showDecisionComposer =
    Boolean(composer) &&
    (!inCanvas || (resolvedDecision?.options.length ?? 0) === 0) &&
    !(questionWorkflow && !activeDecision && Boolean(openAsk?.responses.includes("answer")));

  return (
    <ComposerDockContext.Provider value={hasDockedDecision}>
      <div
        data-composer-dock={hasDockedDecision ? "expanded" : "compact"}
        className={cn(
          inCanvas ? "mx-auto min-h-0 w-full max-w-4xl flex-1" : "max-h-[75%] shrink-0",
          hasDockedDecision && "flex min-h-0 flex-col",
          hasDockedDecision && !inCanvas && "bg-background px-3 pt-1.5 pb-3",
          hasDockedDecision && setupChat && "bg-transparent px-4 pb-4",
          hasDockedDecision && !inCanvas && process.env.NODE_ENV !== "production" && "max-md:pb-16",
        )}
      >
        <AnimatePresence mode="wait" initial={false}>
          {resolvedDecision ? (
            <motion.div
              key="dock-decision-shell"
              id={`decision-${resolvedDecision.id}`}
              tabIndex={-1}
              initial={reducedMotion ? false : { opacity: 0, y: 12, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.985 }}
              transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
              className={
                inCanvas
                  ? "flex min-h-0 flex-1 flex-col overflow-hidden outline-none"
                  : "flex min-h-0 flex-col overflow-y-auto rounded-2xl border border-amber-500/55 bg-card shadow-sm ring-1 ring-amber-500/20 transition-[border-color,box-shadow] focus-within:border-amber-500/75 dark:border-amber-400/45 dark:ring-amber-400/20"
              }
            >
              {gateNote && openApproval && (
                <p className="border-amber-500/30 border-b bg-amber-500/10 px-4 py-2 text-foreground text-xs">
                  {gateNote}
                </p>
              )}
              {skepticNote && (
                <p className="border-b border-border/60 bg-muted/30 px-4 py-1.5 text-[11.5px] text-muted-foreground">
                  <strong className="font-semibold text-foreground">Skeptic · </strong>
                  {skepticNote}
                </p>
              )}
              <RunAnswerNotice className="shrink-0 border-border/60 border-b px-4 py-1.5" />
              {activeDecision && !setupChat ? (
                <div
                  className={cn(
                    "flex min-h-0 flex-col [overflow-wrap:anywhere]",
                    showDecisionComposer ? "max-h-[48dvh]" : "flex-1",
                  )}
                >
                  <SheetGateBody
                    key={activeDecision.id}
                    selectedOptionId={selectedOptionId}
                    onSelectOption={onSelectOption}
                    header={
                      <div className="flex flex-col gap-1">
                        <span className="text-xs text-muted-foreground">
                          {activeDecision.kicker}
                          {activeDecision.counter && " · " + activeDecision.counter}
                        </span>
                        <h3 id="sheet-decision-title" className="font-medium text-sm">
                          {activeDecision.question}
                        </h3>
                      </div>
                    }
                    decision={activeDecision}
                    canWrite={canWrite}
                    onHoverPreview={onHoverPreview ?? noopHoverPreview}
                  />
                </div>
              ) : (
                <SheetDecisionPanel
                  reviewStep={reviewStep}
                  expandedReview={
                    Boolean(reviewStep) ||
                    Boolean(inCanvas && fallbackApprovalId && openApproval?.preview?.questionChoice)
                  }
                  pinOptions={Boolean(fallbackApprovalId)}
                  hideMinimize={inCanvas}
                  docked
                  decision={resolvedDecision}
                  canWrite={canWrite}
                  onHoverPreview={onHoverPreview ?? noopHoverPreview}
                />
              )}
              {showDecisionComposer && <div className="shrink-0 border-t border-border/75 bg-card">{composer}</div>}
            </motion.div>
          ) : (
            <motion.div
              key="dock-composer-only"
              initial={reducedMotion ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0 }}
              transition={{ duration: 0.16 }}
            >
              {composer}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </ComposerDockContext.Provider>
  );
}
