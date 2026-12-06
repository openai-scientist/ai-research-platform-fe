"use client";

import { Badge } from "@/components/ui/badge";

/* The plan the researcher is asked to lock, read from the engine's own record of it (`plan_review` on the lock
   question) rather than from the long text of the question: what is locked, what changed since they last looked,
   each hypothesis with how it is tested and what would count as support, the limits the plan states, and every
   decision with the id they can name to change it. Nothing here is computed; numbers are shown as the engine sent
   them, rounded for reading. */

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

const fixed = (value: number) => value.toFixed(3).replace(/^-/, "−");
const words = (value: string) => value.replaceAll("_", " ");

function shortValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(shortValue).join(", ") || "none";
  const row = rec(value);
  if (!row) return String(value);
  const lead = str(row.summary_measure) || str(row.contrast) || str(row.population);
  if (lead) return lead;
  const parts = Object.entries(row).flatMap(([key, item]) => {
    if (item === null || item === "" || (Array.isArray(item) && item.length === 0)) return [];
    return `${words(key)} ${shortValue(item)}`;
  });
  const text = parts.join("; ") || "none";
  return text.length > 120 ? `${text.slice(0, 119)}…` : text;
}

const PLAN_START = /^Plan review\s*$/;
const PLAN_END = /^You can approve all/;
const DUPLICATES = /^(Changed since your last answer|The agent's reading):/;
const LEAD_LABEL = /^(Decision|The data shows):\s*/;

/**
 * Splits the lock question's words around the plan that `PlanReview` shows from data: the lead (what approving does)
 * and the tail (what to answer, the state of the researcher's requests) stay as text; the plan's own lines, and the
 * lines the view shows itself, go. The agent's reading is returned apart, for the view to show under the question.
 */
export function splitPlanPrompt(prompt: string): { lead: string; tail: string; reading: string } {
  const lines = prompt.replace(/\r\n?/g, "\n").split("\n");
  const start = lines.findIndex((line) => PLAN_START.test(line.trim()));
  const end = lines.findIndex((line) => PLAN_END.test(line.trim()));
  const reading =
    lines.find((line) => line.startsWith("The agent's reading:"))?.replace("The agent's reading:", "") ?? "";
  if (start < 0) return { lead: prompt, tail: "", reading: "" };
  const lead = lines
    .slice(0, start)
    .filter((line) => !DUPLICATES.test(line.trim()))
    .map((line) => line.replace(LEAD_LABEL, ""))
    .join("\n");
  return { lead, tail: end > start ? lines.slice(end).join("\n") : "", reading: reading.trim() };
}

/** One change since the researcher last saw the plan, said as before → after for a decision that was replaced. */
function changeLines(changes: Rec[]): string[] {
  const byKey = new Map<string, { before?: unknown; after?: unknown; by?: string }>();
  for (const change of changes) {
    const key = str(change.id).split("#")[0];
    const entry = byKey.get(key) ?? {};
    const before = rec(change.before);
    const after = rec(change.after);
    if (before) entry.before = before.value;
    if (after) {
      entry.after = after.value;
      entry.by = str(after.by);
    }
    byKey.set(key, entry);
  }
  return [...byKey.entries()].map(([key, { before, after, by }]) => {
    const [kind, subject] = key.split(":");
    const what = `${words(kind)}${subject ? ` of ${subject}` : ""}`;
    if (before !== undefined && after !== undefined)
      return `${what}: ${shortValue(before)} → ${shortValue(after)}${by ? ` (by ${by})` : ""}`;
    if (after !== undefined) return `${what}: added ${shortValue(after)}${by ? ` (by ${by})` : ""}`;
    return `${what}: removed (was ${shortValue(before)})`;
  });
}

const DIRECTION: Record<string, string> = { "<0": "below zero", ">0": "above zero", "!=0": "away from zero" };

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="pt-1 text-muted-foreground sm:pt-0">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  );
}

function HypothesisPlan({ h }: { h: Rec }) {
  const estimand = rec(h.estimand);
  const method = rec(h.method);
  const sesoi = rec(h.sesoi);
  const power = rec(h.power);
  const control = rec(h.negative_control);
  const adjusted = recs(h.adjusted_for).map((row) => str(row.column));
  const estimates = recs(h.exploration_estimates);
  const own = estimates.find((row) => row.plan_own === true) ?? estimates[0];
  const bare = estimates.find((row) => row !== own && strs(row.covariates).length === 0);
  const forks = recs(h.forks).map((row) => words(str(row.name)));
  const margin = num(sesoi?.value);
  const powerValue = num(power?.value);
  return (
    <li className="flex flex-col gap-2 rounded-xl border px-3.5 py-3">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 inline-flex h-6 shrink-0 items-center rounded-md bg-primary px-2 font-bold font-mono text-primary-foreground text-xs">
          {str(h.id)}
        </span>
        <p className="line-clamp-3 font-medium leading-snug">{str(h.claim)}</p>
        {h.primary === true && <Badge className="shrink-0">Primary</Badge>}
      </div>
      <dl className="grid grid-cols-1 gap-x-3 gap-y-0.5 sm:grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] sm:gap-y-1.5 text-xs leading-relaxed">
        {estimand && <Fact label="Compares">{str(estimand.summary_measure) || shortValue(estimand)}</Fact>}
        {method && (
          <Fact label="Method">
            {words(str(method.family))}
            {str(method.contrast) && <span className="text-muted-foreground"> · {str(method.contrast)}</span>}
          </Fact>
        )}
        <Fact label="Adjusted for">{adjusted.length ? adjusted.join(", ") : "nothing"}</Fact>
        {margin !== null && (
          <Fact label="Counts as support">
            an effect {DIRECTION[str(sesoi?.direction).replaceAll(" ", "")] ?? str(sesoi?.direction)} of at least{" "}
            {margin} {str(sesoi?.unit)}
            {str(sesoi?.set_by) && <span className="text-muted-foreground"> · set by {str(sesoi?.set_by)}</span>}
          </Fact>
        )}
        <Fact label="Power">
          {powerValue !== null ? `${Math.round(powerValue * 100)}% at that effect` : "not computed for this effect"}
        </Fact>
        {own && num(own.estimate) !== null && (
          <Fact label="Exploration rows">
            <span className="tabular-nums">
              {fixed(num(own.estimate) ?? 0)}
              {num(own.ci_low) !== null && num(own.ci_high) !== null && (
                <span className="text-muted-foreground">
                  {" "}
                  [{fixed(num(own.ci_low) ?? 0)}, {fixed(num(own.ci_high) ?? 0)}]
                </span>
              )}
            </span>
            <span className="text-muted-foreground">
              {" "}
              · {strs(own.covariates).length ? `adjusted for ${strs(own.covariates).join(", ")}` : "no adjustment"}
              {num(own.n_used) !== null && ` · ${num(own.n_used)?.toLocaleString("en-US")} rows`}
            </span>
            {bare && num(bare.estimate) !== null && (
              <span className="block text-muted-foreground">
                without adjustment {fixed(num(bare.estimate) ?? 0)} · a hint, not the test
              </span>
            )}
          </Fact>
        )}
        {forks.length > 0 && (
          <Fact label="Checked beside it">
            <span className="flex flex-wrap gap-1">
              {forks.map((fork) => (
                <Badge key={fork} variant="outline" className="font-normal">
                  {fork}
                </Badge>
              ))}
            </span>
          </Fact>
        )}
        {control && (
          <Fact label="Negative control">
            {str(control.variable) || <span className="text-muted-foreground">none · {str(control.reason)}</span>}
          </Fact>
        )}
      </dl>
    </li>
  );
}

const LIMITS_SHOWN = 6;

export function PlanReview({ review, agentReading }: { review: Rec; agentReading?: string }) {
  const summary = rec(review.summary);
  const scope = rec(review.lock_scope);
  const hypotheses = recs(review.hypotheses);
  const primary = str(rec(summary?.primary)?.id);
  const changes = changeLines(recs(review.changes));
  const limits = recs(review.uncertainties);
  const reading = str(summary?.agent_reading) || (agentReading ?? "");
  const pending = [...new Set(recs(review.pending_edits).map((edit) => str(edit.words)))].filter(Boolean);
  return (
    <div className="flex flex-col gap-4 text-sm">
      <section className="flex flex-col gap-1">
        <h4 className="font-medium text-muted-foreground text-xs">The question the plan answers</h4>
        <p className="font-medium leading-snug">{str(summary?.question)}</p>
      </section>

      <section className="flex flex-col gap-1 rounded-lg bg-muted/40 px-3.5 py-2.5 text-xs leading-relaxed">
        <p>
          <span className="font-medium">Locking fixes</span> {strs(scope?.fixed).map(words).join(", ")}.
          {strs(scope?.open).length > 0 && (
            <>
              {" "}
              <span className="font-medium">Still open:</span> {strs(scope?.open).map(words).join(", ")}.
            </>
          )}
        </p>
        {str(scope?.rows) && <p className="text-muted-foreground">Rows: {str(scope?.rows)}</p>}
      </section>

      {changes.length > 0 && (
        <section className="flex flex-col gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs">
          <h4 className="font-medium text-amber-900 dark:text-amber-200">Changed since you last looked</h4>
          <ul className="flex flex-col gap-0.5">
            {changes.map((line) => (
              <li key={line} className="break-words">
                {line}
              </li>
            ))}
          </ul>
        </section>
      )}

      {pending.length > 0 && (
        <section className="flex flex-col gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs">
          <h4 className="font-medium text-amber-900 dark:text-amber-200">Your edits the agent has not built in yet</h4>
          <ul className="flex flex-col gap-1">
            {pending.map((line) => (
              <li key={line} className="break-words leading-relaxed">
                “{line}”
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-1.5">
        <h4 className="flex items-baseline justify-between text-xs">
          <span className="font-medium text-muted-foreground">Hypotheses and how each is tested</span>
          {primary && <span className="text-muted-foreground">primary {primary}</span>}
        </h4>
        <ul className="flex flex-col gap-2">
          {hypotheses.map((h) => (
            <HypothesisPlan key={str(h.id)} h={h} />
          ))}
        </ul>
      </section>

      {reading && (
        <section className="flex flex-col gap-1">
          <h4 className="font-medium text-muted-foreground text-xs">The agent's reading</h4>
          <p className="break-words text-xs leading-relaxed">{/[.!?”"]$/.test(reading) ? reading : `${reading}…`}</p>
        </section>
      )}

      {limits.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h4 className="font-medium text-muted-foreground text-xs">Limits the plan states ({limits.length})</h4>
          <ul className="flex flex-col gap-1 text-xs leading-relaxed">
            {limits.slice(0, LIMITS_SHOWN).map((limit) => (
              <li key={str(limit.id)} className="break-words">
                {str(limit.subject) && <span className="font-medium">{str(limit.subject)}: </span>}
                {str(limit.text)}
              </li>
            ))}
          </ul>
          {limits.length > LIMITS_SHOWN && (
            <p className="text-muted-foreground text-xs">
              {limits.length - LIMITS_SHOWN} more in the report of this stage.
            </p>
          )}
        </section>
      )}
    </div>
  );
}

/** Every decision of the plan with the id a reply names to change it; shown under the answer, as a reference. */
export function PlanDecisions({ review }: { review: Rec }) {
  const decisions = recs(review.decisions);
  if (decisions.length === 0) return null;
  return (
    <section className="flex flex-col gap-1.5">
      <h4 className="font-medium text-muted-foreground text-xs">Every decision in the plan ({decisions.length})</h4>
      <p className="text-muted-foreground text-xs">
        To change one, choose “Type your answer” above and write its id and the new value.
      </p>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-left text-xs">
          <thead className="bg-muted/50 text-muted-foreground">
            <tr>
              <th className="px-2.5 py-1.5 font-medium">Id</th>
              <th className="px-2.5 py-1.5 font-medium">Value</th>
              <th className="px-2.5 py-1.5 font-medium">By</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {decisions.map((decision) => (
              <tr key={str(decision.id)} className="align-top">
                <td className="whitespace-nowrap px-2.5 py-1.5 font-mono text-[11px]">{str(decision.id)}</td>
                <td className="max-w-[22rem] px-2.5 py-1.5">
                  <span className="line-clamp-2 break-words">{shortValue(decision.value)}</span>
                </td>
                <td className="whitespace-nowrap px-2.5 py-1.5 text-muted-foreground">
                  {str(decision.by)} · {str(decision.status)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
