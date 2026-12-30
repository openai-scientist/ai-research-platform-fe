"use client";

import type { ReactNode } from "react";

import { cn } from "cn";
import { ArrowRight, CircleAlert, CircleCheck, TriangleAlert } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import type { Decisions, Design, Problem, Protocol, StudyRecordItem } from "@/lib/api/services/fetch-design";

import { weakness } from "../execution/plan-words";
import { AskButton } from "./design-ask";
import { chosenAlone } from "./design-chosen";
import { critiqueCounts, minutes, plainCodes, rowsTested, words } from "./design-labels";
import { buildsOf } from "./design-stream";

/* How each stage made what it hands on, the way the run's experiment design tells it: a line and counts at the top,
   then how code built the first plan and what became of it, read from the design's own study record. */

const spring = { type: "spring", stiffness: 240, damping: 28 } as const;

/* ---- the head of a stage ------------------------------------------------------------------------------------- */

export type Count = { label: string; value: ReactNode; tone?: string };

export function PhaseHead({
  title,
  line,
  counts,
  weak,
}: {
  title: string;
  line: string;
  counts: Count[];
  /** What is weak in what the numbers say. */
  weak?: string;
}) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl bg-card p-5 ring-1 ring-foreground/10">
      <div className="flex flex-col gap-1">
        <h3 className="font-semibold text-lg tracking-tight">{title}</h3>
        <p className="max-w-[78ch] text-muted-foreground text-sm leading-relaxed">{line}</p>
      </div>
      {counts.length > 0 && (
        <dl className="flex flex-wrap gap-x-8 gap-y-3">
          {counts.map((c) => (
            <div key={c.label} className="flex flex-col">
              <dd className={cn("font-semibold text-2xl tabular-nums tracking-tight", c.tone)}>{c.value}</dd>
              <dt className="text-muted-foreground text-xs">{c.label}</dt>
            </div>
          ))}
        </dl>
      )}
      {weak && (
        <p className="flex items-start gap-2 rounded-xl bg-amber-500/10 p-3 text-[13px] leading-snug">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden />
          {weak}
        </p>
      )}
    </section>
  );
}

/* ---- 1 · how code built the first plan ----------------------------------------------------------------------- */

/** The parts of the plan in the order code builds them, what it put in each, and the fields its problems name. */
function parts(p: Protocol): { key: string; words: string; filled: string; fields: string[] }[] {
  const adjust = p.adjust_for.length ? `${p.adjust_for.length} held equal` : "none held equal";
  const out = (p.variables ?? []).filter((v) => v.use === "excluded").length;
  const s = p.strategy;
  const g = p.diagnosis;
  let power = "not applicable";
  if (g?.method === "pending") power = "waits for the dry run";
  else if (g?.power_at_sesoi != null) power = `power ${Math.round(g.power_at_sesoi * 100)}% at the margin`;
  else if (g?.detectable != null) power = `detects ${g.detectable.toPrecision(2)}`;
  return [
    {
      key: "estimand",
      words: "What it estimates, in whom",
      filled: p.estimand ? plainCodes(p.estimand.summary) : "–",
      fields: ["level", "outcome", "population", "intercurrent", "primary_metric", "groups", "question"],
    },
    { key: "columns", words: "Which columns", filled: `${adjust}, ${out} left out`, fields: ["variables", "features"] },
    {
      key: "rows",
      words: "Which rows",
      filled: s ? `${s.split}` : "–",
      fields: ["known_before", "validation", "strategy"],
    },
    {
      key: "analysis",
      words: "How it is analysed",
      filled: `${p.matrix.length} configuration${p.matrix.length === 1 ? "" : "s"}, ${words(p.analysis.test).toLowerCase()}`,
      fields: ["arms", "matrix", "analysis.test", "analysis.multiplicity"],
    },
    {
      key: "rule",
      words: "When the answer is yes",
      filled: p.analysis.rule.sesoi != null ? `meaningful beyond ${p.analysis.rule.sesoi}` : "sign only: no margin yet",
      fields: ["sesoi", "analysis.rule", "forecast"],
    },
    { key: "power", words: "Can it detect it", filled: power, fields: ["precision", "diagnosis"] },
    {
      key: "checks",
      words: "How it is checked again",
      filled: `${(p.forks ?? []).filter((f) => f.kept).length} other analyses, ${(p.rivals ?? []).length} rivals`,
      fields: ["forks", "rivals", "analysis.sensitivity"],
    },
  ];
}

function held(problems: Problem[], fields: string[]) {
  return problems.filter((p) => fields.some((f) => p.field.startsWith(f)));
}

/** How many parts of the plan still carry a problem the standard names. */
export function partsOpen(design: Design, protocol: Protocol) {
  return parts(protocol).filter((part) => held(design.problems, part.fields).length > 0).length;
}

export function BuildList({ design, protocol }: { design: Design; protocol: Protocol }) {
  const still = useReducedMotion();
  const list = parts(protocol);
  return (
    <section
      aria-label="How code built the plan"
      className="flex flex-col gap-3 rounded-2xl bg-card p-5 ring-1 ring-foreground/10"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="font-semibold text-sm">How code built the plan</h3>
        <span className="text-muted-foreground text-xs">In the order the standard sets</span>
      </div>
      <ol className="flex flex-col">
        {list.map((part, i) => {
          const stops = held(design.problems, part.fields);
          return (
            <motion.li
              key={part.key}
              initial={still ? false : { opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ ...spring, delay: still ? 0 : i * 0.05 }}
              className="grid grid-cols-[1.5rem_minmax(0,13rem)_minmax(0,1fr)_auto] items-start gap-x-3 border-b py-2.5 text-sm last:border-0 max-sm:grid-cols-[1.5rem_minmax(0,1fr)_auto]"
            >
              <span className="pt-px text-muted-foreground text-xs tabular-nums">{i + 1}</span>
              <span className="flex flex-col items-start gap-0.5">
                <span className="font-medium">{part.words}</span>
                <AskButton
                  focus={{
                    kind: "part",
                    label: part.words,
                    text: `${part.filled}${stops[0] ? ` (${stops[0].message})` : ""}`,
                  }}
                  className="-ml-2"
                />
              </span>
              <span className="flex min-w-0 flex-col gap-0.5 max-sm:col-span-2 max-sm:col-start-2">
                <span className="text-muted-foreground">{part.filled}</span>
                {stops[0] && (
                  <span
                    className={cn(
                      "line-clamp-2 text-xs",
                      stops[0].blocking ? "text-amber-700 dark:text-amber-300" : "text-sky-700 dark:text-sky-300",
                    )}
                  >
                    {stops[0].message}
                  </span>
                )}
              </span>
              {stops.length ? (
                <span
                  className={cn(
                    "flex items-center gap-1 whitespace-nowrap text-xs max-sm:col-start-3 max-sm:row-start-1",
                    stops.some((x) => x.blocking)
                      ? "text-amber-700 dark:text-amber-300"
                      : "text-sky-700 dark:text-sky-300",
                  )}
                >
                  <CircleAlert className="size-3.5" aria-hidden />
                  {stops.some((x) => x.blocking) ? "needs you" : "to settle"}
                </span>
              ) : (
                <CircleCheck
                  className="size-4 text-emerald-600 max-sm:col-start-3 max-sm:row-start-1 dark:text-emerald-400"
                  aria-label="done"
                />
              )}
            </motion.li>
          );
        })}
      </ol>
    </section>
  );
}

/* ---- the first plan, and what became of it ------------------------------------------------------------------- */

function said(d: Decisions | undefined, key: keyof Decisions): string {
  if (!d) return "";
  const v = d[key];
  if (v == null || v === "") return "";
  if (key === "variables" && Array.isArray(v)) return `${v.length} answered`;
  if (key === "forks_off" && Array.isArray(v)) return `${v.length} left out`;
  if (key === "groups" && typeof v === "object")
    return `${(v as { a_label: string }).a_label} vs ${(v as { b_label: string }).b_label}`;
  if (Array.isArray(v)) return v.map((x) => words(String(x))).join(", ");
  if (key === "forecast" && typeof v === "number") return `${Math.round(v * 100)}%`;
  return words(String(v));
}

const COMPARED: { key: keyof Decisions; label: string }[] = [
  { key: "level", label: "Level" },
  { key: "population", label: "Who" },
  { key: "primary_metric", label: "Metric" },
  { key: "sesoi", label: "Smallest difference" },
  { key: "sesoi_basis", label: "Where it comes from" },
  { key: "variables", label: "Columns placed" },
  { key: "arms", label: "Compared" },
  { key: "forks_off", label: "Checks" },
];

export function FirstPlan({ records, design }: { records: StudyRecordItem[]; design: Design }) {
  const saves = records.filter((r) => r.kind === "design.decided" && r.object_id === design.id);
  const first = saves[0]?.payload.decisions as Decisions | undefined;
  const now = design.decisions ?? undefined;
  if (!first || !now) return null;
  const rows = COMPARED.map((c) => ({ ...c, first: said(first, c.key), now: said(now, c.key) })).filter(
    (r) => r.first || r.now,
  );
  const changed = rows.filter((r) => r.first !== r.now).length;
  return (
    <section
      aria-label="The first plan"
      className="flex flex-col gap-3 rounded-2xl bg-card p-5 ring-1 ring-foreground/10"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="font-semibold text-sm">The first plan, and what became of it</h3>
        <span
          className={cn(
            "rounded-full px-2.5 py-0.5 text-xs",
            changed
              ? "bg-sky-500/12 text-sky-800 dark:text-sky-200"
              : "bg-emerald-500/12 text-emerald-800 dark:text-emerald-200",
          )}
        >
          {changed ? `${changed} changed since the first save` : "Kept as drafted"}
        </span>
      </div>
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-4">
        {rows.map((r) => {
          const moved = r.first !== r.now;
          return (
            <div key={r.label} className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-muted-foreground text-xs">{r.label}</dt>
              <dd className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm">
                <span className={cn("min-w-0 break-words", moved && "text-muted-foreground line-through")}>
                  {r.first || "–"}
                </span>
                {moved && (
                  <>
                    <ArrowRight className="size-3.5 shrink-0 text-sky-700" aria-hidden />
                    <span className="min-w-0 break-words font-medium text-sky-800 dark:text-sky-300">
                      {r.now || "–"}
                    </span>
                  </>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

/* ---- the head of each stage: one line on how its output was made, and the counts that show it ----------------- */

export function DraftHead({
  design,
  protocol,
  records,
  others = false,
}: {
  design: Design;
  protocol: Protocol;
  records: StudyRecordItem[];
  /** The viewer may not change this design: what waits does not wait for them. */
  others?: boolean;
}) {
  const build = buildsOf(records, design.id).at(-1);
  const parts = build?.steps.length ?? 0;
  const waiting = build?.steps.filter((s) => s.status === "needs_you").length ?? 0;
  const used = (protocol.variables ?? []).filter((v) => !["excluded", "unused", "outcome"].includes(v.use)).length;
  const chosen = chosenAlone(design).length;
  const rows = rowsTested(protocol.strategy, design.data.sealed_rows) ?? design.data.rows;
  return (
    <PhaseHead
      title="How the plan is built"
      line={`Code reads the hypothesis, ${design.data.rows.toLocaleString("en-US")} rows of data and the standard, and builds each part of the plan in order. The assistant settles what the standard leaves open and says why. What only you can decide, they ask you.`}
      counts={[
        { label: "Parts built", value: parts },
        { label: "Columns used, besides the outcome", value: used },
        { label: "Rows the test reads", value: rows.toLocaleString("en-US") },
        ...(chosen ? [{ label: "Chosen by the assistant", value: chosen }] : []),
        // no zero here: a decision that belongs to no part can still be open
        ...(waiting
          ? [
              {
                label: others ? "Wait for a decision" : "Wait for you",
                value: waiting,
                tone: "text-amber-700 dark:text-amber-300",
              },
            ]
          : []),
      ]}
    />
  );
}

/** The chance to see the effect. A dry run that could not work it out leaves it to the real run. */
function powerText(power: number | null | undefined, checked: boolean): string {
  if (power != null) return `${Math.round(power * 100)}%`;
  return checked ? "Known only after the run" : "Not known yet";
}

export function CheckHead({ protocol, running }: { protocol: Protocol; running: boolean }) {
  const dry = protocol.dry_run;
  const ok = dry ? dry.configs.filter((c) => c.ok).length : 0;
  const seconds = dry ? dry.configs.reduce((n, c) => n + c.seconds, 0) : 0;
  const power = protocol.diagnosis?.power_at_sesoi;
  // a plan that runs may still be too weak to answer
  const weak = weakness({ diagnosis: protocol.diagnosis, sample_size: protocol.sample_size });
  let status = dry ? words(dry.status) : "Not run";
  if (running) status = "Running";
  let tone: string | undefined;
  if (dry && !running)
    tone = dry.status === "passed" ? "text-emerald-700 dark:text-emerald-300" : "text-rose-700 dark:text-rose-300";
  return (
    <PhaseHead
      title="How the plan was checked"
      line="The whole plan runs in a sandbox on a twin of the data: the exploration rows with the outcome shuffled, so no real result can be seen. Its folds tell how precise the test will be."
      weak={dry && weak.length > 0 ? `The plan runs, but the test is weak. ${weak.join(" ")}` : undefined}
      counts={[
        { label: "Dry run", value: status, tone },
        // a single estimate has no configurations to count
        ...(dry && dry.configs.length === 0
          ? []
          : [{ label: "Configurations that ran", value: dry ? `${ok}/${dry.configs.length}` : "–" }]),
        ...(dry && dry.configs.length === 0
          ? []
          : [{ label: "Time to fit the models", value: dry ? minutes(seconds) : "–" }]),
        {
          label: "Power at the margin",
          value: powerText(power, Boolean(dry)),
          tone: protocol.diagnosis?.adequate === false ? "text-amber-700 dark:text-amber-300" : undefined,
        },
      ]}
    />
  );
}

export function ReviewHead({ protocol }: { protocol: Protocol }) {
  const items = protocol.critique?.items ?? [];
  const points = critiqueCounts(items);
  const toFix = points.required - points.requiredAnswered;
  const critic = items.filter((i) => i.source === "critic").length;
  return (
    <PhaseHead
      title="How the plan was reviewed"
      line="Code runs the reporting checklists item by item; another model reads only the plan, never the chat, and notes what is weak. The assistant fixes the plan or says why it disagrees; you can answer any point yourself."
      counts={[
        { label: "Items checked", value: items.length },
        { label: "From the critic", value: critic },
        { label: "Required, open", value: toFix, tone: toFix ? "text-amber-700 dark:text-amber-300" : undefined },
        { label: "Optional, open", value: points.optional - points.optionalAnswered },
      ]}
    />
  );
}
