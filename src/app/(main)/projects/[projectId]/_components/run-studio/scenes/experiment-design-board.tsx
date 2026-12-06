"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

import { cn } from "cn";
import { ArrowRight, Lock } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import { PulseDot } from "../run-bits";
import { clock, type ToolEntry } from "./experiment-design-flow";
import type { DesignRows, ExperimentDesignModel } from "./experiment-design-model";

/* The plan board: the design of every hypothesis drawn as what it is, so a first-time reader sees the plan rather
   than reads about it. Which rows each test reads, what each test compares and holds equal, where its result counts
   (the smallest effect that matters on the effect axis, with the first look on the exploration rows and the designs
   tried beside it), and how likely it is to find that effect. Every number is the stage's own; nothing is computed
   here beyond placing it on an axis. A part the stage has not set yet is drawn empty and says so. */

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
const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const words = (value: string) => value.replaceAll("_", " ");
const count = (value: number) => value.toLocaleString("en-US");
const percent = (value: number) => `${(value * 100).toFixed(value >= 0.995 || value < 0.1 ? 1 : 0)}%`;
const short = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 2 });
const signed = (value: number) => short.format(value).replace(/^-/, "−");

type Estimate = { estimate: number; low: number | null; high: number | null; n: number | null };
type Tried = Estimate & { covariates: string[]; by: string };

type Lane = {
  id: string;
  statement: string;
  label: string;
  method: string;
  exposure: string;
  contrast: string;
  outcome: string;
  population: string;
  covariates: string[];
  direction: string;
  sesoi: number | null;
  unit: string;
  stated: { value: number; unit: string; event: string } | null;
  first: Estimate | null;
  tried: Tried[];
  power: number | null;
  light: boolean;
};

const estimateOf = (row: Rec | null): Estimate | null => {
  const estimate = num(row?.estimate);
  if (estimate === null) return null;
  return { estimate, low: num(row?.ci_low), high: num(row?.ci_high), n: num(row?.n_used) };
};

function lanesOf(model: ExperimentDesignModel): Lane[] {
  const live = rec(model.diagnosis?.hypotheses);
  const recorded = rec(rec(model.plan?.design_diagnosis)?.hypotheses);
  return recs(model.plan?.hypotheses).flatMap((h): Lane[] => {
    const id = str(h.id);
    if (!id) return [];
    const estimand = rec(h.estimand);
    const exposure = rec(estimand?.exposure);
    const program = rec(h.program);
    const rule = rec(h.decision_rule);
    const contrast = exposure?.contrast;
    const stated = rec(rec(h.margin)?.stated) ?? rec(rule?.sesoi_stated);
    const statedValue = num(stated?.value);
    const diagnosis = rec(live?.[id]) ?? rec(recorded?.[id]);
    return [
      {
        id,
        statement: str(h.statement),
        label: str(rule?.label) || str(h.label),
        method: words(str(program?.family)),
        exposure: str(exposure?.variable) || strs(program?.exposure).join(", "),
        contrast: Array.isArray(contrast) ? strs(contrast).join(" vs ") : str(contrast),
        outcome: strs(program?.outcome).join(", ") || str(rec(estimand?.outcome)?.variable),
        population: str(estimand?.population),
        covariates: strs(program?.covariates),
        direction: str(rule?.direction).replaceAll(" ", ""),
        sesoi: num(rule?.sesoi) ?? num(program?.sesoi),
        unit: str(rule?.sesoi_unit) || words(str(rule?.metric) || str(estimand?.effect_measure)),
        stated:
          statedValue !== null ? { value: statedValue, unit: str(stated?.unit), event: str(stated?.event) } : null,
        first: estimateOf(rec(h.exploration) ?? rec(h.first_answer)),
        tried: recs(h.tried ?? h.tried_designs).flatMap((t): Tried[] => {
          const found = estimateOf(t);
          return found ? [{ ...found, covariates: strs(t.covariates), by: str(t.by) }] : [];
        }),
        power: num(rec(diagnosis?.power)?.value),
        light: diagnosis?.light === true,
      },
    ];
  });
}

/** Which part of a lane a tool changes, so the reader sees where the agent is working. */
const TOOL_PART: Record<string, "path" | "ruler" | "power"> = {
  set_margin: "ruler",
  try_adjustment: "ruler",
  set_adjustment: "path",
  change_family: "path",
  set_population: "path",
  set_comparison: "path",
  set_negative_control: "path",
  derive_variable: "path",
  measure_power: "power",
  run_diagnosis: "power",
};

const PART_WORDS: Record<string, string> = {
  path: "what the test compares",
  ruler: "where a result counts",
  power: "how likely it finds the effect",
};

/** A ring that fades once when the value it wraps changes after the first paint: the stream made a change here. */
function Changed({ token, className, children }: { token: string; className?: string; children: ReactNode }) {
  const seen = useRef(token);
  const [pulse, setPulse] = useState(0);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (token === seen.current) return;
    seen.current = token;
    setPulse((n) => n + 1);
  }, [token]);
  return (
    <div className={cn("relative", className)}>
      {pulse > 0 && !reduce && (
        <motion.span
          key={pulse}
          aria-hidden
          className="pointer-events-none absolute -inset-1.5 rounded-xl bg-sky-500/6 ring-2 ring-sky-500/45"
          initial={{ opacity: 1 }}
          animate={{ opacity: 0 }}
          transition={{ duration: 2.2, ease: "easeOut" }}
        />
      )}
      {children}
    </div>
  );
}

/* ---------- Rows ---------- */

const PART_STYLE: Record<string, { bar: string; dot: string; name: string }> = {
  exploration: { bar: "bg-sky-500/70", dot: "bg-sky-500", name: "Exploration" },
  confirmation: { bar: "bg-emerald-600/80", dot: "bg-emerald-600", name: "Confirmation" },
  reserve: { bar: "bg-muted-foreground/30", dot: "bg-muted-foreground/50", name: "Reserve" },
};
const PART_ORDER = ["exploration", "confirmation", "reserve"];

function rowsCaption(rows: DesignRows, confirming: boolean) {
  if (rows.kind === "exploratory_all")
    return rows.confirmation === "spent"
      ? "You locked every result as exploratory: an earlier run opened the confirmation rows."
      : "You locked every result as exploratory: no result of this plan can be confirmed.";
  if (!confirming) return "This round reads the exploration rows only. The confirmation rows stay sealed.";
  if (rows.confirmation === "spent") return "Earlier runs opened the results of the confirmation rows.";
  return "The tests run once on the confirmation rows, after you lock. No result on them has been opened.";
}

function RowsBar({ rows, confirming }: { rows: DesignRows; confirming: boolean }) {
  const parts = [...rows.parts].sort((a, b) => PART_ORDER.indexOf(a.name) - PART_ORDER.indexOf(b.name));
  const shares = parts.every((p) => p.share !== null);
  const active = confirming ? "confirmation" : "exploration";
  return (
    <section
      aria-label="Which rows the tests read"
      className="flex flex-col gap-2.5 rounded-xl border bg-card px-4 py-3"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h3 className="font-medium text-sm">Which rows the tests read</h3>
        <p className="text-muted-foreground text-xs">{rowsCaption(rows, confirming)}</p>
      </div>
      {shares && (
        <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full" aria-hidden>
          {parts.map((part) => (
            <motion.span
              key={part.name}
              className={cn(
                "h-full first:rounded-l-full last:rounded-r-full",
                PART_STYLE[part.name]?.bar ?? "bg-muted",
                part.name !== active && "opacity-45",
              )}
              initial={{ flexGrow: 0 }}
              animate={{ flexGrow: part.share ?? 0 }}
              transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
            />
          ))}
        </div>
      )}
      <ul className="grid grid-cols-1 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-3">
        {parts.map((part) => (
          <li key={part.name} className="flex min-w-0 items-center gap-2">
            <span className={cn("size-2 shrink-0 rounded-full", PART_STYLE[part.name]?.dot ?? "bg-muted")} />
            <span className={cn("min-w-0", part.name === active ? "font-medium" : "text-muted-foreground")}>
              {PART_STYLE[part.name]?.name ?? words(part.name)}
              <span className="text-muted-foreground tabular-nums">
                {part.share !== null && ` · ${Math.round(part.share * 100)}%`}
                {part.rows !== null && ` · ${count(part.rows)} rows`}
              </span>
            </span>
            {part.name === "confirmation" && (
              <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-emerald-700 text-xs dark:text-emerald-300">
                <Lock className="size-3" aria-hidden />
                {rows.confirmation === "spent" ? "opened before" : "sealed"}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ---------- What the test compares ---------- */

function Node({
  caption,
  name,
  sub,
  tone,
}: {
  caption: string;
  name: string;
  sub?: string;
  tone: "exposure" | "outcome";
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-0.5 rounded-lg border px-3 py-2",
        tone === "exposure"
          ? "border-sky-500/40 bg-sky-500/8"
          : "border-violet-500/40 bg-violet-500/8 dark:border-violet-400/40",
      )}
    >
      <span
        className={cn(
          "font-medium text-[10.5px] uppercase tracking-wide",
          tone === "exposure" ? "text-sky-700 dark:text-sky-300" : "text-violet-700 dark:text-violet-300",
        )}
      >
        {caption}
      </span>
      <span className="break-words font-medium text-sm leading-snug">{name || "Not set yet"}</span>
      {sub && <span className="text-muted-foreground text-xs">{sub}</span>}
    </div>
  );
}

function PathDiagram({ lane }: { lane: Lane }) {
  const reduce = useReducedMotion();
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <h4 className="text-muted-foreground text-xs">What the test compares</h4>
      <div className="grid grid-cols-[minmax(0,1fr)_3.5rem_minmax(0,1fr)] items-center gap-1.5">
        <Node
          caption="Changes"
          name={lane.exposure}
          sub={lane.contrast === "per unit" ? "per one-unit increase" : lane.contrast || undefined}
          tone="exposure"
        />
        <div className="relative flex h-full items-center" aria-hidden>
          <motion.span
            key={lane.method}
            className="h-0.5 w-full origin-left rounded-full bg-foreground/50"
            initial={reduce ? false : { scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
          />
          <ArrowRight className="absolute -right-1 size-4 text-foreground/60" />
        </div>
        <Node caption="Outcome" name={lane.outcome} tone="outcome" />
      </div>
      <p className="text-center text-muted-foreground text-xs">
        by <span className="font-medium text-foreground">{lane.method || "a method not chosen yet"}</span>
      </p>
      <div className="flex flex-col gap-1.5 rounded-lg border border-dashed px-3 py-2">
        <span className="text-muted-foreground text-xs">Held equal, so they do not explain the link</span>
        {lane.covariates.length ? (
          <ul className="flex flex-wrap gap-1.5">
            {lane.covariates.map((name) => (
              <motion.li
                key={name}
                layout
                initial={reduce ? false : { opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                className="rounded-md bg-muted px-2 py-0.5 text-xs"
              >
                {name}
              </motion.li>
            ))}
          </ul>
        ) : (
          <span className="text-sm">Nothing: the raw link is tested</span>
        )}
      </div>
      {lane.population && (
        <p className="text-muted-foreground text-xs leading-relaxed">
          <span className="font-medium text-foreground">Who: </span>
          {lane.population}
        </p>
      )}
    </div>
  );
}

/* ---------- Where a result counts ---------- */

type Zone = { from: number; to: number; kind: "counts" | "small" | "wrong" };

/** The stretches of the effect axis and what a result there means, from the direction and the smallest effect. */
function zonesOf(direction: string, sesoi: number | null, limit: number): Zone[] {
  const s = sesoi ?? 0;
  if (direction === "<0")
    return [
      { from: -limit, to: -s, kind: "counts" },
      ...(s ? [{ from: -s, to: s, kind: "small" as const }] : []),
      { from: s, to: limit, kind: "wrong" },
    ];
  if (direction === ">0")
    return [
      { from: -limit, to: -s, kind: "wrong" },
      ...(s ? [{ from: -s, to: s, kind: "small" as const }] : []),
      { from: s, to: limit, kind: "counts" },
    ];
  if (direction === "≈0" && s)
    return [
      { from: -limit, to: -s, kind: "wrong" },
      { from: -s, to: s, kind: "counts" },
      { from: s, to: limit, kind: "wrong" },
    ];
  return [
    { from: -limit, to: -s, kind: "counts" },
    ...(s ? [{ from: -s, to: s, kind: "small" as const }] : []),
    { from: s, to: limit, kind: "counts" },
  ];
}

const ZONE_STYLE: Record<Zone["kind"], { fill: string; text: string; words: string }> = {
  counts: {
    fill: "bg-emerald-500/18",
    text: "text-emerald-800 dark:text-emerald-300",
    words: "counts as support",
  },
  small: { fill: "bg-muted", text: "text-muted-foreground", words: "too small to matter" },
  wrong: { fill: "bg-rose-500/12", text: "text-rose-700 dark:text-rose-300", words: "the claim is wrong" },
};

function Track({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 items-center gap-x-3 gap-y-1 sm:grid-cols-[8.5rem_minmax(0,1fr)]">
      <span className="flex flex-col text-xs leading-tight">
        <span>{label}</span>
        {note && <span className="text-muted-foreground">{note}</span>}
      </span>
      <div className="relative h-6">{children}</div>
    </div>
  );
}

function Interval({
  value,
  at,
  tone,
  title,
  delay = 0,
}: {
  value: Estimate;
  at: (x: number) => number;
  tone: "first" | "tried";
  title: string;
  delay?: number;
}) {
  const reduce = useReducedMotion();
  const from = value.low !== null ? at(value.low) : at(value.estimate);
  const to = value.high !== null ? at(value.high) : at(value.estimate);
  return (
    <span title={title} className="absolute inset-0">
      <motion.span
        className={cn(
          "absolute top-1/2 h-1 -translate-y-1/2 rounded-full",
          tone === "first" ? "bg-sky-600/70" : "bg-foreground/30",
        )}
        style={{ left: `${from}%` }}
        initial={reduce ? false : { width: 0 }}
        animate={{ width: `${Math.max(0.6, to - from)}%` }}
        transition={{ duration: 0.7, delay, ease: [0.16, 1, 0.3, 1] }}
      />
      <motion.span
        className={cn(
          "absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full",
          tone === "first"
            ? "size-3 bg-sky-600 ring-2 ring-background"
            : "size-2.5 border-2 border-foreground/60 bg-background",
        )}
        style={{ left: `${at(value.estimate)}%` }}
        initial={reduce ? false : { scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ type: "spring", stiffness: 420, damping: 22, delay: delay + 0.35 }}
      />
    </span>
  );
}

function triedName(tried: Tried, plan: string[]) {
  if (!tried.covariates.length) return "No adjustment";
  const same = tried.covariates.length === plan.length && tried.covariates.every((c) => plan.includes(c));
  if (same) return "The plan's adjustment";
  return tried.covariates.length > plan.length
    ? `Wider: ${tried.covariates.length} columns`
    : tried.covariates.join(", ");
}

function DecisionRuler({ lane }: { lane: Lane }) {
  const values = [
    lane.sesoi !== null ? lane.sesoi * 2.2 : 0,
    ...[lane.first, ...lane.tried].flatMap((e) => (e ? [e.estimate, e.low ?? 0, e.high ?? 0] : [])),
  ].map(Math.abs);
  const limit = Math.max(...values, 1e-9) * 1.12;
  const at = (x: number) => Math.min(100, Math.max(0, ((x + limit) / (2 * limit)) * 100));
  const zones = zonesOf(lane.direction, lane.sesoi, limit);
  const ticks = [-limit, ...(lane.sesoi ? [-lane.sesoi, lane.sesoi] : []), 0, limit].sort((a, b) => a - b);
  const zeroAt = at(0);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h4 className="text-muted-foreground text-xs">Where a result counts</h4>
        {lane.sesoi !== null ? (
          <span className="text-xs">
            Smallest effect that matters <span className="font-semibold tabular-nums">{signed(lane.sesoi)}</span>
            {lane.stated && (
              <span className="text-muted-foreground">
                {" "}
                ≈ {short.format(lane.stated.value)} {lane.stated.unit}
                {lane.stated.event && ` of the share with ${lane.stated.event}`}
              </span>
            )}
          </span>
        ) : (
          <span className="text-amber-700 text-xs dark:text-amber-300">Smallest effect not set yet</span>
        )}
      </div>
      <div className="relative flex flex-col gap-1.5">
        <span
          aria-hidden
          className="pointer-events-none absolute top-0 bottom-5 hidden w-px bg-foreground/40 sm:block"
          style={{ left: `calc(8.5rem + 0.75rem + (100% - 9.25rem) * ${zeroAt / 100})` }}
        />
        <Track label="A result here">
          <div className="absolute inset-0 flex overflow-hidden rounded-md">
            {zones.map((zone) => (
              <span
                key={`${zone.kind}-${zone.from}`}
                className={cn(
                  "flex h-full items-center justify-center overflow-hidden whitespace-nowrap px-1 font-medium text-[10.5px]",
                  ZONE_STYLE[zone.kind].fill,
                  ZONE_STYLE[zone.kind].text,
                )}
                style={{ width: `${at(zone.to) - at(zone.from)}%` }}
              >
                {at(zone.to) - at(zone.from) > 22 ? ZONE_STYLE[zone.kind].words : ""}
              </span>
            ))}
          </div>
        </Track>
        <Track label="First look" note={lane.first?.n ? `${count(lane.first.n)} exploration rows` : "exploration rows"}>
          {lane.first ? (
            <Interval
              value={lane.first}
              at={at}
              tone="first"
              title={`${signed(lane.first.estimate)}${lane.first.low !== null && lane.first.high !== null ? ` (95% interval ${signed(lane.first.low)} to ${signed(lane.first.high)})` : ""}`}
            />
          ) : (
            <span className="absolute inset-y-0 left-0 flex items-center text-muted-foreground text-xs">
              Not run yet
            </span>
          )}
        </Track>
        {lane.tried.map((tried, index) => (
          <Track key={`${tried.covariates.join("|")}-${index}`} label={triedName(tried, lane.covariates)} note="tried">
            <Interval
              value={tried}
              at={at}
              tone="tried"
              delay={0.1 * (index + 1)}
              title={`${signed(tried.estimate)} with ${tried.covariates.length ? tried.covariates.join(", ") : "no adjustment"}`}
            />
          </Track>
        ))}
        <Track label="Confirmation" note="the test itself">
          <span className="absolute inset-x-0 top-1/2 border-emerald-600/50 border-t-2 border-dashed" aria-hidden />
          <span className="absolute top-1/2 left-1/2 inline-flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-full border border-emerald-600/40 bg-background px-2 py-0.5 text-emerald-800 text-[11px] dark:text-emerald-300">
            <Lock className="size-3" aria-hidden />
            Sealed until Execution
          </span>
        </Track>
        <div className="grid grid-cols-1 sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:gap-x-3">
          <span className="hidden sm:block" />
          <div className="relative h-4 text-[10.5px] text-muted-foreground tabular-nums">
            {ticks.map((tick) => (
              <span
                key={tick}
                className={cn(
                  "absolute -translate-x-1/2",
                  tick === -limit && "translate-x-0",
                  tick === limit && "-translate-x-full",
                  tick === 0 && "font-semibold text-foreground",
                )}
                style={{ left: `${at(tick)}%` }}
              >
                {tick === 0 ? "0" : signed(tick)}
              </span>
            ))}
          </div>
        </div>
      </div>
      {/* A narrow zone has no room for its words inside the bar, so every zone is named here. */}
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Zones of the ruler">
        {[...new Set(zones.map((zone) => zone.kind))].map((kind) => (
          <li key={kind} className="inline-flex items-center gap-1.5">
            <span aria-hidden className={cn("size-3 rounded-sm border border-foreground/30", ZONE_STYLE[kind].fill)} />
            <span className={ZONE_STYLE[kind].text}>{ZONE_STYLE[kind].words}</span>
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground text-xs">
        Effect: {lane.unit || "in the units of the test"}. The first look is a hint, not the verdict.
      </p>
    </div>
  );
}

/* ---------- How likely it finds the effect ---------- */

function PowerMeter({ lane, needed }: { lane: Lane; needed: number | null }) {
  const reduce = useReducedMotion();
  const enough = lane.power !== null && (needed === null || lane.power >= needed);
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h4 className="text-muted-foreground text-xs">Chance the test finds an effect of that size</h4>
        <span
          className={cn(
            "font-semibold text-sm tabular-nums",
            lane.power === null
              ? "text-muted-foreground"
              : enough
                ? "text-emerald-700 dark:text-emerald-300"
                : "text-amber-700 dark:text-amber-300",
          )}
        >
          {lane.power !== null
            ? percent(lane.power)
            : lane.light
              ? "Not measured: light check only"
              : "Not measured yet"}
        </span>
      </div>
      <div className="relative h-2 rounded-full bg-muted">
        {lane.power !== null && (
          <motion.span
            className={cn("absolute inset-y-0 left-0 rounded-full", enough ? "bg-emerald-600" : "bg-amber-500")}
            initial={reduce ? false : { width: 0 }}
            animate={{ width: `${lane.power * 100}%` }}
            transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
          />
        )}
        {needed !== null && (
          <span
            aria-hidden
            className="absolute -top-1 -bottom-1 w-0.5 rounded-full bg-foreground/70"
            style={{ left: `${needed * 100}%` }}
          />
        )}
      </div>
      {needed !== null && (
        <span className="text-muted-foreground text-xs">
          The line marks {percent(needed)}, the least the plan accepts. Measured on simulated copies of the data.
        </span>
      )}
    </div>
  );
}

/* ---------- One hypothesis ---------- */

const LABEL_STYLE: Record<string, string> = {
  confirmatory: "bg-emerald-500/12 text-emerald-800 dark:text-emerald-300",
  exploratory: "bg-amber-500/12 text-amber-800 dark:text-amber-300",
};

function LaneCard({
  lane,
  needed,
  focus,
}: {
  lane: Lane;
  needed: number | null;
  focus: { part: "path" | "ruler" | "power"; entry: ToolEntry } | null;
}) {
  const ring = (part: string) => focus?.part === part && "ring-1 ring-sky-500/40 bg-sky-500/4";
  return (
    <article
      aria-label={`Plan of ${lane.id}`}
      className="flex min-w-0 flex-col rounded-xl border bg-card shadow-xs"
      data-plan-lane={lane.id}
    >
      <header className="flex min-w-0 flex-col gap-1.5 border-b px-4 py-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="mt-0.5 inline-flex h-6 shrink-0 items-center rounded-md bg-foreground px-2 font-bold font-mono text-background text-xs">
            {lane.id}
          </span>
          <p className="line-clamp-2 min-w-0 flex-1 font-medium text-sm leading-snug" title={lane.statement}>
            {lane.statement}
          </p>
          {lane.label && (
            <span
              className={cn(
                "shrink-0 rounded-full px-2 py-0.5 font-medium text-xs capitalize",
                LABEL_STYLE[lane.label] ?? "bg-muted",
              )}
            >
              {lane.label}
            </span>
          )}
        </div>
        {focus && (
          <p className="flex items-center gap-2 text-sky-700 text-xs dark:text-sky-300">
            <PulseDot className="bg-sky-500" />
            The agent just changed {PART_WORDS[focus.part]}: {focus.entry.words.toLowerCase()} · {clock(focus.entry.at)}
          </p>
        )}
      </header>
      <div className="grid min-w-0 gap-5 p-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Changed
          token={[lane.exposure, lane.outcome, lane.method, ...lane.covariates].join("|")}
          className={cn("rounded-xl p-1", ring("path"))}
        >
          <PathDiagram lane={lane} />
        </Changed>
        <div className="flex min-w-0 flex-col gap-4">
          <Changed
            token={[lane.sesoi, lane.first?.estimate, lane.tried.length].join("|")}
            className={cn("rounded-xl p-1", ring("ruler"))}
          >
            <DecisionRuler lane={lane} />
          </Changed>
          <Changed token={String(lane.power)} className={cn("rounded-xl p-1", ring("power"))}>
            <PowerMeter lane={lane} needed={needed} />
          </Changed>
        </div>
      </div>
    </article>
  );
}

/** The plan as it stands, every hypothesis at once; `live` marks where the agent's last change landed. */
export function PlanBoard({ model, live }: { model: ExperimentDesignModel; live: boolean }) {
  const lanes = lanesOf(model);
  const needed = num(model.diagnosis?.needed_power);
  const last = live
    ? model.flow.improve.entries.findLast(
        (e): e is ToolEntry => e.kind === "tool" && e.ok && Boolean(TOOL_PART[e.tool]),
      )
    : undefined;
  const confirming = model.round ? model.round.mode === "confirm" : true;
  return (
    <section aria-label="The plan, hypothesis by hypothesis" className="flex min-w-0 flex-col gap-3">
      {model.rows && <RowsBar rows={model.rows} confirming={confirming} />}
      {lanes.length ? (
        lanes.map((lane) => (
          <LaneCard
            key={lane.id}
            lane={lane}
            needed={needed}
            focus={
              last && (last.hypotheses.length === 0 || last.hypotheses.includes(lane.id))
                ? { part: TOOL_PART[last.tool], entry: last }
                : null
            }
          />
        ))
      ) : (
        <div className="grid gap-3 rounded-xl border border-dashed px-4 py-5 text-sm sm:grid-cols-3">
          {["What each test compares", "Where a result counts", "How likely it finds the effect"].map((part) => (
            <div key={part} className="flex flex-col gap-1">
              <span className="font-medium">{part}</span>
              <span className="text-muted-foreground text-xs">Drawn here once code drafts the first plan.</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
