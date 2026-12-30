"use client";

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  EyeOff,
  FastForward,
  Gavel,
  Handshake,
  Lock,
  Play,
  RefreshCw,
  ShieldAlert,
  Swords,
} from "lucide-react";
import { motion } from "motion/react";

import { useRunAnswerGate } from "@/components/run-answer-gate";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Field, FieldLabel } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { isDataRunMismatch, useDataRunScope } from "@/hooks/use-data-run-scope";
import { invalidateDswWorkspace } from "@/hooks/use-dsw-workflow";
import {
  type CritiqueAnswer,
  type CritiqueDisagreement,
  type CritiqueResponse,
  dswFindingsCoverageCardsCritique,
} from "@/lib/api/services/dsw";

import { AgentAvatar } from "../../../../../_components/run-studio/run-bits";
import { WorkspaceAskButton } from "../../../workspace-ask";
import type { StudioInlineError } from "../../data-studio-errors";
import { StudioErrorAlert } from "../../studio-error-alert";
import { dswTone } from "../../studio-tone";
import { describeDiagnoseError, formatDisagreementKind, isUnanswered, summarizeCritique } from "./diagnose-model";

const ANSWERS: { value: CritiqueAnswer; label: string; hint: string }[] = [
  { value: "disagree", label: "Disagree", hint: "The review is wrong here. Say what it missed." },
  {
    value: "limit",
    label: "Keep as a limitation",
    hint: "The review is right. It goes with the data as a limitation.",
  },
  { value: "fixed", label: "It is fixed", hint: "Say what repaired it. The reviewer checks when it reads again." },
];

const ANSWERED: Record<string, string> = {
  fixed: "Said to be fixed",
  limit: "Kept as a limitation",
  disagree: "Disagreed",
  mentioned: "Mentioned since",
};

function StatusPill({ tone, children }: { tone: string; children: ReactNode }) {
  return (
    <Badge variant="outline" className={cn("shrink-0 text-[10px]", tone)}>
      {children}
    </Badge>
  );
}

function DisagreementStatusPill({ disagreement }: { disagreement: CritiqueDisagreement }) {
  const point = disagreement.point;
  if (disagreement.status === "unreproduced")
    return <StatusPill tone="text-muted-foreground">Not reproduced</StatusPill>;
  if (!point) return <StatusPill tone="text-muted-foreground">Rejected by guardrail</StatusPill>;
  if (point.closed)
    return (
      <StatusPill tone={dswTone.complete}>
        <Check className="mr-1 size-3" aria-hidden="true" />
        Closed by the reviewer
      </StatusPill>
    );
  if (isUnanswered(disagreement)) {
    if (point.closed === false) return <StatusPill tone={dswTone.attention}>Not fixed yet</StatusPill>;
    return (
      <StatusPill tone={dswTone.attention}>
        {point.level === "blocks" ? "Holds the handoff" : "Needs an answer"}
      </StatusPill>
    );
  }
  if (point.answer) return <StatusPill tone={dswTone.complete}>{ANSWERED[point.answer]}</StatusPill>;
  return <StatusPill tone="text-muted-foreground">Minor</StatusPill>;
}

function renderInlineFormatted(text: string): ReactNode[] {
  // Turn inline `column_name` backticks into crisp code pills and highlight standalone numbers/ratios.
  const segments = text.split(/(`[^`]+`)/g);
  return segments.map((seg, i) => {
    if (seg.startsWith("`") && seg.endsWith("`") && seg.length > 2) {
      return (
        <code
          key={`code-${i}-${seg}`}
          className="mx-0.5 rounded border border-border/80 bg-muted/60 px-1.5 py-px font-mono text-[11px] text-foreground"
        >
          {seg.slice(1, -1)}
        </code>
      );
    }
    const parts = seg.split(/(\b\d+(?:\.\d+)?(?:\s*(?:of|\/)\s*\d+(?:\.\d+)?)?%?)/g);
    return parts.map((part, j) =>
      /^\d/.test(part) ? (
        <strong key={`num-${i}-${j}-${part}`} className="font-mono font-semibold text-foreground tabular-nums">
          {part}
        </strong>
      ) : (
        part
      ),
    );
  });
}

function parseComparisonSummary(raw: string): { lead: string | null; bullets: string[]; takeaway: string | null } {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  let lead: string | null = null;
  const bullets: string[] = [];
  const trailing: string[] = [];
  for (const line of lines) {
    if (/^[-*•]\s+/.test(line)) {
      bullets.push(line.replace(/^[-*•]\s+/, "").trim());
    } else if (bullets.length === 0 && !lead) {
      lead = line;
    } else {
      trailing.push(line);
    }
  }
  return {
    lead,
    bullets,
    takeaway: trailing.length > 0 ? trailing.join(" ") : null,
  };
}

function classifyBlindFinding(name: string, reason: string): { label: string; tone: string } {
  const haystack = `${name} ${reason}`.toLowerCase();
  if (/leak|timing|after|consequence|post-decision/.test(haystack)) {
    return {
      label: "Leakage risk",
      tone: "border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-200",
    };
  }
  if (/duplicat/.test(haystack)) {
    return {
      label: "Duplicates",
      tone: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200",
    };
  }
  if (/cluster|repeat|unit|group|depend/.test(haystack)) {
    return {
      label: "Clustered unit",
      tone: "border-indigo-500/30 bg-indigo-500/10 text-indigo-800 dark:text-indigo-200",
    };
  }
  if (/missing|null|mcar|mar|mnar|imput/.test(haystack)) {
    return {
      label: "Missing data",
      tone: "border-sky-500/30 bg-sky-500/10 text-sky-800 dark:text-sky-200",
    };
  }
  return {
    label: "Audit note",
    tone: "border-border bg-muted/60 text-muted-foreground",
  };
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

/** What the Data agent says to the point, or null when it said nothing. */
function getAssistantDefenseText(disagreement: CritiqueDisagreement): string | null {
  const { point, reason } = disagreement;
  if (point) {
    if (!point.answer || point.by === "the researcher") return null;
    const said = ANSWERED[point.answer] ?? "Answered";
    return point.reason ? `${said}: ${point.reason}` : `${said}.`;
  }
  const raw = reason?.trim();
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : null;
}

function StreamedDebateText({ text, streaming, onDone }: { text: string; streaming: boolean; onDone?: () => void }) {
  const [shownCount, setShownCount] = useState(() => (streaming ? 0 : text.length));
  const doneRef = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (!streaming) {
      setShownCount(text.length);
      doneRef.current = true;
      return;
    }
    setShownCount(0);
    doneRef.current = false;
    if (text.length === 0) {
      doneRef.current = true;
      onDoneRef.current?.();
      return;
    }
    // Pace so short texts (~50 chars) take ~450ms and long paragraphs (~320 chars) take ~1.7s.
    const stepChars = Math.max(4, Math.ceil(text.length / 48));
    const timer = window.setInterval(() => {
      setShownCount((current) => {
        const next = Math.min(text.length, current + stepChars);
        if (next >= text.length && !doneRef.current) {
          doneRef.current = true;
          window.clearInterval(timer);
          window.setTimeout(() => onDoneRef.current?.(), 180);
        }
        return next;
      });
    }, 30);
    return () => window.clearInterval(timer);
  }, [text, streaming]);

  const visible = streaming ? text.slice(0, shownCount) : text;
  const stillTyping = streaming && shownCount < text.length;

  return (
    <>
      {visible}
      {stillTyping && (
        <span
          aria-hidden="true"
          className="ml-0.5 inline-block h-[1em] w-[2px] translate-y-[2px] animate-pulse rounded-full bg-current opacity-70"
        />
      )}
    </>
  );
}

type DebateStreamPhase = "critic" | "assistant" | "done";
type DisagreementFilter = "all" | "open" | "decided" | "other";

function DisagreementCard({
  disagreement,
  index,
  projectId,
  workspaceId,
  datasetId,
  canWrite,
  critiqueDone,
  streamPhase,
  padded,
  onCriticStreamDone,
  onAssistantStreamDone,
  cardRef,
  onErrorAction,
}: {
  disagreement: CritiqueDisagreement;
  index: number;
  projectId: string;
  workspaceId: string;
  datasetId?: string | null;
  canWrite: boolean;
  critiqueDone: boolean;
  streamPhase: DebateStreamPhase;
  padded: boolean;
  onCriticStreamDone?: () => void;
  onAssistantStreamDone?: () => void;
  cardRef?: (el: HTMLDivElement | null) => void;
  onErrorAction: (action: { kind: string }) => void;
}) {
  const getDataRunId = useDataRunScope();
  const gate = useRunAnswerGate();
  const queryClient = useQueryClient();
  const [choice, setChoice] = useState<CritiqueAnswer>("disagree");
  const [answering, setAnswering] = useState(false);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [inlineError, setInlineError] = useState<StudioInlineError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const criticCited = summarizeEvidence(disagreement.critic_evidence);
  const assistantCited = summarizeEvidence(disagreement.assistant_evidence);
  const point = disagreement.point;
  const defenseText = getAssistantDefenseText(disagreement);
  const byPerson = Boolean(point?.answer) && point?.by === "the researcher";
  const waits = isUnanswered(disagreement);
  const mayAnswer = canWrite && critiqueDone && Boolean(point) && !point?.closed;
  // the assistant answers most points; a person's answer stands over it
  const canDecide = mayAnswer && (waits || answering);
  const showAssistant = (streamPhase === "assistant" || streamPhase === "done") && defenseText !== null;
  const isCardStreaming = streamPhase !== "done";
  // a point the Data agent said nothing to: the playback goes on to the next
  const silent = streamPhase === "assistant" && defenseText === null;
  const onSilent = useRef(onAssistantStreamDone);
  onSilent.current = onAssistantStreamDone;
  useEffect(() => {
    if (silent) onSilent.current?.();
  }, [silent]);

  const handleDecide = async () => {
    if (!canDecide || submitting || !reason.trim()) return;
    if (!(await gate.confirm(`your answer to this point of the review`))) return;
    setSubmitting(true);
    setInlineError(null);
    setNotice(null);
    try {
      await dswFindingsCoverageCardsCritique.decideDisagreement(
        projectId,
        workspaceId,
        index,
        {
          answer: choice,
          reason: reason.trim(),
        },
        getDataRunId(projectId, workspaceId),
      );
      setNotice("Your answer is recorded.");
      setAnswering(false);
      setReason("");
      await invalidateDswWorkspace(queryClient, projectId, workspaceId);
    } catch (error) {
      if (isDataRunMismatch(error)) return;
      setInlineError(describeDiagnoseError(error, { area: "decision", projectId, datasetId }));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <motion.div
      ref={cardRef}
      data-review-index={index}
      tabIndex={-1}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
      className={cn(
        "flex flex-col gap-3 py-3.5 text-xs transition-colors duration-300",
        padded && "px-4",
        isCardStreaming && (streamPhase === "critic" ? "bg-orange-500/[0.035]" : "bg-indigo-500/[0.035]"),
      )}
    >
      {/* Flat Turn 1: Independent Critic */}
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
        <div className="flex flex-col items-center">
          <AgentAvatar agent="skeptic" size="md" />
          {showAssistant && <span className="mt-1.5 w-px flex-1 bg-border/80" aria-hidden />}
        </div>

        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span className="font-semibold text-foreground text-xs">Critic</span>
              <span className="text-muted-foreground">·</span>
              <span className="font-medium text-foreground/90 text-xs">
                {formatDisagreementKind(disagreement.kind)}
              </span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                #{String(index + 1).padStart(2, "0")}
              </span>
              {criticCited && <span className="text-[11px] text-muted-foreground">· {criticCited}</span>}
              {streamPhase === "critic" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-orange-500/12 px-2 py-0.5 font-medium text-[10px] text-orange-700 dark:text-orange-300">
                  <span className="size-1.5 animate-pulse rounded-full bg-orange-500" aria-hidden />
                  Speaking
                </span>
              )}
            </div>

            {streamPhase === "done" && (
              <div className="flex shrink-0 items-center gap-1.5">
                <DisagreementStatusPill disagreement={disagreement} />
                <WorkspaceAskButton
                  focus={{
                    kind: "objection",
                    label: `${formatDisagreementKind(disagreement.kind)} #${String(index + 1).padStart(2, "0")}`,
                    detail: disagreement.text.slice(0, 140),
                  }}
                />
              </div>
            )}
          </div>

          <p className="max-w-3xl text-[13px] text-foreground/95 leading-relaxed [overflow-wrap:anywhere]">
            <StreamedDebateText
              text={disagreement.text}
              streaming={streamPhase === "critic"}
              onDone={onCriticStreamDone}
            />
          </p>

          {streamPhase !== "critic" && point && [point.where, point.harm].some(Boolean) && (
            <dl className="flex max-w-3xl flex-col gap-0.5 text-muted-foreground text-xs leading-relaxed">
              {point.where && (
                <div>
                  <dt className="inline">Where: </dt>
                  <dd className="inline">{point.where}</dd>
                </div>
              )}
              {point.harm && (
                <div>
                  <dt className="inline">What it could mislead: </dt>
                  <dd className="inline">{point.harm}</dd>
                </div>
              )}
            </dl>
          )}

          {streamPhase !== "critic" && disagreement.unsourced_numbers && disagreement.unsourced_numbers.length > 0 && (
            <div className="mt-1 flex items-start gap-1.5 border-amber-500/70 border-l-2 py-0.5 pl-2.5 text-[11px] text-amber-900 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>
                Numbers not backed by cited evidence:{" "}
                <code className="font-mono">{disagreement.unsourced_numbers.join(", ")}</code>
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Flat Turn 2: Data agent response */}
      {showAssistant && (
        <motion.div
          initial={{ opacity: 0, y: 5 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="grid grid-cols-[auto_minmax(0,1fr)] gap-3"
        >
          <div className="flex flex-col items-center">
            <AgentAvatar agent="methodologist" size="md" />
            {streamPhase === "done" && (byPerson || canDecide) && (
              <span className="mt-1.5 w-px flex-1 bg-border/80" aria-hidden />
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-foreground text-xs">Data agent</span>
              <span className="text-[11px] text-muted-foreground">replied</span>
              {assistantCited && <span className="text-[11px] text-muted-foreground">· {assistantCited}</span>}
              {streamPhase === "assistant" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/12 px-2 py-0.5 font-medium text-[10px] text-indigo-700 dark:text-indigo-300">
                  <span className="size-1.5 animate-pulse rounded-full bg-indigo-500" aria-hidden />
                  Replying
                </span>
              )}
            </div>
            <p className="max-w-3xl text-muted-foreground text-xs leading-relaxed [overflow-wrap:anywhere]">
              <StreamedDebateText
                text={defenseText ?? ""}
                streaming={streamPhase === "assistant"}
                onDone={onAssistantStreamDone}
              />
            </p>
          </div>
        </motion.div>
      )}

      {/* Flat Turn 3: the person's answer */}
      {streamPhase === "done" && byPerson && point?.answer && (
        <motion.div
          initial={{ opacity: 0, y: 5 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="grid grid-cols-[auto_minmax(0,1fr)] gap-3"
        >
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-teal-500/15 text-teal-700 dark:text-teal-300">
            <Gavel className="size-3.5" aria-hidden="true" />
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="font-semibold text-teal-800 text-xs dark:text-teal-300">
              Your team: {ANSWERED[point.answer]}
            </span>
            <p className="max-w-3xl text-foreground/90 leading-relaxed [overflow-wrap:anywhere]">{point.reason}</p>
          </div>
        </motion.div>
      )}

      {streamPhase === "done" && point?.why && (
        <p className="pl-10 text-muted-foreground text-xs leading-relaxed">
          {point.closed ? "The reviewer read it again and closed it" : "The reviewer read it again and it still stands"}
          : {point.why}
        </p>
      )}

      {streamPhase === "done" && mayAnswer && !canDecide && (
        <div className="flex justify-end">
          <Button type="button" size="xs" variant="ghost" onClick={() => setAnswering(true)}>
            {byPerson ? "Change the answer" : "Answer it yourself"}
          </Button>
        </div>
      )}

      {notice && (
        <p role="status" className="pl-10 text-teal-700 text-xs dark:text-teal-300">
          {notice}
        </p>
      )}

      {inlineError && (
        <div className="pl-10">
          <StudioErrorAlert error={inlineError} onAction={onErrorAction} />
        </div>
      )}

      {/* Flat Turn 3: Interactive ruling form when open */}
      {streamPhase === "done" && canDecide && (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 pt-0.5">
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
            <Gavel className="size-3.5" aria-hidden="true" />
          </span>
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <span className="font-semibold text-foreground text-xs">Your answer</span>
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                spacing={0}
                value={choice}
                onValueChange={(value) => {
                  const picked = ANSWERS.find((o) => o.value === value);
                  if (picked) setChoice(picked.value);
                }}
                aria-label={`Answer to point ${index + 1}`}
                className="w-fit flex-wrap"
              >
                {ANSWERS.map((opt) => (
                  <ToggleGroupItem key={opt.value} value={opt.value} className="text-xs">
                    {opt.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <span className="text-[11px] text-muted-foreground">{ANSWERS.find((o) => o.value === choice)?.hint}</span>
            </div>

            <Field>
              <FieldLabel htmlFor={`critique-decision-reason-${index}`}>Reason (required)</FieldLabel>
              <Textarea
                id={`critique-decision-reason-${index}`}
                rows={2}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Say why. A change to the data still goes through its own approval."
                disabled={submitting}
              />
            </Field>

            <div className="flex flex-wrap items-center justify-end gap-2">
              {!waits && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={submitting}
                  onClick={() => setAnswering(false)}
                >
                  Cancel
                </Button>
              )}
              <Button
                type="button"
                size="xs"
                disabled={submitting || !reason.trim()}
                onClick={() => void handleDecide()}
              >
                {submitting ? <Spinner data-icon="inline-start" /> : <Gavel data-icon="inline-start" />}
                Record answer
              </Button>
            </div>
          </div>
        </div>
      )}

      {!canWrite && waits && (
        <p className="pl-10 text-[11px] text-muted-foreground">Only members who can edit answer the review.</p>
      )}
    </motion.div>
  );
}

function GhostDisagreementThread({ nextIndex, padded }: { nextIndex: number; padded: boolean }) {
  const num = `#${String(nextIndex + 1).padStart(2, "0")}`;
  return (
    <motion.div
      key={`ghost-disagreement-${nextIndex}`}
      aria-hidden="true"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
      className={cn("flex flex-col gap-3 bg-sky-500/[0.025] py-3.5 text-xs", padded && "px-4")}
    >
      {/* Turn 1: Independent Critic */}
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
        <div className="flex flex-col items-center">
          <AgentAvatar agent="skeptic" size="md" />
          <span className="mt-1.5 w-px flex-1 bg-border/80" />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span className="font-semibold text-foreground text-xs">Critic</span>
              <span className="text-muted-foreground">·</span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">Point {num}</span>
              <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-medium text-[10.5px] text-sky-700 dark:text-sky-300">
                <span className="size-1.5 animate-pulse rounded-full bg-sky-500" />
                Auditing…
              </span>
            </div>
            <Skeleton className="h-4 w-20 rounded-full" />
          </div>
          <div className="space-y-1.5 pt-0.5">
            <Skeleton className="h-3 w-11/12 rounded" />
            <Skeleton className="h-3 w-3/4 rounded" />
          </div>
        </div>
      </div>

      {/* Turn 2: Data agent reply */}
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 opacity-80">
        <div className="flex flex-col items-center">
          <AgentAvatar agent="methodologist" size="md" />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-foreground text-xs">Data agent</span>
            <span className="text-muted-foreground">·</span>
            <Skeleton className="h-3 w-24 rounded" />
          </div>
          <div className="space-y-1.5">
            <Skeleton className="h-3 w-4/5 rounded" />
            <Skeleton className="h-3 w-1/2 rounded" />
          </div>
        </div>
      </div>
    </motion.div>
  );
}

export function CritiquePanel({
  critique,
  onDebateBusyChange,
  isLoading,
  isError,
  error,
  projectId,
  workspaceId,
  datasetId,
  canWrite,
  agentWorking = false,
  variant = "default",
  onErrorAction,
}: {
  critique: CritiqueResponse | undefined;
  onDebateBusyChange?: (busy: boolean) => void;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  projectId: string;
  workspaceId: string;
  datasetId?: string | null;
  canWrite: boolean;
  agentWorking?: boolean;
  variant?: "default" | "card";
  onErrorAction: (action: { kind: string }) => void;
}) {
  const getDataRunId = useDataRunScope();
  const queryClient = useQueryClient();
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<StudioInlineError | null>(null);
  const [blindOpen, setBlindOpen] = useState(true);
  const [filter, setFilter] = useState<DisagreementFilter>("all");

  const isCard = variant === "card";
  const summary = summarizeCritique(critique);
  const isRunning = summary.state === "running";
  const detail = critique && critique.state !== "running" ? critique : null;
  const disagreements = detail?.critique?.disagreements ?? [];
  const blindFindings = detail?.critique?.findings ?? [];

  const filteredEntries = useMemo(() => {
    return disagreements
      .map((item, originalIndex) => ({ item, originalIndex }))
      .filter(({ item }) => {
        const answered = Boolean(item.point?.closed || item.point?.answer);
        if (filter === "open") return isUnanswered(item);
        if (filter === "decided") return answered;
        if (filter === "other") return !answered && !isUnanswered(item);
        return true;
      });
  }, [disagreements, filter]);

  const otherCount = Math.max(0, disagreements.length - summary.openUndecided - summary.resolvedCount);
  const distinctGroups =
    (summary.openUndecided > 0 ? 1 : 0) + (summary.resolvedCount > 0 ? 1 : 0) + (otherCount > 0 ? 1 : 0);

  // Live streaming debate playback (Critic -> Data agent, round by round, smooth auto-scroll)
  const [debateCursor, setDebateCursor] = useState<{ index: number; speaker: "critic" | "assistant" } | null>(null);
  const cardRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const playedKeyRef = useRef<string | null>(null);
  const wasRunningRef = useRef(isRunning);
  const userScrolledRef = useRef(false);

  const debateKey =
    detail && detail.state !== "not_independent" && disagreements.length > 0
      ? `${workspaceId}:v${detail.version}:${disagreements.length}`
      : null;

  const startDebatePlayback = useCallback(() => {
    if (filteredEntries.length === 0) return;
    const reduced =
      typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
    if (reduced) {
      setDebateCursor(null);
      return;
    }
    userScrolledRef.current = false;
    setDebateCursor({ index: 0, speaker: "critic" });
  }, [filteredEntries.length]);

  const skipDebatePlayback = useCallback(() => {
    setDebateCursor(null);
  }, []);

  // Only auto-play the streaming debate when a live critique run just finished in this session
  // (never replay/auto-scroll on F5 or when reopening an already-completed critique).
  useEffect(() => {
    if (isRunning) {
      wasRunningRef.current = true;
      return;
    }
    if (!debateKey) return;
    if (wasRunningRef.current && playedKeyRef.current !== debateKey) {
      wasRunningRef.current = false;
      playedKeyRef.current = debateKey;
      startDebatePlayback();
    } else {
      playedKeyRef.current = debateKey;
    }
  }, [debateKey, isRunning, startDebatePlayback]);

  // The last server update starts local playback. Keep Verify visible across that render gap.
  const debateBusy = !isError && (isLoading || starting || isRunning || (Boolean(debateKey) && debateCursor !== null));
  useEffect(() => {
    if (!onDebateBusyChange) return;
    if (debateBusy) {
      onDebateBusyChange(true);
      return;
    }
    const timer = window.setTimeout(() => onDebateBusyChange(false), 400);
    return () => window.clearTimeout(timer);
  }, [debateBusy, onDebateBusyChange]);

  useEffect(() => () => onDebateBusyChange?.(false), [onDebateBusyChange]);

  // Respect user manual scrolling while letting the debate finish streaming
  useEffect(() => {
    if (!debateCursor) return;
    const onUserScroll = () => {
      userScrolledRef.current = true;
    };
    window.addEventListener("wheel", onUserScroll, { passive: true });
    window.addEventListener("touchstart", onUserScroll, { passive: true });
    return () => {
      window.removeEventListener("wheel", onUserScroll);
      window.removeEventListener("touchstart", onUserScroll);
    };
  }, [debateCursor]);

  // Smoothly scroll each newly appearing round into center view
  useEffect(() => {
    if (!debateCursor || userScrolledRef.current) return;
    const frame = requestAnimationFrame(() => {
      cardRefs.current[debateCursor.index]?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [debateCursor]);

  const handleCriticDone = useCallback((idx: number) => {
    setDebateCursor((cur) =>
      cur && cur.index === idx && cur.speaker === "critic" ? { index: idx, speaker: "assistant" } : cur,
    );
  }, []);

  const handleAssistantDone = useCallback(
    (idx: number) => {
      setDebateCursor((cur) => {
        if (!cur || cur.index !== idx || cur.speaker !== "assistant") return cur;
        return idx + 1 < filteredEntries.length ? { index: idx + 1, speaker: "critic" } : null;
      });
    },
    [filteredEntries.length],
  );

  const handleStartCritique = async () => {
    if (!canWrite || starting || isRunning) return;
    setStarting(true);
    setStartError(null);
    playedKeyRef.current = null;
    try {
      await dswFindingsCoverageCardsCritique.startCritique(
        projectId,
        workspaceId,
        getDataRunId(projectId, workspaceId),
      );
      await invalidateDswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      if (isDataRunMismatch(err)) return;
      setStartError(describeDiagnoseError(err, { area: "critique", projectId, datasetId }));
    } finally {
      setStarting(false);
    }
  };

  return (
    <section
      data-agent-debate=""
      tabIndex={-1}
      className={cn(
        "flex flex-col",
        isCard ? "overflow-hidden rounded-xl border border-border/80 bg-card" : "gap-3.5 border-t pt-5",
      )}
    >
      <div className={cn("flex flex-wrap items-center justify-between gap-2", isCard && "px-4 py-3.5")}>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="flex items-center -space-x-1.5">
            <AgentAvatar agent="methodologist" size="sm" className="ring-2 ring-background" />
            <AgentAvatar agent="skeptic" size="sm" className="ring-2 ring-background" />
          </div>
          <h3 className="font-heading font-semibold text-foreground text-sm">Agent debate · Critic vs Data agent</h3>
          {debateCursor && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-500/30 bg-orange-500/10 px-2 py-0.5 font-medium text-[10.5px] text-orange-800 dark:text-orange-200">
              <span className="size-1.5 animate-pulse rounded-full bg-orange-500" aria-hidden />
              <span className="font-mono tabular-nums">
                #{String(debateCursor.index + 1).padStart(2, "0")}/{String(filteredEntries.length).padStart(2, "0")}
              </span>
              <span>{debateCursor.speaker === "critic" ? "Critic" : "Data agent"}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {debateCursor ? (
            <Button type="button" variant="ghost" size="xs" onClick={skipDebatePlayback} className="gap-1 text-xs">
              <FastForward className="size-3" aria-hidden />
              Skip
            </Button>
          ) : detail && filteredEntries.length > 0 && !isRunning ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={startDebatePlayback}
              className="gap-1 text-muted-foreground text-xs hover:text-foreground"
            >
              <Play className="size-3" aria-hidden />
              Replay debate
            </Button>
          ) : null}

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
      </div>

      <div className={cn("flex flex-col", !isCard && "gap-4")}>
        {startError && (
          <div className={cn(isCard && "px-4 pb-3")}>
            <StudioErrorAlert error={startError} onAction={onErrorAction} />
          </div>
        )}

        {isLoading && (
          <div
            className={cn("flex flex-col gap-2", isCard && "border-border/70 border-t px-4 py-4")}
            role="status"
            aria-label="Loading independent critique"
          >
            <Skeleton className="h-12 w-full rounded-xl" />
          </div>
        )}

        {!isLoading && isError && (
          <div className={cn(isCard && "border-border/70 border-t px-4 py-4")}>
            <StudioErrorAlert
              error={describeDiagnoseError(error, { area: "critique", projectId, datasetId })}
              onAction={onErrorAction}
            />
          </div>
        )}

        {!isLoading && !isError && (isRunning || (summary.state === "none" && agentWorking)) && (
          <div
            className={cn(
              isCard ? "border-border/70 border-t" : "overflow-hidden rounded-xl border border-border/80 bg-card",
            )}
          >
            <GhostDisagreementThread nextIndex={0} padded={isCard} />
          </div>
        )}

        {!isLoading && !isError && summary.state === "none" && !agentWorking && (
          <p
            className={cn(
              "text-muted-foreground text-xs leading-relaxed",
              isCard && "border-border/70 border-t px-4 py-6",
            )}
          >
            No independent critique recorded yet. A separate critic model checks the dataset blind and replays cited
            runs automatically during validation.
          </p>
        )}

        {!isLoading && !isError && detail && (detail.state === "failed" || detail.state === "unavailable") && (
          <p
            role="status"
            className={cn(
              "text-muted-foreground text-xs leading-relaxed",
              isCard && "border-border/70 border-t px-4 py-6",
            )}
          >
            {detail.state === "failed"
              ? "The independent critique did not finish; it may run once more. "
              : "The independent critique failed twice and will not run again for this version. "}
            {detail.limitations[0] ? `Recorded as a limitation: ${detail.limitations[0]}.` : null}
          </p>
        )}

        {!isLoading && !isError && detail && detail.critique && (
          <>
            {detail.state === "not_independent" && (
              <div className={cn(isCard && "border-border/70 border-t p-4")}>
                <Alert className="border-amber-500/35 bg-amber-500/10">
                  <ShieldAlert className="text-amber-700 dark:text-amber-300" />
                  <AlertTitle className="text-amber-950 dark:text-amber-100">Critique not independent</AlertTitle>
                  <AlertDescription className="text-amber-900/90 text-xs dark:text-amber-200/90">
                    {detail.critique?.reason === "same_model"
                      ? "The configured critic model matches the assistant model, so this run is logged as a limitation."
                      : "No separate critic model is configured on the server; recorded as a limitation."}
                    {detail.critique?.limitation ? ` (${detail.critique?.limitation})` : ""}
                  </AlertDescription>
                </Alert>
              </div>
            )}

            {detail.state === "stale" && (
              <div className={cn(isCard && "border-border/70 border-t px-4 pt-3")}>
                <Alert className="border-amber-500/35 bg-amber-500/10">
                  <AlertTriangle className="text-amber-700 dark:text-amber-300" />
                  <AlertTitle className="text-amber-950 dark:text-amber-100">Critique is stale</AlertTitle>
                  <AlertDescription className="text-amber-900/90 text-xs dark:text-amber-200/90">
                    A newer dataset version or recipe revision superseded this critique. Re-run the critique before
                    answering its points.
                  </AlertDescription>
                </Alert>
              </div>
            )}

            {detail.state === "done" && (
              <div
                className={cn(
                  "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-border/70 border-y py-2.5 text-xs",
                  isCard && "bg-muted/20 px-4",
                )}
              >
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  {summary.openUndecided > 0 && (
                    <span className="inline-flex items-center gap-1.5 font-medium text-orange-700 dark:text-orange-300">
                      <Swords className="size-3.5" aria-hidden />
                      <span className="font-mono tabular-nums">{summary.openUndecided}</span> open objection
                      {summary.openUndecided === 1 ? "" : "s"}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5 font-medium text-teal-700 dark:text-teal-300">
                    <Handshake className="size-3.5" aria-hidden />
                    {summary.resolvedCount + summary.openUndecided === 0 ? (
                      "No disagreement"
                    ) : (
                      <span>
                        <span className="font-mono tabular-nums">{summary.resolvedCount}</span> answered
                      </span>
                    )}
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

                {(distinctGroups > 1 || filter !== "all") && (
                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        { id: "all" as const, label: "All", count: disagreements.length },
                        ...(summary.openUndecided > 0
                          ? [{ id: "open" as const, label: "Open", count: summary.openUndecided }]
                          : []),
                        ...(summary.resolvedCount > 0
                          ? [{ id: "decided" as const, label: "Answered", count: summary.resolvedCount }]
                          : []),
                        ...(otherCount > 0 ? [{ id: "other" as const, label: "Other", count: otherCount }] : []),
                      ] as const
                    ).map((tab) => {
                      const active = filter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => {
                            setDebateCursor(null);
                            setFilter(tab.id);
                          }}
                          className={cn(
                            "inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 font-medium text-[11px] transition-colors",
                            active
                              ? "border-foreground bg-foreground text-background"
                              : "border-border/80 bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                          )}
                        >
                          <span>{tab.label}</span>
                          <span
                            className={cn("font-mono text-[10px] tabular-nums", active ? "opacity-80" : "opacity-65")}
                          >
                            {tab.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Disagreements debate threads */}
            {detail.state !== "not_independent" && (
              <div className="flex flex-col">
                {disagreements.length === 0 ? (
                  agentWorking ? (
                    <GhostDisagreementThread nextIndex={0} padded={isCard} />
                  ) : (
                    <div
                      className={cn(
                        "flex items-center gap-2 text-muted-foreground text-xs",
                        isCard ? "px-4 py-6" : "border-emerald-500/60 border-l-2 py-1.5 pl-3",
                      )}
                    >
                      <Handshake className="size-3.5 shrink-0 text-teal-600 dark:text-teal-400" aria-hidden />
                      <span>Critic and Data agent are in agreement — no reproduced disagreements recorded.</span>
                    </div>
                  )
                ) : filteredEntries.length === 0 ? (
                  <p className={cn("text-center text-muted-foreground text-xs", isCard ? "px-4 py-6" : "py-4")}>
                    No disagreements match the current filter.
                  </p>
                ) : (
                  <div className={cn("divide-y divide-border/70", !isCard && "border-b")}>
                    {filteredEntries.map(({ item, originalIndex }, idx) => {
                      if (debateCursor && idx > debateCursor.index) return null;
                      const streamPhase: DebateStreamPhase = !debateCursor
                        ? "done"
                        : idx < debateCursor.index
                          ? "done"
                          : debateCursor.speaker;
                      return (
                        <DisagreementCard
                          key={`${item.kind}-${originalIndex}-${item.text.slice(0, 24)}`}
                          disagreement={item}
                          index={originalIndex}
                          projectId={projectId}
                          workspaceId={workspaceId}
                          datasetId={datasetId}
                          canWrite={canWrite}
                          critiqueDone={detail.state === "done"}
                          streamPhase={streamPhase}
                          padded={isCard}
                          onCriticStreamDone={() => handleCriticDone(idx)}
                          onAssistantStreamDone={() => handleAssistantDone(idx)}
                          cardRef={(el) => {
                            cardRefs.current[idx] = el;
                          }}
                          onErrorAction={onErrorAction}
                        />
                      );
                    })}
                    {agentWorking && !debateCursor && filter === "all" && (
                      <GhostDisagreementThread nextIndex={disagreements.length} padded={isCard} />
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Collapsible critic blind-analysis notes & summary */}
            {(blindFindings.length > 0 || detail.critique?.text) &&
              (() => {
                const parsedSummary = detail.critique?.text ? parseComparisonSummary(detail.critique?.text) : null;
                return (
                  <Collapsible
                    open={blindOpen}
                    onOpenChange={setBlindOpen}
                    className={cn(
                      "overflow-hidden",
                      isCard ? "border-border/70 border-t" : "rounded-xl border border-border/80 bg-card",
                    )}
                  >
                    <CollapsibleTrigger asChild>
                      <button
                        type="button"
                        className="flex w-full cursor-pointer items-center justify-between gap-3 bg-muted/20 px-4 py-3 text-left transition-colors hover:bg-muted/35"
                      >
                        <div className="flex min-w-0 flex-col gap-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <EyeOff className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                            <span className="font-semibold text-foreground text-xs">
                              What the Critic found on its own
                            </span>
                            <Badge variant="outline" className="h-5 bg-background font-mono text-[10px]">
                              {blindFindings.length} {blindFindings.length === 1 ? "finding" : "findings"}
                            </Badge>
                            <span className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-background px-2 py-px text-[10px] text-muted-foreground">
                              <Lock className="size-2.5" aria-hidden />
                              Written before it saw the Data agent&apos;s work
                            </span>
                          </div>
                          <span className="text-[11px] text-muted-foreground">
                            The Critic checked the data by itself first, then compared its list with the Data
                            agent&apos;s cleaning steps.
                          </span>
                        </div>
                        <ChevronDown
                          className={cn(
                            "size-4 shrink-0 text-muted-foreground transition-transform",
                            blindOpen && "rotate-180",
                          )}
                          aria-hidden
                        />
                      </button>
                    </CollapsibleTrigger>

                    <CollapsibleContent className="flex flex-col gap-4 border-t border-border/70 p-4 text-xs">
                      {/* Parsed comparison verdict (no raw dashes or literal backticks) */}
                      {parsedSummary && (
                        <div className="flex flex-col gap-2.5 rounded-xl border border-border/70 bg-muted/20 p-3.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-[11px] text-muted-foreground uppercase tracking-wide">
                              Compared with the Data agent
                            </span>
                            {parsedSummary.lead && parsedSummary.bullets.length > 0 && (
                              <span className="text-[11px] text-muted-foreground">{parsedSummary.lead}</span>
                            )}
                          </div>

                          {parsedSummary.bullets.length > 0 ? (
                            <ul className="flex flex-col gap-1.5">
                              {parsedSummary.bullets.map((bullet, idx) => (
                                <li
                                  key={`verdict-${idx}-${bullet.slice(0, 20)}`}
                                  className="flex items-start gap-2 text-foreground/90 leading-relaxed"
                                >
                                  <span
                                    className="mt-1.5 size-1.5 shrink-0 rounded-full bg-orange-500/80"
                                    aria-hidden
                                  />
                                  <span className="min-w-0">{renderInlineFormatted(bullet)}</span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            parsedSummary.lead && (
                              <p className="text-foreground/90 leading-relaxed">
                                {renderInlineFormatted(parsedSummary.lead)}
                              </p>
                            )
                          )}

                          {parsedSummary.takeaway && (
                            <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/[0.07] px-3 py-2 text-amber-950 dark:border-amber-400/30 dark:text-amber-200">
                              <AlertTriangle
                                className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400"
                                aria-hidden
                              />
                              <p className="leading-relaxed">{renderInlineFormatted(parsedSummary.takeaway)}</p>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Structured 2-column grid of locked blind findings */}
                      {blindFindings.length > 0 && (
                        <div className="flex flex-col gap-2.5">
                          <span className="font-semibold text-[11px] text-muted-foreground uppercase tracking-wide">
                            What it found ({blindFindings.length})
                          </span>
                          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                            {blindFindings.map((note, idx) => {
                              const name = typeof note.name === "string" ? note.name : `Finding ${idx + 1}`;
                              const rawReason = typeof note.reason === "string" ? note.reason.trim() : "";
                              const cleanedReason = rawReason.replace(/^Measured:\s*/i, "");
                              const treatment = typeof note.treatment === "string" ? note.treatment.trim() : "";
                              const cols = Array.isArray(note.columns)
                                ? note.columns.filter((c): c is string => typeof c === "string")
                                : [];
                              const category = classifyBlindFinding(name, rawReason);
                              return (
                                <li
                                  key={`${name}-${idx}`}
                                  className="flex flex-col justify-between overflow-hidden rounded-xl border border-border/80 bg-background"
                                >
                                  <div className="flex flex-col gap-2 p-3.5">
                                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span
                                          className={cn(
                                            "inline-flex items-center rounded-full border px-2 py-px font-medium text-[10px]",
                                            category.tone,
                                          )}
                                        >
                                          {category.label}
                                        </span>
                                        <WorkspaceAskButton
                                          focus={{
                                            kind: "finding",
                                            label: name,
                                            detail: cols.length > 0 ? cols.join(", ") : category.label,
                                          }}
                                        />
                                      </div>
                                      <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                                        #{String(idx + 1).padStart(2, "0")}
                                      </span>
                                    </div>

                                    <h4 className="font-semibold text-foreground text-[13px] leading-snug">{name}</h4>

                                    {cols.length > 0 && (
                                      <div className="flex flex-wrap gap-1">
                                        {cols.map((col) => (
                                          <code
                                            key={col}
                                            className="rounded-md border border-border/75 bg-muted/50 px-1.5 py-0.5 font-mono text-[10.5px] text-foreground/85"
                                          >
                                            {col}
                                          </code>
                                        ))}
                                      </div>
                                    )}

                                    {cleanedReason && (
                                      <div className="mt-0.5 flex flex-col gap-0.5">
                                        <span className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
                                          Observed
                                        </span>
                                        <p className="text-foreground/90 leading-relaxed">
                                          {renderInlineFormatted(cleanedReason)}
                                        </p>
                                      </div>
                                    )}
                                  </div>

                                  {treatment && (
                                    <div className="flex items-start gap-2 border-t border-border/60 bg-muted/30 px-3.5 py-2.5 text-[11.5px]">
                                      <ArrowRight
                                        className="mt-0.5 size-3.5 shrink-0 text-sky-600 dark:text-sky-400"
                                        aria-hidden
                                      />
                                      <div className="min-w-0">
                                        <span className="font-semibold text-foreground">Recommended: </span>
                                        <span className="text-muted-foreground leading-relaxed">
                                          {renderInlineFormatted(treatment)}
                                        </span>
                                      </div>
                                    </div>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      )}
                    </CollapsibleContent>
                  </Collapsible>
                );
              })()}
          </>
        )}
      </div>
    </section>
  );
}
