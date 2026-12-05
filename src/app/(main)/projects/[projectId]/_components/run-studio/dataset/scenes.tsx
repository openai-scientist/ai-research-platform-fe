import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { Check, CircleCheck, FileText, Maximize2, PenLine, ShieldCheck, Swords } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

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
import type { AgentRole, HarnessActivity } from "@/lib/run-stream/contract";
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

import { AnimatedNumber } from "../animated-number";
import { parseGatePrompt, splitBulletLead } from "../gate-prompt";
import { AgentAvatar, AgentCursor, PulseDot } from "../run-bits";
import { AGENTS } from "../run-meta";
import { HarnessActivityFeed } from "../scenes/harness-live-panel";
import { Bone, PendingLines, Strike, TypeText } from "../scenes/scene-ui";
import { type Part, SegmentBar } from "../writing/live/stage-visual";
import { LiveProfileTable, LiveSplitTable } from "./live-data-table";
import { RolesDiagram } from "./roles-diagram";
import { ActorAvatar, DataTable, Facts, Signal } from "./scene-ui";
import { datasetActor, SCREEN_FLOW, screenPrimaryRole } from "./screens";
import { fitnessVerdictTone } from "./semantics";
import type { DatasetArtifacts } from "./use-artifacts";
import type { DatasetTablePreview } from "./use-dataset-preview";

const format = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });
const display = (value: unknown) => {
  const n = number(value);
  return n === undefined ? (string(value) ?? "—") : format.format(n);
};
const present = (value: unknown) => Object.keys(record(value)).length > 0;
const share = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });

function isEnded(state: DatasetState) {
  return ["COMPLETED", "ACCEPTED", "FAILED", "STOPPED", "SUPERSEDED", "GAP"].includes(state.status ?? "");
}

function isSceneMilestone(event: DatasetActivity) {
  return ![
    "dataset.agent.tool",
    "dataset.agent.tool.failed",
    "dataset.item",
    "decision.recorded",
    "dataset.assumption",
    "run.gate_opened",
    "run.gate_closed",
  ].includes(event.type);
}

type ScanTask = "profile" | "screening";
type ScanState = "running" | "completed" | "unavailable";

type DatasetScan = {
  event: DatasetActivity;
  task: ScanTask;
  state: ScanState;
  columns: string[];
  findings: { checkId?: string; columns: string[] }[];
};

function datasetScan(event: DatasetActivity | undefined): DatasetScan | undefined {
  if (event?.type !== "dataset.scan" || !event.source) return undefined;
  const payload = record(event.source.payload);
  const task = string(payload.task);
  const state = string(payload.state);
  if ((task !== "profile" && task !== "screening") || !["running", "completed", "unavailable"].includes(state ?? "")) {
    return undefined;
  }
  return {
    event,
    task,
    state: state as ScanState,
    columns: strings(payload.columns),
    findings: records(payload.findings).map((finding) => ({
      checkId: string(finding.check_id),
      columns: strings(finding.columns),
    })),
  };
}

function latestScan(events: DatasetActivity[], task: ScanTask) {
  return events
    .map(datasetScan)
    .filter((scan) => scan?.task === task)
    .at(-1);
}

function ScanCue({ scan, active, reducedMotion }: { scan?: DatasetScan; active: boolean; reducedMotion: boolean }) {
  if (!active || reducedMotion || scan?.state !== "running") return null;
  return (
    <motion.span
      aria-hidden
      className="pointer-events-none absolute inset-y-0 w-1/6 bg-gradient-to-r from-transparent via-sky-500/20 to-transparent"
      initial={{ left: "-16.667%" }}
      animate={{ left: "100%" }}
      transition={{ duration: 2.8, ease: "linear", repeat: Number.POSITIVE_INFINITY }}
    />
  );
}

function ScanStatus({ scan, active = false }: { scan?: DatasetScan; active?: boolean }) {
  if (!scan) return null;
  const actor = datasetActor(scan.event);
  const label = scan.task === "profile" ? "Column profile scan" : "Screening scan";
  const status = scan.state === "running" && !active ? "No completion recorded" : words(scan.state);
  return (
    <p className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
      <ActorAvatar event={scan.event} />
      <span className="truncate">
        {actor.name} · {label} · {status}
      </span>
    </p>
  );
}

const completedStaggerTables = new Set<string>();
const completedScreeningScans = new Set<string>();
const completedRepairReveals = new Set<string>();

function useStaggeredCount(total: number, animate: boolean, stepMs = 240, cacheKey?: string) {
  const alreadyDone = Boolean(cacheKey && completedStaggerTables.has(cacheKey));
  const shouldAnimate = animate && !alreadyDone;
  const [shown, setShown] = useState(() => (shouldAnimate && total > 0 ? 1 : total));
  const shownRef = useRef(shown);
  shownRef.current = shown;
  useEffect(() => {
    if (!shouldAnimate || total <= 1) {
      if (cacheKey && total > 0) completedStaggerTables.add(cacheKey);
      setShown(total);
      return;
    }
    setShown((current) => (current <= 0 ? 1 : Math.min(current, total)));
  }, [cacheKey, shouldAnimate, total]);
  useEffect(() => {
    return () => {
      if (cacheKey && shownRef.current > 1) completedStaggerTables.add(cacheKey);
    };
  }, [cacheKey]);
  useEffect(() => {
    if (!shouldAnimate) return;
    if (shown >= total) {
      if (cacheKey && total > 0) completedStaggerTables.add(cacheKey);
      return;
    }
    const timer = window.setTimeout(() => setShown((count) => Math.min(total, count + 1)), stepMs);
    return () => window.clearTimeout(timer);
  }, [cacheKey, shouldAnimate, shown, stepMs, total]);
  return shouldAnimate ? Math.min(shown, total) : total;
}

function FlatTable({
  headers,
  widths,
  rows,
  scan,
  active = false,
  reducedMotion = false,
  staggerMs,
}: {
  headers: readonly string[];
  widths: readonly string[];
  rows: readonly { key: string; cells: readonly ReactNode[]; target?: boolean; missing?: boolean }[];
  scan?: DatasetScan;
  active?: boolean;
  reducedMotion?: boolean;
  staggerMs?: number;
}) {
  const tableKey = `${headers.join("|")}:${rows.map((row) => row.key).join("|")}`;
  const animateStagger = Boolean(staggerMs && active && !reducedMotion && !completedStaggerTables.has(tableKey));
  const visibleCount = useStaggeredCount(rows.length, animateStagger, staggerMs ?? 240, tableKey);
  const visibleRows = animateStagger ? rows.slice(0, visibleCount) : rows;
  return (
    <div className="relative isolate min-w-0 overflow-x-auto">
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-8 overflow-hidden">
        <ScanCue scan={scan} active={active} reducedMotion={reducedMotion} />
      </div>
      <table className="w-full table-fixed border-collapse text-left text-xs">
        <colgroup>
          {widths.map((width, index) => (
            <col key={index} style={{ width }} />
          ))}
        </colgroup>
        <thead>
          <tr className="border-y border-border/60 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            {headers.map((header) => (
              <th key={header} scope="col" className="px-2 py-1.5 font-medium first:pl-0">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {visibleRows.map(({ key, cells, target, missing }, rowIndex) => {
            const justRevealed = animateStagger && rowIndex === visibleRows.length - 1 && visibleCount < rows.length;
            return (
              <motion.tr
                key={key}
                data-cursor={`row:${key}`}
                initial={animateStagger ? { opacity: 0, y: 6 } : false}
                animate={{ opacity: 1, y: 0 }}
                transition={animateStagger ? { duration: 0.28, ease: [0.16, 1, 0.3, 1] } : { duration: 0 }}
                className={cn(
                  "border-b border-border/60 transition-colors",
                  (target || justRevealed) && "bg-sky-500/8 ring-1 ring-inset ring-sky-500/25",
                )}
              >
                {cells.map((cell, index) =>
                  index === 0 ? (
                    <th
                      key={index}
                      scope="row"
                      className={cn(
                        "break-words px-2 py-1.5 text-left align-middle font-normal first:pl-2",
                        missing ? "border-l-2 border-amber-500/60" : "border-l-2 border-transparent",
                      )}
                    >
                      {cell}
                    </th>
                  ) : (
                    <td key={index} className="break-words px-2 py-1.5 align-middle first:pl-0">
                      {cell}
                    </td>
                  ),
                )}
              </motion.tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function FileSummary({
  name,
  format,
  size,
  rows,
  columns,
}: {
  name?: string;
  format?: string;
  size?: number;
  rows?: number;
  columns?: number;
}) {
  if (!name && format === undefined && size === undefined && rows === undefined && columns === undefined) return null;
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-border/60 pb-2">
      <div className="flex min-w-0 items-center gap-2">
        {name && <FileText className="size-4 shrink-0 text-sky-700 dark:text-sky-300" aria-hidden />}
        <div className="min-w-0">
          {name && <p className="break-words text-sm font-semibold">{name}</p>}
          {(Boolean(format) || size !== undefined) && (
            <p className="text-[11px] text-muted-foreground">
              {[format?.toUpperCase(), size === undefined ? undefined : `${display(size)} bytes`]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
        </div>
      </div>
      {(rows !== undefined || columns !== undefined) && (
        <dl className="flex items-baseline gap-x-5 gap-y-1">
          {rows !== undefined && (
            <div>
              <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Rows</dt>
              <dd className="font-mono text-sm font-semibold tabular-nums">{display(rows)}</dd>
            </div>
          )}
          {columns !== undefined && (
            <div>
              <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Columns</dt>
              <dd className="font-mono text-sm font-semibold tabular-nums">{display(columns)}</dd>
            </div>
          )}
        </dl>
      )}
    </div>
  );
}

function SceneSection({
  title,
  description,
  meta,
  children,
}: {
  title: string;
  description?: string;
  meta?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0 rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10">
      <header className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="font-semibold text-sm">{title}</h3>
        {meta && <span className="text-muted-foreground text-xs">{meta}</span>}
      </header>
      {description && <p className="mt-1 max-w-5xl text-muted-foreground text-xs leading-relaxed">{description}</p>}
      <div className={cn("min-w-0", description ? "mt-3" : "mt-2.5")}>{children}</div>
    </section>
  );
}

function ActivityByline({ event }: { event: DatasetActivity }) {
  const actor = datasetActor(event);
  const scan = datasetScan(event);
  const title = scan
    ? `${scan.task === "profile" ? "Column profile scan" : "Screening scan"} · ${scan.state === "running" ? "Started" : words(scan.state)}`
    : words(event.title);
  return (
    <p className="mt-1.5 flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
      <ActorAvatar event={event} />
      <span className="truncate">
        {actor.name} · {title}
        {!scan && event.result ? ` · ${words(event.result)}` : ""}
      </span>
    </p>
  );
}

function eventTargets(event: DatasetActivity, target: string) {
  const normalized = target.trim().toLowerCase();
  const outputMatch = event.outputs?.some((output) => output.trim().toLowerCase() === normalized) ?? false;
  const scan = datasetScan(event);
  const scanMatch =
    scan?.task === "profile" && scan.columns.some((column) => column.trim().toLowerCase() === normalized);
  return outputMatch || scanMatch;
}

function nextStepState(
  state: DatasetState,
  screen: ScreenKey,
  { recorded, active, waiting, ended }: { recorded: boolean; active: boolean; waiting: boolean; ended: boolean },
) {
  if (waiting) return "Waiting for the existing gate response.";
  const paused = state.phase?.toLowerCase() === "paused" || state.status?.toLowerCase() === "paused";
  const pausedAt = state.current && state.current !== screen ? words(state.current) : undefined;
  if (recorded) {
    return `Step recorded without a detailed output artifact${paused ? `; the run is paused${pausedAt ? ` at ${pausedAt}` : ""}` : ""}.`;
  }
  if (ended) return "This attempt ended before the step produced a result.";
  if (paused) return `The run is paused${pausedAt ? ` at ${pausedAt}` : ""}.`;
  if (active) return "The step is active; its output is still pending.";
  return "Awaiting a result for this step.";
}

function RecordedOutcome({ next }: { next: string }) {
  return <p className="text-xs text-muted-foreground">{next}</p>;
}

export function EvidenceDialog({
  title,
  description,
  actionLabel = "Open details",
  children,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  children: ReactNode;
}) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="link" size="xs" className="h-auto p-0 text-left">
          {actionLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[85vh] max-w-4xl flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
        <DialogHeader className="border-b px-4 py-3 pr-12">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">{description}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">{children}</div>
      </DialogContent>
    </Dialog>
  );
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
  return source.toLowerCase() === "model" || source.toLowerCase() === "llm" ? "Model generated" : words(source);
}

function figure(story: Record<string, unknown>, kind: string) {
  return record(records(story.figures).find((entry) => entry.kind === kind)?.data);
}

function Sources({
  artifacts,
  topic,
  state,
  events,
  recorded,
  active,
  reducedMotion,
  next,
  onNavigate,
}: {
  artifacts: DatasetArtifacts;
  topic: string;
  state: DatasetState;
  events: DatasetActivity[];
  recorded: boolean;
  active: boolean;
  reducedMotion: boolean;
  next: string;
  onNavigate?: (screen: ScreenKey) => void;
}) {
  const cardSource = record(artifacts.card.source);
  const sourceRecords = records(artifacts.snapshot.sources);
  const sources = sourceRecords.length ? sourceRecords : present(cardSource) ? [cardSource] : [];
  const primary = sources.find((source) => source.role === "primary") ?? sources[0];
  const checks = Object.values(state.items).filter((item) => item.screen === "sources");
  const milestone = events.filter(isSceneMilestone).at(-1);
  const filename = string(primary?.filename) ?? string(cardSource.filename);
  const format = string(primary?.format) ?? string(cardSource.format);
  const size = number(primary?.size_bytes) ?? number(cardSource.size_bytes);
  const rowCount = number(primary?.rows) ?? number(artifacts.card.n_rows);
  const columnCount = number(primary?.columns) ?? number(artifacts.card.n_columns);
  const sourceAttributes = record(primary?.attributes);
  const unit = string(artifacts.card.unit_of_observation);
  const dictionary = records(artifacts.snapshot.dictionary);
  const dictionaryByColumn = new Map(
    dictionary.flatMap((entry) => {
      const column = string(entry.column);
      return column ? [[column, entry] as const] : [];
    }),
  );
  const variables = records(artifacts.card.variables);
  const sourceColumns = variables.length ? variables : dictionary;
  const modelMeanings = dictionary.some((entry) => string(record(entry.origin).meaning) === "model");
  const unconfirmedDraft = sourceAttributes.confirmed === false || modelMeanings;
  const typingLive = active && !reducedMotion;
  const sourceRows = sourceColumns.flatMap((entry) => {
    const column = string(entry.name) ?? string(entry.column);
    if (!column) return [];
    const description = string(entry.description) ?? string(dictionaryByColumn.get(column)?.meaning);
    const type = string(entry.type) ?? string(dictionaryByColumn.get(column)?.type);
    const summary = record(entry.summary);
    const valid = number(summary.n_valid);
    const missing = number(summary.n_missing);
    const withheld = strings(entry.flags).includes("missingness_withheld");
    const availability = withheld
      ? "Missingness withheld"
      : valid !== undefined && missing !== undefined
        ? `${display(valid)} valid · ${display(missing)} missing`
        : valid !== undefined
          ? `${display(valid)} valid · missing count not reported`
          : "Availability not reported";
    return [
      {
        key: column,
        cells: [
          <div key="column" className="min-w-0">
            <p className="break-words font-medium text-sm">{column}</p>
            {type && <p className="mt-0.5 text-[11px] text-muted-foreground">{words(type)}</p>}
          </div>,
          <p key="meaning" className="leading-snug">
            {description ? (
              <TypeText text={description} live={typingLive} speed={160} />
            ) : (
              <span className="italic text-muted-foreground">Meaning pending.</span>
            )}
          </p>,
          <p key="availability" className="font-mono text-[11px] tabular-nums">
            {availability}
          </p>,
        ],
      },
    ];
  });
  const compactMeta: { label: string; value: string }[] = [
    ...(primary?.role ? [{ label: "Role", value: words(String(primary.role)) }] : []),
    ...(primary?.origin ? [{ label: "Origin", value: words(String(primary.origin)) }] : []),
    ...(unit ? [{ label: "Unit", value: unit }] : []),
    ...(string(primary?.license) ? [{ label: "License", value: String(primary?.license) }] : []),
    ...(string(primary?.codebook) ? [{ label: "Codebook", value: String(primary?.codebook) }] : []),
    ...(string(primary?.citation) ? [{ label: "Citation", value: String(primary?.citation) }] : []),
  ];
  const cardDescription = string(artifacts.card.description);
  const hasSourceOverview = Boolean(
    filename ||
      format ||
      size !== undefined ||
      rowCount !== undefined ||
      columnCount !== undefined ||
      compactMeta.length ||
      sourceRows.length,
  );
  return (
    <div className="min-w-0 space-y-4">
      <div className="rounded-xl bg-card p-5 ring-1 ring-foreground/10">
        <p className="font-semibold text-teal-700 text-xs dark:text-teal-300">Research question</p>
        <p className="mt-2 max-w-[76ch] break-words text-pretty font-serif text-xl leading-normal text-foreground lg:text-2xl">
          {topic ? (
            <TypeText text={topic} live={typingLive} speed={180} />
          ) : (
            "Research question not included in this run."
          )}
        </p>
      </div>
      {hasSourceOverview ? (
        <section className="min-w-0 rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10">
          <header className="mb-3 flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h3 className="font-semibold text-sm">Primary source for this question</h3>
            {unconfirmedDraft && (
              <p className="italic text-[11.5px] text-muted-foreground">
                Model-drafted metadata and column meanings — awaiting researcher confirmation.
              </p>
            )}
          </header>
          <FileSummary name={filename} format={format} size={size} rows={rowCount} columns={columnCount} />
          {compactMeta.length > 0 && (
            <dl className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
              {compactMeta.map((item) => (
                <div key={item.label} className="inline-flex items-baseline gap-1.5">
                  <dt className="text-[11px] text-muted-foreground">{item.label}</dt>
                  <dd className="rounded-md bg-muted/60 px-1.5 py-0.5 font-medium text-foreground capitalize">
                    {item.value}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {cardDescription && (
            <p className="mt-2.5 max-w-5xl text-xs leading-relaxed text-muted-foreground">
              <TypeText text={cardDescription} live={typingLive} speed={160} />
            </p>
          )}
          {sourceRows.length > 0 && (
            <div className="mt-3 min-w-0">
              <FlatTable
                headers={["Column · type", "Recorded meaning", "Availability"]}
                widths={["25%", "50%", "25%"]}
                rows={sourceRows}
                active={active}
                reducedMotion={reducedMotion}
                staggerMs={260}
              />
            </div>
          )}
          {onNavigate && (
            <Button
              type="button"
              variant="link"
              size="sm"
              className="mt-2 h-auto px-0"
              onClick={() => onNavigate("profile")}
            >
              Open Column profile
            </Button>
          )}
        </section>
      ) : recorded ? (
        <section className="min-w-0 rounded-lg border bg-background px-5 py-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="font-semibold text-sm">Source checks</h3>
              <p className="mt-1 text-xs text-muted-foreground">Source details have not been published for this run.</p>
            </div>
            {checks.length > 0 && (
              <span className="text-xs text-muted-foreground">
                {checks.filter((item) => item.state === "green").length} of {checks.length} passed
              </span>
            )}
          </div>
          {checks.length > 0 ? (
            <ul className="mt-3 divide-y border-y">
              {checks.map((item) => (
                <li key={item.key} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className="capitalize">{words(item.key)}</span>
                  <Signal tone={item.state === "green" ? "good" : item.state === "red" ? "bad" : "warn"}>
                    {item.state === "green" ? "Passed" : item.state === "red" ? "Open" : words(item.state)}
                  </Signal>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm">Source confirmation recorded</p>
          )}
          {milestone && <ActivityByline event={milestone} />}
          <p className="mt-3 text-xs text-muted-foreground">{next}</p>
        </section>
      ) : isEnded(state) ? (
        <p className="text-sm text-muted-foreground">This attempt ended before source details were published.</p>
      ) : state.gate?.screen === "sources" ? (
        <p className="text-sm text-muted-foreground">Source details are waiting on the response shown above.</p>
      ) : state.phase?.toLowerCase() === "paused" || state.status?.toLowerCase() === "paused" ? (
        <div className="border-l-2 border-border pl-3">
          {milestone && <ActivityByline event={milestone} />}
          <p className="mt-1 text-[11px] text-muted-foreground">Next · {next}</p>
        </div>
      ) : (
        <div role="status" className="space-y-2" aria-label="Source details are pending">
          <Bone active={false} className="w-2/3" />
          <Bone active={false} className="w-1/2" />
        </div>
      )}
    </div>
  );
}

function Profile({
  artifacts,
  preview,
  active,
  events,
  reducedMotion,
  next,
}: {
  artifacts: DatasetArtifacts;
  preview?: DatasetTablePreview;
  active: boolean;
  events: DatasetActivity[];
  reducedMotion: boolean;
  next: string;
}) {
  const variables = records(artifacts.card.variables);
  const tableProfile = record(artifacts.snapshot.table_profile);
  const scope = record(tableProfile.rows);
  const source = record(artifacts.card.source);
  const rangeKeys = ["min", "median", "max"] as const;
  const rangeLabels = ["Minimum", "Median", "Maximum"];
  const profiled = Object.entries(record(tableProfile.columns));
  const profileByName = new Map(profiled);
  const dictionaryByName = new Map(
    records(artifacts.snapshot.dictionary).flatMap((entry) => {
      const name = string(entry.column);
      return name ? [[name, entry] as const] : [];
    }),
  );
  const columns = variables.length
    ? variables.flatMap((column) => {
        const name = string(column.name);
        return name
          ? [
              {
                name,
                card: column,
                profile: record(profileByName.get(name)),
                dictionary: record(dictionaryByName.get(name)),
              },
            ]
          : [];
      })
    : profiled.map(([name, value]) => ({
        name,
        card: {} as Record<string, unknown>,
        profile: record(value),
        dictionary: record(dictionaryByName.get(name)),
      }));
  const cardRows = number(artifacts.card.n_rows);
  const scan = latestScan(events, "profile");
  const hasRange = columns.some(({ profile }) =>
    rangeKeys.some((key) => number(record(profile.statistics)[key]) !== undefined),
  );
  const hasMissingShare = columns.some(({ profile }) => number(profile.missing_share) !== undefined);
  const hasExplorationEvidence = hasRange || hasMissingShare;
  const hasPreview = Boolean(preview?.data && preview.data.columns.length > 0);
  if (!columns.length && !present(tableProfile)) {
    if (hasPreview && preview?.data) {
      return (
        <>
          <LiveProfileTable
            preview={preview.data}
            versionNumber={preview.versionNumber}
            artifacts={artifacts}
            active={active}
            reducedMotion={reducedMotion}
          />
        </>
      );
    }
    if (!scan) return null;
    return (
      <SceneSection title="Coverage by column">
        <ScanStatus scan={scan} active={active} />
        {scan.state === "running" && active ? (
          <>
            <div className="relative isolate mt-2 min-w-0 overflow-hidden">
              <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-8 overflow-hidden">
                <ScanCue scan={scan} active={active} reducedMotion={reducedMotion} />
              </div>
              <div className="relative grid grid-cols-[1fr_1fr_1fr] border-y border-border/60 px-2 py-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                <span>Column</span>
                <span>Valid / missing</span>
                <span>Total</span>
              </div>
            </div>
            <div role="status" className="mt-2 space-y-2" aria-label="Column profile counts pending">
              <Bone active={false} className="w-full" />
              <Bone active={false} className="w-3/4" />
            </div>
          </>
        ) : (
          <p className="mt-1 text-xs text-muted-foreground">
            {scan.state === "completed"
              ? scan.columns.length > 0
                ? `The profile scan completed for ${display(scan.columns.length)} columns, but per-column counts were not published.`
                : "The profile scan completed, but per-column counts were not published."
              : scan.state === "unavailable"
                ? "The profile scan did not publish a result."
                : "The scan started, but no completion was recorded."}
          </p>
        )}
        <p className="mt-1 text-[11px] text-muted-foreground">Next · {next}</p>
      </SceneSection>
    );
  }
  const currentEvent = active ? events.at(-1) : undefined;
  const scanEvent = scan?.event;
  const scanTargets = new Set(
    scan?.state !== "unavailable" ? (scan?.columns.map((column) => column.trim().toLowerCase()) ?? []) : [],
  );
  const currentEventTargetsColumn = currentEvent ? columns.some(({ name }) => eventTargets(currentEvent, name)) : false;
  const summaries = columns.map(({ card }) => {
    const summary = record(card.summary);
    const valid = number(summary.n_valid);
    const missing = strings(card.flags).includes("missingness_withheld") ? undefined : number(summary.n_missing);
    return { valid, missing, measured: valid !== undefined && missing !== undefined };
  });
  const measured = summaries.filter((summary) => summary.measured);
  const columnsWithGaps = measured.filter((summary) => (summary.missing ?? 0) > 0).length;
  const columnsWithZeroMissing = measured.filter((summary) => summary.missing === 0).length;
  const missingCells = measured.reduce((sum, summary) => sum + (summary.missing ?? 0), 0);
  const unavailableCounts = summaries.length - measured.length;
  const takeaway =
    measured.length > 0
      ? `${columnsWithGaps} of ${measured.length} measured columns contain ${display(missingCells)} missing cells; ${columnsWithZeroMissing} have measured zero missing.${unavailableCounts > 0 ? ` Counts are unavailable or withheld for ${unavailableCounts} ${unavailableCounts === 1 ? "column" : "columns"}.` : ""}`
      : active
        ? undefined
        : "The published profile does not include comparable per-column missingness counts.";
  return (
    <>
      {hasPreview && preview?.data && (
        <LiveProfileTable
          preview={preview.data}
          versionNumber={preview.versionNumber}
          artifacts={artifacts}
          active={active}
          reducedMotion={reducedMotion}
        />
      )}
      <SceneSection
        title="Column coverage"
        meta={
          [string(source.filename), cardRows !== undefined ? `${display(cardRows)} source rows` : undefined]
            .filter(Boolean)
            .join(" · ") || undefined
        }
      >
        {columns.length ? (
          <>
            <div className="min-w-0">
              <FlatTable
                headers={["Column · type", "Recorded meaning", "Coverage · valid / missing / total"]}
                widths={["22%", "34%", "44%"]}
                scan={scan}
                active={active}
                reducedMotion={reducedMotion}
                rows={columns.map(({ name, card, profile, dictionary }) => {
                  const stats = record(card.summary);
                  const valid = number(stats.n_valid);
                  const missing = number(stats.n_missing);
                  const suppressed = strings(card.flags).includes("missingness_withheld");
                  const total =
                    !suppressed && valid !== undefined && missing !== undefined ? valid + missing : undefined;
                  const type =
                    string(card.type) ?? string(card.kind) ?? string(profile.kind) ?? string(profile.measure);
                  const distinct = number(stats.n_distinct) ?? number(profile.n_distinct);
                  const meaning = string(card.description) ?? string(dictionary.meaning);
                  const targeted = events.filter((event) => eventTargets(event, name));
                  const scanTargeted = scanTargets.has(name.trim().toLowerCase());
                  const event = targeted.at(-1) ?? (scanTargeted ? scanEvent : undefined);
                  const parts: Part[] = [
                    ...(valid === undefined
                      ? []
                      : [{ key: "valid", label: "Valid", value: valid, swatch: "accent" as const }]),
                    ...(!suppressed && missing !== undefined
                      ? [{ key: "missing", label: "Missing", value: missing, swatch: "look" as const }]
                      : []),
                  ];
                  const hasBar = total !== undefined && total > 0;
                  const cells: ReactNode[] = [
                    <div key="column" className="min-w-0">
                      <p className="break-words font-medium text-sm">{name}</p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {type ? words(type) : "Type not reported"}
                      </p>
                      {event && <ActivityByline event={event} />}
                    </div>,
                    <p key="meaning" className="leading-snug text-muted-foreground">
                      {meaning ?? "Meaning not published."}
                    </p>,
                    <div key="coverage" className="min-w-0">
                      {active && valid === undefined && missing === undefined && !suppressed ? (
                        <Bone active={false} className="w-full" />
                      ) : hasBar ? (
                        <>
                          <p className="font-mono text-[11px] tabular-nums">
                            {display(valid)} valid · {display(missing)} missing · {display(total)} total
                          </p>
                          <SegmentBar
                            parts={parts}
                            total={total}
                            label={`${name}: ${display(valid)} valid, ${display(missing)} missing, ${display(total)} total`}
                            height="h-2"
                            proportional
                          />
                          {distinct !== undefined && (
                            <p className="mt-0.5 text-[10px] text-muted-foreground">{display(distinct)} distinct</p>
                          )}
                        </>
                      ) : (
                        <p className="text-[11px] text-muted-foreground">
                          {suppressed
                            ? "Missing count withheld"
                            : `${valid === undefined ? "Valid count not reported" : `${display(valid)} valid`}${missing === undefined ? " · Missing count not reported" : ` · ${display(missing)} missing`}${total === undefined ? "" : ` · ${display(total)} total`}`}
                        </p>
                      )}
                    </div>,
                  ];
                  return {
                    key: name,
                    cells,
                    target: scanTargeted || Boolean(event),
                    missing: missing !== undefined && missing > 0,
                  };
                })}
              />
            </div>
            {takeaway && <p className="mt-2 text-xs text-muted-foreground">{takeaway}</p>}
            {active && currentEvent && !currentEventTargetsColumn && datasetScan(currentEvent) && (
              <div className="mt-2">
                <ScanStatus scan={datasetScan(currentEvent)} active={active} />
              </div>
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            {string(scope.reason) ??
              string(tableProfile.unavailable) ??
              "No column counts were published for this run."}
          </p>
        )}
      </SceneSection>
      <div className="border-t border-border/60 pt-2">
        <EvidenceDialog
          title="Exploration statistics and ranges"
          description="Published exploration-row rates and ranges. Missing shares are rates, not counts."
          actionLabel="Open exploration statistics and ranges"
        >
          {hasExplorationEvidence ? (
            <DataTable
              labels={[
                "Column",
                "Type",
                ...(hasMissingShare ? ["Exploration missing share"] : []),
                ...(hasRange ? rangeLabels : []),
              ]}
              rows={columns.map(({ name, card, profile }) => {
                const stats = record(profile.statistics);
                const missingShare = number(profile.missing_share);
                return [
                  name,
                  string(card.type) ?? string(card.kind) ?? display(profile.kind ?? profile.measure),
                  ...(hasMissingShare
                    ? [missingShare === undefined ? "Not reported" : share.format(missingShare)]
                    : []),
                  ...(hasRange ? rangeKeys.map((key) => display(stats[key])) : []),
                ];
              })}
            />
          ) : (
            <p className="text-xs text-muted-foreground">No exploration ranges or missingness rates were published.</p>
          )}
          {number(scope.n) !== undefined && (
            <p className="mt-2 text-xs text-muted-foreground">Exploration aggregates cover {display(scope.n)} rows.</p>
          )}
        </EvidenceDialog>
      </div>
    </>
  );
}

function useLiveArrival(key: string, live: boolean) {
  const previous = useRef(key);
  const [arrivalKey, setArrivalKey] = useState<string>();
  useEffect(() => {
    if (previous.current !== key) {
      previous.current = key;
      setArrivalKey(live ? key : undefined);
    } else if (!live && arrivalKey !== undefined) {
      setArrivalKey(undefined);
    }
  }, [arrivalKey, key, live]);
  return live && arrivalKey === key;
}

function AllocationTrace({ active, reducedMotion }: { active: boolean; reducedMotion: boolean }) {
  if (!active || reducedMotion) return null;
  return (
    <motion.span
      aria-hidden
      className="absolute top-3 left-[16.667%] z-10 size-2 -translate-x-1/2 rounded-full bg-primary ring-2 ring-card"
      initial={{ left: "16.667%" }}
      animate={{ left: "83.333%" }}
      transition={{ duration: 2.4, ease: "linear", repeat: Number.POSITIVE_INFINITY, repeatType: "reverse" }}
    />
  );
}

function Partition({
  artifacts,
  preview,
  events,
  active,
  reducedMotion,
}: {
  artifacts: DatasetArtifacts;
  preview?: DatasetTablePreview;
  events: DatasetActivity[];
  active: boolean;
  reducedMotion: boolean;
}) {
  const split = record(artifacts.card.split);
  const expanded = record(artifacts.snapshot.split);
  const flow = records(figure(artifacts.story, "row_flow").steps);
  const names = ["exploration", "confirmation", "reserve"] as const;
  const parts = names.flatMap((name) => {
    const value = record(expanded.parts)[name] ?? split[`n_${name}`] ?? flow.find((part) => part.step === name)?.rows;
    return number(value) === undefined ? [] : [{ name, count: number(value) ?? 0 }];
  });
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
    parts.length > 0 &&
    !completeSplit &&
    (sourceRows !== undefined || completeRows !== undefined) &&
    (completeRows !== undefined ? total !== completeRows : total !== sourceRows);
  const digest = string(split.mask_sha256 ?? expanded.mask_digest);
  const latestProgress = events.filter((event) => event.type === "dataset.progress").at(-1);
  const tracing = active && latestProgress?.running === true;
  const countsByName = new Map(parts.map((part) => [part.name, part.count]));
  const arriving = useLiveArrival(JSON.stringify(parts), active && !reducedMotion && parts.length > 0);
  const hasPreview = Boolean(preview?.data && preview.data.columns.length > 0);
  if (!parts.length && !tracing && !hasPreview) return null;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {hasPreview && preview?.data && (
        <LiveSplitTable preview={preview.data} artifacts={artifacts} active={active} reducedMotion={reducedMotion} />
      )}
      {(parts.length > 0 || tracing) && (
        <SceneSection title="Row allocation" description="Complete rows are assigned to three distinct roles.">
          <div
            className="relative grid grid-cols-3 gap-2 sm:gap-4"
            role="img"
            aria-label={`Row allocation: ${names
              .map(
                (name) =>
                  `${words(name)} ${
                    countsByName.has(name)
                      ? `${display(countsByName.get(name))} rows`
                      : tracing
                        ? "count pending"
                        : "count not recorded"
                  }`,
              )
              .join(", ")}.`}
          >
            <div aria-hidden className="absolute top-3 right-[16.667%] left-[16.667%] border-t border-border" />
            <AllocationTrace active={tracing} reducedMotion={reducedMotion} />
            {names.map((name) => {
              const count = countsByName.get(name);
              return (
                <div key={name} className="relative flex min-w-0 flex-col items-center gap-1.5 text-center">
                  <span
                    aria-hidden
                    className={cn(
                      "z-10 size-6 rounded-full border-2 border-card ring-1 ring-border",
                      name === "exploration" && "bg-primary",
                      name === "confirmation" && "bg-violet-500",
                      name === "reserve" && "bg-amber-500",
                    )}
                  />
                  <span className="font-medium text-xs">{words(name)}</span>
                  {count !== undefined ? (
                    <motion.span
                      initial={arriving ? { opacity: 0, y: 4 } : false}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.3 }}
                      className="font-mono text-xs tabular-nums"
                    >
                      {display(count)} rows
                    </motion.span>
                  ) : tracing ? (
                    <span className="sr-only">Count pending</span>
                  ) : (
                    <span className="text-xs text-muted-foreground">Count not recorded</span>
                  )}
                </div>
              );
            })}
          </div>
          {tracing && latestProgress && (
            <div className="mt-2 flex min-w-0 items-center gap-2">
              <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Current work
              </span>
              <ActivityByline event={latestProgress} />
            </div>
          )}
          {mismatch && (
            <p className="mt-3 flex flex-wrap items-center gap-2 text-xs">
              <Signal tone="warn">Reported counts do not reconcile</Signal>
              <span className="text-muted-foreground">
                Parts total {display(total)} rows
                {completeRows === undefined
                  ? " and do not match the reported row total."
                  : `; ${display(completeRows)} complete rows are reported.`}
              </span>
            </p>
          )}
          {digest && (
            <div className="mt-3 border-t border-border/60 pt-2 text-xs">
              <EvidenceDialog
                title="Sealed allocation receipt"
                description="Recorded provenance for the row partition."
                actionLabel="Open sealed receipt"
              >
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
              </EvidenceDialog>
            </div>
          )}
        </SceneSection>
      )}
    </div>
  );
}

function ActivitySweep({ active, reducedMotion }: { active: boolean; reducedMotion: boolean }) {
  if (!active || reducedMotion) return null;
  return (
    <motion.span
      aria-hidden
      className="absolute inset-y-0 w-1/5 bg-gradient-to-r from-transparent via-amber-500/25 to-transparent"
      initial={{ left: "-20%" }}
      animate={{ left: "100%" }}
      transition={{ duration: 2.8, ease: "linear", repeat: Number.POSITIVE_INFINITY }}
    />
  );
}

function Blanks({
  artifacts,
  events,
  active,
  reducedMotion,
}: {
  artifacts: DatasetArtifacts;
  events: DatasetActivity[];
  active: boolean;
  reducedMotion: boolean;
}) {
  const missingMap = figure(artifacts.story, "missing_map");
  const story = records(missingMap.columns);
  const mapAvailable = present(missingMap);
  const measuredRows = number(missingMap.n_rows ?? record(missingMap.scope).n_rows ?? record(missingMap.scope).rows);
  const measuredScope = string(missingMap.scope_label ?? missingMap.statistics_scope ?? record(missingMap.scope).label);
  const variables = records(artifacts.card.variables);
  const columns = mapAvailable
    ? story.map((row) => {
        const name = string(row.column);
        const summary = record(variables.find((column) => column.name === name)?.summary);
        const missing = number(summary.n_missing);
        const valid = number(summary.n_valid);
        const total = missing === undefined || valid === undefined ? undefined : missing + valid;
        const explicitShare = number(row.share);
        const withheld =
          row.withheld === true ||
          string(row.status)?.trim().toLowerCase() === "withheld" ||
          strings(variables.find((column) => column.name === name)?.flags).includes("missingness_withheld");
        return {
          column: name,
          share:
            !withheld && explicitShare !== undefined && explicitShare >= 0 && explicitShare <= 1
              ? explicitShare
              : undefined,
          missing: withheld ? undefined : missing,
          total: withheld ? undefined : total,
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
          missing: withheld ? undefined : missing,
          total: withheld ? undefined : total,
          withheld,
        };
      });
  const signature = JSON.stringify(
    columns.map(({ column, share: measuredShare, missing, total, withheld }) => [
      column,
      measuredShare,
      missing,
      total,
      withheld,
    ]),
  );
  const arriving = useLiveArrival(signature, active && !reducedMotion && columns.length > 0);
  const latestProgress = events.filter((event) => event.type === "dataset.progress").at(-1);
  const scanning = active && latestProgress?.running === true;
  const ranked = [...columns].sort((a, b) => {
    const aShare = a.share;
    const bShare = b.share;
    if (aShare !== undefined && bShare !== undefined) return bShare - aShare;
    if (aShare !== undefined) return -1;
    if (bShare !== undefined) return 1;
    if (a.withheld !== b.withheld) return a.withheld ? 1 : -1;
    return String(a.column ?? "").localeCompare(String(b.column ?? ""));
  });
  const animateBlanks = active && !reducedMotion;
  const visibleBlankCount = useStaggeredCount(ranked.length, animateBlanks, 260, `blanks:${signature}`);
  if (!columns.length) {
    return mapAvailable ? (
      <SceneSection
        title="Measured missingness"
        description="Missing-map scope is reported separately from Data Card counts."
      >
        <div className="relative h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
          <ActivitySweep active={scanning} reducedMotion={reducedMotion} />
        </div>
        <p className="text-sm text-muted-foreground">
          The missing-map artifact contains no measured column rows for this attempt.
        </p>
      </SceneSection>
    ) : scanning ? (
      <SceneSection title="Measured missingness" description="Checking columns for missing values.">
        <div className="relative h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
          <ActivitySweep active={scanning} reducedMotion={reducedMotion} />
        </div>
        <div role="status" className="mt-3 space-y-2" aria-label="Missing-value measurements are pending">
          <Bone active={false} />
          <Bone active={false} className="w-3/4" />
        </div>
      </SceneSection>
    ) : null;
  }
  const shownRanked = animateBlanks ? ranked.slice(0, visibleBlankCount) : ranked;
  const percentage = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 4 });
  return (
    <SceneSection
      title="Measured missingness by column"
      description={`${mapAvailable ? "Bars show the missing-map share;" : "Bars are calculated from disclosed Data Card counts;"} Data Card counts remain separate from the measured scope. ${mapAvailable ? (measuredScope ?? (measuredRows === undefined ? "Missing-map row scope was not reported." : `Missing map covers ${display(measuredRows)} rows.`)) : number(artifacts.card.n_rows) === undefined ? "No measured missing-map scope was published." : `Data Card counts are published for ${display(artifacts.card.n_rows)} source rows.`}`}
      meta={`${columns.length} measured columns`}
    >
      {scanning && (
        <div className="mb-2 space-y-1">
          <div className="relative h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
            <ActivitySweep active={scanning} reducedMotion={reducedMotion} />
          </div>
          <p className="text-[11px] text-muted-foreground">Scanning columns for missing values</p>
        </div>
      )}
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
        {shownRanked.map((column, rowIndex) => {
          const ratio = number(column.share);
          const event = events.filter((candidate) => eventTargets(candidate, string(column.column) ?? "")).at(-1);
          const justRevealed =
            animateBlanks && rowIndex === shownRanked.length - 1 && visibleBlankCount < ranked.length;
          return (
            <motion.li
              initial={animateBlanks ? { opacity: 0, y: 6 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={animateBlanks ? { duration: 0.28, ease: [0.16, 1, 0.3, 1] } : { duration: 0 }}
              className={cn(
                "grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(6rem,2fr)_auto] items-center gap-x-4 gap-y-1 py-2.5 transition-colors first:pt-0 last:pb-0",
                justRevealed && "rounded-md bg-amber-500/8 px-2 -mx-2",
              )}
              key={display(column.column)}
            >
              <div className="min-w-0">
                <code className="break-all text-xs">{display(column.column)}</code>
                {event && <ActivityByline event={event} />}
              </div>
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
                  <motion.span
                    initial={arriving || animateBlanks ? { width: 0 } : false}
                    animate={{ width: `${ratio * 100}%` }}
                    transition={{ duration: arriving || animateBlanks ? 0.55 : 0.2, ease: [0.16, 1, 0.3, 1] }}
                    className="block h-full bg-amber-500"
                  />
                )}
                {ratio === 0 && <span aria-hidden className="block h-full w-px bg-amber-700" />}
              </div>
              <span className="shrink-0 text-right font-mono text-xs tabular-nums">
                <span className="block">
                  {ratio !== undefined
                    ? ratio === 0
                      ? "0% · measured zero"
                      : percentage.format(ratio)
                    : column.withheld
                      ? "Withheld"
                      : "Not reported"}
                </span>
                {column.missing !== undefined && column.total !== undefined && (
                  <span className="block text-muted-foreground">
                    Data Card · {display(column.missing)} missing of {display(column.total)}
                  </span>
                )}
              </span>
            </motion.li>
          );
        })}
      </ol>
    </SceneSection>
  );
}

function DataCardSummary({ card, live = false }: { card: DatasetArtifacts["card"]; live?: boolean }) {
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
      {description && (
        <p className="break-words text-muted-foreground text-sm">
          <TypeText text={description} live={live} speed={150} />
        </p>
      )}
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

export function CardDocument({
  artifacts,
  events = [],
  active = false,
  reducedMotion = false,
  compactEvidence = false,
}: {
  artifacts: DatasetArtifacts;
  events?: DatasetActivity[];
  active?: boolean;
  reducedMotion?: boolean;
  compactEvidence?: boolean;
}) {
  const { card, snapshot } = artifacts;
  const vars = records(card.variables);
  const dictionary = records(snapshot.dictionary);
  const hasDocument = present(card) || dictionary.length > 0;
  const current = events.filter((event) => event.type === "artifact.delivered").at(-1);
  const documentKey = JSON.stringify([
    card.title,
    card.description,
    card.n_rows,
    card.n_columns,
    ...vars.map((entry) => [entry.name, entry.description]),
    ...dictionary.map((entry) => [entry.column, entry.meaning]),
  ]);
  const arrived = useLiveArrival(documentKey, active && hasDocument && !reducedMotion);
  if (!hasDocument) {
    if (!active) return null;
    return (
      <article
        id="dataset-card"
        className="min-w-0 rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10"
        aria-label="Data card in progress"
      >
        <header className="border-b border-border/60 pb-3">
          <h3 className="font-semibold text-lg">Data card</h3>
          {current && <ActivityByline event={current} />}
          <div className="mt-3 space-y-2" aria-hidden>
            <Bone active={false} className="h-4 w-2/3" />
            <Bone active={false} className="h-3 w-5/6" />
          </div>
        </header>
        <div className="pt-3" aria-hidden>
          <p className="mb-2 font-semibold text-xs">Column dictionary</p>
          <div className="space-y-2">
            <Bone active={false} className="w-full" />
            <Bone active={false} className="w-5/6" />
            <Bone active={false} className="w-4/5" />
          </div>
        </div>
      </article>
    );
  }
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
  const detailCount = caveats.length + (codebook ? 1 : 0);
  const details = (
    <div className="flex flex-col gap-3">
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
  );
  return (
    <motion.article
      id="dataset-card"
      className="min-w-0 rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10"
      initial={arrived ? { opacity: 0, y: 8 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reducedMotion ? 0 : 0.25 }}
    >
      <header className="flex flex-col gap-3 border-b border-border/60 pb-3">
        <h3 className="flex items-start gap-2 font-semibold text-lg">
          <FileText className="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 break-words">{string(card.title) ?? "Data card"}</span>
        </h3>
        {active && current && <ActivityByline event={current} />}
        <DataCardSummary card={card} live={active && !reducedMotion} />
      </header>
      <div className="pt-3">
        {rows.length > 0 ? (
          <div>
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <h4 className="font-semibold text-xs">Column dictionary</h4>
              <span className="text-muted-foreground text-xs">
                {rows.length} {rows.length === 1 ? "column" : "columns"}
              </span>
            </div>
            <FlatTable
              headers={["Column", "Meaning", "Unit or measure", "Source"]}
              widths={["24%", "38%", "20%", "18%"]}
              active={active}
              reducedMotion={reducedMotion}
              staggerMs={260}
              rows={rows.map((row, rowIndex) => {
                const colName = display(row[0]);
                const meaningText = string(row[1]);
                const sourceName = string(row[3]);
                return {
                  key: `${colName}-${rowIndex}`,
                  cells: [
                    <span key="col" className="font-medium text-foreground">
                      {colName}
                    </span>,
                    meaningText ? (
                      <TypeText key="meaning" text={meaningText} live={active && !reducedMotion} speed={160} />
                    ) : (
                      display(row[1])
                    ),
                    <span key="unit" className="text-muted-foreground">
                      {display(row[2])}
                    </span>,
                    sourceName ? (
                      <Signal key="source" tone="info">
                        {humanProvenance(sourceName)}
                      </Signal>
                    ) : (
                      display(row[3])
                    ),
                  ],
                };
              })}
            />
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No column dictionary was published.</p>
        )}
      </div>
      {detailCount > 0 &&
        (compactEvidence ? (
          <div className="mt-3 border-t border-border/60 pt-2">
            <EvidenceDialog
              title="Limitations and provenance"
              description="Recorded caveats and source notes from the Data Card."
              actionLabel={`Open limitations and provenance · ${detailCount}`}
            >
              {details}
            </EvidenceDialog>
          </div>
        ) : (
          <section className="mt-3 border-t border-border/60 pt-2">
            <h4 className="font-medium text-xs">
              Limitations and provenance{caveats.length > 0 ? ` · ${caveats.length}` : ""}
            </h4>
            <div className="mt-2">{details}</div>
          </section>
        ))}
    </motion.article>
  );
}

function Labels({
  artifacts,
  active = false,
  reducedMotion = false,
}: {
  artifacts: DatasetArtifacts;
  active?: boolean;
  reducedMotion?: boolean;
}) {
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
      const source =
        humanProvenance(value.source) ??
        humanProvenance(value.provenance) ??
        humanProvenance(value.label_source) ??
        "Source not reported";
      return label && label !== value.value && n !== undefined && minCell !== undefined && n >= minCell
        ? [
            [
              display(column.name),
              <span className="flex min-w-0 flex-col gap-0.5" key={`${String(column.name)}:${String(value.value)}`}>
                <span className="break-words">{label}</span>
                {value.value !== undefined && value.value !== null && (
                  <span className="font-mono text-[10px] text-muted-foreground">Code {display(value.value)}</span>
                )}
              </span>,
              `${source} · ${display(n)} released`,
            ] as const,
          ]
        : [];
    }),
  );
  const published = records(figure(artifacts.story, "label_provenance").columns);
  const dictionary = records(artifacts.snapshot.dictionary);
  const publishedByColumn = new Map(
    published.flatMap((entry) => {
      const column = string(entry.column);
      return column ? [[column, entry] as const] : [];
    }),
  );
  const variableByColumn = new Map(
    variables.flatMap((entry) => {
      const column = string(entry.name);
      return column ? [[column, entry] as const] : [];
    }),
  );
  const provenanceEntries = dictionary.length
    ? dictionary
    : published.length
      ? published
      : variables.filter((entry) => string(entry.label_source));
  const provenance = provenanceEntries.flatMap((entry) => {
    const column = string(entry.column) ?? string(entry.name);
    if (!column) return [];
    const publishedEntry = publishedByColumn.get(column) ?? {};
    const variable = variableByColumn.get(column) ?? {};
    const origin = record(entry.origin);
    const meaning =
      string(publishedEntry.meaning) ?? string(entry.meaning) ?? string(variable.description) ?? string(variable.label);
    if (!meaning) return [];
    const sourceLabel =
      humanProvenance(publishedEntry.source) ??
      humanProvenance(publishedEntry.provenance) ??
      humanProvenance(origin.source) ??
      humanProvenance(origin.meaning) ??
      humanProvenance(origin.role) ??
      humanProvenance(entry.origin) ??
      humanProvenance(entry.source) ??
      humanProvenance(entry.provenance) ??
      humanProvenance(variable.label_source) ??
      "Source not reported";
    const confirmed =
      typeof publishedEntry.confirmed === "boolean"
        ? publishedEntry.confirmed
        : typeof entry.confirmed === "boolean"
          ? entry.confirmed
          : typeof origin.confirmed === "boolean"
            ? origin.confirmed
            : undefined;
    const confirmation =
      confirmed === true ? "Researcher confirmed" : confirmed === false ? "Not confirmed" : undefined;
    return [[column, meaning, [sourceLabel, confirmation].filter(Boolean).join(" · ")] as const];
  });
  if (!present(artifacts.card) && !present(artifacts.snapshot) && !provenance.length) return null;
  const rows = [...provenance, ...labels];
  return (
    <SceneSection
      title="Dictionary and provenance"
      meta={`${provenance.length} meanings · ${labels.length} released labels`}
    >
      {rows.length ? (
        <FlatTable
          headers={["Column", "Meaning or category label", "Provenance or count"]}
          widths={["24%", "48%", "28%"]}
          active={active}
          reducedMotion={reducedMotion}
          staggerMs={240}
          rows={rows.map((row, rowIndex) => ({
            key: `${String(row[0])}-${rowIndex}`,
            cells: [
              <span key="col" className="font-medium text-foreground">
                {row[0]}
              </span>,
              typeof row[1] === "string" ? (
                <TypeText key="meaning" text={row[1]} live={active && !reducedMotion} speed={160} />
              ) : (
                row[1]
              ),
              <span key="prov" className="text-muted-foreground">
                {row[2]}
              </span>,
            ],
          }))}
        />
      ) : (
        <p className="text-sm text-muted-foreground">No column meanings or releasable value labels were published.</p>
      )}
      {minCell !== undefined && (
        <p className="mt-2 italic text-[11px] text-muted-foreground">
          Value-label counts are shown only where the recorded minimum cell size is met.
        </p>
      )}
    </SceneSection>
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

function screeningCheckLabel(value: unknown) {
  const id = string(value);
  const kind = id?.split(/[:/]/, 1)[0];
  if (kind === "range") return "Range check";
  if (kind === "not_missing") return "Required values check";
  if (kind === "kind_misfit") return "Possible unit or type mismatch";
  return id ? words(id.replaceAll(":", " ")) : "Screening check";
}

function screeningCategoryHint(label: string): string {
  const key = label.trim().toLowerCase().replaceAll("_", " ");
  if (key.includes("missing model")) return "Missingness correlates with other columns (potential MAR/MNAR signal).";
  if (key.includes("linear combination") || key.includes("collinear")) {
    return "Strong linear dependence detected among these predictors.";
  }
  if (key.includes("blank kind")) return "Contains missing values that need an explicit blank-handling rule.";
  if (key.includes("order unconfirmed"))
    return "Temporal or causal ordering between this column pair is not yet confirmed.";
  if (key.includes("measure assumed")) return "Measurement scale or data type was inferred and not yet confirmed.";
  if (key.includes("outlier") || key.includes("extreme")) return "Extreme values detected outside the typical spread.";
  if (key.includes("leakage")) return "Potential target leakage signal detected.";
  if (key.includes("duplicate")) return "Duplicate rows or repeated identifiers were detected.";
  if (key.includes("constant") || key.includes("zero variance"))
    return "Column has little or no variation across rows.";
  return "Flagged during exploration screening for researcher awareness.";
}

function screeningFindingDetail(finding: Record<string, unknown>, label: string) {
  const counts = record(finding.counts);
  const checked = number(counts.rows_checked);
  const failing = number(counts.failing);
  const rawText = string(finding.text) ?? string(finding.summary) ?? string(finding.reason) ?? string(finding.message);
  const noChanges = rawText?.toLowerCase().includes("changed no value") ?? false;
  if (checked === 0) return `No rows were checked${noChanges ? "; no values were changed" : ""}.`;
  if (checked !== undefined && failing !== undefined) {
    return `${display(failing)} of ${display(checked)} checked rows were outside the check limits.${
      noChanges ? " No values were changed." : ""
    }`;
  }
  if (rawText && !/^a screening finding was recorded\.?$/i.test(rawText.trim())) {
    return rawText;
  }
  return screeningCategoryHint(label);
}

function severityRank(severity?: string): number {
  const value = severity?.trim().toLowerCase() ?? "";
  if (value.includes("block") || value.includes("crit") || value.includes("high")) return 0;
  if (value.includes("major") || value.includes("warn")) return 1;
  if (value.includes("minor") || value.includes("low")) return 2;
  return 3;
}

function Screening({
  artifacts,
  events,
  active,
  reducedMotion,
  next,
}: {
  artifacts: DatasetArtifacts;
  events: DatasetActivity[];
  active: boolean;
  reducedMotion: boolean;
  next: string;
}) {
  const [selectedColumn, setSelectedColumn] = useState<string | null>(null);
  const [revealStep, setRevealStep] = useState(() => (reducedMotion ? 9999 : 0));
  const summary = record(artifacts.snapshot.ida_summary);
  const screening = records(summary.checks);
  const configured = screening.length ? [] : records(artifacts.snapshot.data_checks);
  const basis = record(summary.profile_basis);
  const profileRows = number(record(record(artifacts.snapshot.table_profile).rows).n);
  const scan = latestScan(events, "screening");
  const scanTargets = new Set(
    scan?.state === "completed"
      ? scan.findings.flatMap((finding) => finding.columns.map((column) => column.toLowerCase()))
      : [],
  );
  const currentEvent = active ? events.at(-1) : undefined;
  const artifactFindings = records(artifacts.snapshot.findings);
  const artifactIssues = artifactFindings.map((finding, index) => {
    const checkId = string(finding.check_id);
    const columns = strings(finding.columns);
    const label = screeningCheckLabel(checkId ?? finding.category);
    const severity = string(finding.severity);
    return {
      key: `${checkId ?? "finding"}|${columns
        .map((column) => column.toLowerCase())
        .sort()
        .join(",")}`,
      label,
      columns,
      severity,
      detail: screeningFindingDetail(finding, label),
      id: `dataset-screening-issue-${index}`,
    };
  });
  const artifactIssueKeys = new Set(
    artifactIssues.map((issue) => `${issue.key.split("|")[0].split(/[:/]/, 1)[0]}|${issue.key.split("|")[1]}`),
  );
  const scanIssues =
    scan?.state === "completed"
      ? scan.findings.flatMap((finding, index) => {
          const normalizedId = `${(finding.checkId ?? "finding").split(/[:/]/, 1)[0]}|${finding.columns
            .map((column) => column.toLowerCase())
            .sort()
            .join(",")}`;
          if (artifactIssueKeys.has(normalizedId)) return [];
          const label = screeningCheckLabel(finding.checkId);
          return [
            {
              key: normalizedId,
              label,
              columns: finding.columns,
              severity: undefined,
              detail: screeningCategoryHint(label),
              id: `dataset-screening-scan-issue-${index}`,
            },
          ];
        })
      : [];
  const issues = [...artifactIssues, ...scanIssues].sort(
    (a, b) => severityRank(a.severity) - severityRank(b.severity) || a.label.localeCompare(b.label),
  );

  const majorCount = issues.filter((issue) => severityRank(issue.severity) <= 1).length;
  const minorCount = issues.length - majorCount;

  // Deduplicated affected columns with count & highest severity for quick visual filtering
  const affectedColumns = useMemo(() => {
    const map = new Map<string, { name: string; count: number; hasMajor: boolean }>();
    for (const issue of issues) {
      const isMajor = severityRank(issue.severity) <= 1;
      for (const col of issue.columns) {
        const key = col.toLowerCase();
        const existing = map.get(key);
        if (existing) {
          existing.count += 1;
          existing.hasMajor = existing.hasMajor || isMajor;
        } else {
          map.set(key, { name: col, count: 1, hasMajor: isMajor });
        }
      }
    }
    return [...map.values()].sort(
      (a, b) => Number(b.hasMajor) - Number(a.hasMajor) || b.count - a.count || a.name.localeCompare(b.name),
    );
  }, [issues]);

  const filteredIssues = selectedColumn
    ? issues.filter((issue) => issue.columns.some((col) => col.toLowerCase() === selectedColumn.toLowerCase()))
    : issues;

  const issueTargets = new Set(issues.flatMap((issue) => issue.columns.map((column) => column.toLowerCase())));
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
  const reportedFindingCount = checks
    .filter((check) => check.outcome === "found")
    .reduce((total, check) => total + (check.findings ?? 1), 0);
  const findingCount = reportedFindingCount || issues.length;
  const clearCount = counts.none_found;
  const notAssessedCount = counts.not_assessed;
  const notApplicableCount = counts.not_applicable;
  const unreportedCount = counts.unreported;
  const pendingScan = scan?.state === "running" && active;
  const latestSnapshotDelivery = events
    .filter((event) => event.type === "artifact.delivered" && event.milestone?.schema === "dataset.snapshot/v1")
    .at(-1);
  const outcomeArrivalSeq =
    scan?.state === "completed" || scan?.state === "unavailable" ? scan.event.seq : latestSnapshotDelivery?.seq;
  const revealOutcome =
    active && outcomeArrivalSeq !== undefined && outcomeArrivalSeq === events.at(-1)?.seq && !reducedMotion;
  const hasScreeningOutcome = checks.length > 0 || scan?.state === "completed" || scan?.state === "unavailable";
  const screeningTakeaway =
    findingCount > 0
      ? `${display(findingCount)} screening finding${findingCount === 1 ? "" : "s"} recorded${
          majorCount > 0 ? ` (${display(majorCount)} major, ${display(minorCount)} minor)` : ""
        }; ${display(clearCount)} checks passed clear.`
      : scan?.state === "completed"
        ? "The completed scan returned no findings."
        : checks.length > 0
          ? `${display(clearCount)} checks returned clear; ${display(notAssessedCount)} were not assessed.`
          : "The screening outcome was unavailable.";

  const scopedRows = number(basis.rows) ?? profileRows;
  const description =
    scopedRows === undefined
      ? "Published outcomes are grouped by severity and column impact below."
      : `Exploration profile: ${display(scopedRows)} rows · grouped by severity and column impact.`;

  const attentionChecks = checks.filter(
    (check) => check.outcome === "found" || check.outcome === "not_assessed" || check.outcome === "unreported",
  );
  const clearChecks = checks.filter((check) => check.outcome === "none_found");
  const naChecks = checks.filter((check) => check.outcome === "not_applicable");
  const totalCheckWeight = Math.max(1, clearCount + counts.found + notAssessedCount + notApplicableCount);
  const clearPct = Math.round((clearCount / totalCheckWeight) * 100);
  const foundPct = Math.round((counts.found / totalCheckWeight) * 100);
  const otherPct = Math.max(0, 100 - clearPct - foundPct);

  const kpiSteps = 4;
  const clearBatchSteps = Math.ceil(clearChecks.length / 3);
  const totalRevealSteps = kpiSteps + issues.length + clearBatchSteps;
  const hasRevealData = issues.length > 0 || checks.length > 0;
  const screeningScanKey = `${checks.length}:${issues.length}:${majorCount}:${clearCount}`;
  const [replayingScan, setReplayingScan] = useState(false);
  const revealStepRef = useRef(revealStep);
  revealStepRef.current = revealStep;

  useEffect(() => {
    return () => {
      if (revealStepRef.current > 0) completedScreeningScans.add(screeningScanKey);
    };
  }, [screeningScanKey]);

  useEffect(() => {
    if (!hasRevealData) return;
    if (reducedMotion || (!replayingScan && (!active || completedScreeningScans.has(screeningScanKey)))) {
      completedScreeningScans.add(screeningScanKey);
      setRevealStep(totalRevealSteps);
      return;
    }
    if (revealStep >= totalRevealSteps) {
      completedScreeningScans.add(screeningScanKey);
      setReplayingScan(false);
      return;
    }
    const delayMs = revealStep < kpiSteps ? 170 : revealStep < kpiSteps + issues.length ? 300 : 140;
    const timer = window.setTimeout(() => {
      setRevealStep((prev) => Math.min(totalRevealSteps, prev + 1));
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [
    active,
    hasRevealData,
    issues.length,
    reducedMotion,
    replayingScan,
    revealStep,
    screeningScanKey,
    totalRevealSteps,
  ]);

  const effectiveStep = reducedMotion || selectedColumn !== null ? totalRevealSteps : revealStep;
  const isRevealing = hasRevealData && effectiveStep < totalRevealSteps;
  const revealedFindings = Math.max(0, Math.min(filteredIssues.length, effectiveStep - kpiSteps));
  const showScanningFindingRow =
    isRevealing && selectedColumn === null && effectiveStep >= kpiSteps && revealedFindings < filteredIssues.length;
  const revealedClearCount = Math.max(0, Math.min(clearChecks.length, (effectiveStep - kpiSteps - issues.length) * 3));
  const pickColumn = (col: string | null) => {
    setSelectedColumn(col);
    setRevealStep(totalRevealSteps);
  };

  return (
    <SceneSection title="Screening outcomes" description={description} meta={`${checks.length} checks`}>
      {checks.length > 0 || issues.length > 0 || scan ? (
        <div className="flex min-w-0 flex-col gap-5">
          {scan && <ScanStatus scan={scan} active={active} />}

          {/* KPI strip + proportional screening health bar */}
          <motion.div
            initial={revealOutcome ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-col gap-3"
          >
            <ul aria-label="Screening outcome summary" className="grid min-w-0 grid-cols-2 gap-2.5 lg:grid-cols-4">
              {[
                {
                  label: "Major findings",
                  value: majorCount,
                  sub: majorCount > 0 ? "Needs attention" : "None flagged",
                  cardClass:
                    majorCount > 0 ? "border-amber-500/30 bg-amber-500/[0.05]" : "border-border/60 bg-muted/25",
                  valueClass: majorCount > 0 ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground",
                },
                {
                  label: "Minor notes",
                  value: minorCount,
                  sub: minorCount > 0 ? "Informational flags" : "None flagged",
                  cardClass: minorCount > 0 ? "border-sky-500/25 bg-sky-500/[0.04]" : "border-border/60 bg-muted/25",
                  valueClass: minorCount > 0 ? "text-sky-700 dark:text-sky-300" : "text-muted-foreground",
                },
                {
                  label: "Checked & clear",
                  value: clearCount,
                  sub: checks.length > 0 ? `${clearPct}% of rules passed` : "Passed checks",
                  cardClass: "border-emerald-500/25 bg-emerald-500/[0.04]",
                  valueClass: "text-emerald-700 dark:text-emerald-300",
                },
                {
                  label: "Not assessed / N/A",
                  value: notAssessedCount + notApplicableCount + unreportedCount,
                  sub:
                    notApplicableCount > 0
                      ? `${display(notApplicableCount)} N/A · ${display(notAssessedCount)} unassessed`
                      : `${display(notAssessedCount)} unassessed`,
                  cardClass: "border-border/60 bg-muted/25",
                  valueClass: "text-muted-foreground",
                },
              ].map((tile, tileIndex) => {
                const tileLoaded = effectiveStep > tileIndex && !(pendingScan && checks.length === 0);
                return (
                  <motion.li
                    key={tile.label}
                    initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: reducedMotion ? 0 : 0.22, delay: reducedMotion ? 0 : tileIndex * 0.05 }}
                    className={cn(
                      "min-w-0 rounded-lg border px-3 py-2.5 transition-colors",
                      tileLoaded ? tile.cardClass : "border-border/60 bg-muted/25",
                    )}
                  >
                    <p className="text-[10.5px] font-medium uppercase tracking-wide text-muted-foreground">
                      {tile.label}
                    </p>
                    <p
                      className={cn("mt-1 font-mono text-xl font-semibold leading-none tabular-nums", tile.valueClass)}
                    >
                      {tileLoaded ? (
                        <AnimatedNumber value={tile.value} duration={420} />
                      ) : (
                        <Bone active className="h-5 w-10" />
                      )}
                    </p>
                    <p className="mt-1 truncate text-[11px] text-muted-foreground">
                      {tileLoaded ? tile.sub : <Bone active className="h-2.5 w-20" />}
                    </p>
                  </motion.li>
                );
              })}
            </ul>

            {checks.length > 0 && (
              <div className="flex flex-col gap-1">
                <div
                  role="img"
                  aria-label="Check outcome distribution"
                  className="flex h-2 w-full overflow-hidden rounded-full bg-muted"
                >
                  {clearPct > 0 && (
                    <motion.span
                      initial={reducedMotion ? false : { width: 0 }}
                      animate={{ width: effectiveStep >= 3 ? `${clearPct}%` : "0%" }}
                      transition={{ duration: reducedMotion ? 0 : 0.45, ease: [0.16, 1, 0.3, 1] }}
                      className="h-full bg-emerald-500/80"
                      title={`Checked and clear: ${clearCount}`}
                    />
                  )}
                  {foundPct > 0 && (
                    <motion.span
                      initial={reducedMotion ? false : { width: 0 }}
                      animate={{ width: effectiveStep >= 2 ? `${foundPct}%` : "0%" }}
                      transition={{ duration: reducedMotion ? 0 : 0.45, ease: [0.16, 1, 0.3, 1] }}
                      className="h-full bg-amber-500/85"
                      title={`Rules with findings: ${counts.found}`}
                    />
                  )}
                  {otherPct > 0 && (
                    <motion.span
                      initial={reducedMotion ? false : { width: 0 }}
                      animate={{ width: effectiveStep >= 4 ? `${otherPct}%` : "0%" }}
                      transition={{ duration: reducedMotion ? 0 : 0.45, ease: [0.16, 1, 0.3, 1] }}
                      className="h-full bg-foreground/15"
                      title={`Not applicable / unassessed: ${notAssessedCount + notApplicableCount + unreportedCount}`}
                    />
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2 rounded-full bg-emerald-500/80" aria-hidden />
                      Clear ({display(clearCount)})
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2 rounded-full bg-amber-500/85" aria-hidden />
                      Flagged ({display(counts.found || (issues.length > 0 ? 1 : 0))})
                    </span>
                    {notApplicableCount + notAssessedCount > 0 && (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-2 rounded-full bg-foreground/20" aria-hidden />
                        N/A or unassessed ({display(notApplicableCount + notAssessedCount)})
                      </span>
                    )}
                  </div>
                  {!reducedMotion &&
                    hasRevealData &&
                    (isRevealing ? (
                      <Button type="button" variant="ghost" size="xs" onClick={() => setRevealStep(totalRevealSteps)}>
                        Show all
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => {
                          completedScreeningScans.delete(screeningScanKey);
                          setSelectedColumn(null);
                          setReplayingScan(true);
                          setRevealStep(0);
                        }}
                      >
                        Replay scan
                      </Button>
                    ))}
                </div>
              </div>
            )}
          </motion.div>

          {/* Column impact filter + Structured findings table */}
          {issues.length > 0 && (
            <div className="flex min-w-0 flex-col gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-semibold text-xs text-foreground">
                  Flagged findings
                  <span className="ml-1.5 font-mono font-normal text-muted-foreground">
                    {isRevealing ? `${revealedFindings} / ${filteredIssues.length}` : filteredIssues.length}
                    {selectedColumn ? ` of ${issues.length}` : ""}
                  </span>
                </p>
                {affectedColumns.length > 0 && (
                  <span className="text-[11px] text-muted-foreground">
                    {isRevealing ? "Scanning findings row by row…" : "Filter by column"}
                  </span>
                )}
              </div>

              {affectedColumns.length > 0 && (
                <fieldset className="flex flex-wrap gap-1.5" aria-label="Filter findings by column">
                  <button
                    type="button"
                    onClick={() => pickColumn(null)}
                    aria-pressed={selectedColumn === null}
                    className={cn(
                      "inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium transition-colors",
                      selectedColumn === null
                        ? "border-foreground bg-foreground text-background"
                        : "border-border/70 bg-background text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                    )}
                  >
                    All columns
                    <span className="font-mono text-[10px] opacity-80">{issues.length}</span>
                  </button>
                  {affectedColumns.map((col) => {
                    const activeCol = selectedColumn?.toLowerCase() === col.name.toLowerCase();
                    return (
                      <button
                        key={col.name}
                        type="button"
                        onClick={() => pickColumn(activeCol ? null : col.name)}
                        aria-pressed={activeCol}
                        className={cn(
                          "inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 font-mono text-[11px] transition-colors",
                          activeCol
                            ? col.hasMajor
                              ? "border-amber-500 bg-amber-500/15 font-semibold text-amber-900 dark:text-amber-200"
                              : "border-sky-500 bg-sky-500/15 font-semibold text-sky-900 dark:text-sky-200"
                            : "border-border/70 bg-muted/30 text-foreground/85 hover:border-foreground/30 hover:bg-muted/60",
                        )}
                      >
                        <span
                          aria-hidden
                          className={cn("size-1.5 rounded-full", col.hasMajor ? "bg-amber-500" : "bg-sky-500")}
                        />
                        {col.name}
                        <span className="text-[10px] text-muted-foreground">{col.count}</span>
                      </button>
                    );
                  })}
                </fieldset>
              )}

              {/* Desktop structured findings table with progressive row-by-row scan reveal */}
              <div className="hidden overflow-x-auto rounded-lg border border-border/70 bg-card md:block">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-border/60 border-b bg-muted/35 text-[11px] text-muted-foreground">
                      <th className="w-24 px-3 py-2 font-medium">Severity</th>
                      <th className="w-44 px-3 py-2 font-medium">Check</th>
                      <th className="w-56 px-3 py-2 font-medium">Affected columns</th>
                      <th className="px-3 py-2 font-medium">What was detected</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {filteredIssues.slice(0, revealedFindings).map((issue, rowIdx) => {
                      const isMajor = severityRank(issue.severity) <= 1;
                      const isFreshRow = isRevealing && rowIdx === revealedFindings - 1;
                      return (
                        <motion.tr
                          key={issue.id}
                          id={issue.id}
                          initial={reducedMotion ? false : { opacity: 0, y: 5 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: reducedMotion ? 0 : 0.24 }}
                          className={cn(
                            "align-top transition-colors",
                            isMajor ? "bg-amber-500/[0.04]" : "hover:bg-muted/20",
                          )}
                        >
                          <td
                            className={cn(
                              "border-l-2 px-3 py-2.5",
                              isMajor ? "border-l-amber-500" : "border-l-sky-500/50",
                            )}
                          >
                            {issue.severity ? (
                              <Signal tone={severityTone(issue.severity)}>{words(issue.severity)}</Signal>
                            ) : (
                              <Signal tone="warn">Flagged</Signal>
                            )}
                          </td>
                          <td className="px-3 py-2.5 font-medium text-foreground">{issue.label}</td>
                          <td className="px-3 py-2.5">
                            {issue.columns.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {issue.columns.map((col) => {
                                  const isPicked = selectedColumn?.toLowerCase() === col.toLowerCase();
                                  return (
                                    <button
                                      key={col}
                                      type="button"
                                      onClick={() => pickColumn(isPicked ? null : col)}
                                      className={cn(
                                        "rounded bg-muted px-1.5 py-0.5 font-mono text-[10.5px] text-foreground/90 transition-colors hover:bg-muted/80",
                                        isPicked && "bg-amber-500/20 font-semibold ring-1 ring-amber-500/50",
                                      )}
                                    >
                                      {col}
                                    </button>
                                  );
                                })}
                              </div>
                            ) : (
                              <span className="text-muted-foreground">Dataset-wide</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 leading-relaxed text-muted-foreground">
                            {isFreshRow ? (
                              <TypeText text={issue.detail} live={!reducedMotion} speed={260} />
                            ) : (
                              issue.detail
                            )}
                          </td>
                        </motion.tr>
                      );
                    })}
                    {(showScanningFindingRow || (isRevealing && revealedFindings === 0)) && (
                      <tr className="bg-sky-500/[0.04]" aria-label="Scanning next finding">
                        <td className="border-l-2 border-l-sky-500/60 px-3 py-2.5">
                          <Signal tone="info">Scanning…</Signal>
                        </td>
                        <td className="px-3 py-2.5">
                          <Bone active className="h-3.5 w-28" />
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex gap-1.5">
                            <Bone active className="h-4 w-20" />
                            <Bone active className="h-4 w-16" />
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <Bone active className="h-3.5 w-3/4" />
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Mobile stacked finding rows (390px, zero horizontal scroll) */}
              <ul className="divide-y divide-border/60 rounded-lg border border-border/70 bg-card md:hidden">
                {filteredIssues.slice(0, revealedFindings).map((issue) => {
                  const isMajor = severityRank(issue.severity) <= 1;
                  return (
                    <motion.li
                      key={issue.id}
                      initial={reducedMotion ? false : { opacity: 0, y: 5 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: reducedMotion ? 0 : 0.24 }}
                      className={cn(
                        "flex flex-col gap-1.5 border-l-2 px-3 py-2.5 text-xs",
                        isMajor ? "border-l-amber-500 bg-amber-500/[0.04]" : "border-l-sky-500/50",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-foreground">{issue.label}</span>
                        {issue.severity ? (
                          <Signal tone={severityTone(issue.severity)}>{words(issue.severity)}</Signal>
                        ) : (
                          <Signal tone="warn">Flagged</Signal>
                        )}
                      </div>
                      {issue.columns.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {issue.columns.map((col) => (
                            <span
                              key={col}
                              className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10.5px] text-foreground/90"
                            >
                              {col}
                            </span>
                          ))}
                        </div>
                      )}
                      <p className="text-muted-foreground leading-relaxed">{issue.detail}</p>
                    </motion.li>
                  );
                })}
                {(showScanningFindingRow || (isRevealing && revealedFindings === 0)) && (
                  <li className="flex flex-col gap-2 border-l-2 border-l-sky-500/60 bg-sky-500/[0.04] px-3 py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <Bone active className="h-3.5 w-28" />
                      <Signal tone="info">Scanning…</Signal>
                    </div>
                    <Bone active className="h-3 w-4/5" />
                  </li>
                )}
              </ul>
            </div>
          )}

          {/* Flagged / unassessed rules table (only when they add extra detail beyond the findings table) */}
          {attentionChecks.length > 0 && (
            <div className="flex min-w-0 flex-col gap-2">
              <p className="font-semibold text-xs text-foreground">
                Rule outcomes with flags or notes
                <span className="ml-1.5 font-mono font-normal text-muted-foreground">{attentionChecks.length}</span>
              </p>
              <FlatTable
                headers={["Rule", "Column · evidence", "Outcome"]}
                widths={["32%", "46%", "22%"]}
                scan={scan}
                active={active}
                reducedMotion={reducedMotion}
                staggerMs={120}
                rows={attentionChecks.map((check) => {
                  const scanTargeted =
                    scanTargets.size > 0 && check.columns.some((column) => scanTargets.has(column.toLowerCase()));
                  const issueTargeted = check.columns.some((column) => issueTargets.has(column.toLowerCase()));
                  const selectedTargeted = selectedColumn
                    ? check.columns.some((column) => column.toLowerCase() === selectedColumn.toLowerCase())
                    : false;
                  const eventTargeted = currentEvent
                    ? check.columns.some((column) => eventTargets(currentEvent, column))
                    : false;
                  const target =
                    selectedColumn === null ? scanTargeted || issueTargeted || eventTargeted : selectedTargeted;
                  const evidence = check.reason
                    ? check.reason
                    : check.parameters
                      ? check.parameters
                      : check.outcome === "not_assessed"
                        ? "Configured, but no check result was recorded."
                        : check.outcome === "unreported"
                          ? "Outcome details were not published."
                          : screeningCategoryHint(screeningCheckLabel(check.id));
                  const actorEvent = scanTargeted ? scan?.event : eventTargeted ? currentEvent : undefined;
                  return {
                    key: check.id,
                    target,
                    cells: [
                      <div key="check" className="flex min-w-0 items-start gap-1.5">
                        {actorEvent && <ActorAvatar event={actorEvent} />}
                        <div className="min-w-0">
                          <p className="break-words font-medium">{screeningCheckLabel(check.id)}</p>
                          {check.columns.length > 0 && (
                            <p className="mt-0.5 break-words font-mono text-[10px] text-muted-foreground">
                              {check.columns.join(", ")}
                            </p>
                          )}
                        </div>
                      </div>,
                      <p key="evidence" className="leading-relaxed text-muted-foreground">
                        {evidence}
                      </p>,
                      <Signal key="outcome" tone={screeningTone(check.outcome)}>
                        {SCREENING_LABEL[check.outcome]}
                        {check.outcome === "found" && check.findings !== undefined
                          ? ` · ${display(check.findings)}`
                          : ""}
                      </Signal>,
                    ],
                  };
                })}
              />
            </div>
          )}

          {/* Compact green pass grid for all "No findings" checks */}
          {clearChecks.length > 0 && (
            <div className="flex min-w-0 flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-xs text-foreground">
                  Passed checks
                  <span className="ml-1.5 font-mono font-normal text-emerald-700 dark:text-emerald-300">
                    {revealedClearCount < clearChecks.length
                      ? `${revealedClearCount} / ${clearChecks.length} clear`
                      : `${clearChecks.length} clear`}
                  </span>
                </p>
                <span className="text-[11px] text-muted-foreground">No findings detected</span>
              </div>
              <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                {clearChecks.map((check, idx) => {
                  const loaded = idx < revealedClearCount;
                  if (!loaded) {
                    return (
                      <li
                        key={check.id}
                        className="flex min-w-0 items-center gap-2 rounded-lg border border-border/50 bg-muted/25 px-2.5 py-2 text-xs"
                      >
                        <Bone active className="size-3.5 shrink-0 rounded-full" />
                        <Bone active className="h-3 w-28" />
                      </li>
                    );
                  }
                  return (
                    <motion.li
                      key={check.id}
                      initial={reducedMotion ? false : { opacity: 0, scale: 0.96 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ duration: reducedMotion ? 0 : 0.2 }}
                      className="flex min-w-0 items-center gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/[0.04] px-2.5 py-1.5 text-xs"
                    >
                      <CircleCheck className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-foreground/90">{screeningCheckLabel(check.id)}</p>
                        {check.columns.length > 0 && (
                          <p className="truncate font-mono text-[10px] text-muted-foreground">
                            {check.columns.join(", ")}
                          </p>
                        )}
                      </div>
                    </motion.li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Compact muted pills for N/A checks */}
          {naChecks.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
              <span className="font-medium">Not applicable ({naChecks.length}):</span>
              {naChecks.map((check) => (
                <span
                  key={check.id}
                  title={check.reason ?? undefined}
                  className="rounded-md bg-muted/60 px-2 py-0.5 text-muted-foreground"
                >
                  {screeningCheckLabel(check.id)}
                </span>
              ))}
            </div>
          )}

          {checks.length === 0 && (
            <div className="mt-1">
              {scan?.state === "running" && active ? (
                <>
                  <div className="relative isolate min-w-0 overflow-hidden">
                    <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-8 overflow-hidden">
                      <ScanCue scan={scan} active={active} reducedMotion={reducedMotion} />
                    </div>
                    <div className="relative grid grid-cols-[minmax(8rem,1fr)_minmax(0,2fr)_auto] gap-x-4 border-y border-border/60 py-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                      <span>Finding · check</span>
                      <span>Column · evidence</span>
                      <span>Outcome</span>
                    </div>
                  </div>
                  <div role="status" className="mt-2 space-y-2" aria-label="Screening findings pending">
                    <Bone active={false} className="w-full" />
                    <Bone active={false} className="w-3/4" />
                  </div>
                </>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {scan?.state === "completed"
                    ? issues.length > 0
                      ? "Findings are listed above; detailed check outcomes were not published."
                      : "No findings were returned by the completed scan; detailed check results were not published."
                    : scan?.state === "unavailable"
                      ? "The screening scan did not publish a result."
                      : "Detailed screening check results were not published."}
                </p>
              )}
              <p className="mt-1 text-[11px] text-muted-foreground">Next · {next}</p>
            </div>
          )}
        </div>
      ) : active ? (
        <div role="status" className="space-y-2" aria-label="Screening results pending">
          <Bone active className="w-full" />
          <Bone active={false} className="w-3/4" />
        </div>
      ) : (
        <p className="text-muted-foreground text-sm">
          No screening results or configured rules were published for this run.
        </p>
      )}
      {hasScreeningOutcome && (
        <p className="mt-3 border-t border-border/60 pt-2 text-xs text-muted-foreground">
          Takeaway · {screeningTakeaway}
        </p>
      )}
    </SceneSection>
  );
}

function formatRepairAction(title: string) {
  const normalized = title.trim().toLowerCase().replaceAll("_", " ");
  if (normalized === "record no rule" || normalized.includes("no rule")) {
    return {
      heading: "Verified no extra cleaning rule needed",
      badge: "Waived",
      tone: "good" as const,
      explanation:
        "Steward reviewed the open quality rule and confirmed no extra row or value modification is required.",
    };
  }
  if (normalized.includes("dictionary")) {
    return {
      heading: "Updated column dictionary",
      badge: "Updated",
      tone: "info" as const,
      explanation: "Steward refined column metadata and checked dependent dataset artifacts.",
    };
  }
  if (normalized.includes("recipe") || normalized.includes("clean")) {
    return {
      heading: words(title),
      badge: "Cleaning rule",
      tone: "info" as const,
      explanation: "Steward recorded a data cleaning adjustment for the affected dataset artifacts.",
    };
  }
  return {
    heading: words(title),
    badge: "Updated",
    tone: "info" as const,
    explanation: "Steward updated dataset artifacts while resolving quality checks.",
  };
}

interface RepairThread {
  id: string;
  tag: string;
  column?: string;
  findingLabel?: string;
  findingText: string;
  actionHeading: string;
  actionKind: "rule" | "waiver" | "update" | "investigating";
  statusLabel: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
  artifacts: string[];
  verifyLine: string;
  live: boolean;
  pending?: boolean;
  seq?: number;
}

const ROLE_ONLY_ACTIONS = new Set([
  "define_outcome",
  "map_question",
  "question_map",
  "confirm_timing",
  "scan_relations",
  "pair_fitness",
  "fitness",
]);

function Repairs({
  state,
  artifacts,
  active,
  reducedMotion,
}: {
  state: DatasetState;
  artifacts: DatasetArtifacts;
  active: boolean;
  reducedMotion: boolean;
}) {
  const workEvents = state.activity.filter(
    (event) =>
      event.screen === "repairs" ||
      (event.step === "work" && !ROLE_ONLY_ACTIONS.has((event.action ?? "").toLowerCase())),
  );
  const passes = workEvents.filter(({ type }) => type === "dataset.agent.done");
  const recipe = records(record(artifacts.snapshot.cleaning_recipe).steps);
  const recordedFindings = records(artifacts.snapshot.findings);
  const screeningChecks = records(record(artifacts.snapshot.ida_summary).checks);
  const allChecks = screeningChecks.length ? screeningChecks : records(artifacts.snapshot.data_checks);
  const changeEvents = workEvents.filter((event) => event.outputs?.length);
  const latestWorkEvent = [...workEvents]
    .reverse()
    .find(
      (event) =>
        event.type === "dataset.action" || (event.type === "dataset.agent.tool" && Boolean(cleanFeedText(event.title))),
    );
  const latestChange = active ? changeEvents.at(-1) : undefined;
  const latestTarget = latestChange?.outputs?.[0]?.toLowerCase();
  const recipeColumns = new Set(recipe.map((step) => string(step.column)?.toLowerCase()).filter(Boolean));
  const unmatchedEvents = changeEvents.filter(
    (event) => !(event.outputs ?? []).some((output) => recipeColumns.has(output.toLowerCase())),
  );
  const allStageItems = Object.values(state.items);
  const passedItems = allStageItems.filter((item) => item.state === "green").length;
  const openChecks = allStageItems.filter(
    (item) => item.screen === "repairs" && item.state !== "green" && item.state !== "not_applicable",
  );
  const flaggedCheckRecords = allChecks.filter((check) => screeningOutcome(check.result) === "found");
  const totalAudited = allChecks.length || allStageItems.length;
  const flaggedAudited = allChecks.length
    ? flaggedCheckRecords.length
    : allStageItems.filter((item) => item.state === "red" || item.state === "needs_you").length;
  const passedAudited = allChecks.length ? Math.max(0, allChecks.length - flaggedAudited) : passedItems;

  const threads: RepairThread[] = [];

  // 1. Live open checks currently being resolved in Repairs (e.g. gap_search).
  openChecks.forEach((item, index) => {
    const liveAction = cleanFeedText(latestWorkEvent?.body ?? latestWorkEvent?.title);
    threads.push({
      id: `open-${item.key}`,
      tag: `O${index + 1}`,
      findingLabel: "Open check",
      findingText: item.reason ?? `${words(item.key)} is still open and needs Steward resolution before role mapping.`,
      actionHeading: active && liveAction ? `Working on ${liveAction}` : `Investigating ${words(item.key)}`,
      actionKind: "investigating",
      statusLabel: active ? "In progress" : "Open",
      reason: active
        ? "Steward is actively auditing this check and recording whether a cleaning rule or documented waiver is needed."
        : "Waiting for Steward resolution.",
      artifacts: [item.key],
      verifyLine: "Methodologist will confirm once Steward records the resolution.",
      live: active,
      pending: true,
      seq: item.seq,
    });
  });

  // 2. Recorded cleaning recipe transformations.
  recipe.forEach((step, index) => {
    const column = string(step.column);
    const linkedFinding = recordedFindings.find((candidate) =>
      column ? strings(candidate.columns).some((name) => name.toLowerCase() === column.toLowerCase()) : false,
    );
    const finding =
      string(step.finding_id) ??
      string(step.check_id) ??
      string(step.issue_id) ??
      string(linkedFinding?.check_id) ??
      string(linkedFinding?.category);
    const recordedState = string(step.status ?? step.state ?? step.outcome)?.toLowerCase();
    const statusLabel =
      step.applied === true || ["applied", "complete", "completed"].includes(recordedState ?? "")
        ? "Applied"
        : step.proposed === true || ["proposed", "planned"].includes(recordedState ?? "")
          ? "Proposed"
          : step.open === true || ["open", "pending"].includes(recordedState ?? "")
            ? "Open"
            : "Applied";
    const liveChange = Boolean(active && latestTarget && column?.toLowerCase() === latestTarget);
    threads.push({
      id: string(step.id) ?? `recipe-${index}`,
      tag: `R${index + 1}`,
      column,
      findingLabel: finding ? words(finding) : undefined,
      findingText:
        string(linkedFinding?.summary ?? linkedFinding?.reason) ??
        (column
          ? `Screening flagged ${column}${finding ? ` (${words(finding)})` : ""} for review before role mapping.`
          : "Screening flagged a data quality condition for resolution."),
      actionHeading: words(string(step.kind ?? step.action ?? step.id) ?? "Applied cleaning rule"),
      actionKind: "rule",
      statusLabel,
      before: step.before ?? step.old_value,
      after: step.after ?? step.new_value,
      reason: string(step.reason) ?? string(step.summary ?? step.change),
      artifacts: column ? [column] : [],
      verifyLine:
        statusLabel === "Applied"
          ? "Cleaning transformation verified; original source remains immutable."
          : "Rule recorded and tracked for verification.",
      live: liveChange,
    });
  });

  // 3. Recorded Steward action events / waivers / artifact updates from this work pass.
  unmatchedEvents.forEach((event) => {
    const info = formatRepairAction(event.title);
    const isWaiver = info.badge === "Waived";
    const idx = threads.filter((t) => !t.pending).length + 1;
    threads.push({
      id: `event-${event.seq}`,
      tag: `R${idx}`,
      findingLabel: isWaiver ? "Open quality rule" : "Metadata sync",
      findingText: isWaiver
        ? "Screening check required deciding whether to add a cleaning transformation or leave values untouched."
        : "Column meanings and dataset metadata needed alignment with the screened exploration profile.",
      actionHeading: info.heading,
      actionKind: isWaiver ? "waiver" : "update",
      statusLabel: info.badge,
      reason: event.body ?? info.explanation,
      artifacts: event.outputs ?? [],
      verifyLine: isWaiver
        ? "Waiver accepted; raw dataset values stay untouched and ready for role mapping."
        : "Dependent artifacts re-checked after metadata update.",
      live: event.seq === latestChange?.seq,
      seq: event.seq,
    });
  });

  // 4. Flagged screening findings not yet linked to a recipe step (so Skeptic findings are always visible).
  const resolvedColumns = new Set(threads.map((t) => t.column?.toLowerCase()).filter(Boolean));
  flaggedCheckRecords.forEach((check, index) => {
    const column = string(check.column ?? check.variable) ?? strings(check.columns)[0];
    if (column && resolvedColumns.has(column.toLowerCase())) return;
    const label = words(string(check.id ?? check.name ?? check.kind ?? check.check) ?? `Finding ${index + 1}`);
    const reason =
      string(check.detail ?? check.summary ?? check.reason ?? check.message) ??
      `${label} was flagged during exploration screening.`;
    const stillWorking = active && openChecks.length > 0;
    threads.push({
      id: `flagged-${string(check.id ?? check.name) ?? index}`,
      tag: `F${index + 1}`,
      column,
      findingLabel: label,
      findingText: reason,
      actionHeading: stillWorking
        ? "Reviewing screening finding during repair pass"
        : "Audited finding; raw dataset values preserved",
      actionKind: stillWorking ? "investigating" : "waiver",
      statusLabel: stillWorking ? "Reviewing" : "Audited",
      reason: stillWorking
        ? "Steward is verifying whether this finding requires a cleaning rule or a documented caveat."
        : "Documented in the Data Card without altering original source values.",
      artifacts: column ? [column] : [],
      verifyLine: stillWorking
        ? "Waiting for repair pass to finalize."
        : "Methodologist confirmed finding is accounted for before role mapping.",
      live: stillWorking,
      pending: stillWorking,
    });
  });

  const resolvedThreads = threads.filter((t) => !t.pending);
  const waiverCount = resolvedThreads.filter((t) => t.actionKind === "waiver").length;
  const ruleCount = resolvedThreads.filter((t) => t.actionKind === "rule").length;
  const updateCount = resolvedThreads.filter((t) => t.actionKind === "update").length;
  const hasRecords = threads.length > 0 || openChecks.length > 0 || totalAudited > 0;

  const totalRevealSteps = threads.length * 3;
  const repairRevealKey = threads.map((t) => `${t.id}:${t.actionKind}`).join("|");
  const initialRepairDone =
    !active || reducedMotion || totalRevealSteps === 0 || completedRepairReveals.has(repairRevealKey);
  const [revealStep, setRevealStep] = useState<number>(() => (initialRepairDone ? totalRevealSteps : 1));
  const revealStepRef = useRef(revealStep);
  revealStepRef.current = revealStep;

  useEffect(() => {
    if (totalRevealSteps === 0) {
      setRevealStep(0);
      return;
    }
    if (reducedMotion || !active || completedRepairReveals.has(repairRevealKey)) {
      completedRepairReveals.add(repairRevealKey);
      setRevealStep(totalRevealSteps);
      return;
    }
    setRevealStep((current) => (current <= 0 ? 1 : Math.min(current, totalRevealSteps)));
  }, [active, reducedMotion, repairRevealKey, totalRevealSteps]);

  useEffect(() => {
    return () => {
      if (revealStepRef.current > 1 && repairRevealKey) {
        completedRepairReveals.add(repairRevealKey);
      }
    };
  }, [repairRevealKey]);

  useEffect(() => {
    if (reducedMotion || !active || totalRevealSteps === 0) return;
    if (revealStep >= totalRevealSteps) {
      if (repairRevealKey) completedRepairReveals.add(repairRevealKey);
      return;
    }
    const turnInThread = (revealStep - 1) % 3;
    const delayMs = turnInThread === 0 ? 720 : turnInThread === 1 ? 860 : 680;
    const timer = window.setTimeout(() => {
      setRevealStep((prev) => Math.min(totalRevealSteps, prev + 1));
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [active, reducedMotion, repairRevealKey, revealStep, totalRevealSteps]);

  if (!passes.length && !hasRecords) return null;

  const effectiveRevealStep = reducedMotion || !active ? totalRevealSteps : Math.min(revealStep, totalRevealSteps);
  const isRevealing = totalRevealSteps > 0 && effectiveRevealStep < totalRevealSteps;
  const visibleThreads = threads.slice(0, Math.ceil(effectiveRevealStep / 3));
  const visibleSummaryThreads = threads.filter((_, index) => effectiveRevealStep >= index * 3 + 2);

  const tallyTotal = Math.max(1, passedAudited + ruleCount + waiverCount + updateCount + openChecks.length);
  const tally = [
    { label: "clear checks", count: passedAudited, bar: "bg-emerald-500", dot: "bg-emerald-500" },
    { label: "cleaning rules", count: ruleCount, bar: "bg-sky-500", dot: "bg-sky-500" },
    { label: "waivers", count: waiverCount, bar: "bg-teal-500", dot: "bg-teal-500" },
    { label: "updates", count: updateCount, bar: "bg-blue-500", dot: "bg-blue-500" },
    { label: "open checks", count: openChecks.length, bar: "bg-amber-500", dot: "bg-amber-500" },
  ];

  const roleCards: { role: AgentRole; blurb: string; count: number }[] = [
    { role: "skeptic", blurb: "Flags anomalies & open checks", count: flaggedAudited + openChecks.length },
    { role: "steward", blurb: "Applies cleaning rules or records waivers", count: resolvedThreads.length },
    { role: "methodologist", blurb: "Verifies dataset is ready for roles", count: passedAudited },
  ];

  return (
    <SceneSection
      title="Repairs & quality resolution"
      meta={
        <span className="inline-flex items-center gap-2">
          <span>
            {`${totalAudited} checks · ${resolvedThreads.length} ${resolvedThreads.length === 1 ? "resolution" : "resolutions"}${openChecks.length > 0 ? ` · ${openChecks.length} open` : " · every issue is fixed or waived"}`}
          </span>
          {isRevealing && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => {
                if (repairRevealKey) completedRepairReveals.add(repairRevealKey);
                setRevealStep(totalRevealSteps);
              }}
            >
              Show all
            </Button>
          )}
        </span>
      }
    >
      {/* Top 3 role strip matching DebateBoard (no heavy borders) */}
      <div className="mb-5 grid gap-2.5 sm:grid-cols-3">
        {roleCards.map(({ role, blurb, count }) => {
          const meta = AGENTS[role];
          return (
            <div key={role} className="flex items-center gap-2.5 rounded-xl bg-muted/35 px-3 py-2.5">
              <AgentAvatar agent={role} size="md" />
              <div className="min-w-0 flex-1">
                <p className={cn("font-semibold text-xs", meta.text)}>{meta.name}</p>
                <p className="truncate text-[11px] text-muted-foreground">{blurb}</p>
              </div>
              <span className="font-mono text-muted-foreground text-xs tabular-nums">{display(count)}</span>
            </div>
          );
        })}
      </div>

      {openChecks.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 border-amber-500/50 border-l-2 bg-amber-500/8 py-1.5 pr-2 pl-3 text-xs">
          <span className="font-medium text-amber-900 dark:text-amber-200">Open checks</span>
          {openChecks.map((item) => (
            <Signal key={item.key} tone={item.state === "red" ? "bad" : "warn"}>
              {words(item.key)}
            </Signal>
          ))}
        </div>
      )}

      {/* 2-column DebateBoard layout: threaded resolution stream on left, summary rail on right */}
      <div className="grid min-w-0 items-start gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        {/* Left: Threaded agent exchange (no nested cards) */}
        <div className="min-w-0 divide-y divide-border/60">
          {threads.length > 0 ? (
            visibleThreads.map((thread, threadIndex) => {
              const hasDiff =
                thread.before !== undefined &&
                thread.before !== null &&
                thread.after !== undefined &&
                thread.after !== null;
              const turnsShown = Math.min(3, Math.max(1, effectiveRevealStep - threadIndex * 3));
              const showTurn2 = turnsShown >= 2;
              const showTurn3 = turnsShown >= 3;
              return (
                <motion.article
                  key={thread.id}
                  initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: reducedMotion ? 0 : 0.25 }}
                  data-cursor={thread.column ? `row:${thread.column}` : undefined}
                  className={cn(
                    "grid grid-cols-[3.5rem_minmax(0,1fr)] gap-3 py-4 first:pt-0 last:pb-0",
                    thread.live && "rounded-lg bg-sky-500/5 px-2 -mx-2",
                  )}
                >
                  {/* Left thread tag rail */}
                  <div className="flex flex-col items-start gap-1.5 pt-0.5">
                    <span className="inline-flex h-5 items-center rounded-md bg-muted px-1.5 font-mono font-semibold text-[11px]">
                      {thread.tag}
                    </span>
                    <span className="rounded-full bg-muted/70 px-2 py-0.5 text-[10.5px] text-muted-foreground">
                      {thread.statusLabel}
                    </span>
                    <span className="text-[10.5px] text-muted-foreground">
                      {turnsShown} {turnsShown === 1 ? "step" : "steps"}
                    </span>
                  </div>

                  {/* Right threaded messages with curved branch connectors */}
                  <div className="min-w-0 space-y-3">
                    {/* Turn 1: Skeptic flags / frames the check */}
                    <div className="flex items-start gap-2.5">
                      <AgentAvatar agent="skeptic" size="sm" className="mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className={cn("font-semibold", AGENTS.skeptic.text)}>{AGENTS.skeptic.name}</span>
                          <span className="inline-flex items-center gap-1 rounded-full bg-orange-500/12 px-2 py-0.5 font-medium text-[10.5px] text-orange-700 dark:text-orange-300">
                            <Swords className="size-2.5" aria-hidden />
                            {thread.findingLabel ?? "Quality check"}
                          </span>
                          {thread.column && (
                            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground">
                              {thread.column}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-foreground/90 text-sm leading-relaxed">{thread.findingText}</p>
                      </div>
                    </div>

                    {/* Turn 2: Steward replies with fix or waiver */}
                    {showTurn2 && (
                      <motion.div
                        initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: reducedMotion ? 0 : 0.24 }}
                        className="relative flex items-start gap-2.5 pl-6"
                      >
                        <span
                          aria-hidden
                          className="pointer-events-none absolute -top-2 left-2.5 h-5 w-3 rounded-bl-lg border-border border-b border-l"
                        />
                        <AgentAvatar agent="steward" size="sm" className="mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span className={cn("font-semibold", AGENTS.steward.text)}>{AGENTS.steward.name}</span>
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium text-[10.5px]",
                                thread.actionKind === "investigating"
                                  ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                                  : thread.actionKind === "waiver"
                                    ? "bg-teal-500/12 text-teal-700 dark:text-teal-300"
                                    : "bg-sky-500/12 text-sky-700 dark:text-sky-300",
                              )}
                            >
                              {thread.actionKind === "investigating" ? (
                                <PulseDot className="bg-amber-500" pulse={active && !reducedMotion} />
                              ) : (
                                <PenLine className="size-2.5" aria-hidden />
                              )}
                              {thread.actionKind === "investigating"
                                ? "Investigating"
                                : thread.actionKind === "waiver"
                                  ? "Waives rule"
                                  : thread.actionKind === "rule"
                                    ? "Applies rule"
                                    : "Updates metadata"}
                            </span>
                            <span className="text-[11px] text-muted-foreground">replying to Skeptic</span>
                          </div>
                          <p className="mt-1 font-medium text-sm">{thread.actionHeading}</p>
                          {hasDiff && (
                            <p className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-xs">
                              <span className="rounded bg-rose-500/12 px-1.5 py-0.5 text-rose-700 line-through dark:text-rose-300">
                                <Strike live={thread.live && !reducedMotion}>{display(thread.before)}</Strike>
                              </span>
                              <span aria-hidden className="text-muted-foreground">
                                →
                              </span>
                              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-semibold text-emerald-800 dark:text-emerald-300">
                                {display(thread.after)}
                              </span>
                            </p>
                          )}
                          {thread.reason && (
                            <p className="mt-1 text-muted-foreground text-xs leading-relaxed">
                              <strong className="font-medium text-foreground/80">Why:</strong> {thread.reason}
                            </p>
                          )}
                          {thread.artifacts.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {thread.artifacts.map((artifact) => (
                                <span
                                  key={artifact}
                                  className="rounded bg-muted px-1.5 py-0.5 text-[10.5px] text-muted-foreground capitalize"
                                >
                                  {words(artifact)}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </motion.div>
                    )}

                    {/* Turn 3: Methodologist verifies */}
                    {showTurn3 && (
                      <motion.div
                        initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: reducedMotion ? 0 : 0.24 }}
                        className="relative flex items-start gap-2.5 pl-6"
                      >
                        <span
                          aria-hidden
                          className="pointer-events-none absolute -top-2 left-2.5 h-5 w-3 rounded-bl-lg border-border border-b border-l"
                        />
                        <AgentAvatar agent="methodologist" size="sm" className="mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span className={cn("font-semibold", AGENTS.methodologist.text)}>
                              {AGENTS.methodologist.name}
                            </span>
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium text-[10.5px]",
                                thread.pending
                                  ? "bg-muted text-muted-foreground"
                                  : "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
                              )}
                            >
                              <ShieldCheck className="size-2.5" aria-hidden />
                              {thread.pending ? "Pending verification" : "Accepts the resolution"}
                            </span>
                            <span className="text-[11px] text-muted-foreground">replying to Steward</span>
                          </div>
                          <p className="mt-0.5 text-muted-foreground text-xs leading-relaxed">{thread.verifyLine}</p>
                        </div>
                      </motion.div>
                    )}
                  </div>
                </motion.article>
              );
            })
          ) : (
            <p className="py-2 text-muted-foreground text-sm">
              All {display(totalAudited)} screening checks cleared without requiring cleaning transformations.
            </p>
          )}
        </div>

        {/* Right: Stacked tally bar + compact outcome cards (DebateBoard right rail) */}
        <aside className="flex min-w-0 flex-col gap-3 xl:sticky xl:top-4">
          <div className="rounded-xl bg-muted/30 p-3.5">
            <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
              {tally.map((item) =>
                item.count > 0 ? (
                  <span
                    key={item.label}
                    className={cn("h-full transition-[width] duration-500", item.bar)}
                    style={{ width: `${(item.count / tallyTotal) * 100}%` }}
                  />
                ) : null,
              )}
            </div>
            <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
              {tally.map((item) => (
                <span key={item.label} className="inline-flex items-center gap-1.5">
                  <span className={cn("size-1.5 rounded-full", item.dot)} />
                  <strong className="font-mono font-semibold text-foreground">{display(item.count)}</strong>{" "}
                  {item.label}
                </span>
              ))}
            </div>
          </div>

          {visibleSummaryThreads.map((thread) => {
            const hasDiff =
              thread.before !== undefined &&
              thread.before !== null &&
              thread.after !== undefined &&
              thread.after !== null;
            return (
              <motion.div
                key={`summary-${thread.id}`}
                initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: reducedMotion ? 0 : 0.24 }}
                className="flex flex-col gap-2 rounded-xl bg-muted/25 p-3.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-background px-1.5 py-0.5 font-mono font-semibold text-[11px]">
                      {thread.tag}
                    </span>
                    <span className="text-muted-foreground">
                      by <strong className={cn("font-semibold", AGENTS.steward.text)}>{AGENTS.steward.name}</strong>
                    </span>
                  </div>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium text-[10.5px]",
                      thread.pending
                        ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                        : "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
                    )}
                  >
                    {thread.pending ? (
                      <PulseDot className="bg-amber-500" pulse={active && !reducedMotion} />
                    ) : (
                      <CircleCheck className="size-3" aria-hidden />
                    )}
                    {thread.pending
                      ? "In progress"
                      : thread.actionKind === "rule"
                        ? "Applied & verified"
                        : "Resolved after check"}
                  </span>
                </div>
                <p className="font-medium text-foreground text-xs leading-snug">{thread.actionHeading}</p>
                {hasDiff ? (
                  <p className="flex flex-wrap items-center gap-1 font-mono text-[11px]">
                    <span className="rounded bg-rose-500/12 px-1 py-0.5 text-rose-700 line-through dark:text-rose-300">
                      {display(thread.before)}
                    </span>
                    <span className="text-muted-foreground">→</span>
                    <span className="rounded bg-emerald-500/15 px-1 py-0.5 font-semibold text-emerald-800 dark:text-emerald-300">
                      {display(thread.after)}
                    </span>
                  </p>
                ) : (
                  thread.reason && (
                    <p className="text-[11.5px] text-muted-foreground leading-relaxed">{thread.reason}</p>
                  )
                )}
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span className="inline-flex items-center gap-1 rounded-full bg-background px-2 py-0.5 text-[10.5px]">
                    <AgentAvatar agent="steward" size="sm" className="size-4 text-[8px]" />
                    <span className={AGENTS.steward.text}>{thread.statusLabel}</span>
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-background px-2 py-0.5 text-[10.5px]">
                    <AgentAvatar agent="methodologist" size="sm" className="size-4 text-[8px]" />
                    <span
                      className={thread.pending ? "text-muted-foreground" : "text-emerald-700 dark:text-emerald-300"}
                    >
                      {thread.pending ? "Awaiting check" : "Check resolved"}
                    </span>
                  </span>
                </div>
              </motion.div>
            );
          })}

          {passes.length > 0 && (
            <div className="pt-1 text-xs">
              <EvidenceDialog
                title="Agent work details"
                description="Recorded agent activity totals for this step."
                actionLabel={`Open technical pass metrics · ${passes.length} ${passes.length === 1 ? "pass" : "passes"}`}
              >
                <ul className="mt-2 divide-y divide-border/60">
                  {passes.map((event) => (
                    <li key={event.seq} className="py-2 first:pt-0">
                      <p className="font-medium">{datasetActor(event).name}</p>
                      <Facts
                        rows={[
                          ...(event.turns === undefined ? [] : ([["Turns", display(event.turns)]] as const)),
                          ...(event.toolCalls === undefined
                            ? []
                            : ([["Tool calls", display(event.toolCalls)]] as const)),
                          ...(event.toolErrors === undefined
                            ? []
                            : ([["Tool errors", display(event.toolErrors)]] as const)),
                          ...(event.ms === undefined ? [] : ([["Time", `${display(event.ms / 1000)} s`]] as const)),
                        ]}
                      />
                    </li>
                  ))}
                </ul>
              </EvidenceDialog>
            </div>
          )}
        </aside>
      </div>
    </SceneSection>
  );
}

function Roles({
  artifacts,
  events,
  active,
  reducedMotion,
  follow,
}: {
  artifacts: DatasetArtifacts;
  events: DatasetActivity[];
  active: boolean;
  reducedMotion: boolean;
  follow: boolean;
}) {
  const published = events
    .filter((event) => event.type === "artifact.delivered" && event.milestone?.schema === "dataset.snapshot/v1")
    .at(-1);
  const map = records(artifacts.snapshot.question_map);
  const gaps = map.filter((entry) => string(entry.coverage)?.toLowerCase() === "gap" || !string(entry.column)).length;
  const mapped = map.length - gaps;
  return (
    <div className="min-w-0 rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10">
      {published && (
        <div className="mb-2">
          <ActivityByline event={published} />
        </div>
      )}
      <RolesDiagram
        artifacts={artifacts}
        events={events}
        active={active}
        reducedMotion={reducedMotion}
        follow={follow}
      />
      {map.length > 0 && (
        <p className="mt-3 border-t border-border/60 pt-2 text-xs text-muted-foreground">
          Takeaway · {display(mapped)} of {display(map.length)} question roles map to columns; {display(gaps)}
          {gaps === 1 ? " coverage gap remains." : " coverage gaps remain."}
        </p>
      )}
    </div>
  );
}

export function ReviewSummary({
  state,
  artifacts,
  topic,
  compact = false,
}: {
  state: DatasetState;
  artifacts: DatasetArtifacts;
  topic: string;
  compact?: boolean;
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
    state.review?.passed === true ? "Approved" : state.review?.passed === false ? "Changes requested" : "Not recorded";
  const normalizedVerdict = suitability?.toLowerCase().replace(/[ -]+/g, "_");
  const handoffLabel =
    state.status === "ACCEPTED"
      ? "Accepted"
      : state.status === "COMPLETED"
        ? "Ready"
        : state.status === "FAILED"
          ? "Failed"
          : state.status === "STOPPED"
            ? "Stopped"
            : state.status === "GAP"
              ? "Blocked"
              : "Awaiting handoff";
  const verdictLabel =
    normalizedVerdict === "fit_with_limits"
      ? "Fit with limits"
      : normalizedVerdict === "not_fit"
        ? "Not fit"
        : suitability
          ? words(suitability)
          : "Not recorded";
  let nextAction: string;
  if (state.gate?.screen === "review") {
    nextAction = "Answer the recorded review request using the existing gate control.";
  } else if (state.status === "ACCEPTED") {
    nextAction = "The reviewed Data Card handoff was accepted.";
  } else if (state.review?.passed === false) {
    nextAction = "Address or respond to the returned review findings before handoff.";
  } else if (normalizedVerdict === "not_fit") {
    nextAction = "Resolve the recorded limitations before considering handoff.";
  } else if (state.status === "COMPLETED") {
    nextAction = "The reviewed Data Card is ready for the next-stage handoff.";
  } else if (normalizedVerdict === "fit_with_limits") {
    nextAction = "Use the dataset within its recorded limits.";
  } else if (state.status === "RUNNING") {
    nextAction = "Review is still in progress.";
  } else {
    nextAction = "Await the recorded review verdict and handoff status.";
  }
  const handoffTone =
    state.status === "ACCEPTED"
      ? "good"
      : state.status === "COMPLETED"
        ? "info"
        : state.status === "GAP"
          ? "warn"
          : state.status === "FAILED"
            ? "bad"
            : "normal";
  return (
    <section className="min-w-0 rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10">
      <header className="mb-3 flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="font-semibold text-sm">Review readiness</h3>
        <span className="text-muted-foreground text-xs">Data Card → Hypothesis handoff</span>
      </header>
      <ul
        className={cn(
          "grid min-w-0 divide-y divide-border/60 border-y border-border/60",
          !compact && "sm:grid-cols-3 sm:divide-y-0 sm:divide-x",
        )}
      >
        <li className={cn("flex min-w-0 items-center justify-between gap-2 py-2", !compact && "sm:px-3 sm:first:pl-0")}>
          <span className="text-xs text-muted-foreground">Dataset verdict</span>
          <Signal tone={fitnessVerdictTone(suitability)}>{verdictLabel}</Signal>
        </li>
        <li className={cn("flex min-w-0 items-center justify-between gap-2 py-2", !compact && "sm:px-3")}>
          <span className="text-xs text-muted-foreground">Review approval</span>
          <Signal tone={state.review?.passed === true ? "good" : state.review?.passed === false ? "warn" : "normal"}>
            {reviewLabel}
          </Signal>
        </li>
        <li className={cn("flex min-w-0 items-center justify-between gap-2 py-2", !compact && "sm:px-3 sm:last:pr-0")}>
          <span className="text-xs text-muted-foreground">Handoff acceptance</span>
          <Signal tone={handoffTone}>{handoffLabel}</Signal>
        </li>
      </ul>
      {question && <p className="mt-3 max-w-5xl break-words text-sm font-medium leading-relaxed">{question}</p>}
      <p className="mt-2 text-xs text-muted-foreground">Next · {nextAction}</p>
      {priority ? (
        <div className="mt-3 border-l-2 border-amber-500/70 pl-3">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              {priority.label}
            </span>
            {priority.severity && <Signal tone={severityTone(priority.severity)}>{words(priority.severity)}</Signal>}
            {priority.open && <Signal tone="warn">Open</Signal>}
          </div>
          <p className="mt-1 max-w-5xl break-words text-sm leading-relaxed">{priority.text}</p>
          {issues.length > 1 && (
            <div className="mt-2">
              <EvidenceDialog
                title="Recorded review items"
                description="Review findings, coverage gaps, limitations, and recorded rationale."
                actionLabel={`Open ${issues.length} recorded items`}
              >
                <ul className="flex list-disc flex-col gap-2 break-words pl-4">
                  {issues.map((issue) => (
                    <li key={`${issue.label}:${issue.text}`}>
                      <span className="font-medium">{issue.label}</span>
                      {issue.severity && <span className="text-muted-foreground"> · {words(issue.severity)}</span>}
                      {issue.open && <span className="text-muted-foreground"> · Open</span>}
                      <p className="whitespace-pre-wrap text-muted-foreground">{issue.text}</p>
                    </li>
                  ))}
                </ul>
              </EvidenceDialog>
            </div>
          )}
        </div>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">
          {normalizedVerdict === "fit_with_limits"
            ? "The verdict includes limits, but no itemized limitation was published."
            : "No open findings or recorded limitations were published."}
        </p>
      )}
    </section>
  );
}

function ReviewedDataCardArtifact({
  artifacts,
  reducedMotion,
}: {
  artifacts: DatasetArtifacts;
  reducedMotion: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const { card, snapshot } = artifacts;
  const vars = records(card.variables);
  const dictionary = records(snapshot.dictionary);
  const rows = dictionary.length
    ? dictionary.map((row) => ({
        name: display(row.column),
        meaning: string(row.meaning),
        unit: string(row.unit) ?? string(row.measure),
        source: string(record(row.origin).meaning) ?? string(row.origin),
      }))
    : vars.map((row) => ({
        name: display(row.name),
        meaning: string(row.description) ?? string(row.label),
        unit: string(row.measure),
        source: string(row.label_source),
      }));
  const caveats = [...new Set([...strings(card.caveats), ...strings(snapshot.table_limits)])];
  const title = string(card.title) ?? "Data Card";

  return (
    <>
      <section className="min-w-0 rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10">
        <header className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <h3 className="truncate font-semibold text-sm">Reviewed Data Card</h3>
          </div>
          <div className="flex shrink-0 items-center gap-2 text-xs">
            <Signal tone="info">Primary</Signal>
            <span className="font-mono text-muted-foreground">v1</span>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setExpanded(true)}
              aria-label="Expand Reviewed Data Card"
            >
              <Maximize2 aria-hidden />
              Expand
            </Button>
          </div>
        </header>

        <div className="flex min-w-0 max-h-[64vh] flex-col gap-4 overflow-y-auto rounded-lg bg-muted/25 p-4">
          <div className="flex flex-col gap-2.5 border-border/60 border-b pb-3">
            <p className="font-semibold text-base text-foreground">{title}</p>
            <DataCardSummary card={card} />
          </div>

          {rows.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between gap-2">
                <h4 className="font-semibold text-xs">Column dictionary</h4>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {rows.length} {rows.length === 1 ? "column" : "columns"}
                </span>
              </div>
              <ul className="divide-y divide-border/50 rounded-lg border border-border/60 bg-background/60">
                {rows.map((row, idx) => (
                  <li key={`${row.name}-${idx}`} className="flex flex-col gap-1 px-3 py-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium font-mono text-foreground">{row.name}</span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {row.unit && <span className="text-[11px] text-muted-foreground">{row.unit}</span>}
                        {row.source && <Signal tone="info">{humanProvenance(row.source)}</Signal>}
                      </div>
                    </div>
                    {row.meaning && <p className="text-muted-foreground leading-relaxed">{row.meaning}</p>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {caveats.length > 0 && (
            <div className="flex flex-col gap-1.5 border-border/60 border-t pt-3">
              <h4 className="font-semibold text-xs">Recorded caveats ({caveats.length})</h4>
              <ul className="list-disc space-y-1 pl-4 text-muted-foreground text-xs leading-relaxed">
                {caveats.map((item) => (
                  <li key={item} className="break-words">
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>

      <Dialog open={expanded} onOpenChange={setExpanded}>
        <DialogContent className="flex max-h-[88vh] w-[min(94vw,68rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
          <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12 sm:px-6">
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle>Reviewed Data Card</DialogTitle>
              <Signal tone="info">Primary</Signal>
              <span className="font-mono text-muted-foreground text-xs">v1</span>
            </div>
            <DialogDescription className="text-xs">
              The full Data Card document and column dictionary handed off to Hypothesis.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
            <CardDocument artifacts={artifacts} reducedMotion={reducedMotion} />
          </div>
          <DialogFooter className="mx-0 mb-0 shrink-0 border-t bg-muted/40 px-5 py-3 sm:px-6">
            <Button type="button" variant="outline" size="sm" onClick={() => setExpanded(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Review({
  state,
  artifacts,
  topic,
  events,
  active,
  reducedMotion,
}: {
  state: DatasetState;
  artifacts: DatasetArtifacts;
  topic: string;
  events: DatasetActivity[];
  active: boolean;
  reducedMotion: boolean;
}) {
  const findings = records(artifacts.findings.findings);
  const answers = records(artifacts.revision.items);
  const review = state.review;
  const hasDataCard = present(artifacts.card) || records(artifacts.snapshot.dictionary).length > 0;
  const outcomeEvent = events
    .filter((event) => {
      if (event.type === "review.completed" || event.type === "dataset.review") return true;
      if (event.type !== "artifact.delivered") return false;
      return ["review.findings/v1", "revision.response/v1", "dataset.snapshot/v1"].includes(
        event.milestone?.schema ?? "",
      );
    })
    .at(-1);
  const responseFor = (id: string) => answers.find((entry) => entry.finding_id === id);
  const hasResponses = findings.some((finding) => {
    const answer = responseFor(display(finding.finding_id));
    return Boolean(string(answer?.outcome) || string(answer?.note));
  });

  const leftColumn = (
    <div className="flex min-w-0 flex-col gap-4">
      <motion.div
        key={outcomeEvent?.seq ?? "review-summary"}
        initial={
          active && outcomeEvent !== undefined && outcomeEvent.seq === events.at(-1)?.seq && !reducedMotion
            ? { opacity: 0, y: 8 }
            : false
        }
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
      >
        {outcomeEvent && (
          <div className="mb-2">
            <ActivityByline event={outcomeEvent} />
          </div>
        )}
        <ReviewSummary state={state} artifacts={artifacts} topic={topic} compact={hasDataCard} />
      </motion.div>
      {findings.length > 0 ? (
        <div className="border-t border-border/60 pt-2">
          <EvidenceDialog
            title={review?.round ? `Review findings · Round ${review.round}` : "Review findings"}
            description="Recorded issues, evidence locations, proposed fixes, and researcher responses."
            actionLabel={`Open review findings · ${findings.length}`}
          >
            <DataTable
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
                        <p
                          key="response"
                          className="max-w-[36rem] whitespace-pre-wrap break-words text-sm leading-relaxed"
                        >
                          {response || "—"}
                        </p>,
                      ]
                    : []),
                ];
              })}
            />
          </EvidenceDialog>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">No detailed review findings were published for this attempt.</p>
      )}
    </div>
  );

  if (!hasDataCard) return leftColumn;

  return (
    <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
      {leftColumn}
      <div className="min-w-0 xl:sticky xl:top-4">
        <ReviewedDataCardArtifact artifacts={artifacts} reducedMotion={reducedMotion} />
      </div>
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
  };
}

function activityDecisionEntry(event: DatasetActivity): DecisionHistoryEntry {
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
  const parsedPrompt = entry.prompt ? parseGatePrompt(entry.prompt) : null;
  return (
    <div id={entry.id} className="min-w-0">
      {structuredRows.length > 0 && <Facts rows={structuredRows} />}
      {parsedPrompt && (parsedPrompt.paragraphs.length > 0 || parsedPrompt.bullets.length > 0) && (
        <section className={cn("flex min-w-0 flex-col gap-2", structuredRows.length > 0 && "mt-4 border-t pt-3")}>
          <h4 className="font-medium text-xs">Recorded gate context</h4>
          {parsedPrompt.paragraphs.map((paragraph, index) => (
            <p key={index} className="break-words text-muted-foreground text-sm leading-relaxed">
              {paragraph}
            </p>
          ))}
          {parsedPrompt.bullets.length > 0 && (
            <ul className="flex flex-col gap-1.5 text-muted-foreground text-xs leading-relaxed">
              {parsedPrompt.bullets.map((bullet, index) => {
                const { lead, body } = splitBulletLead(bullet);
                return (
                  <li key={index} className="grid grid-cols-[6px_minmax(0,1fr)] items-start gap-2">
                    <span aria-hidden className="mt-1.5 size-1.5 rounded-full bg-muted-foreground/50" />
                    <span className="min-w-0 break-words">
                      {lead ? (
                        <>
                          <span className="font-medium text-foreground">{lead}:</span> {body}
                        </>
                      ) : (
                        body
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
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
      {entry.impact.length > 0 && (
        <span className="break-words text-muted-foreground text-[11px]">Waiting on · {entry.impact.join(", ")}</span>
      )}
    </div>
  );
}

function DecisionHistory({ entries }: { entries: DecisionHistoryEntry[] }) {
  const expandButton = (entry: DecisionHistoryEntry) => (
    <EvidenceDialog
      title={entry.title}
      description={`${entry.status} · Recorded choice: ${entry.choice}`}
      actionLabel="Open details"
    >
      <DecisionDetail entry={entry} />
    </EvidenceDialog>
  );
  return (
    <section className="min-w-0 border-t border-border/60 pt-3">
      <header className="mb-2 flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="font-semibold text-sm">Decisions and assumptions</h3>
        <span className="text-muted-foreground text-xs">
          {entries.length} {entries.length === 1 ? "decision" : "decisions"}
        </span>
      </header>
      <div className="divide-y sm:hidden">
        {entries.map((entry) => (
          <article key={entry.id} className="flex min-w-0 flex-col gap-2 py-3">
            <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
              <h4 className="min-w-0 break-words font-medium text-sm">{entry.title}</h4>
              <Signal tone={entry.tone}>{entry.status}</Signal>
            </div>
            <div className="flex min-w-0 flex-col gap-1 text-sm">
              <span className="text-muted-foreground text-xs">Recorded choice</span>
              <DecisionSummary entry={entry} />
            </div>
            {expandButton(entry)}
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
          {entries.map((entry) => (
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
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const FEED_SKIPPED_TYPES = new Set([
  "dataset.span",
  "dataset.item",
  "dataset.agent.turn",
  "dataset.agent.call",
  "dataset.agent.done",
  "stage.status_changed",
  "decision.recorded",
  "dataset.assumption",
  "run.gate_opened",
  "run.gate_closed",
]);

const INTERNAL_TOOL_NOISE = new Set([
  "read object",
  "read objects",
  "list objects",
  "finish",
  "done",
  "get state",
  "heartbeat",
]);

function friendlyFeedTitle(raw: string): string {
  const normalized = raw.trim().toLowerCase().replaceAll("_", " ");
  if (normalized === "record no rule") return "Verified no extra cleaning rule needed";
  if (normalized === "set dictionary row" || normalized === "write dictionary") return "Updated column dictionary";
  if (normalized === "set cleaning recipe") return "Updated cleaning recipe";
  if (normalized === "record finding") return "Recorded dataset quality finding";
  if (normalized === "map question") return "Mapped research question to columns";
  return raw;
}

function cleanFeedText(value?: string) {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  if (/^\s*(?:\{|\[)/.test(trimmed)) return undefined;
  if (/^turn\s+\d+\s+is\s+done/i.test(trimmed)) return undefined;
  if (/^finished\s+this\s+part\s+after/i.test(trimmed)) return undefined;
  if (/[a-z0-9]_[a-z0-9]/i.test(trimmed) && !trimmed.includes(" ")) return words(trimmed);
  return trimmed
    .replace(/\b([a-z0-9]+_[a-z0-9_]+)\b/gi, (token) => words(token))
    .replace(/\s*·\s*$/, "")
    .trim();
}

function datasetActivitiesForFeed(events: DatasetActivity[], screen: ScreenKey): HarnessActivity[] {
  const items: HarnessActivity[] = [];
  let lastSignature = "";
  for (const event of events) {
    if (FEED_SKIPPED_TYPES.has(event.type)) continue;
    const scan = datasetScan(event);
    const rawTitle = scan
      ? `${scan.task === "profile" ? "Column profile scan" : "Screening scan"} · ${scan.state === "running" ? "Started" : words(scan.state)}`
      : cleanFeedText(event.title);
    if (!rawTitle) continue;
    const normalizedTitle = rawTitle.trim().toLowerCase().replaceAll("_", " ");
    if (INTERNAL_TOOL_NOISE.has(normalizedTitle)) continue;
    const title = friendlyFeedTitle(rawTitle);
    const actor = datasetActor(event).role ?? screenPrimaryRole(screen);
    const outputs = event.outputs?.length
      ? `${event.outputs.slice(0, 5).map(words).join(", ")}${event.outputs.length > 5 ? ` +${event.outputs.length - 5} more` : ""}`
      : undefined;
    const detail = cleanFeedText(event.body) ?? (outputs ? `Updated: ${outputs}` : undefined);
    const signature = `${actor}:${title}:${detail ?? ""}`;
    if (signature === lastSignature) continue;
    lastSignature = signature;
    const failed =
      event.type === "dataset.agent.tool.failed" ||
      event.result?.toLowerCase() === "failed" ||
      event.result?.toLowerCase() === "error";
    items.push({
      id: `${event.seq}-${event.type}`,
      actor,
      title,
      detail,
      status: failed ? "refused" : "done",
    });
  }
  return items;
}

function resolveLiveCursorRole(events: DatasetActivity[], screen: ScreenKey): AgentRole {
  for (let i = events.length - 1; i >= 0; i--) {
    const role = datasetActor(events[i]).role;
    if (role && role !== "code") return role;
  }
  const primary = screenPrimaryRole(screen);
  return primary === "code" ? "steward" : primary;
}

function latestCursorRowKey(events: DatasetActivity[]): string | null {
  for (let i = events.length - 1; i >= Math.max(0, events.length - 8); i--) {
    const event = events[i];
    const scan = datasetScan(event);
    if (scan?.columns.length) return scan.columns.at(-1) ?? null;
    if (event.outputs?.length) return event.outputs[0] ?? null;
  }
  return null;
}

export function DatasetScene({
  screen,
  state,
  topic,
  artifacts,
  preview,
  follow,
  onNavigate,
  onOpenGate,
}: {
  screen: ScreenKey;
  state: DatasetState;
  topic: string;
  artifacts: DatasetArtifacts;
  preview?: DatasetTablePreview;
  follow: boolean;
  onNavigate?: (screen: ScreenKey) => void;
  onOpenGate?: () => void;
}) {
  const reveal = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();
  const events = useMemo(() => state.activity.filter((event) => event.screen === screen), [state.activity, screen]);
  const latest = events.at(-1);
  const waiting = state.gate?.screen === screen;
  const ended = isEnded(state);
  const paused = state.phase?.toLowerCase() === "paused" || state.status?.toLowerCase() === "paused";
  const active =
    state.current === screen &&
    !ended &&
    !paused &&
    (state.status === "RUNNING" || (state.status === undefined && Boolean(state.startedScreens[screen]))) &&
    !waiting;
  const hasOutput = (() => {
    const figures = records(artifacts.story.figures);
    switch (screen) {
      case "sources":
        return present(artifacts.card.source) || records(artifacts.snapshot.sources).length > 0;
      case "profile":
        return (
          records(artifacts.card.variables).length > 0 || present(record(artifacts.snapshot.table_profile).columns)
        );
      case "split":
        return (
          present(artifacts.card.split) ||
          present(artifacts.snapshot.split) ||
          figures.some((item) => item.kind === "row_flow")
        );
      case "blanks":
        return (
          figures.some((item) => item.kind === "missing_map") ||
          records(artifacts.card.variables).some((item) => number(record(item.summary).n_missing) !== undefined)
        );
      case "card":
        return present(artifacts.card) || records(artifacts.snapshot.dictionary).length > 0;
      case "labels":
        return (
          figures.some((item) => item.kind === "label_provenance") || records(artifacts.snapshot.dictionary).length > 0
        );
      case "screening":
        return (
          records(artifacts.snapshot.data_checks).length > 0 ||
          records(record(artifacts.snapshot.ida_summary).checks).length > 0 ||
          records(artifacts.snapshot.findings).length > 0
        );
      case "repairs":
        return present(artifacts.snapshot.cleaning_recipe) || events.some((item) => item.outputs?.length);
      case "roles":
        return (
          records(artifacts.snapshot.question_map).length > 0 || records(artifacts.snapshot.pair_fitness).length > 0
        );
      case "review":
        return (
          records(artifacts.findings.findings).length > 0 ||
          present(artifacts.snapshot.fitness_verdict) ||
          Boolean(state.review)
        );
    }
  })();
  const hasScan = events.some((event) => datasetScan(event)?.task === screen);
  const stepItems = Object.values(state.items).filter((item) => item.screen === screen);
  const checksSettled =
    stepItems.length > 0 && stepItems.every((item) => item.state === "green" || item.state === "not_applicable");
  const recorded = Boolean(
    state.completedScreens[screen] ||
      checksSettled ||
      (stepItems.length > 0 && (!active || waiting)) ||
      (ended && (state.startedScreens[screen] || stepItems.length > 0)) ||
      (screen === "review" && state.review),
  );
  const next = nextStepState(state, screen, { recorded, active, waiting, ended });
  const motionReduced = Boolean(reducedMotion);
  const components = {
    sources: (
      <Sources
        artifacts={artifacts}
        topic={topic}
        state={state}
        events={events}
        recorded={recorded}
        active={active}
        reducedMotion={motionReduced}
        next={next}
        onNavigate={onNavigate}
      />
    ),
    profile: (
      <Profile
        artifacts={artifacts}
        preview={preview}
        active={active}
        events={events}
        reducedMotion={motionReduced}
        next={next}
      />
    ),
    split: (
      <Partition
        artifacts={artifacts}
        preview={preview}
        events={events}
        active={active}
        reducedMotion={motionReduced}
      />
    ),
    blanks: <Blanks artifacts={artifacts} events={events} active={active} reducedMotion={motionReduced} />,
    card: (
      <CardDocument
        artifacts={artifacts}
        events={events}
        active={active}
        reducedMotion={motionReduced}
        compactEvidence
      />
    ),
    labels: <Labels artifacts={artifacts} active={active} reducedMotion={motionReduced} />,
    screening: (
      <Screening artifacts={artifacts} events={events} active={active} reducedMotion={motionReduced} next={next} />
    ),
    repairs: <Repairs state={state} artifacts={artifacts} active={active} reducedMotion={motionReduced} />,
    roles: (
      <Roles artifacts={artifacts} events={events} active={active} reducedMotion={motionReduced} follow={follow} />
    ),
    review: (
      <Review
        state={state}
        artifacts={artifacts}
        topic={topic}
        events={events}
        active={active}
        reducedMotion={motionReduced}
      />
    ),
  };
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
  const [, output] = SCREEN_FLOW[screen];
  const hasInteractiveTable =
    (screen === "profile" || screen === "split") && Boolean(preview?.data && preview.data.columns.length > 0);
  const hasOwnCursor = hasInteractiveTable || (screen === "roles" && hasOutput);
  const showScene = hasOutput || hasScan || hasInteractiveTable || (screen === "card" && active);
  const agentActivities = useMemo(() => datasetActivitiesForFeed(events, screen), [events, screen]);
  const liveRole = useMemo(() => resolveLiveCursorRole(events, screen), [events, screen]);
  const candidateRowKey = useMemo(() => latestCursorRowKey(events), [events]);
  const [cursorTarget, setCursorTarget] = useState<string | null>(null);
  const cursorVersion = `${screen}:${latest?.seq ?? 0}:${hasOutput ? 1 : 0}:${candidateRowKey ?? ""}`;

  useLayoutEffect(() => {
    void cursorVersion;
    if (!active || waiting || motionReduced || hasOwnCursor) {
      setCursorTarget(null);
      return;
    }
    const host = reveal.current;
    if (!host) {
      setCursorTarget(null);
      return;
    }
    if (candidateRowKey) {
      const candidate = `row:${candidateRowKey}`;
      if (host.querySelector(`[data-cursor="${CSS.escape(candidate)}"]`)) {
        setCursorTarget(candidate);
        return;
      }
    }
    setCursorTarget("scene-primary");
  }, [active, candidateRowKey, cursorVersion, hasOwnCursor, motionReduced, waiting]);

  return (
    <div ref={reveal} className="relative flex min-w-0 flex-col gap-4">
      <AgentCursor
        agent={active && !waiting && !motionReduced && !hasOwnCursor ? liveRole : null}
        container={reveal}
        target={cursorTarget}
        version={cursorVersion}
      />
      {waiting &&
        state.gate &&
        (() => {
          const parsedGate = parseGatePrompt(state.gate.prompt);
          return (
            <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/8 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-amber-800 dark:text-amber-200">
                  Waiting for your response
                  {state.gate.header ? ` · ${state.gate.header}` : ""}
                </p>
                {parsedGate.preview && (
                  <p className="mt-0.5 line-clamp-2 break-words text-muted-foreground text-xs leading-relaxed">
                    {parsedGate.preview}
                  </p>
                )}
                {parsedGate.bullets.length > 0 && (
                  <p className="mt-1 text-muted-foreground text-xs">
                    {parsedGate.bullets.length} review {parsedGate.bullets.length === 1 ? "note" : "notes"} in the
                    decision panel
                  </p>
                )}
              </div>
              {onOpenGate && (
                <Button size="sm" variant="outline" className="shrink-0" onClick={onOpenGate}>
                  Review decision
                </Button>
              )}
            </div>
          );
        })()}
      <div data-cursor="scene-primary" className="flex min-w-0 flex-col gap-4">
        {showScene ? (
          components[screen]
        ) : screen === "sources" ? (
          components.sources
        ) : waiting ? null : recorded || paused || ended ? (
          <div className="rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10">
            <RecordedOutcome next={next} />
          </div>
        ) : (
          <div
            role="status"
            aria-label={active ? `Working on ${output}` : `${output} pending`}
            className="flex min-w-0 flex-col gap-3 rounded-xl border border-dashed bg-card/60 p-4"
          >
            <div className="flex items-center gap-2 text-muted-foreground text-xs">
              <span
                aria-hidden
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  active ? "bg-sky-500 motion-safe:animate-pulse" : "bg-muted-foreground/40",
                )}
              />
              <span>{active ? `Building ${output.toLowerCase()}…` : `Waiting for ${output.toLowerCase()}`}</span>
            </div>
            {active ? <PendingLines lines={3} /> : <Bone active={false} className="w-2/3" />}
          </div>
        )}
      </div>
      {agentActivities.length > 0 && (
        <HarnessActivityFeed activities={agentActivities} live={active} title="Agent work" />
      )}
      {decisionRows.length > 0 && (
        <EvidenceDialog
          title="Decisions and assumptions"
          description="Researcher choices and recorded assumptions for this Dataset step."
          actionLabel={`Open decisions and assumptions · ${decisionRows.length}`}
        >
          <DecisionHistory entries={decisionRows} />
        </EvidenceDialog>
      )}
    </div>
  );
}
