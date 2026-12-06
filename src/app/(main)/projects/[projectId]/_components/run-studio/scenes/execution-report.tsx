"use client";

import type { ReactNode } from "react";

import { cn } from "cn";
import { ArrowUpRight } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { Button } from "@/components/ui/button";

import { type FigureSlot, ReportFigure, type ReportFigureSet } from "./execution-figures";
import type { ExecutionModel, ExecutionRecord } from "./execution-model";
import { TableOne, tableOneOf } from "./execution-table-one";
import { flagWords, formatNumber, HypothesisTag, readerLimit, VerdictBadge } from "./execution-visuals";

/* The experiment report: the run laid out the way a reader of a study expects it, from the run's own records.
 * The table of main results, the conclusion the researcher accepted for each hypothesis, the figures the plan
 * chose, how the study was done, its limits and how it can be repeated. Every number is the bundle's own; this
 * page only places them. The Results and Findings documents stay one tab away, word for word. */

type Row = Record<string, unknown>;

const objectOf = (value: unknown): Row | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Row) : null;
const rowsOf = (value: unknown): Row[] =>
  Array.isArray(value)
    ? value.flatMap((item) => {
        const row = objectOf(item);
        return row ? [row] : [];
      })
    : [];
const textOf = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const numberOf = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

const METRIC_WORDS: Record<string, string> = {
  log_odds_ratio: "log odds ratio",
  odds_ratio: "odds ratio",
  risk_difference: "risk difference",
  mean_difference: "mean difference",
};

function pWords(value: number | null) {
  if (value === null) return "—";
  return value < 0.001 ? "< 0.001" : formatNumber(value, 2);
}

function dateWords(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? null
    : date.toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}

/** One ``## heading`` section of a Markdown document, without its heading. */
function sectionOf(markdown: string | null, heading: string) {
  if (!markdown) return null;
  const part = markdown.split(/\n(?=## )/).find((section) => section.startsWith(`## ${heading}`));
  return part ? part.replace(/^## .+\n?/, "").trim() || null : null;
}

function mainOf(records: readonly ExecutionRecord[], hypothesisId: string) {
  return (
    records.find((record) => record.analysisId === `${hypothesisId}-main`) ??
    records.find((record) => record.hypothesisIds.includes(hypothesisId) && record.role !== "robustness") ??
    null
  );
}

function ReportSection({
  number,
  title,
  note,
  children,
}: {
  number: number;
  title: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0 border-border border-t pt-6">
      <header className="mb-4 flex min-w-0 items-baseline gap-3">
        <span className="font-mono font-semibold text-foreground/50 text-sm tabular-nums">{number}</span>
        <div className="min-w-0">
          <h3 className="font-semibold text-lg leading-tight">{title}</h3>
          {note && <p className="mt-0.5 text-foreground/70 text-sm">{note}</p>}
        </div>
      </header>
      {children}
    </section>
  );
}

function Meta({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-background/65 text-xs">{label}</dt>
      <dd className="mt-0.5 break-words font-semibold text-sm tabular-nums">{value}</dd>
    </div>
  );
}

const PROSE = "text-[15px] text-foreground/90 leading-relaxed [&_li]:ml-5 [&_li]:list-disc [&_li]:py-0.5 [&_p]:mb-2";

export function ExperimentReport({
  model,
  question,
  figures,
  onEvidence,
}: {
  model: ExecutionModel;
  question: string | null;
  figures: ReportFigureSet;
  onEvidence(hypothesisId: string): void;
}) {
  const bundle = model.bundle;
  const family = objectOf(model.plan?.family_structure);
  const order = (Array.isArray(family?.order) ? family.order : []).flatMap((id) => textOf(id) ?? []);
  const primary = textOf(family?.primary);
  const alpha = numberOf(family?.alpha);
  const known = model.hypotheses.map((hypothesis) => hypothesis.id);
  const ids = [...order.filter((id) => known.includes(id)), ...known.filter((id) => !order.includes(id))];

  const verdicts = rowsOf(bundle?.verdicts);
  const verdictOf = (hid: string) =>
    verdicts.find((row) => textOf(row.hypothesis_id) === hid && textOf(row.experiment_id) === `${hid}-main`) ??
    verdicts.find((row) => textOf(row.hypothesis_id) === hid) ??
    null;
  const acceptances = rowsOf(bundle?.claim_acceptances);
  const acceptanceOf = (hid: string) => acceptances.findLast((row) => textOf(row.hypothesis_id) === hid) ?? null;
  const results = ids.map((hid) => {
    const hypothesis = model.hypotheses.find((item) => item.id === hid);
    const record = mainOf(model.records, hid);
    const verdict = verdictOf(hid);
    return {
      hid,
      statement: hypothesis?.statement ?? "",
      record,
      p: numberOf(verdict?.p),
      pAdjusted: numberOf(verdict?.p_adjusted) ?? record?.pAdjusted ?? null,
      test: textOf(verdict?.statement),
      acceptance: acceptanceOf(hid),
    };
  });
  const metrics = [...new Set(results.flatMap((row) => (row.record?.metric ? [row.record.metric] : [])))];
  const metric = metrics.length === 1 ? (METRIC_WORDS[metrics[0]] ?? metrics[0].replaceAll("_", " ")) : null;
  const exposureUnit = model.hypotheses.every((hypothesis) => hypothesis.family.includes("regression"))
    ? " per one-unit increase of the exposure"
    : "";

  const tableOne = tableOneOf(objectOf(bundle), ids);
  const flow = figures.slots.find((slot) => slot.chartKey === "flow_diagram");
  const parts = objectOf(flow ? figures.data.get(flow.id)?.rows_by_part : null);
  const confirmation = numberOf(parts?.confirmation) ?? results.find((row) => row.record?.rows)?.record?.rows ?? null;

  const replicator = objectOf(bundle?.replicator_report);
  const reruns = rowsOf(replicator?.entries);
  const rerunsEqual = reruns.filter((entry) => entry.equal === true).length;
  const departures = rowsOf(bundle?.deviation_log);
  const pinned = objectOf(bundle?.pinned) ?? {};
  const lockedAt = dateWords(textOf(model.lock?.locked_at));
  const openedAt = dateWords(model.releasedAt);

  // figures in reading order: the flow of rows, each hypothesis in the order of the table, then the supplement
  const slotOrder = (slot: FigureSlot) =>
    slot.supplement ? 1000 : slot.hypothesisId ? 10 + Math.max(0, ids.indexOf(slot.hypothesisId)) : 0;
  const shown = [...figures.slots]
    .sort((a, b) => slotOrder(a) - slotOrder(b))
    .map((slot, index) => ({ ...slot, number: index + 1 }));

  // limits: the ones every main test shares once, then what is particular to each hypothesis
  const grades = objectOf(bundle?.grade) ?? {};
  // a long limit keeps its first clause: the rest is the reasoning, which the Results document keeps in full
  const short = (text: string) => (text.length > 170 ? text.split(/;\s/)[0] : text);
  const limitsOf = (hid: string, record: ExecutionRecord | null) => [
    ...new Set(
      [
        ...(record?.flags ?? []).map(flagWords),
        ...listOf(objectOf(grades[hid])?.notes)
          .flatMap((note) => textOf(note) ?? [])
          .map((note) => short(readerLimit(note))),
        ...(record?.gradeReasons ?? []).map((reason) => short(readerLimit(reason))),
      ].filter(Boolean),
    ),
  ];
  const perHypothesis = results.map((row) => ({ hid: row.hid, limits: limitsOf(row.hid, row.record) }));
  const shared = perHypothesis.length
    ? perHypothesis[0].limits.filter((text) => perHypothesis.every((item) => item.limits.includes(text)))
    : [];
  const own = perHypothesis.map((item) => ({ ...item, limits: item.limits.filter((text) => !shared.includes(text)) }));

  const methods = sectionOf(model.resultsMarkdown, "How this study was done");
  const search = sectionOf(model.resultsMarkdown, "The search")?.split(/\n\s*\n/)[0] ?? null;

  let section = 0;
  const next = () => {
    section += 1;
    return section;
  };

  return (
    <article className="mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-8">
      <header className="min-w-0 overflow-hidden rounded-2xl bg-foreground text-background">
        <div className="px-5 pt-5 pb-4 sm:px-7 sm:pt-6">
          <p className="font-semibold text-background/70 text-xs uppercase tracking-wider">
            {model.explore
              ? "Exploratory run · report"
              : model.exploratoryLock
                ? "Exploratory lock · report"
                : "Confirmatory experiment · report"}
          </p>
          <h2 className="mt-2 text-pretty font-semibold text-xl leading-snug sm:text-2xl">
            {question ?? "Results of the locked plan"}
          </h2>
        </div>
        <dl className="grid grid-cols-2 gap-x-5 gap-y-3 border-background/15 border-t px-5 py-4 sm:grid-cols-3 sm:px-7 lg:grid-cols-5">
          <Meta label="Hypotheses tested" value={`${ids.length}${primary ? ` · ${primary} primary` : ""}`} />
          <Meta
            label="Confirmation rows"
            value={confirmation !== null ? confirmation.toLocaleString("en-US") : "Not recorded"}
          />
          <Meta label="Plan locked" value={lockedAt ?? "Not recorded"} />
          <Meta label="Results opened" value={openedAt ?? "Not opened"} />
          <Meta
            label="Repeated, same result"
            value={reruns.length ? `${rerunsEqual} of ${reruns.length}` : "Not run"}
          />
        </dl>
      </header>

      <ReportSection
        number={next()}
        title="Main results"
        note={`The main test of each hypothesis, as the plan locked it${alpha !== null ? `; p values Holm-adjusted across the ${ids.length} hypotheses at ${Math.round(alpha * 100)}%` : ""}.`}
      >
        <ul className="flex min-w-0 flex-col divide-y rounded-xl border sm:hidden">
          {results.map((row) => {
            const record = row.record;
            const computed = !(record?.state && record.state !== "computed");
            return (
              <li key={row.hid} className="flex min-w-0 flex-col gap-2 p-3">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <HypothesisTag id={row.hid} />
                  {row.hid === primary && (
                    <span className="font-semibold text-[11px] text-foreground/70 uppercase tracking-wide">
                      Primary
                    </span>
                  )}
                  <span className="ml-auto">
                    {computed ? (
                      <VerdictBadge verdict={record?.verdict} size="sm" />
                    ) : (
                      <span className="font-semibold text-amber-800 text-xs dark:text-amber-300">Not computed</span>
                    )}
                  </span>
                </div>
                <p className="line-clamp-2 text-foreground/75 text-xs leading-snug">{row.statement}</p>
                <dl className="grid grid-cols-3 gap-x-3 gap-y-2 text-xs">
                  <div className="col-span-2 min-w-0">
                    <dt className="text-foreground/65">Estimate (95% interval)</dt>
                    <dd className="mt-0.5 font-mono tabular-nums">
                      <span className="font-semibold">
                        {record?.estimate !== null && record?.estimate !== undefined
                          ? formatNumber(record.estimate)
                          : "—"}
                      </span>
                      {record?.low !== null && record?.high !== null && record
                        ? ` (${formatNumber(record.low as number)} to ${formatNumber(record.high as number)})`
                        : ""}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-foreground/65">Grade</dt>
                    <dd className="mt-0.5 font-mono font-semibold">
                      {textOf(objectOf(grades[row.hid])?.grade) ?? record?.grade ?? "—"}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-foreground/65">Adjusted p</dt>
                    <dd className="mt-0.5 font-mono tabular-nums">{pWords(row.pAdjusted)}</dd>
                  </div>
                  <div>
                    <dt className="text-foreground/65">Rows</dt>
                    <dd className="mt-0.5 font-mono tabular-nums">
                      {record?.rows ? record.rows.toLocaleString("en-US") : "—"}
                    </dd>
                  </div>
                </dl>
              </li>
            );
          })}
        </ul>
        <div className="hidden min-w-0 overflow-x-auto rounded-xl border sm:block">
          <table className="w-full min-w-[40rem] border-collapse text-sm">
            <thead>
              <tr className="whitespace-nowrap border-b bg-muted/50 text-left text-foreground/75 text-xs">
                <th className="px-3 py-2.5 font-medium">Hypothesis</th>
                <th className="px-3 py-2.5 text-right font-medium">Estimate</th>
                <th className="px-3 py-2.5 text-right font-medium">95% interval</th>
                <th className="px-3 py-2.5 text-right font-medium">Adjusted p</th>
                <th className="px-3 py-2.5 text-right font-medium">Rows</th>
                <th className="px-3 py-2.5 font-medium">Verdict</th>
                <th className="px-3 py-2.5 text-center font-medium">Grade</th>
              </tr>
            </thead>
            <tbody>
              {results.map((row) => {
                const record = row.record;
                return (
                  <tr key={row.hid} className="border-b align-top last:border-b-0">
                    <td className="max-w-[22rem] px-3 py-3">
                      <div className="flex items-center gap-1.5">
                        <HypothesisTag id={row.hid} />
                        {row.hid === primary && (
                          <span className="font-semibold text-[11px] text-foreground/70 uppercase tracking-wide">
                            Primary
                          </span>
                        )}
                      </div>
                      <p className="mt-1 line-clamp-2 text-foreground/75 text-xs leading-snug">{row.statement}</p>
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums">
                      {record?.estimate !== null && record?.estimate !== undefined
                        ? formatNumber(record.estimate)
                        : "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-mono text-foreground/85 tabular-nums">
                      {record?.low !== null && record?.high !== null && record
                        ? `${formatNumber(record.low as number)} to ${formatNumber(record.high as number)}`
                        : "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums">
                      {pWords(row.pAdjusted)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-foreground/85 tabular-nums">
                      {record?.rows ? record.rows.toLocaleString("en-US") : "—"}
                    </td>
                    <td className="px-3 py-3">
                      {record && record.state && record.state !== "computed" ? (
                        <span className="font-semibold text-amber-800 text-xs dark:text-amber-300">Not computed</span>
                      ) : (
                        <VerdictBadge verdict={record?.verdict} size="sm" />
                      )}
                    </td>
                    <td className="px-3 py-3 text-center font-mono font-semibold">
                      {textOf(objectOf(grades[row.hid])?.grade) ?? record?.grade ?? "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {metric && (
          <p className="mt-2 text-foreground/65 text-xs">
            Estimates are {metric}s{exposureUnit}. A negative value means lower odds of the outcome. Grade A: two
            separate computations agree and no limit bears on the claim; B: they agree but a limit bears; C: computed
            once; D: not computed or the two differ. The grade does not say whether the hypothesis holds.
          </p>
        )}
      </ReportSection>

      {tableOne.length > 0 && (
        <ReportSection
          number={next()}
          title="Who was analysed"
          note="Table 1: the rows each main test used, by group of its exposure."
        >
          <TableOne tables={tableOne} />
        </ReportSection>
      )}

      <ReportSection
        number={next()}
        title="What the results say"
        note="The conclusion you accepted for each hypothesis, beside the test it rests on."
      >
        <div className="flex min-w-0 flex-col gap-3">
          {results.map((row) => {
            const words = textOf(row.acceptance?.teach_back);
            const accepted = row.acceptance?.accepted === true;
            return (
              <div key={row.hid} className="min-w-0 rounded-xl border bg-card p-4">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <HypothesisTag id={row.hid} />
                  <VerdictBadge verdict={row.record?.verdict} size="sm" />
                  <span className="text-foreground/65 text-xs">
                    {row.acceptance
                      ? accepted
                        ? `You accepted this claim${dateWords(textOf(row.acceptance.at)) ? ` on ${dateWords(textOf(row.acceptance.at))}` : ""}`
                        : "You did not accept this claim"
                      : "No decision recorded"}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="ml-auto"
                    onClick={() => onEvidence(row.hid)}
                  >
                    Evidence
                    <ArrowUpRight data-icon="inline-end" aria-hidden />
                  </Button>
                </div>
                {words && (
                  <blockquote className="mt-3 rounded-lg bg-muted/60 px-4 py-3 font-serif text-[15.5px] text-foreground leading-relaxed">
                    {words}
                  </blockquote>
                )}
                {row.test && <p className="mt-2.5 text-foreground/70 text-sm leading-relaxed">Test: {row.test}</p>}
              </div>
            );
          })}
        </div>
      </ReportSection>

      {shown.length > 0 && (
        <ReportSection
          number={next()}
          title="Figures"
          note="Each figure was chosen in the plan before any result existed."
        >
          <div className="flex min-w-0 flex-col">
            {shown.map((slot) => (
              <ReportFigure key={slot.id} slot={slot} set={figures} />
            ))}
          </div>
        </ReportSection>
      )}

      {methods && (
        <ReportSection number={next()} title="How the study was done">
          <div className={PROSE}>
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{methods}</ReactMarkdown>
          </div>
        </ReportSection>
      )}

      {(shared.length > 0 || own.some((item) => item.limits.length > 0)) && (
        <ReportSection
          number={next()}
          title="Limits"
          note="What a reader should keep in mind before using these results."
        >
          <div className="flex min-w-0 flex-col gap-4">
            {shared.length > 0 && (
              <LimitBlock label={<span className="font-semibold text-sm">Every test</span>} items={shared} />
            )}
            {own
              .filter((item) => item.limits.length > 0)
              .map((item) => (
                <LimitBlock key={item.hid} label={<HypothesisTag id={item.hid} />} items={item.limits} />
              ))}
          </div>
        </ReportSection>
      )}

      <ReportSection number={next()} title="Can it be repeated">
        <div className="grid min-w-0 gap-2.5 sm:grid-cols-3">
          <RepeatFact
            value={reruns.length ? `${rerunsEqual}/${reruns.length}` : "—"}
            label="Analyses run again with the same result"
            good={reruns.length > 0 && rerunsEqual === reruns.length}
          />
          <RepeatFact
            value={String(departures.length)}
            label={departures.length === 1 ? "Departure from the plan" : "Departures from the plan"}
            good={departures.length === 0}
          />
          <div className="min-w-0 rounded-xl border bg-card p-3.5">
            <p className="text-foreground/70 text-xs">Fingerprints the results are tied to</p>
            <ul className="mt-1.5 flex flex-col gap-0.5 font-mono text-xs">
              {Object.entries(pinned).map(([name, hash]) => (
                <li key={name} className="flex min-w-0 justify-between gap-2">
                  <span className="truncate text-foreground/70">{name.replaceAll("-", " ")}</span>
                  <span className="shrink-0">{String(hash).slice(0, 10)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </ReportSection>

      {search && (
        <ReportSection
          number={next()}
          title="Exploration"
          note="Searched on the exploration rows; not part of the verdicts above."
        >
          <p className="rounded-xl bg-muted/60 px-4 py-3 text-foreground/85 text-sm leading-relaxed">{search}</p>
        </ReportSection>
      )}
    </article>
  );
}

function LimitBlock({ label, items }: { label: ReactNode; items: readonly string[] }) {
  return (
    <div className="min-w-0">
      <div className="mb-1.5 flex items-center gap-2">{label}</div>
      <ul className="flex flex-col gap-1.5">
        {items.map((text) => (
          <li key={text} className="flex min-w-0 gap-2.5 text-foreground/85 text-sm leading-relaxed">
            <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-amber-500" />
            <span className="min-w-0">{text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RepeatFact({ value, label, good }: { value: string; label: string; good: boolean }) {
  return (
    <div
      className={cn(
        "min-w-0 rounded-xl p-3.5",
        good ? "bg-emerald-600 text-white dark:bg-emerald-500 dark:text-emerald-950" : "bg-amber-400 text-amber-950",
      )}
    >
      <p className="font-semibold text-2xl tabular-nums leading-none">{value}</p>
      <p className="mt-1.5 text-sm leading-snug">{label}</p>
    </div>
  );
}
