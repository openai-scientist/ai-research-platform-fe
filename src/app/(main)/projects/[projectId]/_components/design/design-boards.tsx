"use client";

import { cn } from "cn";
import { CircleCheck, CircleMinus, CircleX, Database, FileQuestion, Lock, TriangleAlert } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import { Badge } from "@/components/ui/badge";
import type { Design, LeakItem, Protocol } from "@/lib/api/services/fetch-design";

import { AnimatedNumber } from "../run-studio/animated-number";
import { QUESTION_TYPES, words } from "./design-labels";

const spring = { type: "spring", stiffness: 260, damping: 28 } as const;

function Stagger({ index, children, className }: { index: number; children: React.ReactNode; className?: string }) {
  const still = useReducedMotion();
  return (
    <motion.div
      initial={still ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...spring, delay: still ? 0 : index * 0.05 }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

const FORMED: Record<string, string> = {
  before: "Formed before looking",
  after: "Formed after looking",
  unknown: "Not sure when formed",
};

function noSplitText(sealed: boolean, blind: boolean): string {
  if (sealed) return "The analysis runs once on the rows kept aside, after the plan is locked.";
  if (blind) return "The relation stays hidden until the plan is locked; then the analysis runs once on every row.";
  return "No split: the estimate reads the rows once.";
}

function blockTone(scored: boolean, learns: boolean): string {
  if (scored) return "bg-amber-500";
  return learns ? "bg-sky-500/70" : "bg-muted";
}

/** B0: the two inputs the design stands on, and how the rows are split before anyone looks. */
export function InputsBoard({ design }: { design: Design }) {
  const q = design.question;
  const rows = design.data.rows;
  const sealed = design.data.sealed_rows ?? 0;
  const share = rows ? Math.round((sealed / rows) * 100) : 0;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <Stagger index={0} className="flex flex-col gap-3 rounded-xl bg-muted/40 p-4">
        <div className="flex items-center gap-2">
          <span className="grid size-8 place-items-center rounded-lg bg-violet-500/12 text-violet-700 dark:text-violet-300">
            <FileQuestion className="size-4" aria-hidden />
          </span>
          <span className="font-medium text-sm">Question</span>
          <Badge variant="outline" className="ml-auto">
            {QUESTION_TYPES[q.question_type].label}
          </Badge>
        </div>
        <p className="font-(family-name:--font-lora) font-normal text-lg leading-snug">{q.text}</p>
        <div className="flex flex-wrap gap-1.5 text-xs">
          <Badge variant="secondary">{FORMED[q.looked] ?? FORMED.unknown}</Badge>
          {q.external && <Badge variant="outline">Typed in by hand, not checked</Badge>}
          {!q.external && (
            <Badge variant="outline">
              Question v{q.version} · {q.status}
            </Badge>
          )}
        </div>
      </Stagger>
      <Stagger index={1} className="flex flex-col gap-3 rounded-xl bg-muted/40 p-4">
        <div className="flex items-center gap-2">
          <span className="grid size-8 place-items-center rounded-lg bg-teal-500/12 text-teal-700 dark:text-teal-300">
            <Database className="size-4" aria-hidden />
          </span>
          <span className="font-medium text-sm">Published data</span>
          <Badge variant="outline" className="ml-auto">
            Ready for {design.data.readiness}
          </Badge>
        </div>
        <div className="flex items-baseline gap-2">
          <AnimatedNumber value={rows} className="font-heading text-3xl tabular-nums" />
          <span className="text-muted-foreground text-sm">rows · outcome {design.data.outcome ?? "none"}</span>
        </div>
        <div className="flex flex-col gap-1.5">
          <div
            className="flex h-3 overflow-hidden rounded-full bg-muted"
            role="img"
            aria-label={`${100 - share}% for exploration, ${share}% sealed`}
          >
            <motion.div
              className="h-full bg-teal-500/70"
              initial={{ width: 0 }}
              animate={{ width: `${100 - share}%` }}
              transition={spring}
            />
            {sealed > 0 && (
              <motion.div
                className="h-full bg-slate-700 dark:bg-slate-400"
                initial={{ width: 0 }}
                animate={{ width: `${share}%` }}
                transition={{ ...spring, delay: 0.15 }}
              />
            )}
          </div>
          <div className="flex justify-between text-muted-foreground text-xs">
            <span>Exploration: {(rows - sealed).toLocaleString()} rows</span>
            <span className="flex items-center gap-1">
              {sealed > 0 ? (
                <>
                  <Lock className="size-3" aria-hidden /> Sealed: {sealed.toLocaleString()} rows, opened once
                </>
              ) : (
                "No sealed part"
              )}
            </span>
          </div>
        </div>
        {design.data.constraints.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {design.data.constraints.map((c) => (
              <Badge key={`${c.kind}-${c.columns.join()}`} variant="secondary" className="font-normal">
                {words(c.kind)}
                {c.columns.length ? `: ${c.columns.join(", ")}` : ""}
              </Badge>
            ))}
          </div>
        )}
      </Stagger>
    </div>
  );
}

function armText(protocol: Protocol, arm: string | null): string {
  if (arm) return words(arm);
  return protocol.question_type === "ablation" ? "Full pipeline" : "As the standard sets it";
}

function splitsOf(protocol: Protocol): number {
  const v = protocol.validation;
  if (v.scheme === "repeated_kfold") return (v.folds ?? 1) * (v.repeats ?? 1);
  if (v.scheme.startsWith("rolling")) return v.origins ?? 1;
  return v.folds ?? 1;
}

/** B2: every configuration that will run, before anything runs. */
export function MatrixBoard({ protocol }: { protocol: Protocol }) {
  const splits = splitsOf(protocol);
  const modelled = protocol.matrix.some((c) => c.role !== "estimate");
  return (
    <div className="flex flex-col gap-4">
      {modelled && (
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <AnimatedNumber value={protocol.matrix.length} className="font-heading text-3xl tabular-nums" />
          <span className="text-muted-foreground text-sm">configurations ×</span>
          <AnimatedNumber value={splits} className="font-heading text-3xl tabular-nums" />
          <span className="text-muted-foreground text-sm">splits =</span>
          <AnimatedNumber
            value={protocol.matrix.length * splits}
            className="font-heading text-3xl text-primary tabular-nums"
          />
          <span className="text-muted-foreground text-sm">runs, listed now, before any result</span>
        </div>
      )}
      <div className="flex flex-col divide-y rounded-xl bg-card ring-1 ring-foreground/10">
        {protocol.matrix.map((c, i) => (
          <Stagger
            key={c.id}
            index={i}
            className="grid grid-cols-[2.5rem_minmax(0,1fr)] items-start gap-x-3 gap-y-1 px-4 py-3 sm:grid-cols-[2.5rem_minmax(0,14rem)_minmax(0,1fr)_auto]"
          >
            <span className="pt-0.5 font-mono text-muted-foreground text-xs">{c.id}</span>
            <span className="flex min-w-0 flex-col">
              <span className="font-medium text-sm">{words(c.model.replace(/^registered:|^estimate:/, ""))}</span>
              <span className="text-muted-foreground text-xs">{armText(protocol, c.arm)}</span>
            </span>
            <span className="text-muted-foreground text-xs leading-relaxed max-sm:col-start-2">
              {c.steps.length > 0 ? c.steps.map((x) => words(x)).join(" → ") : "No preprocessing"}
            </span>
            <Badge
              variant={c.role === "baseline" ? "default" : "secondary"}
              className="capitalize max-sm:col-start-2 max-sm:w-fit"
            >
              {c.role === "baseline" && protocol.question_type === "ablation" ? "Full pipeline" : c.role}
            </Badge>
          </Stagger>
        ))}
      </div>
    </div>
  );
}

/** B3: how the rows are split, drawn: what the model learns on and what it is scored on. */
export function SplitBoard({ protocol }: { protocol: Protocol }) {
  const still = useReducedMotion();
  const v = protocol.validation;
  const rolling = v.scheme.startsWith("rolling");
  const k = rolling ? (v.origins ?? 5) : (v.folds ?? 5);
  const blocks = rolling ? k + 1 : k;
  const rows = Array.from({ length: Math.min(rolling ? k : k, 5) }, (_, i) => i);
  if (!["repeated_kfold", "group_kfold", "rolling_origin", "rolling_origin_grouped"].includes(v.scheme))
    return (
      <div className="rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">
        <span className="font-medium">{words(v.scheme)}</span>
        <p className="mt-1 text-muted-foreground">{noSplitText(v.sealed, v.blind)}</p>
      </div>
    );
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-muted/40 p-4">
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <span className="font-medium text-sm">{words(v.scheme)}</span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-sky-500/70" /> Learns on
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-amber-500" /> Scored on
        </span>
        {rolling && <span className="text-muted-foreground">time runs left to right →</span>}
        {v.group_by.length > 0 && (
          <span className="text-muted-foreground">each block holds whole units ({v.group_by.join(", ")})</span>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        {rows.map((fold) => (
          <div key={fold} className="flex items-center gap-2">
            <span className="w-14 shrink-0 text-muted-foreground text-xs">
              {rolling ? `Origin ${fold + 1}` : `Fold ${fold + 1}`}
            </span>
            <div className="flex h-5 flex-1 gap-0.5">
              {Array.from({ length: blocks }, (_, b) => {
                const scored = rolling ? b === fold + 1 : b === fold;
                const learns = rolling ? b <= fold : !scored;
                return (
                  <motion.div
                    key={`${fold}-${String(b)}`}
                    className={cn("flex-1 rounded-sm", blockTone(scored, learns))}
                    initial={still ? false : { opacity: 0, scaleY: 0.4 }}
                    animate={{ opacity: 1, scaleY: 1 }}
                    transition={{ ...spring, delay: still ? 0 : fold * 0.08 + b * 0.02 }}
                  />
                );
              })}
              {v.sealed && (
                <div className="flex w-12 shrink-0 items-center justify-center rounded-sm bg-slate-700 text-white dark:bg-slate-400 dark:text-slate-900">
                  <Lock className="size-3" aria-label="Sealed" />
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
      <p className="text-muted-foreground text-xs">
        {v.repeats && v.repeats > 1 ? `Repeated ${v.repeats} times with new shuffles. ` : ""}
        Everything that learns ({v.learned_in_fold.map((s) => words(s).toLowerCase()).join(", ") || "nothing"}) learns
        on the blue part of each row only.
        {v.sealed ? " The locked block stays shut until the plan is approved." : ""}
      </p>
    </div>
  );
}

/** B4: the rule as a picture. Where the interval of the difference falls decides the conclusion. */
export function RuleBoard({ protocol }: { protocol: Protocol }) {
  const sesoi = protocol.analysis.rule.sesoi;
  const still = useReducedMotion();
  const W = 600;
  const s = sesoi ?? 1;
  const x = (value: number) => W / 2 + (value / (3 * s)) * (W / 2);
  const examples: { label: string; lo: number; hi: number; tone: string }[] = sesoi
    ? [
        { label: "Matters: the whole interval beyond the line", lo: 1.3 * s, hi: 2.5 * s, tone: "bg-emerald-500" },
        {
          label: "Practically the same: the whole interval inside the band",
          lo: -0.6 * s,
          hi: 0.7 * s,
          tone: "bg-sky-500",
        },
        { label: "Not enough data to say: the interval crosses", lo: -0.8 * s, hi: 1.8 * s, tone: "bg-amber-500" },
      ]
    : [
        { label: "Better: the whole interval above zero", lo: 0.4 * s, hi: 1.6 * s, tone: "bg-emerald-500" },
        { label: "Not enough data to say: the interval crosses zero", lo: -0.8 * s, hi: 1.1 * s, tone: "bg-amber-500" },
      ];
  const pct = (value: number) => `${(x(value) / W) * 100}%`;
  return (
    <div className="flex flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <div className="grid gap-x-4 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
        <ul className="hidden flex-col pt-7 sm:flex">
          {examples.map((e) => (
            <li key={e.label} className="flex h-10 items-center text-muted-foreground text-xs leading-tight">
              {e.label}
            </li>
          ))}
        </ul>
        <div
          className="relative pt-7"
          role="img"
          aria-label="Where the interval of the difference falls decides the conclusion"
        >
          {sesoi && (
            <div
              className="absolute top-6 bottom-0 rounded-md bg-sky-500/10 ring-1 ring-sky-500/25"
              style={{ left: pct(-s), width: `${((x(s) - x(-s)) / W) * 100}%` }}
            />
          )}
          <div className="absolute top-6 bottom-0 w-px bg-foreground/50" style={{ left: "50%" }} />
          <span className="absolute top-0 -translate-x-1/2 text-[11px] text-muted-foreground" style={{ left: "50%" }}>
            0
          </span>
          {sesoi && (
            <>
              <span
                className="absolute top-0 -translate-x-1/2 text-[11px] text-sky-700 dark:text-sky-300"
                style={{ left: pct(s) }}
              >
                +{sesoi}
              </span>
              <span
                className="absolute top-0 -translate-x-1/2 text-[11px] text-sky-700 dark:text-sky-300"
                style={{ left: pct(-s) }}
              >
                −{sesoi}
              </span>
            </>
          )}
          <ul className="relative flex flex-col">
            {examples.map((e, i) => (
              <li key={e.label} className="relative h-10">
                <motion.div
                  className={cn("absolute top-1/2 h-2.5 -translate-y-1/2 rounded-full", e.tone)}
                  style={{ left: pct(e.lo) }}
                  initial={still ? false : { width: 0 }}
                  animate={{ width: `${((x(e.hi) - x(e.lo)) / W) * 100}%` }}
                  transition={{ ...spring, delay: still ? 0 : 0.2 + i * 0.15 }}
                />
                <span className="absolute bottom-0 left-0 text-[10px] text-muted-foreground sm:hidden">{e.label}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <blockquote className="border-primary border-l-2 pl-3 text-sm leading-relaxed">
        {[protocol.analysis.rule.text, protocol.analysis.rule.family].filter(Boolean).join(" ")}
      </blockquote>
    </div>
  );
}

const LEAK: Record<LeakItem["status"], { icon: typeof CircleCheck; tone: string; label: string }> = {
  pass: {
    icon: CircleCheck,
    tone: "text-emerald-600 dark:text-emerald-400",
    label: "Passed",
  },
  fail: { icon: CircleX, tone: "text-destructive", label: "Failed" },
  warn: {
    icon: TriangleAlert,
    tone: "text-amber-600 dark:text-amber-400",
    label: "Needs your answer",
  },
  not_applicable: { icon: CircleMinus, tone: "text-muted-foreground", label: "Not applicable" },
};

/** The leakage checklist as chips; each one opens its evidence on hover and focus. */
export function LeakChips({ items }: { items: LeakItem[] }) {
  const still = useReducedMotion();
  return (
    <ul className="grid gap-x-6 sm:grid-cols-2">
      {items.map((item, i) => {
        const look = LEAK[item.status];
        const Icon = look.icon;
        return (
          <motion.li
            key={item.code}
            initial={still ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...spring, delay: still ? 0 : i * 0.05 }}
            className="flex gap-2.5 py-1.5 text-sm"
          >
            <Icon className={cn("mt-0.5 size-4 shrink-0", look.tone)} aria-label={look.label} />
            <span className="min-w-0">
              <span className="font-semibold">{item.code}</span> <span className="text-foreground">{item.text}</span>
              <span className="mt-0.5 block text-muted-foreground text-xs">{item.detail}</span>
            </span>
          </motion.li>
        );
      })}
    </ul>
  );
}
