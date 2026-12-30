"use client";

import type { ReactNode } from "react";

import { cn } from "cn";
import { ArrowRight, CircleAlert, CornerDownRight, Lock, ShieldCheck } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import type { Design, Protocol } from "@/lib/api/services/fetch-design";

import { AnimatedNumber } from "../run-studio/animated-number";
import { openedBefore } from "./design-brief";
import {
  gapStep,
  hypothesisBadge,
  inline,
  modelWords,
  plainCodes,
  planMethod,
  rowsTested,
  words,
} from "./design-labels";
import { FigurePlanList, ReadingsTable } from "./design-reading";

/* The plan as one board, the way the run's experiment design shows it: a strip of facts, which rows the test reads,
   then a card for the hypothesis with what the test compares, where a result counts and the chance to find the
   effect; under it how the result is checked again, what code does when an analysis cannot run, and what is still
   open. One colour per meaning across the board. */

const spring = { type: "spring", stiffness: 240, damping: 28 } as const;

function Rise({ i = 0, className, children }: { i?: number; className?: string; children: ReactNode }) {
  const still = useReducedMotion();
  return (
    <motion.div
      initial={still ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...spring, delay: still ? 0 : i * 0.05 }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

function pct(v: number | null | undefined) {
  return v == null ? "–" : `${Math.round(v * 100)}%`;
}

function powerNote(g: Protocol["diagnosis"]): string | undefined {
  if (g?.method === "pending") return "after the dry run";
  return g?.detectable != null ? `detects ${g.detectable.toPrecision(2)}` : undefined;
}

function missingPower(method: string, sesoi: number | null | undefined): string {
  if (method === "pending") return "after the dry run";
  return sesoi == null ? "set a margin" : "not known before the run";
}

function badgeOf(design: Design): string | null {
  return hypothesisBadge(design.question.hypothesis?.id, design.family?.members);
}

/* ---- the strip of facts -------------------------------------------------------------------------------------- */

function Tile({ label, value, note, dark }: { label: string; value: ReactNode; note?: string; dark?: boolean }) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-1 rounded-2xl p-4",
        dark ? "bg-foreground text-background" : "bg-card ring-1 ring-foreground/10",
      )}
    >
      <span className={cn("text-xs", dark ? "text-background/70" : "text-muted-foreground")}>{label}</span>
      <span className="line-clamp-2 break-words font-semibold text-lg leading-tight tracking-tight [overflow-wrap:anywhere]">
        {value}
      </span>
      {note && <span className={cn("text-xs", dark ? "text-background/70" : "text-muted-foreground")}>{note}</span>}
    </div>
  );
}

export function PlanFacts({ design, protocol }: { design: Design; protocol: Protocol }) {
  const a = protocol.analysis;
  const s = protocol.strategy;
  const kept = (protocol.forks ?? []).filter((f) => f.kept).length;
  const method = planMethod(protocol.matrix, a.test);
  const models = new Set(protocol.matrix.map((c) => c.model)).size;
  const rows = rowsTested(s, design.data.sealed_rows);
  const g = protocol.diagnosis;
  const badge = badgeOf(design);
  const level = protocol.level === "confirmation" ? "Confirmatory" : "Exploratory";
  // by the width of the middle column, which the side panels narrow
  return (
    <div className="@container">
      <div className="grid grid-cols-2 gap-3 @lg:grid-cols-3 @4xl:grid-cols-6">
        <Tile dark label="Hypothesis" value={badge ?? level} note={badge ? level : undefined} />
        <Tile
          label={models > 1 ? "Models compared" : "Method"}
          value={models > 1 ? models : method}
          note={
            models > 1
              ? [...new Set(protocol.matrix.map((c) => modelWords(c.model)))].join(", ")
              : protocol.matrix.length > 1
                ? `${protocol.matrix.length} configurations`
                : undefined
          }
        />
        <Tile
          label="Verdict rule"
          value={a.rule.sesoi != null ? `±${a.rule.sesoi}` : "Sign only"}
          note={a.comparisons > 1 ? `${a.comparisons} comparisons, ${inline(a.multiplicity)}` : "one comparison"}
        />
        <Tile
          label="Rows tested"
          value={rows != null ? <AnimatedNumber value={rows} /> : "–"}
          note={s?.part === "sealed_part" ? "sealed until Execution" : (s?.split ?? undefined)}
        />
        <Tile label="Extra analyses" value={kept} note="re-test the result another way" />
        <Tile
          label="Power at the margin"
          value={g?.power_at_sesoi != null ? pct(g.power_at_sesoi) : "Not known"}
          note={powerNote(g) ?? (g?.power_at_sesoi == null ? "before the run" : undefined)}
        />
      </div>
    </div>
  );
}

/* ---- which rows the test reads ------------------------------------------------------------------------------- */

export function RowsCard({ design, protocol }: { design: Design; protocol: Protocol }) {
  const still = useReducedMotion();
  const s = protocol.strategy;
  if (!s) return null;
  const sealed = design.data.sealed_rows ?? 0;
  const explore = s.rows_total - sealed;
  const onSealed = s.part === "sealed_part";
  const opened = openedBefore(design);
  const read = design.data.sealed_opened_here === true;
  const unseen = read ? "Kept aside, opened by its own run" : "Sealed";
  const parts = [
    { label: "Exploration", value: explore, tone: onSealed ? "bg-sky-500/30" : "bg-sky-500", on: !onSealed },
    ...(sealed > 0
      ? [
          {
            label: opened ? "Kept aside, opened before" : unseen,
            value: sealed,
            tone: onSealed ? "bg-emerald-600" : "bg-foreground/25",
            on: onSealed,
          },
        ]
      : []),
  ];
  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-card p-4 ring-1 ring-foreground/10 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold text-sm">Which rows the test reads</h3>
        <span className="text-muted-foreground text-xs">
          {onSealed
            ? `Read once, after the lock. ${read ? "Execution opened them for this plan." : "No result on them has been opened."}`
            : `The exploration rows: the result stays a hint until ${opened ? "new " : ""}rows nobody looked at confirm it.`}
        </span>
      </div>
      <div className="flex h-3 overflow-hidden rounded-full bg-muted">
        {parts.map((p, i) => (
          <motion.span
            key={p.label}
            className={cn("h-full", p.tone)}
            initial={still ? false : { width: 0 }}
            animate={{ width: `${(p.value / Math.max(1, s.rows_total)) * 100}%` }}
            transition={{ ...spring, delay: still ? 0 : i * 0.1 }}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        {parts.map((p) => (
          <span key={p.label} className={cn("flex items-center gap-2", !p.on && "text-muted-foreground")}>
            <span className={cn("size-2.5 rounded-full", p.tone)} />
            {p.label} · {p.value.toLocaleString("en-US")} rows
            {p.on && (
              <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-emerald-800 text-xs dark:text-emerald-200">
                tested
              </span>
            )}
            {p.label === "Sealed" && <Lock className="size-3.5" aria-label="sealed" />}
          </span>
        ))}
      </div>
    </section>
  );
}

/* ---- the hypothesis card ------------------------------------------------------------------------------------- */

function Compares({ design, protocol }: { design: Design; protocol: Protocol }) {
  const e = protocol.estimand;
  const d = protocol.decisions;
  const changes =
    protocol.question_type === "compare_groups" && d.groups
      ? `${d.groups.a_label} vs ${d.groups.b_label}`
      : plainCodes(e?.exposure.replace(/^The arms compared: |^The models: /, "") ?? "–");
  const held = protocol.adjust_for;
  // a comparison of models names each of them in the box already
  const oneModel = new Set(protocol.matrix.map((c) => c.model)).size < 2;
  const method = planMethod(protocol.matrix, protocol.analysis.test);
  return (
    <div className="flex flex-col gap-3">
      <span className="text-muted-foreground text-xs">What the test compares</span>
      <div className="grid grid-cols-[minmax(0,1fr)_2rem_minmax(0,1fr)] items-center gap-1">
        <div className="flex min-w-0 flex-col gap-0.5 rounded-xl bg-sky-500/10 px-3.5 py-3 ring-1 ring-sky-500/40">
          <span className="text-[11px] text-sky-800 dark:text-sky-200">Changes</span>
          <span className="break-words font-semibold text-[15px] leading-snug first-letter:uppercase">{changes}</span>
        </div>
        <ArrowRight className="mx-auto size-5 text-muted-foreground" aria-hidden />
        <div className="flex min-w-0 flex-col gap-0.5 rounded-xl bg-violet-500/10 px-3.5 py-3 ring-1 ring-violet-500/40">
          <span className="text-[11px] text-violet-800 dark:text-violet-200">Outcome</span>
          <span className="break-words font-semibold text-[15px] leading-snug">
            {protocol.decisions.outcome ?? design.data.outcome ?? "–"}
            {design.data.outcome_kind === "binary" && " = yes"}
          </span>
          {protocol.analysis.primary_metric && (
            <span className="text-muted-foreground text-xs">{words(protocol.analysis.primary_metric)}</span>
          )}
        </div>
      </div>
      {oneModel && (
        <span className="text-center text-muted-foreground text-xs">
          by <b className="font-medium text-foreground">{method}</b>
        </span>
      )}
      {held.length > 0 && (
        <div className="flex flex-col gap-1.5 rounded-xl border border-dashed p-3">
          <span className="text-muted-foreground text-xs">Held equal, so they do not explain the link</span>
          <div className="flex flex-wrap gap-1.5">
            {held.map((c) => (
              <span key={c} className="rounded-md bg-muted px-2 py-0.5 font-mono text-xs">
                {c}
              </span>
            ))}
          </div>
        </div>
      )}
      {e && (
        <p className="text-muted-foreground text-xs leading-relaxed">
          <b className="font-medium text-foreground">Who:</b> {e.population}
        </p>
      )}
    </div>
  );
}

/** Where a result counts: the scale of the difference cut by the smallest difference that matters into support, too
    small to matter and wrong, read the way the hypothesis predicts. The confirmation is a dashed line until the lock. */
function ResultCounts({ protocol }: { protocol: Protocol }) {
  const sesoi = protocol.analysis.rule.sesoi;
  const down = protocol.estimand?.direction === "decrease";
  const g = protocol.diagnosis;
  const s = sesoi ?? 1;
  const span = Math.max(3 * s, (g?.detectable ?? 0) * 1.5);
  const at = (v: number) => `${((v + span) / (2 * span)) * 100}%`;
  const zones = sesoi
    ? [
        {
          from: -span,
          to: -s,
          label: down ? "counts as support" : "the claim is wrong",
          tone: down
            ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200"
            : "bg-rose-500/12 text-rose-800 dark:text-rose-200",
        },
        { from: -s, to: s, label: "too small to matter", tone: "bg-muted text-muted-foreground" },
        {
          from: s,
          to: span,
          label: down ? "the claim is wrong" : "counts as support",
          tone: down
            ? "bg-rose-500/12 text-rose-800 dark:text-rose-200"
            : "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200",
        },
      ]
    : [
        {
          from: -span,
          to: 0,
          label: down ? "supports the direction" : "against the direction",
          tone: down
            ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200"
            : "bg-rose-500/12 text-rose-800 dark:text-rose-200",
        },
        {
          from: 0,
          to: span,
          label: down ? "against the direction" : "supports the direction",
          tone: down
            ? "bg-rose-500/12 text-rose-800 dark:text-rose-200"
            : "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200",
        },
      ];
  const sealed = protocol.strategy?.part === "sealed_part" || protocol.level === "confirmation";
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-muted-foreground text-xs">Where a result counts</span>
        <span className="text-xs">
          Smallest effect that matters <b className="font-semibold">{sesoi ?? "not set"}</b>
        </span>
      </div>
      <div className="relative flex h-8 overflow-hidden rounded-lg">
        {zones.map((z) => (
          <span
            key={z.label}
            className={cn("flex items-center justify-center truncate px-1 text-[11px]", z.tone)}
            style={{ width: `${((z.to - z.from) / (2 * span)) * 100}%` }}
          >
            {z.label}
          </span>
        ))}
        <span className="absolute inset-y-0 w-px bg-foreground/50" style={{ left: at(0) }} />
      </div>
      <div className="relative h-12">
        <span className="absolute top-0 left-0 text-[11px] text-muted-foreground">
          {sealed ? "Confirmation" : "The test"}
        </span>
        <span className="absolute top-5 right-0 left-0 border-muted-foreground/50 border-t-2 border-dashed" />
        <span
          className="absolute top-2.5 -translate-x-1/2 rounded-full bg-background px-2 py-0.5 text-[11px] ring-1 ring-foreground/15"
          style={{ left: at(0) }}
        >
          <Lock className="mr-1 inline size-3" aria-hidden />
          {sealed ? "Sealed until Execution" : "Runs in Execution"}
        </span>
      </div>
      <div className="flex justify-between text-[11px] text-muted-foreground tabular-nums">
        <span>{(-span).toPrecision(2)}</span>
        {sesoi != null && <span>−{sesoi}</span>}
        <span>0</span>
        {sesoi != null && <span>{sesoi}</span>}
        <span>{span.toPrecision(2)}</span>
      </div>
      <p className="text-muted-foreground text-xs">
        Effect: {protocol.estimand ? plainCodes(protocol.estimand.summary) : words(protocol.analysis.primary_metric)}.
      </p>
      <PowerBar protocol={protocol} />
    </div>
  );
}

function PowerBar({ protocol }: { protocol: Protocol }) {
  const still = useReducedMotion();
  const g = protocol.diagnosis;
  if (!g || g.method === "not_applicable") return null;
  const value = g.power_at_sesoi;
  return (
    <div className="flex flex-col gap-1.5 border-t pt-3">
      <div className="flex items-baseline justify-between text-sm">
        <span>Chance the test finds an effect of that size</span>
        <span
          className={cn(
            "font-semibold tabular-nums",
            value == null && "text-muted-foreground",
            value != null &&
              (value >= 0.8 ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300"),
          )}
        >
          {value == null ? missingPower(g.method, protocol.analysis.rule.sesoi) : pct(value)}
        </span>
      </div>
      {value != null && (
        <div className="relative h-2 overflow-hidden rounded-full bg-muted">
          <motion.span
            className={cn("absolute inset-y-0 left-0 rounded-full", value >= 0.8 ? "bg-emerald-600" : "bg-amber-500")}
            initial={still ? false : { width: 0 }}
            animate={{ width: `${value * 100}%` }}
            transition={{ ...spring, delay: still ? 0 : 0.2 }}
          />
          <span className="absolute inset-y-0 left-[80%] w-px bg-foreground/40" title="80%" />
        </div>
      )}
    </div>
  );
}

export function HypothesisCard({ design, protocol }: { design: Design; protocol: Protocol }) {
  const badge = badgeOf(design);
  return (
    <section className="overflow-hidden rounded-2xl bg-card ring-1 ring-foreground/10">
      <header className="flex items-start gap-3 border-b px-4 py-3.5 sm:px-5">
        {badge && (
          <span className="grid h-6 min-w-6 place-items-center rounded-md bg-foreground px-1.5 font-semibold text-background text-xs">
            {badge}
          </span>
        )}
        <p className="font-(family-name:--font-lora) min-w-0 flex-1 font-normal text-[15px] leading-snug">
          {design.question.text}
        </p>
        <span
          className={cn(
            "shrink-0 rounded-full px-2.5 py-0.5 text-xs",
            protocol.level === "confirmation"
              ? "bg-emerald-500/12 text-emerald-800 dark:text-emerald-200"
              : "bg-muted text-muted-foreground",
          )}
        >
          {protocol.level === "confirmation" ? "Confirmatory" : "Exploratory"}
        </span>
      </header>
      <div className="grid gap-6 p-4 sm:p-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <Compares design={design} protocol={protocol} />
        <ResultCounts protocol={protocol} />
      </div>
    </section>
  );
}

/* ---- under the card ------------------------------------------------------------------------------------------ */

function Block({
  icon,
  title,
  note,
  children,
}: {
  icon: ReactNode;
  title: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-2xl bg-card p-4 ring-1 ring-foreground/10 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-foreground text-background">{icon}</span>
        <div className="min-w-0">
          <h3 className="font-semibold text-sm">{title}</h3>
          {note && <p className="text-muted-foreground text-xs">{note}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

export function ChecksAndRules({ protocol }: { protocol: Protocol }) {
  const forks = protocol.forks ?? [];
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Block
        icon={<CornerDownRight className="size-4" />}
        title="How the result is checked again"
        note="The main test decides the verdict; the others change one choice to see if the result holds."
      >
        <ul className="flex flex-col divide-y rounded-xl ring-1 ring-foreground/10">
          <li className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-3 px-3 py-2.5 text-sm">
            <span className="font-semibold text-orange-700 dark:text-orange-300">Main test</span>
            <span className="text-muted-foreground">
              {protocol.adjust_for.length ? `Holds ${protocol.adjust_for.join(", ")} fixed` : "As planned"}
            </span>
          </li>
          {forks.map((f) => (
            <li
              key={f.id}
              className={cn("grid grid-cols-[8.5rem_minmax(0,1fr)] gap-3 px-3 py-2.5 text-sm", !f.kept && "opacity-45")}
            >
              <span className={cn("font-medium", !f.kept && "line-through")}>
                {f.name[0].toUpperCase() + f.name.slice(1)}
              </span>
              <span className="text-muted-foreground">{f.change}</span>
            </li>
          ))}
        </ul>
      </Block>
      <Block
        icon={<ShieldCheck className="size-4" />}
        title="When an analysis cannot run"
        note="Fixed now, before any result."
      >
        <ul className="flex flex-col divide-y rounded-xl ring-1 ring-foreground/10">
          {(protocol.if_then ?? []).map((r) => (
            <li key={r.id} className="flex flex-col gap-0.5 px-3 py-2.5 text-sm">
              <span className="font-medium">If {r.signal[0].toLowerCase() + r.signal.slice(1)}</span>
              <span className="flex gap-1.5 text-muted-foreground">
                <ArrowRight className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                {r.action}
              </span>
            </li>
          ))}
        </ul>
      </Block>
    </div>
  );
}

export function StillOpen({ design, protocol }: { design: Design; protocol: Protocol }) {
  const items = [
    ...(design.question.input_gaps ?? []).map((g) => ({
      key: g.field,
      text: g.message,
      note: `Missing from the hypothesis · ${gapStep(g.step)}`,
    })),
    ...(protocol.rivals ?? [])
      .filter((r) => !r.testable)
      .map((r) => ({ key: r.statement, text: r.statement, note: r.how })),
    ...protocol.limits.map((l) => ({ key: l, text: l, note: "Limit of the plan" })),
  ];
  if (!items.length) return null;
  return (
    <Block
      icon={<CircleAlert className="size-4" />}
      title="What is still open"
      note="Stated in the plan; none of these is hidden."
    >
      <ul className="grid gap-2 md:grid-cols-2">
        {items.map((x) => (
          <li key={x.key} className="flex flex-col gap-0.5 rounded-xl bg-amber-500/10 px-3.5 py-2.5 text-sm">
            <span>{x.text}</span>
            <span className="text-muted-foreground text-xs">{x.note}</span>
          </li>
        ))}
      </ul>
    </Block>
  );
}

/** The whole board. */
export function PlanBoard({ design, protocol }: { design: Design; protocol: Protocol }) {
  return (
    <div className="flex flex-col gap-4">
      <Rise>
        <PlanFacts design={design} protocol={protocol} />
      </Rise>
      <Rise i={1}>
        <RowsCard design={design} protocol={protocol} />
      </Rise>
      <Rise i={2}>
        <HypothesisCard design={design} protocol={protocol} />
      </Rise>
      <Rise i={3}>
        <ChecksAndRules protocol={protocol} />
      </Rise>
      {(protocol.readings?.length ?? 0) > 0 && (
        <Rise i={3}>
          <ReadingsTable protocol={protocol} />
        </Rise>
      )}
      {(protocol.figures?.length ?? 0) > 0 && (
        <Rise i={4}>
          <FigurePlanList figures={protocol.figures ?? []} />
        </Rise>
      )}
      <Rise i={4}>
        <StillOpen design={design} protocol={protocol} />
      </Rise>
    </div>
  );
}
