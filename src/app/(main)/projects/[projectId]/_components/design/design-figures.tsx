"use client";
"use no memo";

import type { ReactNode } from "react";

import { cn } from "cn";
import { ArrowRight } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import type { CritiqueItem, Design, Fork, Protocol, VariableRow } from "@/lib/api/services/fetch-design";

import { AskButton } from "./design-ask";
import { plainCodes, pointText, refText, words } from "./design-labels";

/* The figures of the nine steps, drawn the way a methods section draws them: the estimand framework of ICH E9(R1), a
   participant flow in the manner of CONSORT and STROBE, a variable availability timeline, a design matrix, an if-then
   tree, the decision rule with its equivalence and minimum-effect zones, a specification matrix and a checklist map.
   Each sits in a numbered frame with its caption under it. One colour per role across every figure. */

export const ROLE = {
  population: { fill: "bg-violet-500/12", ring: "ring-violet-500/45", text: "text-violet-900 dark:text-violet-100" },
  exposure: { fill: "bg-sky-500/12", ring: "ring-sky-500/45", text: "text-sky-900 dark:text-sky-100" },
  outcome: { fill: "bg-amber-500/14", ring: "ring-amber-500/55", text: "text-amber-950 dark:text-amber-100" },
  summary: { fill: "bg-emerald-500/12", ring: "ring-emerald-500/45", text: "text-emerald-900 dark:text-emerald-100" },
  event: { fill: "bg-rose-500/10", ring: "ring-rose-500/40", text: "text-rose-900 dark:text-rose-100" },
  neutral: { fill: "bg-card", ring: "ring-foreground/15", text: "text-foreground" },
  muted: { fill: "bg-muted", ring: "ring-foreground/10", text: "text-muted-foreground" },
} as const;
type Tone = keyof typeof ROLE;

/** A numbered figure: the drawing in a frame, the caption under it, set like a paper's. */
export function Figure({
  n,
  title,
  caption,
  legend,
  children,
  className,
}: {
  n: number | string;
  title: string;
  caption?: ReactNode;
  legend?: { label: string; swatch: string }[];
  children: ReactNode;
  className?: string;
}) {
  const still = useReducedMotion();
  return (
    <motion.figure
      initial={still ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 220, damping: 28 }}
      className={cn("flex flex-col gap-3", className)}
    >
      <div className="overflow-hidden rounded-2xl bg-card ring-1 ring-foreground/10">{children}</div>
      <figcaption className="flex flex-col gap-1.5 px-1">
        <span className="flex items-start justify-between gap-3">
          <span data-caption className="font-(family-name:--font-lora) font-normal text-[15px] leading-snug">
            <span className="font-semibold">Figure {n}.</span> {title}
          </span>
          <AskButton
            focus={{
              kind: "figure",
              label: `Figure ${n}. ${title}`,
              text: typeof caption === "string" ? caption : "",
            }}
            label="Ask about it"
          />
        </span>
        {caption && <span className="max-w-[80ch] text-muted-foreground text-sm leading-relaxed">{caption}</span>}
        {legend && legend.length > 0 && (
          <span className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground text-xs">
            {legend.map((l) => (
              <span key={l.label} className="flex items-center gap-1.5">
                <span className={cn("size-2.5 rounded-sm", l.swatch)} aria-hidden />
                {l.label}
              </span>
            ))}
          </span>
        )}
      </figcaption>
    </motion.figure>
  );
}

/* ---- step 1: the estimand framework (ICH E9(R1)) ------------------------------------------------------------- */

function Card({
  tone,
  title,
  value,
  body,
  className,
  index = 0,
}: {
  tone: Tone;
  title: string;
  value?: string;
  body?: string;
  className?: string;
  index?: number;
}) {
  const still = useReducedMotion();
  const t = ROLE[tone];
  return (
    <motion.div
      initial={still ? false : { opacity: 0, y: 10, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ delay: still ? 0 : 0.08 * index, type: "spring", stiffness: 260, damping: 26 }}
      className={cn("flex min-w-0 flex-col gap-1 rounded-2xl px-4 py-3.5 ring-1", t.fill, t.ring, t.text, className)}
    >
      <span className="text-xs opacity-75">{title}</span>
      {value && (
        <span
          className={cn(
            "font-semibold tabular-nums leading-tight tracking-tight [overflow-wrap:anywhere]",
            value.length > 9 ? "text-lg" : "text-2xl",
          )}
        >
          {value}
        </span>
      )}
      {body && <span className="text-[14px] leading-snug">{body}</span>}
    </motion.div>
  );
}

/** An arrow between two cards: across where the cards sit side by side (`turn` says when), down where they stack. */
function Arrow({ className, turn = "lg:rotate-0" }: { className?: string; turn?: string }) {
  return (
    <span className={cn("grid place-items-center text-muted-foreground", className)} aria-hidden>
      <ArrowRight className={cn("size-5 rotate-90", turn)} aria-hidden />
    </span>
  );
}

export function EstimandFigure({ protocol }: { protocol: Protocol }) {
  const e = protocol.estimand;
  if (!e) return null;
  const measure = e.measure ? words(e.measure) : "metric not chosen";
  return (
    <div className="@container flex flex-col gap-3 p-4 sm:p-6">
      <div className="grid @3xl:grid-cols-[minmax(0,1fr)_1.5rem_minmax(0,1fr)_1.5rem_minmax(0,1fr)_1.5rem_minmax(0,1.2fr)] @3xl:items-stretch gap-2">
        <Card tone="population" title="Population" body={e.population} index={0} />
        <Arrow turn="@3xl:rotate-0" />
        <Card
          tone="exposure"
          title="Compared"
          body={plainCodes(e.contrast === "None" ? e.exposure : e.contrast)}
          index={1}
        />
        <Arrow turn="@3xl:rotate-0" />
        <Card tone="outcome" title="Outcome" value={e.outcome ?? "–"} body={measure} index={2} />
        <Arrow turn="@3xl:rotate-0" />
        <Card tone="summary" title="Population-level summary" body={plainCodes(e.summary)} index={3} />
      </div>
      {e.intercurrent.length > 0 && (
        <div className="flex @3xl:grid @3xl:grid-cols-[minmax(0,1fr)_1.5rem_minmax(0,1fr)_1.5rem_minmax(0,1fr)_1.5rem_minmax(0,1.2fr)] flex-col gap-2">
          <span className="@3xl:col-span-3 @3xl:block hidden @3xl:self-center @3xl:pr-2 text-right text-muted-foreground text-xs">
            Events that change what the outcome means ⟶
          </span>
          <div className="@3xl:col-span-3 @3xl:col-start-5 flex flex-col gap-2">
            {e.intercurrent.map((x, i) => (
              <Card
                key={x.event}
                tone="event"
                title={`Event · ${STRATEGY[x.strategy] ?? x.strategy}`}
                body={x.event}
                index={4 + i}
                className="border-rose-500/40 border-t-2 border-dashed"
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const STRATEGY: Record<string, string> = {
  excluded: "left out",
  treatment_policy: "counted as observed",
  composite: "part of the outcome",
  while_observed: "while observed",
  hypothetical: "as if it had not happened",
};

/* ---- step 3: the flow of rows (CONSORT, STROBE) -------------------------------------------------------------- */

const PART: Record<string, string> = {
  sealed_part: "the rows kept aside, read once after the lock",
  blind_all_rows: "every row, blind until the lock",
  exploration_rows: "the exploration rows",
  all_rows: "every row",
};

/** What is known of who has read the sealed rows. */
function sealedLine(spent: boolean | null | undefined): string {
  if (spent) return "opened before: they give no new confirmation";
  return spent === null ? "whether they were read before is not known" : "nobody has read their outcome";
}

/** A short vertical connector between two rows of boxes. */
function Down() {
  return <span aria-hidden className="mx-auto block h-6 w-[2px] rounded-full bg-muted-foreground/40" />;
}

export function RowFlowFigure({ design, protocol }: { design: Design; protocol: Protocol }) {
  const s = protocol.strategy;
  if (!s) return null;
  const sealed = design.data.sealed_rows ?? 0;
  const explored = s.rows_total - sealed;
  const fmt = (v: number) => v.toLocaleString("en-US");
  const events = protocol.estimand?.intercurrent ?? [];
  const answered = s.rows_used ?? (s.part === "exploration_rows" ? explored : s.rows_total);
  const fromSealed = s.part === "sealed_part";
  return (
    <div className="flex flex-col p-4 sm:p-6">
      <div className="grid items-center gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card
          tone="neutral"
          title="Clean data version"
          value={fmt(s.rows_total)}
          body="rows handed off by the Data stage"
          index={0}
        />
        <div className="flex items-center gap-2">
          <span
            aria-hidden
            className="hidden h-[2px] w-6 border-muted-foreground/50 border-t-2 border-dashed sm:block"
          />
          <Card
            tone="event"
            title="Left out before the split"
            body={events.map((x) => x.event).join("; ") || "No row left out by rule"}
            index={1}
            className="flex-1"
          />
        </div>
      </div>
      <Down />
      {sealed > 0 && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Card
              tone={fromSealed ? "muted" : "exposure"}
              title="Exploration rows"
              value={fmt(explored)}
              body="looked at, used for development"
              index={2}
              className={cn(!fromSealed && "ring-2")}
            />
            <Card
              tone={fromSealed ? "exposure" : "muted"}
              title="Rows kept aside"
              value={fmt(sealed)}
              body={
                design.data.sealed_opened_here
                  ? "opened once, by this plan's own run"
                  : sealedLine(design.data.sealed_spent)
              }
              index={3}
              className={cn(fromSealed && "ring-2")}
            />
          </div>
          <Down />
        </>
      )}
      <Card
        tone="summary"
        title="Analysed"
        value={fmt(answered)}
        body={PART[s.part]}
        index={4}
        className="sm:mx-auto sm:w-1/2"
      />
    </div>
  );
}

/* ---- step 2 (prediction): when each variable is known -------------------------------------------------------- */

/** Where a variable's bar lies on the timeline, as [left, width] in percent: before time zero, of unknown time
    (straddling it), or after it. */
const SPAN: Record<string, [number, number]> = { before: [6, 49], unknown: [6, 49], open: [40, 20], after: [62, 30] };

export function AvailabilityFigure({ rows }: { rows: VariableRow[] }) {
  const still = useReducedMotion();
  const outcome = rows.find((r) => r.use === "outcome");
  const shown = rows.filter((r) => r.use !== "outcome" && r.use !== "unused");
  return (
    <div className="flex flex-col gap-0 p-4 sm:p-5">
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,0.8fr)_auto] items-end gap-x-3 pb-2 text-[11px] text-muted-foreground">
        <span>Known before the moment of prediction</span>
        <span className="text-center font-medium text-foreground">Time zero</span>
        <span>After it</span>
        <span className="text-right text-amber-700 dark:text-amber-300">Outcome {outcome?.column}</span>
      </div>
      <div className="relative">
        <div className="absolute top-0 bottom-0 left-[calc(55%-1px)] w-[2px] bg-foreground/70" aria-hidden />
        <ul className="flex flex-col gap-1">
          {shown.map((r, i) => {
            const [left, width] = SPAN[r.timing ?? "before"] ?? SPAN.before;
            const used = r.use === "feature" || r.use === "adjust" || r.use === "group";
            return (
              <li key={r.column} className="relative h-6">
                <motion.span
                  initial={still ? false : { opacity: 0, scaleX: 0.3 }}
                  animate={{ opacity: 1, scaleX: 1 }}
                  transition={{ delay: still ? 0 : i * 0.02, type: "spring", stiffness: 260, damping: 30 }}
                  style={{ left: `${left}%`, width: `${width}%`, originX: 0 }}
                  className={cn(
                    "absolute inset-y-0.5 flex items-center truncate rounded-md px-2 font-mono text-[11px]",
                    used
                      ? "bg-emerald-500/15 text-emerald-900 dark:text-emerald-100"
                      : "bg-rose-500/12 text-rose-900 line-through decoration-rose-500/60 dark:text-rose-100",
                    r.timing === "open" &&
                      "bg-[repeating-linear-gradient(135deg,transparent_0_5px,rgb(244_63_94/0.12)_5px_10px)]",
                  )}
                >
                  {r.column}
                </motion.span>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

/* ---- step 4: the design matrix and the if-then tree ---------------------------------------------------------- */

export function MatrixHeat({ protocol }: { protocol: Protocol }) {
  const still = useReducedMotion();
  const configs = protocol.matrix;
  const steps = [...new Set(configs.flatMap((c) => c.steps))];
  if (!steps.length) return null;
  return (
    <div className="overflow-x-auto p-4 sm:p-5">
      <table className="w-full border-separate border-spacing-1 text-xs">
        <thead>
          <tr>
            <th className="w-40 text-left font-normal text-muted-foreground">Configuration</th>
            {steps.map((s) => (
              <th key={s} className="h-24 w-10 align-bottom font-normal text-muted-foreground">
                <span className="inline-block origin-bottom-left translate-x-3 -rotate-45 whitespace-nowrap">
                  {words(s)}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {configs.map((c, i) => (
            <tr key={c.id}>
              <td className="pr-2">
                <span className="font-mono text-muted-foreground">{c.id}</span>{" "}
                <span className="font-medium">{words(c.model.replace(/^registered:|^estimate:/, ""))}</span>
                {c.role === "baseline" && <span className="ml-1 text-muted-foreground">· baseline</span>}
              </td>
              {steps.map((s, j) => {
                const on = c.steps.includes(s);
                return (
                  <td key={s} className="p-0">
                    <motion.span
                      initial={still ? false : { opacity: 0, scale: 0.6 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ delay: still ? 0 : i * 0.04 + j * 0.02 }}
                      className={cn("block h-7 rounded-md", cellTone(on, c.role))}
                      title={`${c.id} ${on ? "runs" : "skips"} ${words(s)}`}
                    />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function cellTone(on: boolean, role: string): string {
  if (!on) return "bg-muted";
  return role === "baseline" ? "bg-foreground/70" : "bg-sky-500/75";
}

export function IfThenFigure({ rules }: { rules: { id: string; signal: string; action: string }[] }) {
  if (!rules.length) return null;
  return (
    <ol className="flex flex-col gap-3 p-4 sm:p-6">
      {rules.map((r, i) => (
        <li key={r.id} className="grid gap-2 lg:grid-cols-[minmax(0,0.8fr)_1.5rem_minmax(0,1.2fr)] lg:items-stretch">
          <Card tone="event" title="If" body={r.signal} index={i * 2} />
          <Arrow />
          <Card tone="neutral" title="Then" body={r.action} index={i * 2 + 1} />
        </li>
      ))}
    </ol>
  );
}

/* ---- step 5: the decision rule, its zones and the margins ---------------------------------------------------- */

export function RuleFigure({ protocol }: { protocol: Protocol }) {
  const still = useReducedMotion();
  const sesoi = protocol.analysis.rule.sesoi;
  const margins = protocol.margins ?? [];
  const s = sesoi ?? 1;
  const span = Math.max(3 * s, ...margins.map((m) => m.value * 1.2));
  const W = 1000;
  const x = (v: number) => ((v + span) / (2 * span)) * W;
  const examples = sesoi
    ? [
        { label: "Meaningful", lo: 1.25 * s, hi: 2.4 * s, tone: "var(--color-emerald-600)" },
        { label: "Better, size unclear", lo: 0.3 * s, hi: 1.6 * s, tone: "var(--color-sky-600)" },
        { label: "Practically equivalent", lo: -0.7 * s, hi: 0.6 * s, tone: "var(--color-violet-600)" },
        { label: "Inconclusive", lo: -1.6 * s, hi: 1.4 * s, tone: "var(--color-amber-600)" },
        { label: "Worse", lo: -2.5 * s, hi: -0.4 * s, tone: "var(--color-rose-600)" },
      ]
    : [
        { label: "Better", lo: 0.4 * s, hi: 1.8 * s, tone: "var(--color-emerald-600)" },
        { label: "Inconclusive", lo: -0.9 * s, hi: 1.2 * s, tone: "var(--color-amber-600)" },
        { label: "Worse", lo: -1.8 * s, hi: -0.3 * s, tone: "var(--color-rose-600)" },
      ];
  const rowH = 44;
  const top = 34;
  const H = top + examples.length * rowH + (margins.length ? 96 : 30);
  const ticks = [-2, -1, 0, 1, 2].map((k) => k * s).filter((v) => Math.abs(v) <= span);
  return (
    <div className="overflow-x-auto p-3 sm:p-4">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[560px]" role="img" aria-label="The decision rule">
        {sesoi && (
          <>
            <rect
              x={x(-s)}
              y={top - 8}
              width={x(s) - x(-s)}
              height={examples.length * rowH + 8}
              fill="var(--color-violet-500)"
              opacity={0.1}
            />
            <rect
              x={x(s)}
              y={top - 8}
              width={W - x(s)}
              height={examples.length * rowH + 8}
              fill="var(--color-emerald-500)"
              opacity={0.08}
            />
            <text
              x={(x(-s) + x(s)) / 2}
              y={16}
              textAnchor="middle"
              className="fill-violet-700 text-[17px] dark:fill-violet-300"
            >
              equivalence zone ±{sesoi}
            </text>
            <text
              x={(x(s) + W) / 2}
              y={16}
              textAnchor="middle"
              className="fill-emerald-700 text-[17px] dark:fill-emerald-300"
            >
              meaningful zone
            </text>
          </>
        )}
        <line
          x1={x(0)}
          x2={x(0)}
          y1={top - 8}
          y2={top + examples.length * rowH}
          stroke="currentColor"
          strokeOpacity={0.6}
        />
        {examples.map((e, i) => {
          const y = top + i * rowH + rowH / 2;
          return (
            <g key={e.label}>
              <motion.line
                x1={x(e.lo)}
                x2={x(e.hi)}
                y1={y}
                y2={y}
                stroke={e.tone}
                strokeWidth={5}
                strokeLinecap="round"
                initial={still ? false : { pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ delay: still ? 0 : 0.15 + i * 0.12, duration: 0.6 }}
              />
              <circle cx={x((e.lo + e.hi) / 2)} cy={y} r={6} fill={e.tone} />
              <text
                x={x(e.hi) + 14 > W - 190 ? x(e.lo) - 14 : x(e.hi) + 14}
                y={y + 6}
                textAnchor={x(e.hi) + 14 > W - 190 ? "end" : "start"}
                className="fill-current text-[17px]"
              >
                {e.label}
              </text>
            </g>
          );
        })}
        {ticks.map((t) => (
          <text
            key={t}
            x={x(t)}
            y={top + examples.length * rowH + 16}
            textAnchor="middle"
            className="fill-muted-foreground text-[15px]"
          >
            {Number(t.toPrecision(3))}
          </text>
        ))}
        {margins.length > 0 && (
          <g>
            <text x={0} y={H - 30} className="fill-muted-foreground text-[15px]">
              margins considered
            </text>
            <line x1={x(0)} x2={W} y1={H - 18} y2={H - 18} stroke="currentColor" strokeOpacity={0.2} />
            {margins.map((m, i) => (
              <g key={`${m.kind}-${m.value}`}>
                <circle
                  cx={x(m.value)}
                  cy={H - 18 - 12 * margins.slice(0, i).filter((o) => Math.abs(o.value - m.value) < span / 60).length}
                  r={7}
                  fill={MARGIN_TONE[m.kind]}
                  stroke="var(--color-card)"
                  strokeWidth={2}
                />
                <title>{`${words(m.kind)}: ${m.value} (${m.source})`}</title>
              </g>
            ))}
          </g>
        )}
      </svg>
    </div>
  );
}

export const MARGIN_TONE: Record<string, string> = {
  literature_low: "var(--color-violet-400)",
  literature_high: "var(--color-violet-700)",
  suggested: "var(--color-sky-500)",
  researcher: "var(--color-amber-500)",
  detectable: "var(--color-foreground)",
};

/* ---- step 7: the specification matrix ------------------------------------------------------------------------ */

/** The choice of the main analysis each alternative changes: the lower panel of a specification curve
    (Simonsohn, Simmons & Nelson 2020). */
const CHOICE: Record<string, string> = {
  with_unclear_variables: "Adjustment set",
  missing_handling_alternatives: "Missing data",
  robust_standard_errors: "Standard errors",
  other_seeds: "Seeds",
  unseen_seeds_recheck: "Seeds",
  no_tuning: "Tuning",
  bayesian_correlated_t: "Test",
  other_scaling: "Scaling",
  other_algorithm: "Algorithm",
  other_origins: "Time window",
  other_window: "Time window",
  unweighted: "Weights",
};

function choiceOf(f: Fork): string {
  if (f.source === "limitation") return "Data limits";
  if (f.source === "rival") return "Rival";
  return CHOICE[f.id] ?? "Method";
}

function SpecDot({ main, changed }: { main: boolean; changed: boolean }) {
  if (main) return <span className="size-3 rounded-full ring-2 ring-foreground/50" title="As planned" />;
  if (changed) return <span className="size-3.5 rounded-full bg-foreground" title="Changed" />;
  return <span className="size-1.5 rounded-full bg-foreground/15" />;
}

export function SpecMatrix({ forks }: { forks: Fork[] }) {
  const still = useReducedMotion();
  const choices = [...new Set(forks.map(choiceOf))];
  const rows = [
    { id: "main", name: "Main analysis", kept: true, choice: "" },
    ...forks.map((f) => ({ id: f.id, name: f.name, kept: f.kept, choice: choiceOf(f) })),
  ];
  return (
    <div className="overflow-x-auto p-4 sm:p-6">
      <div
        className="grid min-w-[420px] items-center gap-x-2 gap-y-1.5"
        style={{ gridTemplateColumns: `minmax(10rem,1.4fr) repeat(${choices.length}, minmax(4.5rem,1fr))` }}
      >
        <span />
        {choices.map((c) => (
          <span key={c} className="pb-1 text-center text-muted-foreground text-xs">
            {c}
          </span>
        ))}
        {rows.map((r, i) => (
          <motion.div
            key={r.id}
            className="contents"
            initial={still ? false : { opacity: 0 }}
            animate={{ opacity: r.kept ? 1 : 0.35 }}
            transition={{ delay: still ? 0 : i * 0.05 }}
          >
            <span className={cn("truncate text-sm", r.id === "main" ? "font-semibold" : "", !r.kept && "line-through")}>
              {r.name[0].toUpperCase() + r.name.slice(1)}
            </span>
            {choices.map((c) => (
              <span key={c} className="flex h-8 items-center justify-center rounded-lg bg-muted/40">
                <SpecDot main={r.id === "main"} changed={c === r.choice} />
              </span>
            ))}
          </motion.div>
        ))}
      </div>
    </div>
  );
}

/* ---- step 9: the checklist map ------------------------------------------------------------------------------- */

const VERDICT: Record<string, string> = {
  pass: "bg-emerald-500/70",
  fixed: "bg-sky-500/70",
  limit: "bg-amber-500/70",
  disagree: "bg-violet-500/70",
  open: "bg-rose-500/70",
};

/** What each list is about, in words: the standards are known by their names only to those who use them. */
const LIST_NAMES: Record<string, string> = {
  "The question": "Answers the approved question",
  REFORMS: "Reporting checklist (REFORMS)",
  SAP: "Analysis plan complete (SAP)",
  Leakage: "No leakage into the score",
  "Independent critic": "The independent critic",
};

export function ChecklistMap({ items }: { items: CritiqueItem[] }) {
  const still = useReducedMotion();
  const stateOf = (i: CritiqueItem) => {
    if (i.verdict === "pass") return "pass";
    if (i.resolution === "fixed") return "fixed";
    if (i.resolution === "limit") return "limit";
    if (i.resolution === "disagree") return "disagree";
    return "open";
  };
  const groups = new Map<string, CritiqueItem[]>();
  for (const i of items) {
    const list = i.ref.startsWith("The approved question") ? "The question" : (i.ref.split(/[\s:]/)[0] ?? "Other");
    const key = i.source === "critic" ? "Independent critic" : list;
    groups.set(key, [...(groups.get(key) ?? []), i]);
  }
  return (
    <div className="flex flex-col gap-3 p-4 sm:p-5">
      {[...groups.entries()].map(([group, list], g) => (
        <div key={group} className="grid gap-x-3 gap-y-1.5 sm:grid-cols-[13rem_5.5rem_minmax(0,1fr)] sm:items-center">
          <span className="text-sm">{LIST_NAMES[group] ?? group}</span>
          <span className="text-muted-foreground text-xs tabular-nums">
            {list.filter((i) => stateOf(i) !== "open").length} of {list.length} settled
          </span>
          <div className="flex flex-wrap gap-1">
            {list.map((i, k) => (
              <motion.span
                key={i.id}
                title={`${refText(i.ref)}: ${pointText(i.text)}`}
                initial={still ? false : { opacity: 0, scale: 0.5 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: still ? 0 : g * 0.08 + k * 0.03 }}
                className={cn("h-2.5 w-5 rounded-full", VERDICT[stateOf(i)])}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export const CHECKLIST_LEGEND = [
  { label: "Passes", swatch: VERDICT.pass },
  { label: "Fixed", swatch: VERDICT.fixed },
  { label: "Accepted as a limit", swatch: VERDICT.limit },
  { label: "Disagreed, with a reason", swatch: VERDICT.disagree },
  { label: "Open", swatch: VERDICT.open },
];
