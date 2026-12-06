"use client";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { Check, FileText, Lock, Maximize2, RotateCcw } from "lucide-react";
import { motion } from "motion/react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  type DatasetActivity,
  type DatasetState,
  number,
  record,
  records,
  string,
  strings,
  words,
} from "@/lib/run-stream/dataset-model";

import { AgentAvatar, PulseDot } from "../run-bits";
import { AGENTS } from "../run-meta";
import { PendingLines } from "../scenes/scene-ui";
import { useSceneAutoPlay } from "../use-scene-auto-play";
import { DataTable, Signal } from "./scene-ui";
import { reviewOpenPoints } from "./screens";
import { fitnessVerdictTone } from "./semantics";
import type { DatasetArtifacts } from "./use-artifacts";

const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });
const shortFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });

function displayValue(value: unknown) {
  const n = number(value);
  return n === undefined ? (string(value) ?? "—") : numberFormat.format(n);
}

function hasRecordKeys(value: unknown) {
  return Object.keys(record(value)).length > 0;
}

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

function humanProvenance(value: unknown) {
  const source = string(record(value).source) ?? string(record(value).meaning) ?? string(value);
  if (!source) return undefined;
  return ["model", "llm"].includes(source.toLowerCase()) ? "the assistant's reading" : words(source);
}

type RoleKind = "exposure" | "outcome" | "covariate";

/** One colour per role, the same as the question-to-data map: sky for exposures, violet for outcomes, teal for covariates. */
const ROLE_STYLE: Record<RoleKind, { label: string; chip: string; ring: string; strong: string; soft: string }> = {
  exposure: {
    label: "Exposure",
    chip: "bg-sky-500/15 text-sky-800 dark:text-sky-200",
    ring: "ring-sky-500/35",
    strong: "bg-sky-600 dark:bg-sky-400",
    soft: "bg-sky-500/25",
  },
  outcome: {
    label: "Outcome",
    chip: "bg-violet-500/15 text-violet-800 dark:text-violet-200",
    ring: "ring-violet-500/35",
    strong: "bg-violet-600 dark:bg-violet-400",
    soft: "bg-violet-500/25",
  },
  covariate: {
    label: "Covariate",
    chip: "bg-teal-500/15 text-teal-800 dark:text-teal-200",
    ring: "ring-teal-500/35",
    strong: "bg-teal-600 dark:bg-teal-400",
    soft: "bg-teal-500/25",
  },
};

function roleKind(value: unknown): RoleKind | undefined {
  const kind = (string(value) ?? "").toLowerCase();
  if (kind.includes("exposure")) return "exposure";
  if (kind.includes("outcome")) return "outcome";
  if (/covariate|confounder|control/.test(kind)) return "covariate";
  return undefined;
}

/** A number that counts up to its value once, when the card is first shown; it is the value at once otherwise. */
function CountUp({ value, play, format = numberFormat }: { value: number; play: boolean; format?: Intl.NumberFormat }) {
  const [shown, setShown] = useState(play ? 0 : value);
  useEffect(() => {
    if (!play) {
      setShown(value);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 700);
      setShown(value * (1 - (1 - t) ** 3));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [play, value]);
  return <>{format.format(Number.isInteger(value) ? Math.round(shown) : shown)}</>;
}

type StudyColumn = {
  kind: RoleKind;
  column?: string;
  requirement?: string;
  note?: string;
  coverage?: string;
  levels: string[];
  variable: Record<string, unknown>;
};

/** How the column's values sit: the shares of its values, or the spread of a measured one. */
function ColumnShape({ column, play }: { column: StudyColumn; play: boolean }) {
  const style = ROLE_STYLE[column.kind];
  const summary = record(column.variable.summary);
  const values = records(column.variable.values).filter((value) => number(value.count) !== undefined);
  const scope = string(summary.statistics_scope);
  const scopeRows = number(summary.n_zero_of);
  // the rows the spread was read on, as the card names them: "2,231 exploration rows"
  const scopeText =
    scope && !scope.startsWith("not read")
      ? `${scopeRows ? `${numberFormat.format(scopeRows)} ` : ""}${scope}`
      : undefined;

  if (values.length > 0) {
    const total = values.reduce((sum, value) => sum + (number(value.count) ?? 0), 0);
    const levels = new Set(column.levels);
    const picked = values.filter((value) => levels.has(string(value.value) ?? ""));
    const rest = values.filter((value) => !levels.has(string(value.value) ?? ""));
    const pickedCount = picked.reduce((sum, value) => sum + (number(value.count) ?? 0), 0);
    return (
      <div className="flex flex-col gap-2">
        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
          {[...picked, ...rest].map((value, index) => (
            <motion.span
              key={string(value.value)}
              initial={play ? { width: 0 } : false}
              animate={{ width: `${((number(value.count) ?? 0) / total) * 100}%` }}
              transition={{ duration: 0.6, delay: play ? 0.15 * index : 0, ease: "easeOut" }}
              className={cn(
                "h-full border-background border-r last:border-r-0",
                levels.has(string(value.value) ?? "") ? style.strong : style.soft,
              )}
            />
          ))}
        </div>
        <ul className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
          {[...picked, ...rest].map((value) => (
            <li key={string(value.value)} className="flex items-baseline gap-1">
              <span
                className={cn(
                  "size-2 shrink-0 self-center rounded-sm",
                  levels.has(string(value.value) ?? "") ? style.strong : style.soft,
                )}
              />
              <span className={levels.has(string(value.value) ?? "") ? "font-medium text-foreground" : ""}>
                {string(value.value)}
              </span>
              <span className="text-muted-foreground tabular-nums">
                {percent.format((number(value.count) ?? 0) / total)}
              </span>
            </li>
          ))}
        </ul>
        {picked.length > 0 && (
          <p className="text-muted-foreground text-xs tabular-nums">
            <span className="font-semibold text-foreground">
              <CountUp value={pickedCount} play={play} />
            </span>{" "}
            of {numberFormat.format(total)} {scope && !scope.startsWith("not read") ? scope : "rows"}
          </p>
        )}
      </div>
    );
  }

  const min = number(summary.min);
  const max = number(summary.max);
  const p25 = number(summary.p25);
  const p75 = number(summary.p75);
  const median = number(summary.median);
  if (min === undefined || max === undefined || max <= min) {
    return (
      <p className="text-muted-foreground text-xs">
        {scope?.startsWith("not read") ? "Its spread is read after the rows are split." : "No spread was recorded."}
      </p>
    );
  }
  const at = (value: number) => ((value - min) / (max - min)) * 100;
  const zeros = number(summary.n_zero);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="relative h-2.5 w-full rounded-full bg-muted" aria-hidden>
        {p25 !== undefined && p75 !== undefined && (
          <motion.span
            initial={play ? { opacity: 0, scaleX: 0.2 } : false}
            animate={{ opacity: 1, scaleX: 1 }}
            transition={{ duration: 0.6, ease: "easeOut" }}
            className={cn("absolute inset-y-0 rounded-full", style.soft)}
            style={{ left: `${at(p25)}%`, width: `${Math.max(1, at(p75) - at(p25))}%` }}
          />
        )}
        {median !== undefined && (
          <motion.span
            initial={play ? { opacity: 0 } : false}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.3, delay: play ? 0.5 : 0 }}
            className={cn("absolute -inset-y-0.5 w-1 -translate-x-1/2 rounded-full", style.strong)}
            style={{ left: `${at(median)}%` }}
          />
        )}
      </div>
      <div className="flex justify-between font-mono text-[11px] text-muted-foreground tabular-nums">
        <span>{shortFormat.format(min)}</span>
        {median !== undefined && (
          <span className="text-foreground">
            median <CountUp value={median} play={play} format={shortFormat} />
          </span>
        )}
        <span>{shortFormat.format(max)}</span>
      </div>
      <p className="text-muted-foreground text-xs">
        {[scopeText ? `Read on ${scopeText}` : undefined, zeros ? `${numberFormat.format(zeros)} zeros` : undefined]
          .filter(Boolean)
          .join(" · ")}
      </p>
    </div>
  );
}

/** What the researcher said about a value of a column the screening doubted: read as missing, kept, or not known. */
type CodeReading = { value: string; status: string };

const READING_TEXT: Record<string, (value: string) => string> = {
  missing: (value) => `You read ${value} as missing: the main analysis leaves those rows out`,
  keep: (value) => `You kept ${value} as a real value`,
  unknown: (value) => `${value} is not known: the analyses run with and without those rows`,
};

function StudyColumnTile({
  column,
  readings,
  play,
}: {
  column: StudyColumn;
  readings: readonly CodeReading[];
  play: boolean;
}) {
  const style = ROLE_STYLE[column.kind];
  const missing = (Array.isArray(column.variable.missing_values) ? column.variable.missing_values : []).flatMap(
    (value: unknown) => {
      const shown =
        string(value) ?? string(record(value).value) ?? (number(value) !== undefined ? displayValue(value) : undefined);
      return shown ? [shown] : [];
    },
  );
  const missingAsked =
    strings(column.variable.flags).includes("possible_missing_code") && missing.length === 0 && readings.length === 0;
  const gap = column.coverage === "gap" || !column.column;
  return (
    <article
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-xl bg-card p-4 ring-1",
        gap ? "ring-amber-500/50" : style.ring,
      )}
    >
      <header className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={cn("rounded-full px-2 py-0.5 font-semibold text-[11px]", style.chip)}>{style.label}</span>
          {column.coverage && column.coverage !== "exact" && (
            <span className="text-[11px] text-muted-foreground">{words(column.coverage)}</span>
          )}
        </div>
        <h4 className="font-semibold text-foreground text-sm leading-snug">
          {column.requirement ?? column.column ?? "Not mapped"}
        </h4>
        <p className="break-words font-mono text-muted-foreground text-xs">
          {gap ? "No column answers it" : column.column}
        </p>
      </header>
      {!gap && <ColumnShape column={column} play={play} />}
      {readings.map((reading) => (
        <p
          key={`${reading.value}:${reading.status}`}
          className={cn(
            "w-fit rounded-md px-2 py-1 font-medium text-xs",
            reading.status === "unknown"
              ? "bg-amber-500/15 text-amber-900 dark:text-amber-200"
              : "bg-muted text-foreground",
          )}
        >
          {READING_TEXT[reading.status]?.(reading.value) ?? `${reading.value}: ${words(reading.status)}`}
        </p>
      ))}
      {(missing.length > 0 || missingAsked) && (
        <p
          className={cn(
            "w-fit rounded-md px-2 py-1 font-medium text-xs",
            missing.length > 0 ? "bg-muted text-foreground" : "bg-amber-500/15 text-amber-900 dark:text-amber-200",
          )}
        >
          {missing.length > 0
            ? `Read as missing: ${missing.join(", ")}`
            : "Screening found a value that may be a missing code"}
        </p>
      )}
      {column.note && <p className="text-foreground/80 text-xs leading-relaxed">{column.note}</p>}
    </article>
  );
}

/** Text as it starts a sentence: its first letter upper case. */
const sentenceStart = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The action of the question that asks whether a value stands for a missing answer. */
const CODES_ACTION = "dataset.confirm_codes";

type TrackState = "done" | "warn" | "active" | "you" | "waiting";

function TrackStep({
  index,
  label,
  detail,
  state,
}: {
  index: number;
  label: string;
  detail: string;
  state: TrackState;
}) {
  return (
    <li className="flex min-w-0 flex-1 items-center gap-2.5">
      <span
        className={cn(
          "grid size-7 shrink-0 place-items-center rounded-full font-semibold text-xs ring-1 ring-inset",
          state === "done" && "bg-emerald-600 text-white ring-emerald-600 dark:bg-emerald-500",
          state === "warn" && "bg-amber-500 text-white ring-amber-500",
          state === "active" && "bg-indigo-500/15 text-indigo-700 ring-indigo-500/50 dark:text-indigo-300",
          state === "you" && "bg-amber-500/15 text-amber-800 ring-amber-500/60 dark:text-amber-200",
          state === "waiting" && "bg-muted text-muted-foreground ring-border",
        )}
      >
        {state === "done" && <Check className="size-3.5" strokeWidth={3} />}
        {state === "waiting" && <Lock className="size-3" />}
        {state !== "done" && state !== "waiting" && index}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="font-medium text-foreground text-sm">{label}</span>
        <span
          className={cn(
            "flex items-center gap-1.5 text-xs",
            state === "active" ? "text-indigo-700 dark:text-indigo-300" : "text-muted-foreground",
            state === "you" && "font-medium text-amber-800 dark:text-amber-200",
            state === "warn" && "text-amber-800 dark:text-amber-200",
          )}
        >
          {state === "active" && <PulseDot className="bg-indigo-500" />}
          {detail}
        </span>
      </span>
    </li>
  );
}

/** Where the independent review of the card stands. */
function reviewStep(state: DatasetState, accepted: boolean, assembled: boolean): { state: TrackState; detail: string } {
  const review = state.review;
  const openPoints = reviewOpenPoints(state);
  if (review?.passed === true) {
    const raised = review.findings ? ` · ${review.findings} ${review.findings === 1 ? "point" : "points"} raised` : "";
    return { state: "done", detail: `Passed${raised}` };
  }
  if (openPoints !== undefined) return { state: "warn", detail: `No blocking point · ${openPoints} left open` };
  if (review?.passed === false) return { state: "warn", detail: "Changes requested" };
  if (accepted) return { state: "done", detail: "Done" };
  if (state.status === "RUNNING" && assembled) return { state: "active", detail: "Reading the card now" };
  if (state.status === "RUNNING") return { state: "waiting", detail: "After the card is put together" };
  return { state: "waiting", detail: "After the card is assembled" };
}

/** The card's state in one sentence, for the top of the page. */
function cardHeadline(state: DatasetState, accepted: boolean, yourTurn: boolean, assembled: boolean) {
  if (accepted) return "Data card accepted and handed to Hypothesis";
  if (yourTurn) return "Your turn: accept the data card or send it back";
  if (state.review?.passed === false && (state.review.blocking ?? 0) > 0)
    return "The review asked for changes to the data card";
  if (state.status === "FAILED") return "The dataset stage stopped before the card was accepted";
  if (state.status === "RUNNING" && !assembled) return "The data card so far · it fills in as the agents work";
  if (state.review?.passed === undefined && state.status === "RUNNING")
    return "Data card assembled · the independent review is reading it";
  if (state.review !== undefined && state.status === "RUNNING")
    return "Data card reviewed · the stage is still working on it";
  return "Data card";
}

type DictionaryEntry = {
  name: string;
  meaning?: string;
  unit?: string;
  source?: string;
  role?: RoleKind;
  flagged: boolean;
};

function FullDataCardModalContent({
  title,
  description,
  question,
  facts,
  rows,
  caveats,
  codebook,
}: {
  title: string;
  description?: string;
  question?: string;
  facts: readonly (readonly [string, string])[];
  rows: readonly DictionaryEntry[];
  caveats: readonly string[];
  codebook?: string;
}) {
  return (
    <article className="flex min-w-0 flex-col gap-4">
      <header className="flex flex-col gap-3 border-border/60 border-b pb-4">
        <h3 className="flex items-start gap-2 font-semibold text-lg">
          <FileText className="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 break-words">{title}</span>
        </h3>
        {question && <p className="font-medium text-foreground text-sm leading-relaxed">{question}</p>}
        {description && <p className="break-words text-muted-foreground text-sm leading-relaxed">{description}</p>}
        {facts.length > 0 && (
          <dl className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-4">
            {facts.map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-muted-foreground text-xs">{label}</dt>
                <dd className="break-words font-medium text-sm">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </header>

      {rows.length > 0 && (
        <section className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2">
            <h4 className="font-semibold text-xs">Column dictionary</h4>
            <span className="font-mono text-muted-foreground text-xs">
              {rows.length} {rows.length === 1 ? "column" : "columns"}
            </span>
          </div>
          <DataTable
            labels={["Column", "Role", "Meaning", "Unit", "Meaning from"]}
            columnWidths={["22%", "12%", "38%", "12%", "16%"]}
            rows={rows.map((row) => [
              <span key="col" className="font-medium text-foreground">
                {row.name}
              </span>,
              row.role ? (
                <span
                  key="role"
                  className={cn(
                    "inline-flex rounded-full px-2 py-0.5 font-medium text-[11px]",
                    ROLE_STYLE[row.role].chip,
                  )}
                >
                  {ROLE_STYLE[row.role].label}
                </span>
              ) : (
                "—"
              ),
              row.meaning ?? "—",
              <span key="unit" className="text-muted-foreground">
                {row.unit ?? "—"}
              </span>,
              <span key="source" className="text-muted-foreground">
                {humanProvenance(row.source) ?? "—"}
              </span>,
            ])}
          />
        </section>
      )}

      {(Boolean(codebook) || caveats.length > 0) && (
        <section className="flex flex-col gap-2 border-border/60 border-t pt-3">
          <h4 className="font-semibold text-xs">
            Limitations and provenance{caveats.length > 0 ? ` · ${caveats.length}` : ""}
          </h4>
          {codebook && (
            <p className="flex flex-wrap items-center gap-2 break-all text-xs">
              <Signal tone="info">Codebook</Signal>
              <span>{codebook}</span>
            </p>
          )}
          {caveats.length > 0 && (
            <ul className="list-disc space-y-1.5 pl-4 text-sm leading-relaxed">
              {caveats.map((value) => (
                <li key={value} className="break-words">
                  {value}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </article>
  );
}

function Section({
  title,
  meta,
  children,
  className,
}: {
  title: string;
  meta?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("flex min-w-0 flex-col gap-3", className)}>
      <header className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="font-semibold text-foreground text-sm">{title}</h3>
        {meta && <span className="text-muted-foreground text-xs">{meta}</span>}
      </header>
      {children}
    </section>
  );
}

const reveal = {
  hidden: { opacity: 0, y: 10 },
  shown: { opacity: 1, y: 0, transition: { duration: 0.35, ease: "easeOut" } },
} as const;

type Filter = "all" | "study" | "flagged";

const playedReviewStages = new Set<string>();

/**
 * The Data Card as one page read from the top: where the card stands, the columns the study uses and how their
 * values sit, how the rows were split, what the researcher decided, the limits that go on to Hypothesis, then the
 * whole dictionary. On first sight its parts come in one after another; afterwards it is shown as it is.
 */
export function ReviewScene({
  state,
  artifacts,
  topic,
  active,
  reducedMotion,
}: {
  state: DatasetState;
  artifacts: DatasetArtifacts;
  topic: string;
  events: DatasetActivity[];
  active: boolean;
  reducedMotion: boolean;
  follow?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [replay, setReplay] = useState(0);

  const { card, snapshot } = artifacts;
  const review = state.review;
  const findings = records(artifacts.findings.findings);
  const answers = records(artifacts.revision.items);
  const dictionary = useMemo(() => records(snapshot.dictionary), [snapshot.dictionary]);
  const vars = useMemo(() => records(card.variables), [card.variables]);
  const mapEntries = useMemo(() => records(snapshot.question_map), [snapshot.question_map]);
  const hasDataCard = hasRecordKeys(card) || dictionary.length > 0 || mapEntries.length > 0;

  const source = record(card.source);
  const title = string(card.title) ?? string(source.filename) ?? "Data Card";
  const description = string(card.description);
  const codebook = string(source.codebook);
  const question = mapEntries.map((entry) => string(entry.question)).find(Boolean) ?? topic;
  const nRows = number(card.n_rows);
  const nColumns = number(card.n_columns);

  const variableByName = useMemo(() => {
    const map = new Map<string, Record<string, unknown>>();
    for (const variable of vars) {
      const name = string(variable.name);
      if (name) map.set(name, variable);
    }
    return map;
  }, [vars]);

  const studyColumns: StudyColumn[] = useMemo(
    () =>
      mapEntries.flatMap((entry) => {
        const kind = roleKind(entry.kind ?? entry.role);
        if (!kind) return [];
        const column = string(entry.column);
        return [
          {
            kind,
            column,
            requirement: string(entry.requirement),
            note: string(entry.note),
            coverage: string(entry.coverage),
            levels: strings(entry.levels),
            variable: (column && variableByName.get(column)) || {},
          },
        ];
      }),
    [mapEntries, variableByName],
  );
  const roleOf = useMemo(() => {
    const map = new Map<string, RoleKind>();
    for (const column of studyColumns)
      if (column.column && !map.has(column.column)) map.set(column.column, column.kind);
    return map;
  }, [studyColumns]);
  const tiles = studyColumns.filter((column) => column.kind !== "covariate");
  const covariates = studyColumns.filter((column) => column.kind === "covariate");

  // split
  const split = { ...record(card.split), ...record(snapshot.split) };
  const parts = [
    {
      key: "exploration",
      label: "Explore",
      tone: "bg-teal-500",
      rows: number(split.n_exploration) ?? number(record(split.parts).exploration),
    },
    {
      key: "confirmation",
      label: "Confirm",
      tone: "bg-indigo-500",
      rows: number(split.n_confirmation) ?? number(record(split.parts).confirmation),
    },
    {
      key: "reserve",
      label: "Reserve",
      tone: "bg-slate-400 dark:bg-slate-500",
      rows: number(split.n_reserve) ?? number(record(split.parts).reserve),
    },
  ].filter((part): part is typeof part & { rows: number } => part.rows !== undefined && part.rows > 0);
  const splitTotal = parts.reduce((sum, part) => sum + part.rows, 0);

  const rows: DictionaryEntry[] = useMemo(() => {
    const base = dictionary.length
      ? dictionary.map((row) => ({
          name: displayValue(row.column),
          meaning: string(row.meaning),
          unit: string(row.unit) ?? string(row.measure),
          source: string(record(row.origin).meaning) ?? string(row.origin),
        }))
      : vars.map((row) => ({
          name: displayValue(row.name),
          meaning: string(row.description) ?? string(row.label),
          unit: string(row.measure),
          source: string(row.label_source),
        }));
    const entries = base.map((item) => ({
      ...item,
      role: roleOf.get(item.name),
      flagged: strings(variableByName.get(item.name)?.flags).some((flag) => flag !== "measure_assumed"),
    }));
    // the study's columns first, in the order of the map, then the rest as the file has them
    const order = [...roleOf.keys()];
    return [
      ...order.flatMap((name) => entries.filter((entry) => entry.name === name)),
      ...entries.filter((entry) => !roleOf.has(entry.name)),
    ];
  }, [dictionary, roleOf, variableByName, vars]);
  const shownRows = rows.filter((row) => filter === "all" || (filter === "study" ? Boolean(row.role) : row.flagged));
  const sources = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      const label = humanProvenance(row.source);
      if (label) counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return [...counts.entries()];
  }, [rows]);

  // what the researcher decided, and what was taken for them, in the order it happened
  const decisions = useMemo(
    () =>
      state.decisions
        .filter((decision) => decision.status !== "asked")
        .map((decision) => {
          const gate = record(decision.source?.gate?.payload);
          const option = records(gate.options).find(
            (candidate) => string(candidate.option_id ?? candidate.id) === decision.optionId,
          );
          const answer = record(decision.source?.answer?.payload);
          const typed = string(answer.text ?? answer.note ?? answer.typed)?.trim();
          const choice =
            typed ||
            string(option?.label) ||
            (decision.option && !["answer", "approve", "comment"].includes(decision.option.toLowerCase())
              ? decision.option
              : words(decision.optionId ?? "answered"));
          // a value the answer applies to, as the question listed it: "column = value | n rows"
          const applies = (string(gate.prompt) ?? "")
            .split("\n")
            .filter((line) => /\|\s*[\d,]+\s+rows?\s*$/i.test(line.trim()))
            .map((line) => line.trim());
          const sequence =
            decision.source?.closure?.seq ?? decision.source?.answer?.seq ?? decision.source?.assumption?.seq ?? 0;
          return {
            id: decision.id,
            title: decision.title,
            choice: sentenceStart(choice.replace(/\s*\(recommended\)\s*$/i, "")),
            applies,
            assumed: decision.status === "default",
            sequence,
          };
        })
        .sort((left, right) => left.sequence - right.sequence),
    [state.decisions],
  );

  // the researcher's reading of each doubted value, from the missing-code questions they answered: the question
  // lists each value as "column = value | n rows"; the last answer about a value wins
  const codeReadings = useMemo(() => {
    const byColumn = new Map<string, CodeReading[]>();
    const ordered = [...state.decisions].sort(
      (left, right) => (left.source?.answer?.seq ?? 0) - (right.source?.answer?.seq ?? 0),
    );
    for (const decision of ordered) {
      const gate = record(decision.source?.gate?.payload);
      const status = decision.optionId;
      if (
        string(gate.action) !== CODES_ACTION ||
        decision.status !== "answered" ||
        !status ||
        !(status in READING_TEXT)
      )
        continue;
      for (const line of (string(gate.prompt) ?? "").split("\n")) {
        const fact = line.trim();
        const at = fact.indexOf(" = ");
        const end = fact.indexOf(" | ", at);
        if (at <= 0 || end <= at) continue;
        const column = fact.slice(0, at);
        const value = fact.slice(at + 3, end);
        const kept = (byColumn.get(column) ?? []).filter((reading) => reading.value !== value);
        byColumn.set(column, [...kept, { value, status }]);
      }
    }
    return byColumn;
  }, [state.decisions]);

  // the limits that go on with the card, each once
  const limits = useMemo(() => {
    const verdict = record(snapshot.fitness_verdict);
    const open = findings.filter((entry) => entry.open === true);
    const list = [
      ...open
        .filter((entry) => entry.severity === "blocking")
        .map((entry) => ({ label: "Blocking review point", text: string(entry.issue), warn: true })),
      ...mapEntries
        .filter((entry) => entry.coverage === "gap")
        .map((entry) => ({
          label: "Coverage gap",
          text: string(entry.note) ?? `${words(displayValue(entry.requirement ?? entry.kind))} has no column.`,
          warn: true,
        })),
      ...open
        .filter((entry) => entry.severity !== "blocking")
        .map((entry) => ({ label: "Open review point", text: string(entry.issue), warn: false })),
      ...[...strings(card.caveats), ...strings(snapshot.table_limits)].map((text) => ({
        label: "Recorded limit",
        text,
        warn: false,
      })),
      ...strings(verdict.reasons).map((text) => ({ label: "Verdict reason", text, warn: false })),
    ];
    const seen = new Set<string>();
    return list.filter((item): item is { label: string; text: string; warn: boolean } => {
      const key = item.text?.trim().replace(/\s+/g, " ").toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [card.caveats, findings, mapEntries, snapshot.fitness_verdict, snapshot.table_limits]);

  // where the card stands
  const accepted = state.status === "ACCEPTED";
  const yourTurn = state.gate?.screen === "review" || state.status === "COMPLETED";
  // the card is put together in the last step: before the stage reaches it, what shows is the card so far
  const assembled = state.current === "review" || state.review !== undefined || accepted || yourTurn;
  const reviewState = reviewStep(state, accepted, assembled);
  const acceptState: { state: TrackState; detail: string } = accepted
    ? { state: "done", detail: "Accepted" }
    : { state: yourTurn ? "you" : "waiting", detail: yourTurn ? "Your turn" : "After the review" };
  const headline = cardHeadline(state, accepted, yourTurn, assembled);
  const verdict = record(snapshot.fitness_verdict);
  const suitability = string(verdict.verdict);

  const facts = useMemo(
    () =>
      [
        ["Source file", string(source.filename)],
        ["Rows", nRows === undefined ? undefined : displayValue(nRows)],
        ["Columns", nColumns === undefined ? undefined : displayValue(nColumns)],
        [
          "Row split",
          parts.length
            ? parts.map((part) => `${displayValue(part.rows)} ${part.label.toLowerCase()}`).join(" · ")
            : undefined,
        ],
      ].flatMap(([label, value]) => (label && value ? [[label, value] as const] : [])),
    [nColumns, nRows, parts, source.filename],
  );

  const stageKey = state.stageId ?? "stage";
  const autoPlay = useSceneAutoPlay(
    `dataset-review:${stageKey}`,
    active,
    hasDataCard,
    reducedMotion,
    playedReviewStages.has(stageKey),
  );
  const firstSight = () => hasDataCard && autoPlay && !reducedMotion && !playedReviewStages.has(stageKey);
  const [play, setPlay] = useState(firstSight);
  const [rowsShown, setRowsShown] = useState(() => (firstSight() ? 0 : Number.POSITIVE_INFINITY));
  const rowCount = useRef(rows.length);
  rowCount.current = rows.length;

  // first sight, or a replay: the sections come in one after another, then the dictionary fills row by row like a
  // sheet; the step walk waits while it plays
  useEffect(() => {
    if (!hasDataCard || reducedMotion || (replay === 0 && (!autoPlay || playedReviewStages.has(stageKey)))) {
      setPlay(false);
      setRowsShown(Number.POSITIVE_INFINITY);
      return;
    }
    playedReviewStages.add(stageKey);
    setPlay(true);
    setRowsShown(0);
    const timers: number[] = [];
    const start = 1600;
    const total = Math.min(rowCount.current, 40);
    for (let index = 1; index <= total; index++) {
      timers.push(window.setTimeout(() => setRowsShown(index), start + index * 45));
    }
    timers.push(
      window.setTimeout(
        () => {
          setRowsShown(Number.POSITIVE_INFINITY);
          setPlay(false);
        },
        start + total * 45 + 300,
      ),
    );
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [autoPlay, hasDataCard, reducedMotion, replay, stageKey]);

  const responseFor = (id: string) => answers.find((entry) => entry.finding_id === id);
  const hasResponses = findings.some((finding) => {
    const answer = responseFor(displayValue(finding.finding_id));
    return Boolean(string(answer?.outcome) || string(answer?.note));
  });

  if (!hasDataCard) {
    return (
      <div
        role="status"
        aria-label="Preparing the Data Card"
        className="mx-auto flex w-full max-w-4xl flex-col gap-4 rounded-xl bg-card p-5 ring-1 ring-foreground/10"
      >
        <div className="flex items-center gap-2.5 text-xs">
          <AgentAvatar agent="steward" size="sm" />
          <span className={cn("font-semibold", AGENTS.steward.text)}>{AGENTS.steward.name}</span>
          <span className="text-muted-foreground">
            {active ? "· Collecting the parts of the Data Card…" : "· No Data Card was published for this stage."}
          </span>
        </div>
        {active && <PendingLines lines={4} />}
      </div>
    );
  }

  return (
    <motion.div
      key={`${replay}:${play ? "play" : "still"}`}
      data-intake-animating={play ? "true" : undefined}
      initial={play ? "hidden" : false}
      animate="shown"
      variants={{ shown: { transition: { staggerChildren: 0.22 } } }}
      className="flex min-w-0 flex-col gap-6"
    >
      {/* Where the card stands */}
      <motion.section
        variants={reveal}
        className="flex min-w-0 flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10 sm:p-5"
      >
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="font-semibold text-foreground text-lg leading-snug">{headline}</h2>
            <p className="text-muted-foreground text-sm">
              <span className="font-medium text-foreground">{title}</span>
              {nRows !== undefined && (
                <>
                  {" · "}
                  <CountUp value={nRows} play={play} /> rows
                </>
              )}
              {nColumns !== undefined && ` · ${displayValue(nColumns)} columns`}
              {studyColumns.length > 0 &&
                ` · ${studyColumns.length} ${studyColumns.length === 1 ? "column" : "columns"} in the study`}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {suitability && <Signal tone={fitnessVerdictTone(suitability)}>{sentenceStart(words(suitability))}</Signal>}
            {!reducedMotion && (
              <Button type="button" variant="ghost" size="xs" onClick={() => setReplay((count) => count + 1)}>
                <RotateCcw className="size-3" aria-hidden />
                Replay
              </Button>
            )}
            <Button type="button" variant="outline" size="xs" onClick={() => setExpanded(true)}>
              <Maximize2 aria-hidden />
              Full card
            </Button>
          </div>
        </div>
        <ol className="flex min-w-0 flex-col gap-3 border-border/60 border-t pt-4 sm:flex-row sm:items-center sm:gap-4">
          <TrackStep
            index={1}
            label="Card assembled"
            detail={assembled ? "From the steps before" : "Filling in as the steps finish"}
            state={assembled ? "done" : "active"}
          />
          <span aria-hidden className="hidden h-px w-8 shrink-0 bg-border sm:block" />
          <TrackStep index={2} label="Independent review" detail={reviewState.detail} state={reviewState.state} />
          <span aria-hidden className="hidden h-px w-8 shrink-0 bg-border sm:block" />
          <TrackStep index={3} label="Your acceptance" detail={acceptState.detail} state={acceptState.state} />
        </ol>
        {question && <p className="max-w-4xl text-foreground/85 text-sm leading-relaxed">{question}</p>}
      </motion.section>

      {/* The columns the study uses */}
      {(tiles.length > 0 || covariates.length > 0) && (
        <motion.div variants={reveal}>
          <Section title="What the study uses">
            <div className="grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {tiles.map((column) => (
                <StudyColumnTile
                  key={`${column.kind}:${column.column ?? column.requirement}`}
                  column={column}
                  readings={(column.column && codeReadings.get(column.column)) || []}
                  play={play}
                />
              ))}
              {covariates.length > 0 && (
                <article
                  className={cn("flex min-w-0 flex-col gap-2 rounded-xl bg-card p-4 ring-1", ROLE_STYLE.covariate.ring)}
                >
                  <span
                    className={cn(
                      "w-fit rounded-full px-2 py-0.5 font-semibold text-[11px]",
                      ROLE_STYLE.covariate.chip,
                    )}
                  >
                    Covariates
                  </span>
                  <h4 className="font-semibold text-foreground text-sm">
                    {covariates.length} {covariates.length === 1 ? "column" : "columns"} to adjust for
                  </h4>
                  <ul className="flex flex-col gap-0.5 font-mono text-muted-foreground text-xs">
                    {covariates.slice(0, 5).map((column) => (
                      <li key={column.column ?? column.requirement} className="truncate">
                        {column.column ?? column.requirement}
                      </li>
                    ))}
                    {covariates.length > 5 && <li>and {covariates.length - 5} more</li>}
                  </ul>
                </article>
              )}
            </div>
          </Section>
        </motion.div>
      )}

      {/* How the rows were split */}
      {parts.length > 0 && (
        <motion.div variants={reveal}>
          <Section
            title="How the rows are split"
            meta={`${numberFormat.format(splitTotal)} rows, sealed before any test`}
          >
            <div className="flex min-w-0 flex-col gap-2">
              <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
                {parts.map((part, index) => (
                  <motion.span
                    key={part.key}
                    initial={play ? { width: 0 } : false}
                    animate={{ width: `${(part.rows / splitTotal) * 100}%` }}
                    transition={{ duration: 0.7, delay: play ? 0.2 * index : 0, ease: "easeOut" }}
                    className={cn("h-full border-background border-r-2 last:border-r-0", part.tone)}
                  />
                ))}
              </div>
              <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
                {parts.map((part) => (
                  <li key={part.key} className="flex items-center gap-1.5">
                    <span className={cn("size-2.5 rounded-sm", part.tone)} />
                    <span className="font-medium text-foreground">{part.label}</span>
                    <span className="text-foreground tabular-nums">
                      <CountUp value={part.rows} play={play} />
                    </span>
                    <span className="text-muted-foreground text-xs tabular-nums">
                      {percent.format(part.rows / splitTotal)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </Section>
        </motion.div>
      )}

      {/* What was decided: one even tile per decision */}
      <motion.div variants={reveal}>
        <Section title="Your decisions" meta={decisions.length ? `${decisions.length} recorded` : undefined}>
          {decisions.length ? (
            <ol className="grid min-w-0 gap-3 sm:auto-rows-fr sm:grid-cols-2 xl:grid-cols-3">
              {decisions.map((decision) => (
                <li
                  key={decision.id}
                  className="flex min-w-0 flex-col gap-2 rounded-xl bg-card px-4 py-3 ring-1 ring-foreground/10"
                >
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <span className="line-clamp-2 text-muted-foreground text-xs leading-snug">{decision.title}</span>
                    <span
                      className={cn(
                        "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 font-medium text-[11px]",
                        decision.assumed
                          ? "bg-sky-500/15 text-sky-800 dark:text-sky-200"
                          : "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200",
                      )}
                    >
                      <Check className="size-3" strokeWidth={3} />
                      {decision.assumed ? "Assumed" : "You"}
                    </span>
                  </div>
                  <span className="break-words font-semibold text-base text-foreground leading-snug">
                    {decision.choice}
                  </span>
                  {decision.applies.length > 0 && (
                    <span className="mt-auto break-words font-mono text-muted-foreground text-xs">
                      {decision.applies.join(" · ")}
                    </span>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-muted-foreground text-sm">No question was put to you in this stage.</p>
          )}
        </Section>
      </motion.div>

      {/* What goes on with the card */}
      <motion.div variants={reveal}>
        <Section title="Limits that go on to Hypothesis" meta={limits.length ? `${limits.length}` : undefined}>
          {limits.length ? (
            <ol className="flex flex-col divide-y divide-border/60 rounded-xl bg-card ring-1 ring-foreground/10">
              {limits.map((limit, index) => (
                <li key={limit.text} className="flex min-w-0 items-baseline gap-3 px-4 py-3">
                  <span
                    className={cn(
                      "grid size-5 shrink-0 translate-y-0.5 place-items-center self-start rounded-full font-semibold text-[11px]",
                      limit.warn ? "bg-amber-500/20 text-amber-900 dark:text-amber-200" : "bg-muted text-foreground",
                    )}
                  >
                    {index + 1}
                  </span>
                  <p className="min-w-0 flex-1 break-words text-foreground text-sm leading-relaxed">
                    {sentenceStart(limit.text)}
                  </p>
                  <span className="hidden shrink-0 text-muted-foreground text-xs sm:inline">{limit.label}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-muted-foreground text-sm">No limit was recorded.</p>
          )}
          {findings.length > 0 && (
            <ReviewFindings
              findings={findings}
              responseFor={responseFor}
              hasResponses={hasResponses}
              round={review?.round}
            />
          )}
        </Section>
      </motion.div>

      {/* Every column of the file */}
      {rows.length > 0 && (
        <motion.div variants={reveal}>
          <Section
            title="Column dictionary"
            meta={sources.length ? `Meanings: ${sources.map(([label, n]) => `${label} ${n}`).join(" · ")}` : undefined}
          >
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["all", `All ${rows.length}`],
                  ["study", `In the study ${rows.filter((row) => row.role).length}`],
                  ["flagged", `Flagged ${rows.filter((row) => row.flagged).length}`],
                ] as const
              ).map(([key, label]) => (
                <Button
                  key={key}
                  type="button"
                  size="xs"
                  variant={filter === key ? "secondary" : "ghost"}
                  aria-pressed={filter === key}
                  onClick={() => setFilter(key)}
                >
                  {label}
                </Button>
              ))}
            </div>
            <div className="max-h-[28rem] min-w-0 overflow-auto rounded-xl bg-card ring-1 ring-foreground/10">
              <table className="w-full min-w-[36rem] border-collapse text-left text-sm">
                <thead className="sticky top-0 z-10 bg-muted/90 text-muted-foreground text-xs backdrop-blur">
                  <tr>
                    <th scope="col" className="w-[34%] px-3 py-2 font-medium">
                      Column
                    </th>
                    <th scope="col" className="w-[13%] px-3 py-2 font-medium">
                      Role
                    </th>
                    <th scope="col" className="w-[13%] px-3 py-2 font-medium">
                      Unit
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Meaning
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {shownRows.map((row, index) => (
                    <motion.tr
                      key={row.name}
                      initial={false}
                      animate={{ opacity: index < rowsShown ? 1 : 0 }}
                      transition={{ duration: 0.2 }}
                      className={cn(row.role && "bg-muted/30")}
                    >
                      <th scope="row" className="px-3 py-2 align-top font-medium font-mono text-foreground text-xs">
                        <span className="flex items-center gap-1.5">
                          {row.name}
                          {row.flagged && (
                            <span
                              title="Screening flagged this column"
                              className="size-1.5 shrink-0 rounded-full bg-amber-500"
                            />
                          )}
                        </span>
                      </th>
                      <td className="px-3 py-2 align-top">
                        {row.role ? (
                          <span
                            className={cn(
                              "rounded-full px-2 py-0.5 font-semibold text-[11px]",
                              ROLE_STYLE[row.role].chip,
                            )}
                          >
                            {ROLE_STYLE[row.role].label}
                          </span>
                        ) : (
                          <span className="text-muted-foreground text-xs">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2 align-top text-muted-foreground text-xs">{row.unit ?? "—"}</td>
                      <td className="px-3 py-2 align-top text-foreground/85 text-xs leading-relaxed">
                        {row.meaning ?? "—"}
                      </td>
                    </motion.tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
        </motion.div>
      )}

      <Dialog open={expanded} onOpenChange={setExpanded}>
        <DialogContent className="flex max-h-[88vh] w-[min(94vw,68rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
          <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12 sm:px-6">
            <DialogTitle>Data Card</DialogTitle>
            <DialogDescription className="text-xs">
              The full Data Card and column dictionary handed to Hypothesis.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
            <FullDataCardModalContent
              title={title}
              description={description}
              question={question}
              facts={facts}
              rows={rows}
              caveats={limits.map((limit) => limit.text)}
              codebook={codebook}
            />
          </div>
          <DialogFooter className="mx-0 mb-0 shrink-0 border-t bg-muted/40 px-5 py-3 sm:px-6">
            <Button type="button" variant="outline" size="sm" onClick={() => setExpanded(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}

function ReviewFindings({
  findings,
  responseFor,
  hasResponses,
  round,
}: {
  findings: Record<string, unknown>[];
  responseFor: (id: string) => Record<string, unknown> | undefined;
  hasResponses: boolean;
  round?: number;
}) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="link" size="xs" className="h-auto w-fit p-0">
          Open the review's {findings.length} {findings.length === 1 ? "point" : "points"}
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[85vh] max-w-4xl flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
        <DialogHeader className="border-b px-4 py-3 pr-12">
          <DialogTitle>{round ? `Review points · Round ${round}` : "Review points"}</DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            What the independent review raised, where it looked, the fix it proposed and your response.
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <DataTable
            rowHeaderMono={false}
            columnWidths={hasResponses ? ["16%", "34%", "27%", "23%"] : ["17%", "43%", "40%"]}
            labels={
              hasResponses
                ? ["Point", "Issue and evidence", "Proposed fix", "Your response"]
                : ["Point", "Issue and evidence", "Proposed fix"]
            }
            rows={findings.map((finding) => {
              const id = displayValue(finding.finding_id);
              const answer = responseFor(id);
              const anchor = record(finding.anchor);
              const response = [string(answer?.outcome) && words(string(answer?.outcome) ?? ""), string(answer?.note)]
                .filter(Boolean)
                .join(" · ");
              return [
                <div key="finding" className="flex min-w-0 flex-col items-start gap-2">
                  <span className="font-mono text-muted-foreground text-xs">Point {id}</span>
                  <div className="flex flex-wrap gap-1.5">
                    {string(finding.severity) && (
                      <Signal tone={severityTone(finding.severity)}>{words(displayValue(finding.severity))}</Signal>
                    )}
                    {finding.open === true && <Signal tone="warn">Open</Signal>}
                    {finding.open === false && (
                      <Signal tone="good">
                        <Check className="size-3.5" /> Closed
                      </Signal>
                    )}
                  </div>
                </div>,
                <div key="issue" className="min-w-0">
                  <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                    {string(finding.issue)?.replaceAll("_", " ") ?? "Review point"}
                  </p>
                  {string(anchor.locator) && (
                    <p className="mt-2 text-muted-foreground text-xs">
                      Looked at: {readableLocator(string(anchor.locator) ?? "")}
                    </p>
                  )}
                </div>,
                <p key="suggestion" className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                  {string(finding.suggestion)?.replaceAll("_", " ") ?? "—"}
                </p>,
                ...(hasResponses
                  ? [
                      <p key="response" className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                        {response || "—"}
                      </p>,
                    ]
                  : []),
              ];
            })}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
