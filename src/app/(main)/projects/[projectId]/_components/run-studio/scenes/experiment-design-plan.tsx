"use client";

import type { ReactNode } from "react";

import { cn } from "cn";
import { AlertTriangle, ArrowRight, BarChart3, GitBranch, ListChecks, Sigma } from "lucide-react";

import { type AnalysisVariant, analysisVariants, HypothesisTag } from "./execution-visuals";
import { PlanBoard } from "./experiment-design-board";
import type { ExperimentDesignModel } from "./experiment-design-model";

/* The locked plan on one page: what is tested, how each test is checked again, which figures the report will draw,
   the rules fixed before any result and what the plan knowingly leaves open. Every line is read from the plan the
   stage records (`experiment_design.plan/v1`); nothing is computed here beyond counting. */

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
const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const strs = (value: unknown): string[] => (Array.isArray(value) ? value.flatMap((item) => str(item) || []) : []);
const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const words = (value: string) => value.replaceAll("_", " ");

const CHART_WORDS: Record<string, string> = {
  flow_diagram: "Flow of rows",
  estimate_interval: "Estimate with interval",
  design_diagnosis: "Power of each test",
  balance: "Balance of groups",
  spec_curve: "Every specification",
  table_one: "Table 1",
};

const GAP_WORDS: Record<string, string> = {
  robustness_not_done: "Only code's comparison designs; no negative control or comparison of the agent's own",
  forecasts_not_done: "No forecast of the verdicts was recorded",
  rival_not_tested: "A rival the data could rule out has no test of its own",
  teach_back_not_compared: "Your summary of the plan was not checked against it",
  question_not_asked: "Not asked whether you saw results before the plan",
  rival_not_adjusted: "A rival explanation is named but not adjusted for",
  diagnosis_not_done: "The rehearsal was light: power and false alarms not measured",
  negative_control_none: "No negative control",
  external_validation_none: "No second data source checks the result",
};

function Fact({ label, value, note, strong }: { label: string; value: string; note?: string; strong?: boolean }) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-0.5 rounded-xl px-3.5 py-3",
        strong ? "bg-foreground text-background" : "border bg-card",
      )}
    >
      <span className={cn("text-xs", strong ? "opacity-75" : "text-muted-foreground")}>{label}</span>
      <span className="break-words font-semibold text-lg tabular-nums leading-tight">{value}</span>
      {note && <span className={cn("text-xs leading-snug", strong ? "opacity-80" : "text-foreground/70")}>{note}</span>}
    </div>
  );
}

function Part({
  icon,
  title,
  note,
  children,
  className,
}: {
  icon: ReactNode;
  title: string;
  note?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4", className)}>
      <header className="flex min-w-0 items-start gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-foreground text-background">{icon}</span>
        <div className="min-w-0">
          <h3 className="font-semibold text-[15px] leading-tight">{title}</h3>
          {note && <p className="mt-0.5 text-muted-foreground text-xs leading-snug">{note}</p>}
        </div>
      </header>
      {children}
    </section>
  );
}

/** The analyses of each hypothesis the plan declares: its main test, its forks, its negative control and one
 * analysis per group of data doubts. The checks a rule may add later are listed with the rules. */
function plannedAnalyses(hid: string, variants: ReadonlyMap<string, AnalysisVariant>) {
  return [...variants.entries()].filter(
    ([entryId]) =>
      (entryId === hid || entryId.startsWith(`${hid}-`)) &&
      !entryId.endsWith("-sensitivity") &&
      !entryId.endsWith("-freedman-lane"),
  );
}

export function PlanOverview({ model }: { model: ExperimentDesignModel }) {
  const plan = model.plan;
  const hypotheses = recs(plan?.hypotheses).filter((h) => str(h.id));
  const ids = hypotheses.map((h) => str(h.id));
  const family = rec(plan?.family_structure);
  const alpha = num(family?.alpha);
  const primary = str(family?.primary);
  const methods = [...new Set(hypotheses.map((h) => words(str(rec(h.program)?.family))).filter(Boolean))];
  const variants = analysisVariants(plan);
  const analyses = ids.map((hid) => ({ hid, list: plannedAnalyses(hid, variants) }));
  const extra = analyses.reduce((sum, item) => sum + Math.max(0, item.list.length - 1), 0);
  const figures = recs(plan?.figure_slots);
  const rules = recs(plan?.if_then);
  const gaps = recs(plan?.open_gaps);
  const confirmation = model.rows?.parts.find((part) => part.name === "confirmation")?.rows ?? null;

  const gapGroups = [...new Set(gaps.map((gap) => str(gap.kind)))].map((kind) => {
    const own = gaps.filter((gap) => str(gap.kind) === kind);
    const about = [...new Set(own.flatMap((gap) => str(gap.text).match(/^(H\d+):/)?.[1] ?? []))];
    return { kind, count: own.length, about, text: str(own[0]?.text) };
  });

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-6">
        <Fact
          strong
          label="Hypotheses"
          value={String(ids.length)}
          note={primary ? `${primary} is the primary` : undefined}
        />
        <Fact
          label="Method"
          value={methods.length === 1 ? capital(methods[0]) : `${methods.length} methods`}
          note={methods.length === 1 ? "for every test" : methods.join(", ")}
        />
        <Fact
          label="Verdict rule"
          value={alpha !== null ? `Holm at ${Math.round(alpha * 100)}%` : "Not stated"}
          note="all tests judged together"
        />
        <Fact
          label="Confirmation rows"
          value={confirmation !== null ? confirmation.toLocaleString("en-US") : "Not known"}
          note={
            model.rows?.confirmation === "spent"
              ? "opened by an earlier run"
              : model.rows?.kind === "exploratory_all"
                ? "read as exploratory"
                : "sealed until Execution"
          }
        />
        <Fact label="Extra analyses" value={String(extra)} note="re-test each result another way" />
        <Fact label="Figures" value={String(figures.length)} note="chosen before any result" />
      </div>

      <section className="flex min-w-0 flex-col gap-2.5">
        <h3 className="font-semibold text-base">Hypotheses and their tests</h3>
        <PlanBoard model={model} live={false} />
      </section>

      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Part
          icon={<GitBranch className="size-4" aria-hidden />}
          title="How each result is checked again"
          note="The main test decides the verdict; the others change one choice to see if the result holds."
        >
          <div className="flex min-w-0 flex-col gap-3">
            {analyses.map(({ hid, list }) => (
              <div key={hid} className="flex min-w-0 flex-col gap-1.5">
                <div className="flex items-center gap-2">
                  <HypothesisTag id={hid} />
                  <span className="text-muted-foreground text-xs">{list.length} analyses</span>
                </div>
                <ul className="flex min-w-0 flex-col divide-y rounded-lg border">
                  {list.map(([entryId, variant]) => {
                    const main = variant.label === "Main test";
                    return (
                      <li key={entryId} className="flex min-w-0 flex-col gap-0.5 px-3 py-2 sm:flex-row sm:gap-3">
                        <span
                          className={cn(
                            "shrink-0 font-semibold text-sm sm:w-36",
                            main && "text-amber-700 dark:text-amber-300",
                          )}
                        >
                          {variant.label}
                        </span>
                        <span className="min-w-0 text-foreground/80 text-sm leading-snug">{variant.change}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </Part>

        <Part
          icon={<BarChart3 className="size-4" aria-hidden />}
          title="Figures the report will draw"
          note="Chosen now, so a figure cannot be picked to flatter a result."
        >
          <ol className="flex min-w-0 flex-col gap-2">
            {figures.map((slot) => {
              const hid = str(slot.hypothesis_id);
              return (
                <li key={str(slot.id)} className="flex min-w-0 gap-3 rounded-lg border px-3 py-2.5">
                  <span className="grid size-8 shrink-0 place-items-center rounded-md bg-sky-600 font-mono font-semibold text-white text-xs dark:bg-sky-500 dark:text-sky-950">
                    {str(slot.id)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-sm">
                        {CHART_WORDS[str(slot.chart_key)] ?? capital(words(str(slot.chart_key)))}
                      </span>
                      {hid && <HypothesisTag id={hid} />}
                      {str(slot.placement) === "supplement" && (
                        <span className="rounded bg-muted px-1.5 py-px text-[11px] text-foreground/80">supplement</span>
                      )}
                    </div>
                    <p className="mt-0.5 text-foreground/80 text-sm leading-snug">{str(slot.question)}</p>
                    {str(slot.standard) && (
                      <p className="mt-0.5 text-muted-foreground text-xs">Drawn to {str(slot.standard)}</p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </Part>

        <Part
          icon={<ListChecks className="size-4" aria-hidden />}
          title="What happens if…"
          note="Fixed before any result, so a surprise in the data cannot change the test after the fact."
        >
          <ul className="flex min-w-0 flex-col divide-y rounded-lg border">
            {rules.map((rule) => {
              const deferred = str(rule.status) === "deferred";
              return (
                <li key={str(rule.branch)} className="flex min-w-0 flex-col gap-1 px-3 py-2.5">
                  <div className="flex min-w-0 items-start gap-2 text-sm">
                    <span className="min-w-0 flex-1 font-medium leading-snug">
                      If {str(rule.measure).replace(/\s*\(.*\)$/, "")}
                    </span>
                    {deferred && (
                      <span className="shrink-0 rounded bg-amber-400 px-1.5 py-px font-semibold text-[11px] text-amber-950">
                        Not built yet
                      </span>
                    )}
                  </div>
                  <p className="flex min-w-0 gap-1.5 text-foreground/75 text-sm leading-snug">
                    <ArrowRight className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                    <span className="line-clamp-2 min-w-0">{str(rule.rule)}</span>
                  </p>
                </li>
              );
            })}
          </ul>
        </Part>

        <Part
          icon={<AlertTriangle className="size-4" aria-hidden />}
          title="What the plan knowingly leaves open"
          note="Recorded at the lock; the report repeats them as limits."
        >
          {gapGroups.length ? (
            <ul className="flex min-w-0 flex-col gap-2">
              {gapGroups.map((group) => (
                <li
                  key={group.kind}
                  className="flex min-w-0 items-start gap-3 rounded-lg bg-amber-400/15 px-3 py-2.5 ring-1 ring-amber-500/40 ring-inset"
                >
                  <span className="grid h-6 min-w-6 shrink-0 place-items-center rounded-md bg-amber-400 px-1 font-semibold text-amber-950 text-xs tabular-nums">
                    {group.count}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-sm leading-snug">
                      {GAP_WORDS[group.kind] ?? capital(words(group.kind))}
                    </p>
                    {group.about.length > 0 && (
                      <p className="mt-0.5 text-foreground/70 text-xs">For {group.about.join(", ")}</p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground text-sm">The plan records nothing left open.</p>
          )}
        </Part>
      </div>

      {family && str(family.rule) && (
        <Part
          icon={<Sigma className="size-4" aria-hidden />}
          title="How the verdicts are judged together"
          note={strs(family.order).length ? `Reported in the order ${strs(family.order).join(", ")}` : undefined}
        >
          <p className="max-w-[90ch] text-foreground/85 text-sm leading-relaxed">
            {str(family.rule).split(/(?<=\.)\s/)[0]}
          </p>
        </Part>
      )}
    </div>
  );
}
