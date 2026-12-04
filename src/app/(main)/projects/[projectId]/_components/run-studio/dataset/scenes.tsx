import { useState } from "react";

import { cn } from "cn";
import { Check, FileText, LockKeyhole, ScanLine } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  type DatasetActivity,
  type DatasetDecision,
  type DatasetState,
  number,
  record,
  records,
  type ScreenKey,
  string,
  strings,
  words,
} from "@/lib/run-stream/dataset-model";

import { RolesDiagram } from "./roles-diagram";
import { ActorAvatar, ActorCursor, DataTable, Facts, Pane, Signal, twoColumns, wideColumns } from "./scene-ui";
import { datasetActor } from "./screens";
import { fitnessVerdictTone } from "./semantics";
import type { DatasetArtifacts } from "./use-artifacts";

const format = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });
const display = (value: unknown) => {
  const n = number(value);
  return n === undefined ? (string(value) ?? "—") : format.format(n);
};
const present = (value: Record<string, unknown>) => Object.keys(value).length > 0;
const share = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });

function severityTone(severity: unknown) {
  if (severity === "blocking") return "bad" as const;
  if (severity === "major") return "warn" as const;
  if (severity === "minor") return "info" as const;
  return "normal" as const;
}

function readableLocator(locator: string) {
  const parts = locator
    .replace(/^snapshot\.?/, "")
    .split(/[./:]/)
    .filter((part) => part && !/^\d+$/.test(part));
  return parts.length ? parts.map((part) => part.replaceAll("_", " ")).join(" · ") : locator;
}

function figure(story: Record<string, unknown>, kind: string) {
  return record(records(story.figures).find((entry) => entry.kind === kind)?.data);
}

function Sources({ artifacts, topic }: { artifacts: DatasetArtifacts; topic: string }) {
  const cardSource = record(artifacts.card.source);
  const sourceRecords = records(artifacts.snapshot.sources);
  const sources = sourceRecords.length ? sourceRecords : present(cardSource) ? [cardSource] : [];
  if (!topic && !sources.length) return null;
  return (
    <div className={twoColumns}>
      {topic && (
        <Pane title="Research goal">
          <p>{topic}</p>
        </Pane>
      )}
      {sources.length > 0 && (
        <Pane title="Sources on the platform">
          <ul className="flex flex-col gap-2">
            {sources.map((source) => (
              <li
                key={display(source.id ?? source.filename)}
                className="flex min-w-0 items-start gap-2 rounded-md border p-2"
              >
                <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <div className="flex min-w-0 flex-col gap-1">
                  <b className="break-words">{display(source.filename)}</b>
                  <span className="text-muted-foreground text-xs">
                    {[
                      string(source.role),
                      number(source.rows ?? artifacts.card.n_rows) !== undefined
                        ? `${display(source.rows ?? artifacts.card.n_rows)} rows`
                        : undefined,
                      number(source.columns ?? artifacts.card.n_columns) !== undefined
                        ? `${display(source.columns ?? artifacts.card.n_columns)} columns`
                        : undefined,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {string(source.codebook) && <span className="text-xs">Codebook · {string(source.codebook)}</span>}
                </div>
              </li>
            ))}
          </ul>
        </Pane>
      )}
    </div>
  );
}

function Profile({ artifacts }: { artifacts: DatasetArtifacts }) {
  const variables = records(artifacts.card.variables);
  const tableProfile = record(artifacts.snapshot.table_profile);
  const scope = record(tableProfile.rows);
  const rangeKeys = ["min", "median", "max"] as const;
  const rangeLabels = ["Minimum", "Median", "Maximum"];
  const profiled = Object.entries(record(tableProfile.columns));
  const legacy = variables.flatMap((column): [string, Record<string, unknown>][] => {
    const name = string(column.name);
    const stats = record(column.summary);
    return name &&
      stats.statistics_scope === "exploration rows" &&
      rangeKeys.some((key) => number(stats[key]) !== undefined)
      ? [[name, { kind: column.kind ?? column.type, statistics: stats }]]
      : [];
  });
  const columns = profiled.length ? profiled : legacy;
  const hasRange = columns.some(([, value]) =>
    rangeKeys.some((key) => number(record(record(value).statistics)[key]) !== undefined),
  );
  if (!variables.length && !columns.length && !present(tableProfile)) return null;
  return (
    <>
      {variables.length > 0 && (
        <Pane title="Column coverage" description="Column types and published counts from the Data Card.">
          <DataTable
            labels={["Column", "Type", "Distinct", "Missing"]}
            rows={variables.map((column) => {
              const stats = record(column.summary);
              return [column.name, column.type ?? column.kind, stats.n_distinct, stats.n_missing].map(display);
            })}
          />
        </Pane>
      )}
      <Pane
        title="Exploration profile"
        description={
          number(scope.n) === undefined
            ? columns.length
              ? "Published statistics for exploration rows."
              : undefined
            : `Published aggregates from ${display(scope.n)} exploration rows.`
        }
      >
        {columns.length ? (
          <DataTable
            labels={["Column", "Type", ...(profiled.length ? ["Missing share"] : []), ...(hasRange ? rangeLabels : [])]}
            rows={columns.map(([name, value]) => {
              const column = record(value);
              const stats = record(column.statistics);
              const missing = number(column.missing_share);
              return [
                name,
                display(column.kind ?? column.measure),
                ...(profiled.length ? [missing === undefined ? "—" : share.format(missing)] : []),
                ...(hasRange ? rangeKeys.map((key) => display(stats[key])) : []),
              ];
            })}
          />
        ) : (
          <p className="text-muted-foreground text-sm">
            {string(scope.reason) ??
              string(tableProfile.unavailable) ??
              "No exploration statistics were published for this run."}
          </p>
        )}
      </Pane>
    </>
  );
}

function Partition({ artifacts }: { artifacts: DatasetArtifacts }) {
  const split = record(artifacts.card.split);
  const expanded = record(artifacts.snapshot.split);
  const flow = records(figure(artifacts.story, "row_flow").steps);
  const names = ["exploration", "confirmation", "reserve"] as const;
  const parts = names.flatMap((name) => {
    const value = record(expanded.parts)[name] ?? split[`n_${name}`] ?? flow.find((part) => part.step === name)?.rows;
    return number(value) === undefined ? [] : [{ name, count: number(value) ?? 0 }];
  });
  if (!parts.length) return null;
  const total = parts.reduce((sum, part) => sum + part.count, 0);
  const sourceRows = number(expanded.n_rows ?? artifacts.card.n_rows);
  const completeRows = number(expanded.n_complete);
  const validCounts = parts.every(({ count }) => Number.isInteger(count) && count >= 0);
  const allPartsPresent = names.every((name) => parts.some((part) => part.name === name));
  const completeSplit =
    allPartsPresent &&
    validCounts &&
    total > 0 &&
    (completeRows !== undefined ? total === completeRows : sourceRows !== undefined && total === sourceRows);
  const mismatch =
    !completeSplit &&
    (sourceRows !== undefined || completeRows !== undefined) &&
    (completeRows !== undefined ? total !== completeRows : total !== sourceRows);
  const digest = string(split.mask_sha256 ?? expanded.mask_digest);
  return (
    <div className={wideColumns}>
      <Pane title="Row partitions" description="Published row counts for each allocation.">
        {completeSplit ? (
          <>
            <p className="mb-3 text-muted-foreground text-xs">
              Allocation of {display(total)} {completeRows !== undefined ? "complete " : ""}rows.
              {completeRows !== undefined && sourceRows !== undefined && completeRows !== sourceRows
                ? ` ${display(completeRows)} of ${display(sourceRows)} source rows are complete; the strip covers complete rows only.`
                : ""}
            </p>
            <div
              role="img"
              aria-label={`Row allocation: ${parts.map(({ name, count }) => `${words(name)} ${display(count)} rows`).join(", ")}.`}
              className="flex h-3 overflow-hidden rounded-full bg-muted"
            >
              {parts.map(({ name, count }) => (
                <span
                  key={name}
                  aria-hidden
                  className={cn(
                    name === "exploration" && "bg-primary",
                    name === "confirmation" && "bg-violet-500",
                    name === "reserve" && "bg-amber-500",
                  )}
                  style={{ width: `${(count / total) * 100}%` }}
                />
              ))}
            </div>
            <ul className="mt-3 grid gap-x-5 gap-y-2 sm:grid-cols-3">
              {parts.map(({ name, count }) => (
                <li key={name} className="flex min-w-0 items-center gap-2 text-sm">
                  <span
                    aria-hidden
                    className={cn(
                      "size-2.5 shrink-0 rounded-sm",
                      name === "exploration" && "bg-primary",
                      name === "confirmation" && "bg-violet-500",
                      name === "reserve" && "bg-amber-500",
                    )}
                  />
                  <span className="min-w-0 capitalize">{words(name)}</span>
                  <span className="ml-auto shrink-0 font-mono tabular-nums text-xs">
                    {display(count)} · {share.format(count / total)}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <DataTable
              labels={["Part", "Rows"]}
              rowHeaderMono={false}
              columnWidths={["70%", "30%"]}
              rows={parts.map(({ name, count }) => [words(name), display(count)])}
            />
            {mismatch && (
              <p className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                <Signal tone="warn">Reported counts do not reconcile</Signal>
                <span className="text-muted-foreground">
                  Parts total {display(total)} rows
                  {completeRows === undefined
                    ? " and do not match the reported row total."
                    : `; ${display(completeRows)} complete rows are reported.`}
                </span>
              </p>
            )}
          </>
        )}
        {digest && (
          <p className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <Signal tone="info">
              <LockKeyhole className="size-3.5" /> Seal recorded
            </Signal>
            <span className="text-muted-foreground">Confirmation rows are sealed for the run.</span>
          </p>
        )}
      </Pane>
      {digest && (
        <Pane title="Seal receipt">
          <Facts
            rows={[
              [
                "Mask digest",
                <code key="mask" className="break-all text-xs">
                  {digest}
                </code>,
              ],
              ["Method", display(split.method ?? expanded.method)],
              ["Unit", display(split.unit_column ?? expanded.unit_column)],
            ]}
          />
        </Pane>
      )}
    </div>
  );
}

function Blanks({ artifacts }: { artifacts: DatasetArtifacts }) {
  const story = records(figure(artifacts.story, "missing_map").columns);
  const variables = records(artifacts.card.variables);
  const columns = story.length
    ? story.map((row) => {
        const name = string(row.column);
        const summary = record(variables.find((column) => column.name === name)?.summary);
        const missing = number(summary.n_missing);
        const valid = number(summary.n_valid);
        const total = missing === undefined || valid === undefined ? undefined : missing + valid;
        const explicitShare = number(row.share);
        const calculatedShare =
          explicitShare !== undefined
            ? explicitShare
            : missing !== undefined && valid !== undefined && total !== undefined && total > 0
              ? missing / total
              : undefined;
        const withheld =
          row.withheld === true ||
          string(row.status)?.trim().toLowerCase() === "withheld" ||
          strings(variables.find((column) => column.name === name)?.flags).includes("missingness_withheld");
        return {
          column: name,
          share:
            !withheld && calculatedShare !== undefined && calculatedShare >= 0 && calculatedShare <= 1
              ? calculatedShare
              : undefined,
          missing,
          total,
          withheld,
        };
      })
    : variables.map((column) => {
        const summary = record(column.summary);
        const missing = number(summary.n_missing);
        const valid = number(summary.n_valid);
        const total = missing === undefined || valid === undefined ? undefined : missing + valid;
        const flags = strings(column.flags);
        const withheld = flags.includes("missingness_withheld");
        const reportedShare = missing !== undefined && total !== undefined && total > 0 ? missing / total : undefined;
        return {
          column: column.name,
          share: withheld ? undefined : reportedShare,
          missing,
          total,
          withheld,
        };
      });
  if (!columns.length) return null;
  const ranked = [...columns].sort((a, b) => {
    const aShare = a.share;
    const bShare = b.share;
    if (aShare !== undefined && bShare !== undefined) return bShare - aShare;
    if (aShare !== undefined) return -1;
    if (bShare !== undefined) return 1;
    if (a.withheld !== b.withheld) return a.withheld ? 1 : -1;
    return (a.column ?? "").localeCompare(b.column ?? "");
  });
  const percentage = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 4 });
  return (
    <Pane
      title="Blank share by column"
      description="Bars use one absolute 0–100% scale; withheld values stay separate from zero."
    >
      <div aria-hidden className="mb-2 grid grid-cols-[minmax(0,1fr)_minmax(6rem,2fr)_auto] items-end gap-x-4">
        <span />
        <div className="flex justify-between border-b border-border/70 pb-1 font-mono text-[10px] text-muted-foreground">
          <span>0%</span>
          <span>50%</span>
          <span>100%</span>
        </div>
        <span />
      </div>
      <ol className="divide-y">
        {ranked.map((column) => {
          const ratio = number(column.share);
          return (
            <li
              className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(6rem,2fr)_auto] items-center gap-x-4 gap-y-1 py-2.5 first:pt-0 last:pb-0"
              key={display(column.column)}
            >
              <code className="min-w-0 break-all text-xs">{display(column.column)}</code>
              <div
                className="h-2 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-label={`${display(column.column)} missing share`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={ratio === undefined ? undefined : ratio * 100}
                aria-valuetext={
                  ratio === undefined ? (column.withheld ? "Withheld" : "Not reported") : percentage.format(ratio)
                }
              >
                {ratio !== undefined && ratio > 0 && (
                  <span className="block h-full bg-amber-500" style={{ width: `${ratio * 100}%` }} />
                )}
                {ratio === 0 && <span aria-hidden className="block h-full w-px bg-amber-700" />}
              </div>
              <span className="shrink-0 text-right font-mono text-xs tabular-nums">
                {ratio !== undefined ? percentage.format(ratio) : column.withheld ? "Withheld" : "Not reported"}
                {column.missing !== undefined && column.total !== undefined && (
                  <span className="ml-2 text-muted-foreground">
                    {display(column.missing)} / {display(column.total)}
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
    </Pane>
  );
}

function DataCardSummary({ card }: { card: DatasetArtifacts["card"] }) {
  const source = record(card.source);
  const description = string(card.description);
  const details = [
    ["Source file", string(source.filename)],
    ["Rows", number(card.n_rows) === undefined ? undefined : display(card.n_rows)],
    ["Columns", number(card.n_columns) === undefined ? undefined : display(card.n_columns)],
    ["Unit of observation", string(card.unit_of_observation)],
  ] as const;
  const facts = details.flatMap(([label, value]) => (value ? [[label, value] as const] : []));
  return (
    <>
      {description && <p className="break-words text-muted-foreground text-sm">{description}</p>}
      {facts.length > 0 && (
        <dl className="grid min-w-0 grid-cols-2 gap-3">
          {facts.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-muted-foreground text-xs">{label}</dt>
              <dd className="break-words font-medium text-sm">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
}

export function CardDocument({ artifacts }: { artifacts: DatasetArtifacts }) {
  const { card, snapshot } = artifacts;
  const vars = records(card.variables);
  const dictionary = records(snapshot.dictionary);
  if (!present(card) && !dictionary.length) return null;
  const source = record(card.source);
  const rows = dictionary.length
    ? dictionary.map((row) => [
        row.column,
        row.meaning,
        row.unit ?? row.measure,
        record(row.origin).meaning ?? string(row.origin),
      ])
    : vars.map((row) => [row.name, row.description ?? row.label, row.measure, row.label_source]);
  const caveats = [...new Set([...strings(card.caveats), ...strings(snapshot.table_limits)])];
  const codebook = string(source.codebook);
  return (
    <article id="dataset-card" className="min-w-0 rounded-xl bg-card ring-1 ring-foreground/10">
      <header className="flex flex-col gap-3 border-b bg-muted/35 p-4 sm:p-5">
        <h3 className="flex items-start gap-2 font-semibold text-xl">
          <FileText className="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 break-words">{string(card.title) ?? "Data card"}</span>
        </h3>
        <DataCardSummary card={card} />
      </header>
      <div className="p-4 sm:p-5">
        {rows.length > 0 ? (
          <DataTable
            title="Column dictionary"
            titleLevel="h4"
            meta={`${rows.length} ${rows.length === 1 ? "column" : "columns"}`}
            columnWidths={["24%", "38%", "20%", "18%"]}
            labels={["Column", "Meaning", "Unit or measure", "Source"]}
            rows={rows.map((row) =>
              row.map((value, index) => {
                const sourceName = index === 3 ? string(value) : undefined;
                return sourceName ? (
                  <Signal key={`source-${index}`} tone="info">
                    {words(sourceName)}
                  </Signal>
                ) : (
                  display(value)
                );
              }),
            )}
          />
        ) : (
          <section className="overflow-hidden rounded-lg border">
            <h4 className="border-b bg-muted/45 px-3 py-2 font-semibold text-xs">Column dictionary</h4>
            <p className="px-3 py-3 text-muted-foreground text-sm">No column dictionary was published.</p>
          </section>
        )}
      </div>
      {(codebook || caveats.length > 0) && (
        <section className="mx-4 mb-4 overflow-hidden rounded-lg border sm:mx-5">
          <header className="flex flex-wrap items-baseline justify-between gap-2 border-b bg-muted/45 px-3 py-2">
            <h4 className="font-semibold text-xs">Limitations and provenance</h4>
            {caveats.length > 0 && <span className="text-muted-foreground text-xs">{caveats.length} recorded</span>}
          </header>
          <div className="flex flex-col gap-3 px-3 py-3">
            {codebook && (
              <p className="flex flex-wrap items-center gap-2 break-all text-xs">
                <Signal tone="info">Codebook</Signal>
                <span>{codebook}</span>
              </p>
            )}
            {caveats.length > 0 && (
              <ul className="flex list-disc flex-col gap-2 pl-4 text-sm leading-relaxed">
                {caveats.map((value) => (
                  <li key={value} className="break-words">
                    {value}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}
    </article>
  );
}

function Labels({ artifacts }: { artifacts: DatasetArtifacts }) {
  const sensitive = new Set([
    ...records(artifacts.card.sensitive).map((entry) => entry.column),
    ...Object.keys(record(artifacts.snapshot.sensitive_columns)),
  ]);
  const minCell = number(artifacts.card.min_cell);
  const variables = records(artifacts.card.variables).filter(
    (column) =>
      !sensitive.has(column.name) &&
      column.kind !== "identifier" &&
      column.kind !== "free_text" &&
      !strings(column.flags).includes("possible_pii"),
  );
  const labels = variables.flatMap((column) =>
    records(column.values).flatMap((value) => {
      const label = string(value.label);
      const n = number(value.count);
      return label && label !== value.value && n !== undefined && minCell !== undefined && n >= minCell
        ? [[display(column.name), display(value.value), label, display(n)] as const]
        : [];
    }),
  );
  const published = records(figure(artifacts.story, "label_provenance").columns);
  const dictionary = records(artifacts.snapshot.dictionary);
  const provenance = published.length
    ? published
    : dictionary.length
      ? dictionary
          .filter((row) => string(row.meaning))
          .map((row) => ({
            column: row.column,
            source: record(row.origin).meaning ?? string(row.origin),
          }))
      : variables
          .filter((column) => string(column.label_source))
          .map((column) => ({
            column: column.name,
            source: column.label_source,
          }));
  if (!present(artifacts.card) && !present(artifacts.snapshot) && !provenance.length) return null;
  return (
    <div className={provenance.length ? wideColumns : undefined}>
      {provenance.length > 0 && (
        <Pane title="Column meanings" description="Where the description of each column came from.">
          <DataTable
            labels={["Column", "Source", "Confirmation"]}
            rows={provenance.map((entry) => {
              const row = record(entry);
              const source = string(row.source);
              return [
                display(row.column),
                source ? words(source) : "Unrecorded",
                row.confirmed === true ? "Confirmed" : row.confirmed === false ? "Unconfirmed" : "—",
              ];
            })}
          />
        </Pane>
      )}
      <Pane title="Published value labels">
        {labels.length ? (
          <DataTable labels={["Column", "Value", "Label", "Count"]} rows={labels} />
        ) : (
          <p className="text-muted-foreground text-sm">
            No value labels with released counts are available for this run.
          </p>
        )}
      </Pane>
    </div>
  );
}

type ScreeningOutcome = "found" | "none_found" | "not_applicable" | "not_assessed" | "unreported";

const SCREENING_LABEL: Record<ScreeningOutcome, string> = {
  found: "Findings",
  none_found: "No findings",
  not_applicable: "Not applicable",
  not_assessed: "Not assessed",
  unreported: "Outcome not recorded",
};

function screeningTone(outcome: ScreeningOutcome) {
  if (outcome === "found") return "warn" as const;
  if (outcome === "none_found") return "good" as const;
  if (outcome === "not_assessed") return "warn" as const;
  return "normal" as const;
}

function screeningOutcome(result: unknown): ScreeningOutcome {
  switch (typeof result === "string" ? result.trim().toLowerCase() : "") {
    case "found":
      return "found";
    case "none_found":
      return "none_found";
    case "not_applicable":
      return "not_applicable";
    case "not_assessed":
    case "unassessed":
      return "not_assessed";
    default:
      return "unreported";
  }
}

function Screening({ artifacts }: { artifacts: DatasetArtifacts }) {
  const [filter, setFilter] = useState<ScreeningOutcome | "all">("all");
  const summary = record(artifacts.snapshot.ida_summary);
  const screening = records(summary.checks);
  const configured = screening.length ? [] : records(artifacts.snapshot.data_checks);
  const basis = record(summary.profile_basis);
  const checks = screening.length
    ? screening.map((check, index) => ({
        id: string(check.check_id) ?? `screen-${index + 1}`,
        label: string(check.check_id) ?? `Check ${index + 1}`,
        columns: strings(check.columns),
        outcome: screeningOutcome(check.result),
        findings: number(check.n_findings),
        reason: string(check.reason),
        parameters: "",
      }))
    : configured.map((check, index) => {
        const run = record(check.run);
        const hasRun = check.run !== null && check.run !== undefined;
        const result = check.result ?? run.result;
        const outcome = result === undefined && !hasRun ? "not_assessed" : screeningOutcome(result);
        const params = record(check.params);
        const min = number(params.min);
        const max = number(params.max);
        return {
          id: string(check.id) ?? `rule-${index + 1}`,
          label: string(check.id ?? check.kind) ?? `Rule ${index + 1}`,
          columns: strings(check.columns),
          outcome,
          findings: number(run.n_findings),
          reason: string(run.reason) ?? string(check.reason),
          parameters: min !== undefined && max !== undefined ? `Range · ${display(min)} to ${display(max)}` : "",
        };
      });
  const counts = Object.fromEntries(
    (Object.keys(SCREENING_LABEL) as ScreeningOutcome[]).map((outcome) => [
      outcome,
      checks.filter((check) => check.outcome === outcome).length,
    ]),
  ) as Record<ScreeningOutcome, number>;
  const visible = filter === "all" ? checks : checks.filter((check) => check.outcome === filter);
  const filters = [
    { key: "all" as const, label: "All checks", count: checks.length, tone: "normal" as const },
    ...(Object.keys(SCREENING_LABEL) as ScreeningOutcome[])
      .filter((outcome) => counts[outcome] > 0)
      .map((outcome) => ({
        key: outcome,
        label: SCREENING_LABEL[outcome],
        count: counts[outcome],
        tone: screeningTone(outcome),
      })),
  ];
  const outcomeGroups = (["found", "none_found", "not_applicable"] as const).flatMap((outcome) =>
    counts[outcome] > 0 ? [{ outcome, count: counts[outcome], label: SCREENING_LABEL[outcome] }] : [],
  );
  const assessedCount = outcomeGroups.reduce((total, group) => total + group.count, 0);
  const description =
    number(basis.rows) === undefined
      ? "Published outcomes are listed below; configured rules without a run remain unassessed."
      : `Outcomes from the ${display(basis.rows)}-row exploration profile; configured rules without a result remain unassessed.`;

  return (
    <Pane title="Screening checks" description={description}>
      {checks.length > 0 ? (
        <>
          <fieldset className="mb-3 flex flex-wrap gap-2 border-0 p-0">
            <legend className="sr-only">Filter screening checks by outcome</legend>
            {filters.map(({ key, label, count, tone }) => (
              <Button
                key={key}
                type="button"
                variant={filter === key ? "secondary" : "outline"}
                size="sm"
                aria-pressed={filter === key}
                aria-label={`Show ${label.toLowerCase()} (${count})`}
                onClick={() => setFilter(key)}
              >
                {label}
                <Signal tone={tone}>{display(count)}</Signal>
              </Button>
            ))}
          </fieldset>
          {assessedCount > 0 && (
            <section
              aria-label="Recorded screening outcome distribution"
              className="mb-4 rounded-md border bg-muted/15 p-3"
            >
              <div
                role="img"
                aria-label={`Recorded outcomes: ${outcomeGroups.map(({ label, count }) => `${label} ${count}`).join(", ")}. ${counts.not_assessed} not assessed; ${counts.unreported} without a recorded outcome.`}
                className="flex h-2.5 overflow-hidden rounded-full bg-muted"
              >
                {outcomeGroups.map(({ outcome, count }) => (
                  <span
                    key={outcome}
                    aria-hidden
                    className={cn(
                      outcome === "found" && "bg-destructive",
                      outcome === "none_found" && "bg-emerald-500",
                      outcome === "not_applicable" && "bg-muted-foreground/45",
                    )}
                    style={{ width: `${(count / assessedCount) * 100}%` }}
                  />
                ))}
              </div>
              <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                {outcomeGroups.map(({ outcome, count, label }) => (
                  <li key={outcome} className="flex items-center gap-1.5">
                    <span
                      aria-hidden
                      className={cn(
                        "size-2 rounded-sm",
                        outcome === "found" && "bg-destructive",
                        outcome === "none_found" && "bg-emerald-500",
                        outcome === "not_applicable" && "bg-muted-foreground/45",
                      )}
                    />
                    <span>{label}</span>
                    <span className="font-mono tabular-nums text-muted-foreground">{display(count)}</span>
                  </li>
                ))}
                {counts.not_assessed > 0 && (
                  <li className="text-muted-foreground">Not assessed · {display(counts.not_assessed)}</li>
                )}
                {counts.unreported > 0 && (
                  <li className="text-muted-foreground">Outcome not recorded · {display(counts.unreported)}</li>
                )}
              </ul>
            </section>
          )}
          <DataTable
            title="Check results"
            meta={`${visible.length} shown · ${checks.length} total`}
            rowHeaderMono={false}
            columnWidths={["25%", "20%", "17%", "38%"]}
            labels={["Check", "Columns", "Outcome", "Evidence or rule"]}
            rows={visible.map((check) => [
              <span key="check" className="capitalize">
                {words(check.label)}
              </span>,
              check.columns.length ? <code key="columns">{check.columns.join(", ")}</code> : "—",
              <Signal key="outcome" tone={screeningTone(check.outcome)}>
                {SCREENING_LABEL[check.outcome]}
                {check.outcome === "found" && check.findings !== undefined ? ` · ${display(check.findings)}` : ""}
              </Signal>,
              <div key="evidence" className="min-w-0">
                {check.parameters && <p className="font-medium">{check.parameters}</p>}
                {check.reason && (
                  <p className="whitespace-pre-wrap break-words text-muted-foreground">{check.reason}</p>
                )}
                {!check.reason && !check.parameters && check.outcome === "not_assessed" && (
                  <p className="text-muted-foreground">The rule is configured, but no check result was recorded.</p>
                )}
                {!check.reason && !check.parameters && check.outcome === "unreported" && (
                  <p className="text-muted-foreground">No outcome details were published.</p>
                )}
              </div>,
            ])}
          />
          <p className="mt-2 text-muted-foreground text-xs" aria-live="polite">
            Showing {visible.length} of {checks.length} checks.
          </p>
        </>
      ) : (
        <p className="text-muted-foreground text-sm">
          No screening results or configured rules were published for this run.
        </p>
      )}
    </Pane>
  );
}

export function ActivityRows({ events }: { events: readonly DatasetActivity[] }) {
  return (
    <ol className="divide-y">
      {events.map((event) => {
        const actor = datasetActor(event);
        const resultTone = /fail|error|reject/i.test(event.result ?? "")
          ? "bad"
          : /succeed|done|accepted|passed|closed/i.test(event.result ?? "")
            ? "good"
            : "normal";
        return (
          <li key={event.seq} className="flex min-w-0 items-start gap-2 py-2 text-xs">
            <ActorAvatar event={event} />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex flex-wrap items-baseline justify-between gap-1">
                <b>
                  {actor.name}
                  {event.turn === undefined ? "" : ` · Turn ${event.turn}`}
                </b>
                <time dateTime={event.timestamp} className="font-mono text-muted-foreground">
                  {event.timestamp.slice(11, 19)}
                </time>
              </div>
              <p className="whitespace-pre-wrap break-words">{event.title}</p>
              {event.body && event.body !== event.title && (
                <p className="whitespace-pre-wrap break-words text-muted-foreground">{event.body}</p>
              )}
              {(event.ms !== undefined || event.result) && (
                <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                  {event.ms !== undefined && <span className="font-mono">{display(event.ms)} ms</span>}
                  {event.queuedMs !== undefined && event.queuedMs > 0 && (
                    <span>{display(event.queuedMs)} ms queued</span>
                  )}
                  {event.result && <Signal tone={resultTone}>{words(event.result)}</Signal>}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Repairs({ state, artifacts }: { state: DatasetState; artifacts: DatasetArtifacts }) {
  const tools = state.activity
    .filter(({ type }) => type === "dataset.agent.tool" || type === "dataset.agent.tool.failed")
    .slice(-35);
  const passes = state.activity.filter(({ type }) => type === "dataset.agent.done");
  const recipe = records(record(artifacts.snapshot.cleaning_recipe).steps);
  const changes = [...new Set(state.activity.flatMap((event) => event.outputs ?? []))];
  const findings = Object.values(state.items).filter(
    (item) => item.screen === "repairs" && item.state !== "green" && item.state !== "not_applicable",
  );
  const hasRecords = changes.length > 0 || recipe.length > 0 || findings.length > 0;
  if (!tools.length && !passes.length && !hasRecords) return null;
  return (
    <div className={passes.length && (tools.length || recipe.length || findings.length) ? wideColumns : undefined}>
      <div className="flex min-w-0 flex-col gap-4">
        {changes.length > 0 && (
          <Pane title="Recorded changes" meta={`${changes.length} ${changes.length === 1 ? "change" : "changes"}`}>
            <ul className="flex flex-col gap-2">
              {changes.map((change) => (
                <li key={change} className="break-words rounded-md border bg-muted/15 px-3 py-2 text-sm">
                  {words(change)}
                </li>
              ))}
            </ul>
          </Pane>
        )}
        {findings.length > 0 && (
          <Pane title="Recorded findings" meta={`${findings.length} ${findings.length === 1 ? "finding" : "findings"}`}>
            <ul className="flex flex-col gap-2">
              {findings.map((item) => (
                <li key={item.key} className="flex min-w-0 flex-col gap-1 rounded-md border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-sm">{words(item.key)}</span>
                    <Signal tone={item.state === "red" ? "bad" : "warn"}>
                      {item.state === "needs_you" ? "Needs you" : "Unresolved"}
                    </Signal>
                  </div>
                  {item.reason && (
                    <p className="whitespace-pre-wrap break-words text-muted-foreground text-sm">{item.reason}</p>
                  )}
                </li>
              ))}
            </ul>
          </Pane>
        )}
        {recipe.length > 0 && (
          <Pane title="Cleaning recipe" description="Steps recorded in the Dataset snapshot.">
            <DataTable
              labels={["Step", "Column", "Reason"]}
              rows={recipe.map((step) => [
                words(display(step.kind ?? step.action ?? step.id)),
                display(step.column),
                display(step.reason),
              ])}
            />
          </Pane>
        )}
        {tools.length > 0 && (
          <details className="rounded-md border px-3">
            <summary className="cursor-pointer py-2 font-medium text-sm">Tool activity · {tools.length} events</summary>
            <div className="border-t py-2">
              <ActivityRows events={tools} />
            </div>
          </details>
        )}
      </div>
      {passes.length > 0 && (
        <Pane title="Agent work summary">
          <ul className="divide-y">
            {passes.map((event) => (
              <li key={event.seq} className="min-w-0 py-3 first:pt-0 last:pb-0">
                <h4 className="mb-2 break-words font-medium text-sm capitalize">{datasetActor(event).name}</h4>
                <Facts
                  rows={[
                    ...(event.turns === undefined ? [] : ([["Turns", display(event.turns)]] as const)),
                    ...(event.toolCalls === undefined ? [] : ([["Tool calls", display(event.toolCalls)]] as const)),
                    ...(event.toolErrors === undefined ? [] : ([["Tool errors", display(event.toolErrors)]] as const)),
                    ...(event.ms === undefined ? [] : ([["Time", `${display(event.ms / 1000)} s`]] as const)),
                  ]}
                />
              </li>
            ))}
          </ul>
        </Pane>
      )}
    </div>
  );
}

function Roles({ artifacts }: { artifacts: DatasetArtifacts }) {
  return <RolesDiagram artifacts={artifacts} />;
}

export function ReviewSummary({
  state,
  artifacts,
  topic,
}: {
  state: DatasetState;
  artifacts: DatasetArtifacts;
  topic: string;
}) {
  const map = records(artifacts.snapshot.question_map);
  const question = map.map((entry) => string(entry.question)).find(Boolean) ?? topic;
  const verdict = record(artifacts.snapshot.fitness_verdict);
  const suitability = string(verdict.verdict);
  const findings = records(artifacts.findings.findings);
  const openFindings = findings.filter((entry) => entry.open === true);
  const gaps = map.filter((entry) => entry.coverage === "gap");
  const limitations = [...new Set([...strings(artifacts.card.caveats), ...strings(artifacts.snapshot.table_limits)])];
  const candidates = [
    ...openFindings
      .filter((entry) => entry.severity === "blocking")
      .map((entry) => ({
        label: "Open review finding",
        text: string(entry.issue),
        severity: string(entry.severity),
        open: true,
      })),
    ...gaps.map((entry) => ({
      label: "Coverage gap",
      text: string(entry.note) ?? `${words(display(entry.requirement ?? entry.kind))} has no mapped column.`,
    })),
    ...openFindings.map((entry) => ({
      label: "Open review finding",
      text: string(entry.issue),
      severity: string(entry.severity),
      open: true,
    })),
    ...limitations.map((text) => ({ label: "Recorded limitation", text })),
    ...strings(verdict.reasons).map((text) => ({ label: "Recorded rationale", text })),
  ].filter((issue): issue is { label: string; text: string; severity?: string; open?: boolean } =>
    Boolean(issue.text?.trim()),
  );
  const seenIssues = new Set<string>();
  const issues = candidates.filter(({ text }) => {
    const key = text.trim().replace(/\s+/g, " ").toLowerCase();
    if (seenIssues.has(key)) return false;
    seenIssues.add(key);
    return true;
  });
  const priority = issues[0];
  const reviewLabel =
    state.review?.passed === true ? "Passed" : state.review?.passed === false ? "Findings returned" : "Not recorded";
  const handoffLabel =
    state.status === "ACCEPTED"
      ? "Accepted"
      : state.status === "COMPLETED"
        ? "Ready to hand off"
        : state.status === "FAILED"
          ? "Failed"
          : state.status === "STOPPED"
            ? "Stopped"
            : state.status === "GAP"
              ? "Blocked"
              : "Not accepted";
  const handoffTone =
    state.status === "ACCEPTED"
      ? "good"
      : state.status === "COMPLETED"
        ? "info"
        : state.status === "FAILED"
          ? "bad"
          : "normal";
  return (
    <section className="min-w-0 rounded-xl bg-card p-4 ring-1 ring-foreground/10 sm:p-5">
      <header className="mb-4 flex flex-wrap items-start justify-between gap-2 border-b pb-3">
        <div>
          <h3 className="font-semibold text-base">Research readiness</h3>
          <p className="mt-1 text-muted-foreground text-xs">Suitability, review outcome, and stage handoff.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Signal tone={fitnessVerdictTone(suitability)}>
            Data suitability · {suitability ? words(suitability) : "No verdict published"}
          </Signal>
          <Signal tone={state.review?.passed === true ? "good" : state.review?.passed === false ? "warn" : "normal"}>
            Review outcome · {reviewLabel}
          </Signal>
          <Signal tone={handoffTone}>Stage handoff · {handoffLabel}</Signal>
        </div>
      </header>
      <div className="flex min-w-0 flex-col gap-3">
        {question && <p className="break-words font-medium text-sm">{question}</p>}
        {priority && (
          <div className="flex min-w-0 flex-col gap-3 border-t pt-3">
            <div className="flex min-w-0 flex-wrap items-start gap-2">
              <Signal tone={priority.severity ? severityTone(priority.severity) : "warn"}>{priority.label}</Signal>
              {priority.severity && <Signal tone={severityTone(priority.severity)}>{words(priority.severity)}</Signal>}
              {priority.open && <Signal tone="warn">Open</Signal>}
              <p className="min-w-0 flex-1 break-words text-sm leading-relaxed">{priority.text}</p>
            </div>
            {issues.length > 1 && (
              <details className="text-sm">
                <summary className="w-fit cursor-pointer text-muted-foreground underline-offset-2 hover:underline">
                  View {issues.length} distinct recorded items
                </summary>
                <ul className="mt-3 flex list-disc flex-col gap-2 break-words pl-4">
                  {issues.map((issue) => (
                    <li key={`${issue.label}:${issue.text}`}>
                      <span className="font-medium">{issue.label}</span>
                      {issue.severity && <span className="text-muted-foreground"> · {words(issue.severity)}</span>}
                      {issue.open && <span className="text-muted-foreground"> · Open</span>}
                      <p className="whitespace-pre-wrap text-muted-foreground">{issue.text}</p>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function Review({ state, artifacts }: { state: DatasetState; artifacts: DatasetArtifacts }) {
  const findings = records(artifacts.findings.findings);
  const answers = records(artifacts.revision.items);
  const review = state.review;
  if (!findings.length) return null;
  const responseFor = (id: string) => answers.find((entry) => entry.finding_id === id);
  const hasResponses = findings.some((finding) => {
    const answer = responseFor(display(finding.finding_id));
    return Boolean(string(answer?.outcome) || string(answer?.note));
  });
  return (
    <div className="min-w-0">
      <DataTable
        title={review?.round ? `Review findings · Round ${review.round}` : "Review findings"}
        meta={`${findings.length} ${findings.length === 1 ? "finding" : "findings"}`}
        rowHeaderMono={false}
        columnWidths={hasResponses ? ["16%", "34%", "27%", "23%"] : ["17%", "43%", "40%"]}
        labels={
          hasResponses
            ? ["Finding", "Issue and evidence", "Proposed fix", "Researcher response"]
            : ["Finding", "Issue and evidence", "Proposed fix"]
        }
        rows={findings.map((finding) => {
          const id = display(finding.finding_id);
          const answer = responseFor(id);
          const anchor = record(finding.anchor);
          const response = [string(answer?.outcome) && words(string(answer?.outcome) ?? ""), string(answer?.note)]
            .filter(Boolean)
            .join(" · ");
          return [
            <div key="finding" className="flex min-w-0 flex-col items-start gap-2">
              <span className="font-mono text-xs text-muted-foreground">Finding {id}</span>
              <div className="flex flex-wrap gap-1.5">
                {string(finding.severity) && (
                  <Signal tone={severityTone(finding.severity)}>{words(display(finding.severity))}</Signal>
                )}
                {string(finding.author) && (
                  <Signal tone={finding.author === "reviewer" ? "info" : "normal"}>
                    {words(display(finding.author))}
                  </Signal>
                )}
                {finding.open === true && <Signal tone="warn">Open</Signal>}
                {finding.open === false && (
                  <Signal tone="good">
                    <Check className="size-3.5" /> Closed
                  </Signal>
                )}
              </div>
              {string(finding.category) && (
                <span className="text-muted-foreground text-xs">{words(display(finding.category))}</span>
              )}
            </div>,
            <div key="issue" className="min-w-0">
              <p className="max-w-[54rem] whitespace-pre-wrap break-words text-sm leading-relaxed">
                {string(finding.issue)?.replaceAll("_", " ") ?? "Review finding"}
              </p>
              {string(anchor.locator) && (
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/60 pt-2">
                  <span className="text-muted-foreground text-xs">Evidence source</span>
                  <Signal tone="info">{readableLocator(string(anchor.locator) ?? "")}</Signal>
                </div>
              )}
            </div>,
            <p key="suggestion" className="max-w-[42rem] whitespace-pre-wrap break-words text-sm leading-relaxed">
              {string(finding.suggestion)?.replaceAll("_", " ") ?? "—"}
            </p>,
            ...(hasResponses
              ? [
                  <p key="response" className="max-w-[36rem] whitespace-pre-wrap break-words text-sm leading-relaxed">
                    {response || "—"}
                  </p>,
                ]
              : []),
          ];
        })}
      />
    </div>
  );
}

type DecisionHistoryEntry = {
  id: string;
  sequence: number;
  title: string;
  choice: string;
  status: string;
  tone: "normal" | "good" | "warn" | "bad" | "info";
  prompt?: string;
  field?: string;
  selected: string[];
  rationale?: string;
  note?: string;
  impact: string[];
  raw: unknown;
};

function decisionStatus(status: DatasetDecision["status"]): Pick<DecisionHistoryEntry, "status" | "tone"> {
  if (status === "answered") return { status: "Researcher answered", tone: "good" };
  if (status === "default") return { status: "Default applied", tone: "info" };
  return { status: "Awaiting response", tone: "warn" };
}

function trackedDecisionEntry(decision: DatasetDecision): DecisionHistoryEntry {
  const source = decision.source;
  const gate = record(source?.gate?.payload);
  const answer = record(source?.answer?.payload);
  const closure = record(source?.closure?.payload);
  const assumption = record(source?.assumption?.payload);
  const gateSelection = record(gate.selection);
  const answerSelection = record(answer.selection ?? record(closure.answer).selection);
  const params = record(answer.params ?? record(closure.answer).params);
  const optionId = decision.optionId ?? string(answer.option_id) ?? string(record(closure.answer).option_id);
  const option = records(gate.options).find((candidate) => string(candidate.option_id ?? candidate.id) === optionId);
  const action = string(answer.action) ?? string(closure.action);
  const selectedParams = Object.entries(params).filter(([, value]) => strings(value).length > 0);
  const selectedFromParams = selectedParams[0];
  const field =
    string(answer.field) ??
    string(record(answerSelection).key) ??
    string(gateSelection.key) ??
    selectedFromParams?.[0] ??
    string(assumption.field);
  const selected = selectedFromParams
    ? strings(selectedFromParams[1])
    : strings(record(answerSelection).values ?? record(answerSelection).selected);
  const fallbackChoice =
    decision.option && !["answer", "approve", "comment"].includes(decision.option.toLowerCase())
      ? decision.option
      : undefined;
  const choice =
    string(option?.label) ??
    fallbackChoice ??
    (optionId ? words(optionId) : action === "approve" ? "Approved" : "Response recorded");
  const status = decisionStatus(decision.status);
  return {
    id: `decision-${decision.id}`,
    sequence: source?.closure?.seq ?? source?.answer?.seq ?? source?.assumption?.seq ?? source?.gate?.seq ?? 0,
    title: decision.title,
    choice,
    ...status,
    prompt: string(gate.prompt),
    field,
    selected,
    rationale: string(answer.reason ?? assumption.reason ?? source?.inbox?.reason),
    note: string(answer.note ?? answer.text ?? record(closure.answer).note ?? assumption.note),
    impact: decision.blockedKeys?.length ? decision.blockedKeys.map(words) : [],
    raw: source,
  };
}

function activityDecisionEntry(event: DatasetActivity): DecisionHistoryEntry {
  const raw = event.source ?? event;
  const payload = record(event.source?.payload);
  const selection = record(payload.selection);
  const params = record(payload.params);
  const action = string(payload.action);
  const question = string(payload.question);
  const defaultChoice = string(payload.default);
  const optionId = string(payload.option_id);
  const note = string(payload.note);
  const rationale = string(payload.reason);
  const result = string(event.result);
  const selectedParams = Object.entries(params).find(([, value]) => strings(value).length > 0);
  const field = string(payload.field) ?? string(selection.key) ?? selectedParams?.[0];
  const selected = selectedParams
    ? strings(selectedParams[1])
    : strings(selection.values ?? selection.selected ?? selection.hypothesis_ids);
  const normalized = result?.trim().toLowerCase();
  const tone = defaultChoice
    ? "info"
    : normalized === "accepted" || normalized === "passed" || normalized === "succeeded"
      ? "good"
      : normalized === "failed" || normalized === "rejected" || normalized === "error"
        ? "bad"
        : normalized === "open" || normalized === "pending"
          ? "warn"
          : "normal";
  return {
    id: `activity-${event.seq}`,
    sequence: event.source?.seq ?? event.seq,
    title: question ?? (action === "accept" ? "Stage handoff" : event.title),
    choice:
      defaultChoice ??
      (optionId
        ? words(optionId)
        : action
          ? words(action).replace(/^./, (first) => first.toUpperCase())
          : (event.body ?? result ?? "Recorded decision")),
    status: defaultChoice ? "Default applied" : result ? words(result) : "Recorded",
    tone,
    field,
    selected,
    rationale,
    note,
    impact: [],
    raw,
  };
}

function DecisionDetail({ entry }: { entry: DecisionHistoryEntry }) {
  const structuredRows = [
    ...(entry.field ? [["Decision field", words(entry.field)] as const] : []),
    ...(entry.selected.length ? [["Recorded selection", entry.selected.map(words).join(", ")] as const] : []),
    ...(entry.rationale ? [["Recorded rationale", entry.rationale] as const] : []),
    ...(entry.note ? [["Researcher note", entry.note] as const] : []),
    ...(entry.impact.length ? [["Downstream work waiting", entry.impact.join(", ")] as const] : []),
  ];
  const raw = JSON.stringify(entry.raw, null, 2) ?? "No event record was captured.";
  return (
    <div id={entry.id} className="min-w-0 rounded-md border bg-muted/15 p-3 sm:p-4">
      {structuredRows.length > 0 && <Facts rows={structuredRows} />}
      {entry.prompt && (
        <section className={cn("min-w-0", structuredRows.length > 0 && "mt-4 border-t pt-3")}>
          <h4 className="mb-1 font-medium text-xs">Recorded gate context</h4>
          <p className="whitespace-pre-wrap break-words text-muted-foreground text-sm leading-relaxed">
            {entry.prompt}
          </p>
        </section>
      )}
      {entry.impact.length > 0 && entry.field && entry.selected.length > 0 && (
        <ol
          aria-label="Recorded decision relationship"
          className="mt-4 flex flex-wrap items-center gap-2 border-t pt-3 text-xs"
        >
          <li className="rounded-md border bg-background px-2 py-1">
            {words(entry.field)} · {entry.selected.map(words).join(", ")}
          </li>
          <li aria-hidden className="text-muted-foreground">
            →
          </li>
          {entry.impact.map((item) => (
            <li key={item} className="rounded-md border bg-background px-2 py-1">
              Waiting on this decision · {item}
            </li>
          ))}
        </ol>
      )}
      <details className="mt-4 border-t pt-3 text-sm">
        <summary className="w-fit cursor-pointer font-medium text-muted-foreground underline-offset-2 hover:underline">
          View full record
        </summary>
        <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-md bg-background p-3 font-mono text-[11px] leading-relaxed">
          {raw}
        </pre>
      </details>
    </div>
  );
}

function DecisionSummary({ entry }: { entry: DecisionHistoryEntry }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="break-words leading-relaxed">{entry.choice}</span>
      {(Boolean(entry.field) || entry.selected.length > 0) && (
        <span className="break-words text-muted-foreground text-[11px]">
          {entry.field ? words(entry.field) : "Selection"}
          {entry.field && entry.selected.length > 0 ? " → " : entry.selected.length > 0 ? " · " : ""}
          {entry.selected.map(words).join(", ")}
        </span>
      )}
      {entry.rationale && (
        <span className="line-clamp-2 break-words text-muted-foreground text-[11px]">
          Recorded rationale · {entry.rationale}
        </span>
      )}
      {entry.note && (
        <span className="line-clamp-2 break-words text-muted-foreground text-[11px]">Recorded note · {entry.note}</span>
      )}
      {entry.impact.length > 0 && (
        <span className="break-words text-muted-foreground text-[11px]">Waiting on · {entry.impact.join(", ")}</span>
      )}
    </div>
  );
}

function DecisionHistory({ entries }: { entries: DecisionHistoryEntry[] }) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const toggle = (id: string) =>
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const isExpanded = (id: string) => expanded.has(id);
  const expandButton = (entry: DecisionHistoryEntry) => (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      aria-expanded={isExpanded(entry.id)}
      aria-controls={entry.id}
      onClick={() => toggle(entry.id)}
    >
      {isExpanded(entry.id) ? "Hide details" : "View details"}
    </Button>
  );
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border bg-card">
      <header className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b bg-muted/45 px-3 py-2">
        <h3 className="font-semibold text-xs">Decision history</h3>
        <span className="text-muted-foreground text-xs">
          {entries.length} {entries.length === 1 ? "decision" : "decisions"}
        </span>
      </header>
      <div className="divide-y sm:hidden">
        {entries.map((entry) => (
          <article key={entry.id} className="flex min-w-0 flex-col gap-2 bg-background p-3">
            <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
              <h4 className="min-w-0 break-words font-medium text-sm">{entry.title}</h4>
              <Signal tone={entry.tone}>{entry.status}</Signal>
            </div>
            <div className="flex min-w-0 flex-col gap-1 text-sm">
              <span className="text-muted-foreground text-xs">Recorded choice</span>
              <DecisionSummary entry={entry} />
            </div>
            {expandButton(entry)}
            {isExpanded(entry.id) && <DecisionDetail entry={entry} />}
          </article>
        ))}
      </div>
      <table className="hidden w-full table-fixed border-collapse text-left text-xs sm:table">
        <colgroup>
          <col style={{ width: "42%" }} />
          <col style={{ width: "38%" }} />
          <col style={{ width: "20%" }} />
        </colgroup>
        <thead>
          <tr className="bg-muted/60">
            {["Decision", "Recorded choice", "Status"].map((label) => (
              <th
                key={label}
                scope="col"
                className="border-b border-border/80 px-3 py-2.5 font-semibold text-[11px] text-foreground/75 uppercase tracking-wide"
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {entries.flatMap((entry) => [
            <tr key={`${entry.id}:summary`} className="border-b border-border/70 last:border-0">
              <th scope="row" className="break-words px-3 py-3 text-left align-top font-medium">
                <div className="flex min-w-0 flex-col items-start gap-2">
                  <span>{entry.title}</span>
                  {expandButton(entry)}
                </div>
              </th>
              <td className="break-words px-3 py-3 align-top leading-relaxed">
                <DecisionSummary entry={entry} />
              </td>
              <td className="break-words px-3 py-3 align-top">
                <Signal tone={entry.tone}>{entry.status}</Signal>
              </td>
            </tr>,
            ...(isExpanded(entry.id)
              ? [
                  <tr key={`${entry.id}:detail`} className="border-b border-border/70 last:border-0">
                    <td colSpan={3} className="p-3">
                      <DecisionDetail entry={entry} />
                    </td>
                  </tr>,
                ]
              : []),
          ])}
        </tbody>
      </table>
    </div>
  );
}

export function DatasetScene({
  screen,
  state,
  topic,
  artifacts,
}: {
  screen: ScreenKey;
  state: DatasetState;
  topic: string;
  artifacts: DatasetArtifacts;
}) {
  const components = {
    sources: <Sources artifacts={artifacts} topic={topic} />,
    profile: <Profile artifacts={artifacts} />,
    split: <Partition artifacts={artifacts} />,
    blanks: <Blanks artifacts={artifacts} />,
    card: <CardDocument artifacts={artifacts} />,
    labels: <Labels artifacts={artifacts} />,
    screening: <Screening artifacts={artifacts} />,
    repairs: <Repairs state={state} artifacts={artifacts} />,
    roles: <Roles artifacts={artifacts} />,
    review: <Review state={state} artifacts={artifacts} />,
  };
  const events = state.activity.filter((event) => event.screen === screen);
  const latest = events.at(-1);
  const active =
    state.current === screen && !["COMPLETED", "ACCEPTED", "FAILED", "STOPPED", "GAP"].includes(state.status ?? "");
  const decisions = events.filter(({ type }) => type === "decision.recorded" || type === "dataset.assumption");
  const trackedDecisions = state.decisions.filter((decision) => decision.screen === screen);
  const trackedIds = new Set(trackedDecisions.map((decision) => decision.id));
  const trackedSequences = new Set(
    trackedDecisions.flatMap((decision) =>
      [
        decision.source?.gate?.seq,
        decision.source?.answer?.seq,
        decision.source?.closure?.seq,
        decision.source?.assumption?.seq,
      ].filter((sequence): sequence is number => sequence !== undefined),
    ),
  );
  const additionalDecisions = decisions.filter((event) => {
    const eventId = string(record(event.source?.payload).gate_id);
    return !(eventId && trackedIds.has(eventId)) && !(event.source && trackedSequences.has(event.source.seq));
  });
  const decisionRows = [
    ...trackedDecisions.map(trackedDecisionEntry),
    ...additionalDecisions.map(activityDecisionEntry),
  ].sort((left, right) => left.sequence - right.sequence);
  return (
    <div className="relative flex min-w-0 flex-col gap-4">
      {active && latest && <ActorCursor event={latest} />}
      {components[screen]}
      {decisionRows.length > 0 && <DecisionHistory entries={decisionRows} />}
    </div>
  );
}
