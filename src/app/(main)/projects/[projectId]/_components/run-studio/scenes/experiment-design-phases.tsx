"use client";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { BookOpen, Download, Eye, MessageSquare, PauseCircle, Wrench, XCircle } from "lucide-react";
import Markdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fetchArtifacts } from "@/lib/api/services/fetch-artifacts";

import "katex/dist/katex.min.css";

import { documentComponents } from "../../artifact-document";
import documentStyles from "../../artifact-document.module.css";
import { PlanBoard } from "./experiment-design-board";
import {
  type AskEntry,
  clock,
  type DesignFlow,
  type FlowEntry,
  minutesBetween,
  REHEARSAL_PARTS,
  type RehearsalRound,
} from "./experiment-design-flow";
import {
  type DesignRound,
  EXPERIMENT_DESIGN_SCHEMAS,
  type ExperimentDesignModel,
  type ExperimentDesignViewKey,
} from "./experiment-design-model";
import { BuildTimeline, DraftChecks, FirstPlan, ReviewerPanel } from "./experiment-design-phase-visuals";
import { PlanOverview } from "./experiment-design-plan";
import { HypothesisDesign, PlainLock, PlainReview, planHypothesisIds, planLine } from "./experiment-design-steps";
import { StepSummary, type SummaryCount, type SummaryTile, type TileState } from "./step-summary";

/* The Experiment Design stage in the four phases it really runs in. Each phase opens with the same strip: what the
   stage takes, the four phases in run order with what each came to, and what it hands on, so the link between the
   phases is always in view. Inside a phase the work is shown as it happened, from the stage's own events. */

type Rec = Record<string, unknown>;
const rec = (value: unknown): Rec | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Rec) : null;
const _recs = (value: unknown): Rec[] =>
  Array.isArray(value)
    ? value.flatMap((item): Rec[] => {
        const row = rec(item);
        return row ? [row] : [];
      })
    : [];
const str = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const _strs = (value: unknown): string[] => (Array.isArray(value) ? value.flatMap((item) => str(item) || []) : []);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const PHASES: { key: ExperimentDesignViewKey; label: string; purpose: string }[] = [
  {
    key: "draft",
    label: "Code drafts a plan",
    purpose: "Code reads the accepted hypotheses and the dataset, and builds a complete first plan for each one.",
  },
  {
    key: "improve",
    label: "Agent improves it",
    purpose:
      "The agent checks the draft and changes what it can defend, rehearses the tests on simulated data, and asks you what only you can decide.",
  },
  {
    key: "review-plan",
    label: "Independent review",
    purpose: "A reviewer who did not build the plan reads it before you are asked to lock it.",
  },
  {
    key: "lock-handoff",
    label: "Lock & hand off",
    purpose: "You lock the plan so it cannot change once the sealed rows are used, and it goes to Execution.",
  },
];

/** The agent's steps that changed the plan, and the ones refused; ending its turn changes nothing. */
function improveCounts(entries: DesignFlow["improve"]["entries"]) {
  const tools = entries.filter((e) => e.kind === "tool");
  return {
    changes: tools.filter((e) => e.ok && e.tool !== "finish").length,
    refused: tools.filter((e) => !e.ok).length,
  };
}

export type PhaseState = { state: TileState; asks: boolean; label: string };

/** What each phase came to, for the strip and the step list. */
export function phaseStates(model: ExperimentDesignModel, working: ExperimentDesignViewKey | null) {
  const flow = model.flow;
  const gatePhase = model.openGate ? gatePhaseOf(model.openGate.action ?? model.openGate.stepKey) : null;
  const { changes, refused } = improveCounts(flow.improve.entries);
  const states: Record<ExperimentDesignViewKey, PhaseState> = {
    draft: flow.draft.steps.length
      ? { state: "ok", asks: false, label: `${plural(planHypothesisIds(model).length || 0, "plan")} drafted` }
      : { state: "wait", asks: false, label: "Not started" },
    improve:
      changes + refused
        ? {
            state: "ok",
            asks: false,
            label: `${plural(changes, "change")}${refused ? ` · ${refused} refused` : ""}`,
          }
        : { state: "wait", asks: false, label: "Not started" },
    "review-plan": flow.review.length
      ? flow.review.some((r) => !r.complete)
        ? { state: "warn", asks: false, label: "Did not finish" }
        : { state: "ok", asks: false, label: `${plural(flow.review.length, "round")}` }
      : { state: "wait", asks: false, label: "Not started" },
    "lock-handoff": model.isLocked
      ? { state: "ok", asks: false, label: "Locked" }
      : { state: "wait", asks: false, label: "Not locked" },
  };
  if (working && states[working].state === "wait") states[working] = { state: "now", asks: false, label: "Working" };
  // a phase at work says so: what an earlier round of it came to is not what it is doing now
  else if (working) states[working] = { state: "now", asks: false, label: "Working now" };
  if (gatePhase) states[gatePhase] = { ...states[gatePhase], state: "wait", asks: true, label: "Waiting for you" };
  return states;
}

/** The phase a question belongs to, from what it decides or the step it opened in. */
export function gatePhaseOf(value?: string | null): ExperimentDesignViewKey | null {
  const step = value?.toLowerCase() ?? "";
  if (!step) return null;
  if (/lock|handoff/.test(step)) return "lock-handoff";
  if (/review/.test(step)) return "review-plan";
  return "improve";
}

function PhaseStrip({
  model,
  view,
  working,
  onViewChange,
  title,
  line,
  counts,
}: {
  model: ExperimentDesignModel;
  view: ExperimentDesignViewKey;
  working: ExperimentDesignViewKey | null;
  onViewChange?: (view: ExperimentDesignViewKey) => void;
  title: string;
  line: string;
  counts: SummaryCount[];
}) {
  const states = phaseStates(model, working);
  const ids = planHypothesisIds(model).map((h) => h.id);
  const confirming = model.round?.mode === "confirm";
  const tiles: SummaryTile[] = [
    {
      key: "takes",
      name: confirming ? "Findings you chose" : "Accepted hypotheses",
      state: "ok",
      label: confirming
        ? `${plural(model.round?.chosen.length ? model.round.chosen.length : ids.length, "finding")} from Execution`
        : ids.length
          ? `${ids.join(", ")} and the dataset`
          : "and the dataset",
      link: "from",
    },
    ...PHASES.slice(0, 3).map((phase) => ({
      key: phase.key,
      name: phase.key === view ? `${phase.label} · here` : phase.label,
      state: states[phase.key].state,
      label: states[phase.key].label,
      asks: states[phase.key].asks,
      onClick: phase.key === view ? undefined : () => onViewChange?.(phase.key),
    })),
    {
      key: "lock-handoff",
      name: view === "lock-handoff" ? "Lock & hand off · here" : "Lock & hand off",
      state: states["lock-handoff"].state,
      label: model.isLocked ? "Locked plan to Execution" : states["lock-handoff"].label,
      asks: states["lock-handoff"].asks,
      link: "to",
      onClick: view === "lock-handoff" ? undefined : () => onViewChange?.("lock-handoff"),
    },
  ];
  return <StepSummary title={title} line={line} counts={counts} tiles={tiles} label={`experiment-design-${view}`} />;
}

/** Which of the two rounds this design is, and what it means for the plan: read before any phase. */
export function RoundBanner({ round }: { round: DesignRound }) {
  const confirming = round.mode === "confirm";
  return (
    <section aria-label="Round of this design" className="flex flex-col gap-2 rounded-xl border bg-card px-4 py-3">
      <p className="flex flex-wrap items-baseline gap-x-2 font-medium text-sm">
        <span className="text-muted-foreground">{confirming ? "Round 2 of 2" : "Round 1 of 2"}</span>
        {confirming ? "Confirm the findings you chose" : "Explore a direction"}
      </p>
      <p className="max-w-[90ch] text-muted-foreground text-sm leading-relaxed">
        {confirming
          ? "Execution tried directions on the exploration rows, and you chose these findings. This round turns each one into a test that runs once on the sealed confirmation rows. Your choice sets the designs: the agent checks them and asks you to lock, and changes no design."
          : "This plan runs on the exploration rows only, so nothing it finds is confirmed. After Execution you choose the findings worth confirming, and a second round of this stage tests them on the sealed rows."}
      </p>
      {confirming && round.chosen.length > 0 && (
        <ul className="flex flex-col divide-y rounded-lg border text-sm">
          {round.chosen.map((finding) => (
            <li key={finding.nodeId || finding.line} className="flex min-w-0 items-baseline gap-2.5 px-3 py-2">
              <HypothesisChips ids={[finding.hypothesisId]} />
              <span className="min-w-0 break-words leading-relaxed">
                {finding.line || "Finding chosen in Execution"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function _Lead({ children }: { children: ReactNode }) {
  return <p className="max-w-[80ch] text-[15px] leading-relaxed">{children}</p>;
}

function HypothesisChips({ ids }: { ids: string[] }) {
  if (!ids.length) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {ids.map((id) => (
        <span key={id} className="rounded bg-muted px-1.5 font-mono text-[11px] text-foreground/80 leading-5">
          {id}
        </span>
      ))}
    </span>
  );
}

/* ---------- 1 · Code drafts a plan ---------- */

export function DraftPhase(props: PhaseProps & { inputs?: ReactNode }) {
  const { model } = props;
  const flow = model.flow;
  const seconds = flow.draft.steps.reduce((sum, step) => sum + (step.ms ?? 0), 0) / 1000;
  const met = flow.draft.checks.filter((c) => c.state === "green").length;
  return (
    <div className="flex flex-col gap-5">
      <PhaseStrip
        {...props}
        title="Code drafts a complete first plan"
        line={
          flow.draft.steps.length
            ? `In ${Math.max(1, Math.round(seconds))} seconds, before the agent starts, code built a first plan for every hypothesis and ran it on a stand-in copy of the data.`
            : "Code reads the inputs and builds a first plan for every hypothesis."
        }
        counts={[
          { label: "Steps", value: flow.draft.steps.length },
          { label: "Checks met", text: flow.draft.checks.length ? `${met}/${flow.draft.checks.length}` : "—" },
        ]}
      />
      <BuildTimeline steps={flow.draft.steps} />
      <DraftChecks checks={flow.draft.checks} />
      <FirstPlan model={model} />
      {props.inputs}
    </div>
  );
}

/* ---------- 2 · Agent improves it ---------- */

function EntryIcon({ entry }: { entry: FlowEntry }) {
  const cls = "mt-0.5 size-4 shrink-0";
  if (entry.kind === "read") return <Eye className={cn(cls, "text-muted-foreground")} aria-hidden />;
  if (entry.kind === "ask")
    return <MessageSquare className={cn(cls, "text-amber-700 dark:text-amber-400")} aria-hidden />;
  if (entry.kind === "pause") return <PauseCircle className={cn(cls, "text-muted-foreground")} aria-hidden />;
  if (!entry.ok) return <XCircle className={cn(cls, "text-red-600 dark:text-red-400")} aria-hidden />;
  return <Wrench className={cn(cls, "text-foreground/70")} aria-hidden />;
}

function Timeline({ entries, live }: { entries: FlowEntry[]; live: boolean }) {
  if (!entries.length) return <p className="text-muted-foreground text-sm">Nothing recorded yet.</p>;
  return (
    <ol className="flex flex-col">
      {entries.map((entry) => (
        <li key={`${entry.kind}-${entry.seq}`} className="grid grid-cols-[3rem_1rem_minmax(0,1fr)] gap-x-2.5 py-1.5">
          <span className="pt-px text-muted-foreground text-xs tabular-nums">{clock(entry.at)}</span>
          <EntryIcon entry={entry} />
          <div className="min-w-0 text-sm leading-relaxed">
            {entry.kind === "read" && (
              <span className="text-muted-foreground">
                Read {plural(entry.count, "record")}: {entry.what.slice(0, 4).join(", ").replaceAll("_", " ")}
                {entry.what.length > 4 ? "…" : ""}
              </span>
            )}
            {entry.kind === "pause" && <span className="text-muted-foreground">{entry.text}</span>}
            {entry.kind === "ask" && (
              <>
                <span className="font-medium">
                  Asked you{entry.repeat ? ` again (time ${entry.repeat + 1})` : ""}:{" "}
                </span>
                <span>{entry.question}</span>
                <span className="mt-0.5 block text-muted-foreground text-xs">
                  {entry.answer ? `You chose: ${entry.answer}` : "Waiting for your answer"}
                </span>
              </>
            )}
            {entry.kind === "tool" && (
              <>
                <span className={cn("font-medium", !entry.ok && "text-red-700 dark:text-red-300")}>
                  {entry.ok ? entry.words : `Tried: ${entry.words.charAt(0).toLowerCase()}${entry.words.slice(1)}`}
                </span>{" "}
                <HypothesisChips ids={entry.hypotheses} />
                {entry.forReview && (
                  <Badge variant="outline" className="ml-1.5 align-middle">
                    For your review
                  </Badge>
                )}
                {entry.detail && (
                  <span className="mt-0.5 line-clamp-2 block text-muted-foreground text-xs">{entry.detail}</span>
                )}
                {!entry.ok && (
                  <span className="mt-0.5 block text-muted-foreground text-xs">
                    Refused by a check{entry.why ? `: ${entry.why}` : ""}. The agent tried another way.
                  </span>
                )}
              </>
            )}
          </div>
        </li>
      ))}
      {live && (
        <li className="grid grid-cols-[3rem_1rem_minmax(0,1fr)] gap-x-2.5 py-1.5">
          <span />
          <span className="mt-1.5 size-2 animate-pulse rounded-full bg-sky-500" aria-hidden />
          <span className="text-muted-foreground text-sm">Working on the next step…</span>
        </li>
      )}
    </ol>
  );
}

function RoundCard({ round, index }: { round: RehearsalRound; index: number }) {
  return (
    <li className="flex flex-col gap-3 rounded-xl border bg-card px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h4 className="font-medium text-sm">
          Rehearsal {index + 1}
          <span className="font-normal text-muted-foreground">
            {" "}
            · {round.tool === "measure_power" ? "power measured" : "every test rehearsed"} · {clock(round.at)}
          </span>
        </h4>
        <span className="text-muted-foreground text-xs">
          {round.finished ? "finished" : "running"}
          {round.hypotheses.length > 1 ? ` · ${round.hypotheses.length} hypotheses side by side` : ""}
        </span>
      </div>
      {round.hypotheses.length === 0 && (
        <p className="text-muted-foreground text-sm">
          No simulated run was recorded in this rehearsal: the check finished without new runs on stand-in copies.
        </p>
      )}
      <div className={cn("grid grid-cols-1 gap-3", round.hypotheses.length > 1 && "md:grid-cols-3")}>
        {round.hypotheses.map((h) => (
          <div key={h.id} className="flex min-w-0 flex-col gap-2 rounded-lg bg-muted/40 px-3 py-2.5">
            <span className="font-mono font-semibold text-xs">{h.id}</span>
            {REHEARSAL_PARTS.map((part) => {
              const got = h.parts.find((p) => p.part === part.key);
              const total = got?.total ?? null;
              const done = got?.done ?? null;
              // a finished rehearsal ran every part to its end; the counts it sent are the ones it started with
              const complete = Boolean(got) && round.finished;
              const value = complete ? 100 : total ? Math.round(((done ?? 0) / total) * 100) : got ? 100 : 0;
              const count = total && total > 1 ? (complete ? `${total} runs` : `${done ?? 0}/${total}`) : "done";
              return (
                <div key={part.key} className="flex flex-col gap-1">
                  <div className="flex justify-between gap-2 text-xs">
                    <span className={got ? "" : "text-muted-foreground"}>{part.words}</span>
                    <span className="shrink-0 text-muted-foreground tabular-nums">{got ? count : "—"}</span>
                  </div>
                  <Progress value={value} className="h-1" aria-label={`${h.id} ${part.words}`} />
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </li>
  );
}

function AnswerList({ asks }: { asks: AskEntry[] }) {
  if (!asks.length) return <p className="text-muted-foreground text-sm">No question was put to you.</p>;
  return (
    <ul className="flex flex-col divide-y rounded-xl border bg-card">
      {asks.map((ask) => (
        <li key={ask.gateId} className="flex flex-col gap-1 px-4 py-3 text-sm">
          <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
            <span className="tabular-nums">{clock(ask.at)}</span>
            {ask.header && <Badge variant="secondary">{ask.header}</Badge>}
            {ask.repeat > 0 && (
              <Badge variant="outline" className="border-amber-500/50 text-amber-700 dark:text-amber-300">
                Asked again · time {ask.repeat + 1}
              </Badge>
            )}
          </div>
          <p className="leading-relaxed">{ask.question}</p>
          <p className="text-muted-foreground leading-relaxed">
            {ask.answer ? (
              <>
                <span className="font-medium text-foreground">You chose:</span> {ask.answer}
              </>
            ) : (
              "Waiting for your answer"
            )}
          </p>
          {ask.note && (
            <p className="border-l-2 pl-3 text-muted-foreground leading-relaxed">
              <span className="font-medium text-foreground">You wrote:</span> {ask.note}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

export type PhaseProps = {
  model: ExperimentDesignModel;
  view: ExperimentDesignViewKey;
  working: ExperimentDesignViewKey | null;
  onViewChange?: (view: ExperimentDesignViewKey) => void;
};

export function ImprovePhase(props: PhaseProps & { fallback?: ReactNode }) {
  const { model, working } = props;
  const flow: DesignFlow = model.flow;
  const ids = planHypothesisIds(model);
  const [picked, setPicked] = useState<string | null>(null);
  const hid = picked ?? ids.find((h) => h.role === "primary")?.id ?? ids[0]?.id ?? null;
  const { changes, refused } = improveCounts(flow.improve.entries);
  const asks = flow.improve.entries.filter((e): e is AskEntry => e.kind === "ask");
  const minutes = minutesBetween(flow.improve.started, flow.improve.ended);
  const live = working === "improve";
  const timeline = useMemo(() => flow.improve.entries, [flow.improve.entries]);
  return (
    <div className="flex flex-col gap-5">
      <PhaseStrip
        {...props}
        title="The agent improves the plan"
        line={
          changes + refused
            ? `Over ${minutes ?? "a few"} minutes the agent made ${plural(changes, "change")}${refused ? ` (${refused} refused)` : ""}, rehearsed the tests ${plural(flow.improve.rounds.length, "time")} and asked you ${plural(asks.length, "question")}.`
            : PHASES[1].purpose
        }
        counts={[
          { label: "Changes", value: changes },
          { label: "Refused", value: refused, tone: refused ? "text-red-600 dark:text-red-400" : undefined },
          { label: "Rehearsals", value: flow.improve.rounds.length },
          { label: "Asked you", value: asks.length, tone: "text-amber-700 dark:text-amber-400" },
        ]}
      />
      <Tabs defaultValue={ids.length ? "plan" : "timeline"} className="min-w-0">
        <div className="overflow-x-auto">
          <TabsList>
            <TabsTrigger value="plan">The plan</TabsTrigger>
            <TabsTrigger value="timeline">What happened ({flow.improve.entries.length})</TabsTrigger>
            <TabsTrigger value="rehearsals">Rehearsals ({flow.improve.rounds.length})</TabsTrigger>
            <TabsTrigger value="answers">Your answers ({asks.length})</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="plan" className="mt-4 flex flex-col gap-4">
          {ids.length && hid ? (
            <>
              <p className="max-w-[80ch] text-muted-foreground text-sm">{planLine(model)}</p>
              <PlanBoard model={model} live={live} />
              <h3 className="mt-2 font-medium text-sm">Every part of one hypothesis, in words</h3>
              <fieldset className="flex flex-wrap gap-1.5" aria-label="Hypothesis">
                {ids.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => setPicked(h.id)}
                    aria-pressed={h.id === hid}
                    className={cn(
                      "inline-flex h-8 items-center gap-1.5 rounded-md border px-3 font-mono font-semibold text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      h.id === hid ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
                    )}
                  >
                    {h.id}
                    {h.role === "primary" && <span className="font-normal font-sans">· primary</span>}
                  </button>
                ))}
              </fieldset>
              <HypothesisDesign model={model} hid={hid} />
            </>
          ) : (
            (props.fallback ?? <p className="text-muted-foreground text-sm">The plan is not recorded yet.</p>)
          )}
        </TabsContent>
        <TabsContent value="timeline" className="mt-4 flex flex-col gap-2">
          <p className="max-w-[80ch] text-muted-foreground text-sm">
            Every step the agent took, oldest first. Reading is folded into one line; a step a check refused is shown in
            red with the reason.
          </p>
          <Timeline entries={timeline} live={live} />
        </TabsContent>
        <TabsContent value="rehearsals" className="mt-4 flex flex-col gap-3">
          <p className="max-w-[80ch] text-muted-foreground text-sm">
            A rehearsal runs every test on stand-in copies of the data, all hypotheses at the same time: a copy is made,
            the test runs on it, an effect of the size that matters is planted, and the test is repeated on fresh copies
            to count how often it finds it.
          </p>
          {flow.improve.rounds.length ? (
            <ol className="flex flex-col gap-3">
              {flow.improve.rounds.map((round, i) => (
                <RoundCard key={round.seq} round={round} index={i} />
              ))}
            </ol>
          ) : (
            <p className="text-muted-foreground text-sm">No rehearsal yet.</p>
          )}
        </TabsContent>
        <TabsContent value="answers" className="mt-4">
          <AnswerList asks={asks} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

/* ---------- 3 · Independent review ---------- */

export function ReviewPhase(props: PhaseProps & { fallback?: ReactNode }) {
  const { model } = props;
  const rounds = model.flow.review;
  const unfinished = rounds.filter((r) => !r.complete).length;
  return (
    <div className="flex flex-col gap-5">
      <PhaseStrip
        {...props}
        title="An independent reviewer reads the plan"
        line={
          rounds.length
            ? unfinished
              ? `The review ran ${plural(rounds.length, "time")}; ${unfinished === rounds.length ? "no round" : `${rounds.length - unfinished} of them`} received every reviewer's answer.`
              : `The review ran ${plural(rounds.length, "time")} and every reviewer answered.`
            : PHASES[2].purpose
        }
        counts={[
          { label: "Rounds", value: rounds.length },
          { label: "Issues", value: rounds.reduce((sum, r) => sum + r.findings, 0) },
          ...(unfinished
            ? [{ label: "Unfinished", value: unfinished, tone: "text-amber-700 dark:text-amber-400" }]
            : []),
        ]}
      />
      <ReviewerPanel model={model} working={props.working === "review-plan"} />
      {model.findings && <PlainReview model={model} />}
      {rounds.length > 0 && (
        <ol className="flex flex-col divide-y rounded-xl border bg-card text-sm">
          {rounds.map((round, i) => (
            <li key={round.seq} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2.5">
              <span className="font-medium">Round {i + 1}</span>
              <span className="text-muted-foreground text-xs tabular-nums">{clock(round.at)}</span>
              {round.ms !== null && (
                <span className="text-muted-foreground text-xs">took {Math.round(round.ms / 60_000)} min</span>
              )}
              <span className="min-w-0 flex-1 text-right">
                {round.complete ? (
                  round.findings ? (
                    `${plural(round.findings, "issue")} raised${round.blocking ? `, ${round.blocking} blocking` : ""}`
                  ) : (
                    "No issues raised"
                  )
                ) : (
                  <span className="text-amber-700 dark:text-amber-300">A reviewer did not answer in time</span>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/* ---------- 4 · Lock & hand off ---------- */

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);

type PlanHeading = { level: number; id: string; title: string; offset: number };

/** The statistical analysis plan, readable in place: a framed document that scrolls on its own, with a contents
 * list that marks the part being read and jumps to any part. */
function PlanDocument({ text, downloadUrl }: { text: string; downloadUrl: string | null }) {
  const source = useMemo(() => text.replace(/\{\{ref:[^}]*\}\}/g, ""), [text]);
  const toc = useMemo<PlanHeading[]>(() => {
    // a hypothesis heading comes back under several parts (its plan, robustness, diagnosis): its id carries the part
    let part = "";
    return [...source.matchAll(/^(##|###) (.+)$/gm)].map((m, index) => {
      const title = m[2].trim();
      if (m[1] === "##") part = slug(title);
      const id = m[1] === "##" ? part : `${part}-${slug(title.replace(/:.*/, ""))}-${index}`;
      const short = m[1] === "###" ? title.replace(/^(H\d+):.*/, "$1") : title;
      return { level: m[1].length, id, title: short, offset: m.index ?? -1 };
    });
  }, [source]);
  const parts = useMemo(() => {
    const grouped: { head: PlanHeading; children: PlanHeading[] }[] = [];
    for (const item of toc) {
      if (item.level === 2 || !grouped.length) grouped.push({ head: item, children: [] });
      else grouped[grouped.length - 1].children.push(item);
    }
    return grouped;
  }, [toc]);
  const scroller = useRef<HTMLDivElement | null>(null);
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    const onScroll = () => {
      const top = root.getBoundingClientRect().top;
      let current = toc[0]?.id ?? null;
      for (const item of toc) {
        const element = document.getElementById(item.id);
        if (element && element.getBoundingClientRect().top - top <= 32) current = item.id;
      }
      setActive(current);
    };
    onScroll();
    root.addEventListener("scroll", onScroll, { passive: true });
    return () => root.removeEventListener("scroll", onScroll);
  }, [toc]);

  const jump = (id: string) => {
    const root = scroller.current;
    const element = document.getElementById(id);
    if (!root || !element) return;
    root.scrollTo({
      top: element.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop - 12,
      behavior: "smooth",
    });
  };

  // a heading finds its id by where it starts in the source, so a render that runs twice gives the same ids
  const idAt = new Map(toc.map((item) => [item.offset, item.id]));
  type HeadingProps = { children?: ReactNode; node?: { position?: { start?: { offset?: number } } } };
  const headingId = (node: HeadingProps["node"]) => idAt.get(node?.position?.start?.offset ?? -2);
  const components = {
    ...documentComponents,
    h2: ({ children, node }: HeadingProps) => <h2 id={headingId(node)}>{children}</h2>,
    h3: ({ children, node }: HeadingProps) => <h3 id={headingId(node)}>{children}</h3>,
  };

  return (
    <section aria-label="Statistical analysis plan" className="min-w-0 overflow-hidden rounded-xl border bg-card">
      <header className="flex min-w-0 items-center justify-between gap-3 border-b px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-foreground text-background">
            <BookOpen className="size-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <h3 className="font-semibold text-sm">Statistical analysis plan</h3>
            <p className="truncate text-muted-foreground text-xs">The document Execution follows, exactly as locked</p>
          </div>
        </div>
        {downloadUrl && (
          <Button asChild variant="outline" size="sm">
            <a href={downloadUrl}>
              <Download data-icon="inline-start" aria-hidden />
              Download
            </a>
          </Button>
        )}
      </header>
      <div className="grid min-w-0 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <nav
          aria-label="Contents of the plan"
          className="min-w-0 border-b bg-muted/30 p-2 lg:max-h-[72vh] lg:overflow-y-auto lg:border-r lg:border-b-0"
        >
          <ol className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
            {parts.map((part, index) => {
              const here = active === part.head.id || part.children.some((child) => child.id === active);
              return (
                <li key={part.head.id} className="shrink-0 lg:shrink">
                  <button
                    type="button"
                    onClick={() => jump(part.head.id)}
                    aria-current={here ? "location" : undefined}
                    className={cn(
                      "flex w-full items-center gap-2 whitespace-nowrap rounded-md px-2 py-1.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring lg:whitespace-normal",
                      here
                        ? "bg-foreground text-background"
                        : "text-foreground/75 hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <span className="w-4 shrink-0 font-mono text-[11px] tabular-nums opacity-70">{index + 1}</span>
                    <span className="min-w-0 lg:truncate">{part.head.title}</span>
                  </button>
                  {part.children.length > 0 && (
                    <div className="hidden flex-wrap gap-1 py-1 pl-8 lg:flex">
                      {part.children.map((child) => (
                        <button
                          key={child.id}
                          type="button"
                          onClick={() => jump(child.id)}
                          className={cn(
                            "rounded px-1.5 py-0.5 font-mono font-semibold text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            active === child.id
                              ? "bg-sky-600 text-white dark:bg-sky-500 dark:text-sky-950"
                              : "bg-background text-foreground/80 ring-1 ring-border hover:bg-muted",
                          )}
                        >
                          {child.title}
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
        <div ref={scroller} className="max-h-[72vh] min-w-0 overflow-y-auto overscroll-contain">
          <article className={cn(documentStyles.document, "min-w-0 px-4 py-5 sm:px-8")}>
            <Markdown
              skipHtml
              remarkPlugins={[remarkGfm, remarkMath]}
              rehypePlugins={[[rehypeKatex, { trust: false, strict: "ignore", maxExpand: 1000 }]]}
              components={components}
            >
              {source}
            </Markdown>
          </article>
        </div>
      </div>
    </section>
  );
}

export function LockPhase(props: PhaseProps & { projectId: string; runId: string; fallback?: ReactNode }) {
  const { model, projectId, runId } = props;
  const lock = model.flow.lock;
  const plan = model.documents.findLast(
    (doc) => doc.item.schema_id === EXPERIMENT_DESIGN_SCHEMAS.planDocument && typeof doc.text === "string",
  );
  const handed = lock.files.length;
  return (
    <div className="flex flex-col gap-5">
      <PhaseStrip
        {...props}
        title={model.isLocked ? "The plan is locked and handed to Execution" : "Lock the plan"}
        line={
          model.isLocked && lock.lockedAt
            ? `Locked at ${clock(lock.lockedAt)} after ${plural(lock.asks.length, "lock question")}. Execution runs exactly this plan; a change after this point is recorded as a departure.`
            : PHASES[3].purpose
        }
        counts={[
          { label: "Lock questions", value: lock.asks.length },
          { label: "Files handed off", value: handed },
        ]}
      />
      {planHypothesisIds(model).length > 0 ? (
        <Tabs defaultValue="plan" className="min-w-0">
          <div className="overflow-x-auto">
            <TabsList>
              <TabsTrigger value="plan">{model.isLocked ? "The locked plan" : "The plan to lock"}</TabsTrigger>
              {plan?.text && <TabsTrigger value="document">Full document</TabsTrigger>}
              <TabsTrigger value="asks">Lock questions ({lock.asks.length})</TabsTrigger>
              {model.isLocked && <TabsTrigger value="handed">Handed to Execution</TabsTrigger>}
            </TabsList>
          </div>
          <TabsContent value="plan" className="mt-4">
            <PlanOverview model={model} />
          </TabsContent>
          {plan?.text && (
            <TabsContent value="document" className="mt-4">
              <PlanDocument
                text={plan.text}
                downloadUrl={fetchArtifacts.getDownloadUrl(projectId, runId, plan.item.id)}
              />
            </TabsContent>
          )}
          <TabsContent value="asks" className="mt-4 flex flex-col gap-2">
            {lock.asks.length ? (
              <AnswerList asks={lock.asks} />
            ) : (
              <p className="text-muted-foreground text-sm">No question was asked at the lock.</p>
            )}
          </TabsContent>
          {model.isLocked && (
            <TabsContent value="handed" className="mt-4">
              <PlainLock model={model} projectId={projectId} runId={runId} />
            </TabsContent>
          )}
        </Tabs>
      ) : (
        (props.fallback ?? <p className="text-muted-foreground text-sm">The plan is not recorded yet.</p>)
      )}
    </div>
  );
}
