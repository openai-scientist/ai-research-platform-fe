"use client";

import type { ReactNode } from "react";

import { Download, FileJson, FileText, LockKeyhole, Network, ShieldCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { fetchArtifacts } from "@/lib/api/services/fetch-artifacts";

import type { ExperimentDesignModel } from "./experiment-design-model";

/* Experiment Design read in plain words, from the plan the stage records (`experiment_design.plan/v1`), its review
   and its lock: one hypothesis at a time, the review, and the lock. Nothing is computed here beyond rounding and
   counting: every number is the stage's own. Hashes, ids and raw records stay in the documents. */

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
const words = (value: string) => value.replaceAll("_", " ");
const count = (value: number) => value.toLocaleString("en-US");
const signed = (value: number, digits = 3) => value.toFixed(digits).replace(/^-/, "−");
const percent = (value: number) => `${Math.round(value * 100)}%`;
const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const DIRECTION: Record<string, string> = { "<0": "below zero", ">0": "above zero", "!=0": "away from zero" };
const direction = (value: unknown) => DIRECTION[str(value).replaceAll(" ", "")] ?? str(value);
// the record stacks provenance labels in front of the reason ("the agent proposed it: the agent's own value: …")
const PROVENANCE =
  /^(the agent proposed it|the agent's own value|the researcher set it|the researcher's own value):\s*/i;
function sizeReason(reason: string) {
  let rest = reason;
  let byAgent = false;
  for (let match = PROVENANCE.exec(rest); match; match = PROVENANCE.exec(rest)) {
    byAgent ||= /agent/i.test(match[1]);
    rest = rest.slice(match[0].length);
  }
  return `${byAgent ? "Why this size (the agent's choice)" : "Why this size"}: ${rest}`;
}
const METRIC: Record<string, string> = {
  log_odds_ratio: "log odds ratio",
  odds_ratio: "odds ratio",
  risk_difference: "risk difference",
  mean_difference: "mean difference",
};
const metric = (value: unknown) => METRIC[str(value)] ?? words(str(value));

type PlanHypothesis = Rec & { id: string };

function planHypotheses(model: ExperimentDesignModel): PlanHypothesis[] {
  const order = ["primary", "secondary", "exploratory"];
  return recs(model.plan?.hypotheses)
    .flatMap((h): PlanHypothesis[] => (str(h.id) ? [{ ...h, id: str(h.id) }] : []))
    .sort((a, b) => order.indexOf(str(a.role)) - order.indexOf(str(b.role)));
}

/** Whether the plan carries what these plain steps read; without it the scene keeps its earlier views. */
export function hasPlainPlan(model: ExperimentDesignModel) {
  return planHypotheses(model).length > 0;
}

function Lead({ children }: { children: ReactNode }) {
  return <p className="max-w-[80ch] text-[15px] leading-relaxed">{children}</p>;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="pt-1.5 text-muted-foreground text-xs sm:pt-0.5">{label}</dt>
      <dd className="min-w-0 break-words leading-relaxed">{children}</dd>
    </>
  );
}

const Muted = ({ children }: { children: ReactNode }) => <span className="text-muted-foreground">{children}</span>;

/* ---------- One hypothesis: what it estimates, how it is tested, its rehearsal, how it got here ---------- */

function outcomeWords(h: Rec) {
  const program = rec(h.program);
  return strs(program?.outcome).join(", ") || str(rec(rec(h.estimand)?.outcome)?.variable);
}

function splitRows(model: ExperimentDesignModel) {
  const split = rec(rec(model.plan?.design_diagnosis)?.split);
  return num(split?.n_confirmation);
}

/** What the whole plan says once: how many tests, how they are judged together, which rows give the verdicts. */
export function planLine(model: ExperimentDesignModel) {
  const hypotheses = planHypotheses(model);
  const family = rec(model.plan?.family_structure);
  const alpha = num(family?.alpha);
  const order = strs(family?.order);
  const confirmation = splitRows(model);
  const families = [...new Set(hypotheses.map((h) => words(str(rec(h.program)?.family))).filter(Boolean))];
  return [
    `${plural(hypotheses.length, "test")}, ${families.length === 1 ? `each a ${families[0]}` : families.join(", ")}.`,
    alpha !== null
      ? `All are judged together with the Holm correction at ${percent(alpha)}${order.length ? `, in the order ${order.join(", ")}` : ""}, so testing several does not inflate false findings.`
      : "",
    confirmation !== null
      ? model.rows?.kind === "exploratory_all"
        ? `The tests read ${count(confirmation)} confirmation rows${model.rows.confirmation === "spent" ? " that an earlier run already opened" : ""}; you locked every result as exploratory.`
        : `The verdicts come from ${count(confirmation)} confirmation rows that stay sealed until Execution.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h4 className="font-medium text-sm">{title}</h4>
        {note && <span className="text-muted-foreground text-xs">{note}</span>}
      </div>
      {children}
    </section>
  );
}

function Rows({ children }: { children: ReactNode }) {
  return (
    <dl className="grid min-w-0 grid-cols-1 gap-x-4 gap-y-0.5 rounded-xl border bg-card px-4 py-3 text-sm sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)] sm:gap-y-2">
      {children}
    </dl>
  );
}

function EstimandRows({ h }: { h: PlanHypothesis }) {
  const estimand = rec(h.estimand);
  const exposure = rec(estimand?.exposure);
  const contrast = str(exposure?.contrast);
  return (
    <Rows>
      <Row label="Who">{str(estimand?.population) || <Muted>Every row of the table</Muted>}</Row>
      <Row label="What changes">
        {str(exposure?.variable)}
        {contrast && <Muted> · {contrast === "per unit" ? "per one-unit increase" : contrast}</Muted>}
      </Row>
      <Row label="What is measured">{outcomeWords(h)}</Row>
      <Row label="Reported as">{str(estimand?.summary_measure) || metric(estimand?.effect_measure)}</Row>
      {str(rec(h.speaks_for)?.measures_words) && (
        <Row label="What the result speaks for">
          <Muted>{str(rec(h.speaks_for)?.measures_words)}</Muted>
        </Row>
      )}
    </Rows>
  );
}

function TestRows({ h }: { h: PlanHypothesis }) {
  const program = rec(h.program);
  const rule = rec(h.decision_rule);
  const first = rec(h.first_answer);
  const fallback = recs(program?.fallbacks)[0];
  const covariates = strs(program?.covariates);
  const margin = num(rule?.sesoi) ?? num(program?.sesoi);
  const estimate = num(first?.estimate);
  const low = num(first?.ci_low);
  const high = num(first?.ci_high);
  return (
    <Rows>
      <Row label="Method">
        {words(str(program?.family))}
        {fallback && <Muted> · if it does not converge: {words(str(fallback.use))}</Muted>}
      </Row>
      <Row label="Adjusted for">{covariates.length ? covariates.join(", ") : <Muted>nothing</Muted>}</Row>
      {margin !== null && (
        <Row label="Counts as support">
          an effect {direction(rule?.direction)} of at least {margin} ({metric(rule?.metric)})
          {str(rule?.sesoi_reason) && (
            <span className="mt-0.5 line-clamp-3 block text-muted-foreground text-xs">
              {sizeReason(str(rule?.sesoi_reason))}
            </span>
          )}
        </Row>
      )}
      {estimate !== null && (
        <Row label="First look">
          <span className="tabular-nums">{signed(estimate)}</span>
          {low !== null && high !== null && (
            <Muted>
              {" "}
              (95% interval {signed(low)} to {signed(high)})
            </Muted>
          )}
          <Muted> on {count(num(first?.n_used) ?? 0)} exploration rows · a hint, not the verdict</Muted>
        </Row>
      )}
    </Rows>
  );
}

function Measure({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: "ok" | "warn" }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-lg bg-muted/40 px-3 py-2">
      <span className="text-muted-foreground text-xs">{label}</span>
      <span
        className={
          tone === "warn"
            ? "font-semibold text-amber-700 dark:text-amber-300"
            : tone === "ok"
              ? "font-semibold text-emerald-700 dark:text-emerald-300"
              : "font-semibold"
        }
      >
        {value}
      </span>
      {note && <span className="text-muted-foreground text-xs leading-snug">{note}</span>}
    </div>
  );
}

function RehearsalTiles({ model, h }: { model: ExperimentDesignModel; h: PlanHypothesis }) {
  const d = rec(rec(rec(model.plan?.design_diagnosis)?.hypotheses)?.[h.id]);
  const powerValue = num(rec(d?.power)?.value);
  const nullRuns = rec(d?.null);
  const falseRate = num(nullRuns?.false_positive_rate);
  const level = num(d?.alpha);
  const coverage = num(rec(d?.planted)?.coverage);
  const split = rec(d?.split);
  const needed = num(split?.required_n);
  const have = num(split?.n_confirmation);
  const light = powerValue === null && falseRate === null && coverage === null;
  return (
    <div className="flex flex-col gap-2">
      {light && (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-amber-900 text-sm dark:text-amber-200">
          Only a light check was run for {h.id}: the test ran on a stand-in copy of the data, but its power, false
          alarms and recovery of a known effect were not measured.
        </p>
      )}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <Measure
          label="Finds an effect of the size that matters"
          value={powerValue !== null ? percent(powerValue) : "Not measured"}
          note={powerValue !== null ? "of simulated runs (80% is enough)" : undefined}
          tone={powerValue === null || powerValue < 0.8 ? "warn" : "ok"}
        />
        <Measure
          label="False alarms"
          value={falseRate !== null ? `${(falseRate * 100).toFixed(1)}%` : "Not measured"}
          note={
            falseRate !== null && level !== null
              ? `when there is no effect (allowed about ${(level * 100).toFixed(1)}%)`
              : undefined
          }
          tone={falseRate === null ? "warn" : str(nullRuns?.label) === "calibrated" ? "ok" : "warn"}
        />
        <Measure
          label="Recovers a known effect"
          value={coverage !== null ? percent(coverage) : "Not measured"}
          note={coverage !== null ? "of intervals hold the planted effect (95% expected)" : undefined}
          tone={coverage === null ? "warn" : undefined}
        />
        <Measure
          label="Confirmation rows"
          value={have !== null ? count(have) : "Not measured"}
          note={needed !== null ? `${count(needed)} needed` : undefined}
          tone={have !== null && needed !== null ? (have >= needed ? "ok" : "warn") : undefined}
        />
      </div>
    </div>
  );
}

const KIND_WORDS: Record<string, string> = {
  estimand: "What it estimates",
  family: "Method",
  adjustment_set: "Adjusted for",
  exposure_form: "How the changing column enters",
  rows_kept: "Rows kept",
  margin: "Smallest effect that matters",
  direction: "Expected direction",
  fork: "Extra analyses",
  analysis: "Test program",
};

function historyValue(value: unknown): string | null {
  if (value === null || value === undefined) return "none";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return words(value);
  if (Array.isArray(value)) return strs(value).join(", ") || "none";
  return null;
}

/** Each part of the design of one hypothesis with every version it went through in this stage, oldest first. */
function DesignHistory({ model, h }: { model: ExperimentDesignModel; h: PlanHypothesis }) {
  const rows = recs(model.plan?.decisions).filter(
    (d) => str(d.stage) === "experiment_design" && str(d.id).includes(`:${h.id}#`) && KIND_WORDS[str(d.kind)],
  );
  const version = (id: string) => Number(id.split("#")[1]?.split("@")[0] ?? 0);
  const kinds = Object.keys(KIND_WORDS).flatMap((kind) => {
    const list = rows.filter((d) => str(d.kind) === kind).sort((a, b) => version(str(a.id)) - version(str(b.id)));
    return list.length ? [{ kind, list }] : [];
  });
  if (!kinds.length) return null;
  // a margin of a test on the share of an event is recorded in percentage points of that share, while the
  // test reads it as a log odds ratio: say both, so 2.8 and 0.1175 are not read as two different sizes
  const main = model.tests.find((t) => t.hypotheses.includes(h.id) && (t.role === "primary" || t.role === "secondary"));
  const onShare = /logistic/.test(main?.method ?? "");
  const shown = (kind: string, value: unknown) => {
    const text = historyValue(value);
    return kind === "margin" && onShare && typeof value === "number" ? `${text} percentage points` : text;
  };
  return (
    <ul className="flex flex-col divide-y rounded-xl border bg-card text-sm">
      {kinds.map(({ kind, list }) => {
        const last = list.at(-1) as Rec;
        const values = list.map((d) => shown(kind, d.value));
        // a rebuild that kept the same value is one step of the story, not two
        const chain = values.every((v) => v !== null)
          ? (values as string[]).filter((v, i, all) => i === 0 || v !== all[i - 1])
          : null;
        const changed = list.length > 1;
        return (
          <li key={kind} className="flex min-w-0 flex-col gap-1 px-4 py-2.5 sm:flex-row sm:items-baseline sm:gap-4">
            <span className="shrink-0 text-muted-foreground text-xs sm:w-40">{KIND_WORDS[kind]}</span>
            <span className="min-w-0 flex-1 break-words leading-relaxed">
              {chain ? chain.join(" → ") : "recorded"}
              {kind === "margin" && onShare && typeof last.value === "number" && main?.sesoi !== undefined && (
                <Muted> (the test reads it as {main.sesoi} log odds ratio)</Muted>
              )}
              <Muted>
                {" "}
                · {changed ? `${plural(list.length, "version")}, ` : ""}last by{" "}
                {str(last.by) === "researcher" ? "you" : str(last.by)}
              </Muted>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function HypothesisDesign({ model, hid }: { model: ExperimentDesignModel; hid: string }) {
  const h = planHypotheses(model).find((item) => item.id === hid);
  if (!h) return null;
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex min-w-0 items-start gap-2.5">
        <span className="mt-0.5 inline-flex h-6 shrink-0 items-center rounded-md bg-primary px-2 font-bold font-mono text-primary-foreground text-xs">
          {h.id}
        </span>
        <p className="min-w-0 flex-1 font-medium leading-snug">{str(h.statement)}</p>
        {str(h.role) === "primary" && <Badge className="shrink-0">Primary</Badge>}
      </div>
      <Section title="What it estimates">
        <EstimandRows h={h} />
      </Section>
      <Section title="How it is tested">
        <TestRows h={h} />
      </Section>
      <Section title="Rehearsal on simulated data">
        <RehearsalTiles model={model} h={h} />
      </Section>
      <Section title="How it got here" note="every version recorded in this stage, oldest first">
        <DesignHistory model={model} h={h} />
      </Section>
    </div>
  );
}

export function planHypothesisIds(model: ExperimentDesignModel) {
  return planHypotheses(model).map((h) => ({ id: h.id, role: str(h.role) }));
}

/* ---------- 5 · Review the plan ---------- */

/** Why the review stopped short, as the engine records it: "reviewer: reason" for a reviewer that
 * gave no answer, or a plain reason (the changed version was not reviewed again), joined by "; ". */
function reviewGaps(incomplete: string) {
  let silent = false;
  const sentences = incomplete
    .split("; ")
    .map((part) => part.replace(/:\s*ProviderUnavailable:.*$/i, "").trim())
    .filter(Boolean)
    .map((part) => {
      const [name, ...why] = part.split(": ");
      if (!why.length) return `${capital(part)}.`;
      silent = true;
      return `${capital(name)} gave no answer in time (${why.join(": ")}).`;
    });
  return { silent, sentences };
}

export function PlainReview({ model }: { model: ExperimentDesignModel }) {
  const findings = model.findings?.findings ?? [];
  const incomplete = model.findings?.incomplete ?? "";
  const round = model.findings?.round;
  const open = findings.filter((finding) => str(finding.status) !== "resolved");
  return (
    <div className="flex flex-col gap-4">
      {incomplete ? (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3">
          <p className="font-medium text-amber-900 dark:text-amber-200">
            {reviewGaps(incomplete).silent ? "The review did not finish." : "The last version was not reviewed."}
          </p>
          <p className="mt-0.5 text-sm leading-relaxed">
            {reviewGaps(incomplete).sentences.join(" ")} The plan was locked without that check.
            {findings.length === 0 ? " The reviewers who answered raised no issues." : ""}
          </p>
        </div>
      ) : (
        <Lead>
          {findings.length === 0
            ? "An independent reviewer read the plan and raised no issues."
            : `An independent reviewer raised ${plural(findings.length, "issue")}; ${plural(open.length, "is", "are")} still open.`}
          {round !== undefined && round > 1 && <Muted> This was review round {round}.</Muted>}
        </Lead>
      )}
      {findings.length > 0 && (
        <ul className="flex flex-col gap-2">
          {findings.map((finding) => (
            <li key={finding.id} className="flex min-w-0 items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm">
              {finding.severity && (
                <Badge variant={finding.severity === "major" ? "destructive" : "secondary"} className="shrink-0">
                  {words(finding.severity)}
                </Badge>
              )}
              <span className="min-w-0 flex-1 break-words leading-relaxed">{finding.issue}</span>
              {finding.status && <Muted>{words(finding.status)}</Muted>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------- 6 · Lock & hand off ---------- */

const DOC_NAMES: Record<string, string> = {
  "experiment_design.exp_plan/v1": "Statistical analysis plan",
  "experiment_design.plan/v1": "Full plan (machine-readable)",
  "experiment_design.lock/v1": "Lock record",
  "experiment_design.experiment_index/v2": "Hypothesis-to-test map",
  "experiment_design.decisions/v1": "Your decisions",
  "review.findings/v1": "Review findings",
  "stage.story/v1": "Stage story",
};

const DOC_WHAT: Record<string, string> = {
  "experiment_design.exp_plan/v1": "The plan to read: hypotheses, tests, rows and decision rules",
  "experiment_design.plan/v1": "The same plan as data, which Execution runs",
  "experiment_design.lock/v1": "When and by whom the plan was locked, with its fingerprints",
  "experiment_design.experiment_index/v2": "Which test answers which hypothesis",
  "experiment_design.decisions/v1": "Every choice you made, with its reason",
  "review.findings/v1": "What the independent reviewer flagged and how it was settled",
  "stage.story/v1": "How this stage went, step by step",
};

const DOC_ICON: Record<string, ReactNode> = {
  "experiment_design.plan/v1": <FileJson className="size-4" aria-hidden />,
  "experiment_design.lock/v1": <LockKeyhole className="size-4" aria-hidden />,
  "experiment_design.experiment_index/v2": <Network className="size-4" aria-hidden />,
  "review.findings/v1": <ShieldCheck className="size-4" aria-hidden />,
};

const DECISION_WORDS: Record<string, (subject: string, value: string) => string> = {
  column_time: (subject, value) => `${subject} is recorded ${value} the exposure, so it can be adjusted for`,
  adjustment_set: (subject, value) => `${subject} is adjusted for ${value}`,
  prior_look: (_subject, value) => `You have ${value === "seen" ? "already seen" : value} part of the data`,
};

export function PlainLock({
  model,
  projectId,
  runId,
}: {
  model: ExperimentDesignModel;
  projectId: string;
  runId: string;
}) {
  const decisionsDoc = model.documents.findLast((doc) => doc.item.schema_id === "experiment_design.decisions/v1");
  const yours = recs(decisionsDoc?.body?.decisions).filter((row) => str(row.by) === "researcher");
  const seen = new Set<string>();
  const documents = [...model.documents]
    .reverse()
    .filter((doc) => {
      const schema = doc.item.schema_id ?? "";
      if (!DOC_NAMES[schema] || seen.has(schema)) return false;
      seen.add(schema);
      return true;
    })
    .sort(
      (a, b) =>
        Object.keys(DOC_NAMES).indexOf(a.item.schema_id ?? "") - Object.keys(DOC_NAMES).indexOf(b.item.schema_id ?? ""),
    );
  return (
    <div className="flex flex-col gap-5">
      {/* the step's strip already says when and by whom the plan was locked */}
      {!model.isLocked && (
        <Lead>
          The plan is not locked yet. Locking fixes the hypotheses, methods, adjustment, rows and decision rules.
        </Lead>
      )}

      {yours.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="font-medium text-sm">What you decided ({yours.length})</h3>
          <ul className="flex flex-col divide-y rounded-xl border">
            {yours.map((row) => {
              const kind = str(row.kind);
              const value = Array.isArray(row.value) ? strs(row.value).join(", ") : str(row.value);
              const say = DECISION_WORDS[kind];
              return (
                <li key={str(row.id)} className="px-4 py-2.5 text-sm leading-relaxed">
                  {say ? say(str(row.subject), value) : `${words(kind)} · ${str(row.subject)}: ${value}`}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {documents.length > 0 && (
        <section className="flex flex-col gap-2.5">
          <h3 className="font-semibold text-base">What Execution received</h3>
          <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {documents.map((doc) => {
              const schema = doc.item.schema_id ?? "";
              return (
                <li key={doc.item.id} className="flex min-w-0 items-start gap-3 rounded-xl border bg-card p-3.5">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-foreground text-background">
                    {DOC_ICON[schema] ?? <FileText className="size-4" aria-hidden />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-sm">{DOC_NAMES[schema]}</p>
                    {DOC_WHAT[schema] && (
                      <p className="mt-0.5 text-muted-foreground text-xs leading-snug">{DOC_WHAT[schema]}</p>
                    )}
                  </div>
                  <Button asChild variant="outline" size="icon-sm">
                    <a
                      href={fetchArtifacts.getDownloadUrl(projectId, runId, doc.item.id)}
                      aria-label={`Download ${DOC_NAMES[schema]}`}
                      title="Download"
                    >
                      <Download aria-hidden />
                    </a>
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
