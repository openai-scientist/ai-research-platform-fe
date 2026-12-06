"use client";

import { cn } from "cn";
import { ArrowRight, CircleCheck, CircleDashed, Clock3, TriangleAlert } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import { PulseDot } from "../run-bits";
import { clock, type DraftStep, type ReviewerPass } from "./experiment-design-flow";
import type { ExperimentDesignModel } from "./experiment-design-model";

/* The first and the third phase of Experiment Design drawn from their own events: how long each code step of the
   draft took and what the draft chose against what the plan holds now; and, for the review, who reads the plan, how
   far they have got and which part of which hypothesis they have read. Nothing here is estimated. */

type Rec = Record<string, unknown>;
const rec = (value: unknown): Rec | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Rec) : null;
const recs = (value: unknown): Rec[] =>
  Array.isArray(value)
    ? value.flatMap((item): Rec[] => {
        const row = rec(item);
        return row ? [row] : [];
      })
    : [];
const str = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const strs = (value: unknown): string[] => (Array.isArray(value) ? value.flatMap((item) => str(item) || []) : []);
const words = (value: string) => value.replaceAll("_", " ");
const seconds = (ms: number) =>
  ms < 1000 ? "<1 s" : ms < 90_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`;
const ease = [0.16, 1, 0.3, 1] as const;

/* ---------- 3.1 · How long each code step took ---------- */

export function BuildTimeline({ steps }: { steps: DraftStep[] }) {
  const reduce = useReducedMotion();
  const timed = steps.map((step) => ({ ...step, ms: step.ms ?? 0 }));
  const total = timed.reduce((sum, step) => sum + step.ms, 0);
  if (!steps.length) return null;
  let start = 0;
  const longest = Math.max(...timed.map((step) => step.ms));
  return (
    <section
      aria-label="How code built the first plan"
      className="flex flex-col gap-3 rounded-xl border bg-card px-4 py-3.5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="font-medium text-sm">How code built the first plan</h3>
        <span className="text-muted-foreground text-xs tabular-nums">
          {steps.length} steps · {seconds(total)} in all · no model writes a number here
        </span>
      </div>
      <ol className="flex flex-col gap-1.5">
        {timed.map((step, index) => {
          const left = total ? (start / total) * 100 : 0;
          const width = total ? (step.ms / total) * 100 : 0;
          start += step.ms;
          const model = step.name === "workbench_family";
          return (
            <li
              key={`${step.name}-${step.seq}`}
              className="grid grid-cols-[1.25rem_minmax(0,1fr)_3rem] items-center gap-x-2 gap-y-1 text-sm sm:grid-cols-[1.25rem_minmax(0,24rem)_minmax(0,1fr)_3rem]"
            >
              <span className="font-mono text-muted-foreground text-xs">{index + 1}</span>
              <span className="min-w-0 text-pretty leading-snug">
                {step.words}
                {model && <span className="ml-1.5 text-violet-700 text-xs dark:text-violet-300">model</span>}
              </span>
              <span className="relative col-span-3 col-start-2 h-2.5 rounded-full bg-muted/60 sm:col-span-1 sm:col-start-3">
                <motion.span
                  className={cn(
                    "absolute inset-y-0 rounded-full",
                    model
                      ? "bg-violet-600 dark:bg-violet-400"
                      : step.ms === longest
                        ? "bg-sky-700 dark:bg-sky-300"
                        : "bg-sky-600 dark:bg-sky-500",
                  )}
                  style={{ left: `${left}%` }}
                  initial={reduce ? false : { width: 0 }}
                  animate={{ width: `max(4px, ${width}%)` }}
                  transition={{ duration: 0.6, delay: reduce ? 0 : index * 0.07, ease }}
                />
              </span>
              <span className="col-start-3 row-start-1 text-right text-muted-foreground text-xs tabular-nums sm:col-start-4">
                {seconds(step.ms)}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="text-muted-foreground text-xs">
        Each bar starts where the step before it ended. Code does every step but the one marked model, where a model
        picks the method from the list code allows.
      </p>
    </section>
  );
}

const CHECK_WORDS: Record<string, string> = {
  estimands: "A number to estimate for each hypothesis",
  programs: "A test program that runs on the stand-in data",
  lock: "Everything a lock needs",
};

export function DraftChecks({ checks }: { checks: { key: string; state: string }[] }) {
  if (!checks.length) return null;
  return (
    <ul aria-label="What the draft already had" className="grid gap-2 sm:grid-cols-3">
      {checks.map((check) => {
        const met = check.state === "green";
        return (
          <li
            key={check.key}
            className={cn(
              "flex min-w-0 items-start gap-2 rounded-xl border px-3 py-2.5 text-sm",
              met ? "border-emerald-500/30 bg-emerald-500/6" : "border-amber-500/35 bg-amber-500/6",
            )}
          >
            {met ? (
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden />
            ) : (
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
            )}
            <span className="flex min-w-0 flex-col">
              <span className="font-medium leading-snug">{CHECK_WORDS[check.key] ?? words(check.key)}</span>
              <span className="text-muted-foreground text-xs">{met ? "Ready in the draft" : "Left for the agent"}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/* ---------- 3.1 · What the draft chose, and what the plan holds now ---------- */

function Compare({ label, first, now }: { label: string; first: string; now: string }) {
  const changed = Boolean(first && now && first !== now);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-muted-foreground text-xs">{label}</span>
      <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm">
        <span className={cn("min-w-0 break-words", changed && "text-muted-foreground line-through decoration-1")}>
          {first || "—"}
        </span>
        {changed && (
          <>
            <ArrowRight className="size-3.5 shrink-0 text-sky-700" aria-hidden />
            <span className="min-w-0 break-words font-medium text-sky-800 dark:text-sky-300">{now}</span>
          </>
        )}
      </div>
    </div>
  );
}

export function FirstPlan({ model }: { model: ExperimentDesignModel }) {
  const first = model.flow.draft.first;
  const ids = Object.keys(first);
  if (!ids.length) return null;
  const now = new Map(recs(model.plan?.hypotheses).map((h) => [str(h.id), rec(h.program)]));
  return (
    <section aria-label="The first plan" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="font-medium text-sm">The first plan, and what became of it</h3>
        <span className="text-muted-foreground text-xs">Struck through: the agent changed it in 3.2</span>
      </div>
      <ul className="grid gap-2 lg:grid-cols-3">
        {ids.map((hid) => {
          const draft = first[hid];
          const current = now.get(hid);
          const nowFamily = words(str(current?.family));
          // the same columns in another order are the same adjustment: compare them sorted
          const nowCovariates = [...strs(current?.covariates)].sort().join(", ") || (current ? "nothing" : "");
          const firstCovariates = [...draft.covariates].sort().join(", ") || "nothing";
          const changed =
            (nowFamily && nowFamily !== words(draft.family)) || (current && nowCovariates !== firstCovariates);
          return (
            <li key={hid} className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex h-6 items-center rounded-md bg-foreground px-2 font-bold font-mono text-background text-xs">
                  {hid}
                </span>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 font-medium text-xs",
                    changed
                      ? "bg-sky-500/12 text-sky-800 dark:text-sky-300"
                      : "bg-emerald-500/12 text-emerald-800 dark:text-emerald-300",
                  )}
                >
                  {changed ? "Changed by the agent" : "Kept as drafted"}
                </span>
              </div>
              <Compare label="Method" first={words(draft.family)} now={nowFamily} />
              <Compare label="Held equal" first={firstCovariates} now={nowCovariates} />
              {draft.rows && <Compare label="Rows read" first={draft.rows} now={str(current?.rows)} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ---------- 3.3 · Who reads the plan, and what they have read ---------- */

/** The parts of a plan a reviewer can read, in the order a plan is built, with the record names that hold each. */
const PARTS: { key: string; words: string; records: string[] }[] = [
  { key: "estimand", words: "What it estimates", records: ["estimand", "estimands"] },
  { key: "family", words: "Method", records: ["family", "programs"] },
  { key: "adjustment", words: "Held equal", records: ["adjustment_set"] },
  { key: "rows", words: "Rows kept", records: ["rows_kept"] },
  { key: "exposure", words: "How the exposure enters", records: ["exposure_form"] },
  { key: "margin", words: "Smallest effect", records: ["margin"] },
  { key: "direction", words: "Expected direction", records: ["direction"] },
  { key: "analysis", words: "Test program", records: ["analysis"] },
  { key: "rule", words: "Decision rule", records: ["decision_rules"] },
];

function reviewerName(agent: string) {
  const name = agent
    .replace(/^review-?/, "")
    .replace(/-[0-9a-f]{6,}$/, "")
    .replaceAll("-", " ");
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : "The reviewer";
}

const PASS_WORDS: Record<string, string> = {
  reading: "still reading",
  answered: "answered",
  silent: "gave no answer in time",
  stopped: "stopped",
};

function passState(pass: ReviewerPass, working: boolean) {
  if (!pass.round) return working ? "reading" : "stopped";
  if (!pass.round.complete) return "silent";
  return "answered";
}

export function ReviewerPanel({ model, working }: { model: ExperimentDesignModel; working: boolean }) {
  const reduce = useReducedMotion();
  const passes = model.flow.reviewers;
  const hypotheses = recs(model.plan?.hypotheses).flatMap((h) => str(h.id) || []);
  const pass = passes.at(-1);
  if (!pass) {
    return (
      <section className="flex items-center gap-3 rounded-xl border border-dashed px-4 py-4 text-sm">
        <CircleDashed className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="text-muted-foreground">
          The reviewer starts once the agent has finished the plan. Each part it reads is ticked here as it happens.
        </span>
      </section>
    );
  }
  const read = new Set(
    pass.reads.flatMap((r) => {
      const part = PARTS.find((p) => p.records.includes(r.part));
      if (!part) return [];
      const ids = r.hypotheses.length ? r.hypotheses : hypotheses;
      return ids.map((hid) => `${part.key}:${hid}`);
    }),
  );
  const state = passState(pass, working);
  const covered = read.size;
  const cells = PARTS.length * hypotheses.length;
  return (
    <section aria-label="The independent review" className="flex flex-col gap-3">
      <div className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card px-4 py-3.5 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-violet-500/12 font-semibold text-sm text-violet-800 dark:text-violet-300">
            Rv
          </span>
          <div className="flex min-w-0 flex-col">
            <span className="font-medium">{reviewerName(pass.agent)}</span>
            <span className="text-muted-foreground text-xs">
              Did not build the plan · reads it before you are asked to lock
            </span>
          </div>
        </div>
        <dl className="grid grid-cols-3 gap-4 text-sm sm:flex sm:gap-6">
          <div className="flex flex-col">
            <dt className="text-muted-foreground text-xs">Turns</dt>
            <dd className="font-semibold tabular-nums">{pass.turns}</dd>
          </div>
          <div className="flex flex-col">
            <dt className="text-muted-foreground text-xs">Thinking</dt>
            <dd className="font-semibold tabular-nums">{seconds(pass.modelMs)}</dd>
          </div>
          <div className="flex flex-col">
            <dt className="text-muted-foreground text-xs">Read</dt>
            <dd className="font-semibold tabular-nums">
              {covered}/{cells}
            </dd>
          </div>
        </dl>
        <span
          className={cn(
            "inline-flex h-7 shrink-0 items-center gap-2 self-start rounded-full px-3 font-medium text-xs sm:self-center",
            state === "reading" && "bg-sky-500/12 text-sky-800 dark:text-sky-300",
            state === "answered" && "bg-emerald-500/12 text-emerald-800 dark:text-emerald-300",
            (state === "silent" || state === "stopped") && "bg-amber-500/12 text-amber-800 dark:text-amber-300",
          )}
        >
          {state === "reading" && <PulseDot className="bg-sky-500" />}
          {state === "reading" && `Reading · last action ${clock(pass.lastAt)}`}
          {state === "answered" &&
            (pass.round?.findings
              ? `Answered · ${pass.round.findings} issue${pass.round.findings === 1 ? "" : "s"}`
              : "Answered · no issue")}
          {state === "silent" && (
            <>
              <Clock3 className="size-3.5" aria-hidden />
              Gave no answer in time
            </>
          )}
          {state === "stopped" && "Stopped before answering"}
        </span>
      </div>
      {hypotheses.length > 0 && (
        <div className="rounded-xl border bg-card">
          <div className="flex flex-wrap items-baseline gap-x-2 px-4 pt-3 pb-1">
            <h3 className="font-medium text-sm">What the reviewer has read</h3>
            <span className="text-muted-foreground text-xs">A filled dot: it opened that part of that hypothesis</span>
          </div>
          <table className="w-full table-fixed text-sm">
            <thead>
              <tr className="text-muted-foreground text-xs">
                <th className="w-[45%] px-4 py-2 text-left font-normal">Part of the plan</th>
                {hypotheses.map((hid) => (
                  <th key={hid} className="px-1 py-2 text-center font-medium font-mono">
                    {hid}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {PARTS.map((part) => (
                <tr key={part.key}>
                  <td className="px-4 py-1.5 leading-snug">{part.words}</td>
                  {hypotheses.map((hid) => {
                    const done = read.has(`${part.key}:${hid}`);
                    return (
                      <td key={hid} className="px-1 py-1.5 text-center">
                        <motion.span
                          key={done ? "done" : "open"}
                          aria-label={done ? "read" : "not read"}
                          className={cn(
                            "inline-block size-3 rounded-full",
                            done ? "bg-violet-600 dark:bg-violet-400" : "border-[1.5px] border-foreground/50",
                          )}
                          initial={done && !reduce ? { scale: 0.2 } : false}
                          animate={{ scale: 1 }}
                          transition={{ type: "spring", stiffness: 420, damping: 20 }}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {passes.length > 1 && (
        <p className="text-muted-foreground text-xs">
          This is pass {passes.length} of the review; the earlier ones{" "}
          {passes
            .slice(0, -1)
            .map((p) => PASS_WORDS[passState(p, false)])
            .join(", ")}
          .
        </p>
      )}
    </section>
  );
}
