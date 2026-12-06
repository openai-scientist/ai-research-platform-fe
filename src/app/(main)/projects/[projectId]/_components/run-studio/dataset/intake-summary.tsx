"use client";

import { cn } from "cn";

import { type DatasetActivity, number, record, string } from "@/lib/run-stream/dataset-model";

import { SUMMARY_TILE, SUMMARY_TILE_TEXT } from "../scenes/step-summary";
import { Icon, M, WorkOrb } from "../writing/lib";
import { Card, StateMark } from "../writing/scenes-gather";
import type { TableProgress } from "./live-data-table";
import type { ScreeningProgress } from "./screening-scene";
import type { DatasetArtifacts } from "./use-artifacts";

/* The intake at a glance, as the writing stage opens each of its stages: what code is doing now, the counts as they
   climb, and one tile per step in the order the run did them, each with what it came to and how long it took. The
   times are the run's own (its spans and scans); the tiles follow the replay of the table below. */

type TileState = "wait" | "now" | "ok" | "warn";
type Tile = { key: string; name: string; state: TileState; label: string; target: string };

const fmt = new Intl.NumberFormat("en-US");
const duration = (ms?: number) => {
  if (ms === undefined) return undefined;
  if (ms < 1000) return `${Math.max(1, Math.round(ms))} ms`;
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
};
const join = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(" · ");

/** The time of the newest prelude span of this name. */
function spanMs(events: DatasetActivity[], name: string) {
  for (let i = events.length - 1; i >= 0; i--) {
    const payload = record(events[i].source?.payload);
    if (events[i].type === "dataset.span" && payload.kind === "prelude" && payload.name === name)
      return number(payload.ms);
  }
  return undefined;
}

/** From a scan's start to its end, on the events' own timestamps. */
function scanMs(events: DatasetActivity[], task: string) {
  let start: number | undefined;
  let end: number | undefined;
  for (const event of events) {
    const payload = record(event.source?.payload);
    if (event.type !== "dataset.scan" || payload.task !== task) continue;
    const at = Date.parse(event.timestamp);
    if (payload.state === "running") start = at;
    if (payload.state === "completed") end = at;
  }
  return start !== undefined && end !== undefined && end >= start ? end - start : undefined;
}

/** The model writing what the columns mean: its newest run, still going or done, with its seconds. */
function meanings(events: DatasetActivity[]) {
  for (let i = events.length - 1; i >= 0; i--) {
    const payload = record(events[i].source?.payload);
    if (events[i].type === "dataset.progress" && payload.task === "describing")
      return { running: payload.state === "running", seconds: number(payload.seconds) };
  }
  return undefined;
}

export function IntakeSummary({
  artifacts,
  events,
  table,
  screening,
  tableDone,
  screeningDone,
  onOpenRisks,
}: {
  artifacts: DatasetArtifacts;
  events: DatasetActivity[];
  table: TableProgress | null;
  screening: ScreeningProgress | null;
  tableDone: boolean;
  screeningDone: boolean;
  /** Opens the list of the risks the screening found, beside the table. */
  onOpenRisks?: () => void;
}) {
  const sources = Array.isArray(artifacts.snapshot.sources) ? artifacts.snapshot.sources.map(record) : [];
  const primary = sources.find((entry) => entry.role === "primary") ?? sources[0];
  const rows = number(primary?.rows ?? artifacts.card.n_rows);
  const columns = table?.total ?? number(primary?.columns) ?? 0;
  const parts = record(record(artifacts.snapshot.split).parts);
  const split = ["exploration", "confirmation", "reserve"]
    .map((key) => number(parts[key]))
    .filter((n): n is number => n !== undefined && n > 0);
  const splitWords = ["exploration", "confirmation", "reserve"]
    .flatMap((key) => {
      const n = number(parts[key]);
      return n ? [`${fmt.format(n)} ${key}`] : [];
    })
    .join(", ");

  const phase = table?.phase ?? "idle";
  const tableRunning = !tableDone && phase !== "idle";
  const screeningRunning = Boolean(screening?.running);
  const model = meanings(events);
  const profileMs = scanMs(events, "profile");
  const missingMs = spanMs(events, "missingness");

  const order = ["reading", "scanning", "splitting"] as const;
  const at = tableDone ? order.length : order.indexOf(phase as (typeof order)[number]);
  const tableTile = (i: number): TileState => (at > i ? "ok" : at === i && tableRunning ? "now" : "wait");
  let screenState: TileState = "wait";
  if (screeningDone || (tableDone && !screeningRunning && screening && screening.checked >= screening.total))
    screenState = (screening?.major ?? 0) > 0 ? "warn" : "ok";
  else if (screeningRunning) screenState = "now";
  // the meanings the model wrote are in the dictionary even when its progress events belong to another screen
  const dictionary = Array.isArray(artifacts.snapshot.dictionary) ? artifacts.snapshot.dictionary.map(record) : [];
  const meant = dictionary.filter((entry) => string(entry.meaning)).length;
  let modelState: TileState = "wait";
  if (model?.running) modelState = "now";
  else if (model || meant > 0) modelState = "ok";

  const tiles: Tile[] = [
    {
      key: "read",
      name: "Read the CSV",
      state: tableTile(0),
      label:
        tableTile(0) === "ok"
          ? join(rows !== undefined ? `${fmt.format(rows)} rows` : undefined, duration(spanMs(events, "read")))
          : tableTile(0) === "now"
            ? "Reading…"
            : "Not read yet",
      target: "[data-intake-table]",
    },
    {
      key: "profile",
      name: "Profile columns",
      state: tableTile(1),
      label:
        tableTile(1) === "ok"
          ? join(
              table?.blankColumns ? `${table.blankColumns} with blanks` : "no blank cells",
              duration(
                profileMs !== undefined || missingMs !== undefined ? (profileMs ?? 0) + (missingMs ?? 0) : undefined,
              ),
            )
          : tableTile(1) === "now"
            ? `${table?.profiled ?? 0} of ${columns}`
            : "Not profiled yet",
      target: "[data-intake-table]",
    },
    {
      key: "split",
      name: "Seal the row split",
      state: tableTile(2),
      label:
        tableTile(2) === "ok"
          ? join(
              split.length ? split.map((n) => fmt.format(n)).join(" / ") : "sealed",
              duration(spanMs(events, "split")),
            )
          : tableTile(2) === "now"
            ? "Sealing…"
            : "Not drawn yet",
      target: "[data-intake-table]",
    },
    {
      key: "screen",
      name: "Screen for risks",
      state: screenState,
      label:
        screenState === "ok" || screenState === "warn"
          ? join(
              `${screening?.major ?? 0} major · ${screening?.minor ?? 0} minor`,
              duration(scanMs(events, "screening")),
            )
          : screenState === "now"
            ? `${screening?.checked ?? 0} of ${screening?.total ?? 0} checks`
            : "Not run yet",
      target: "[data-intake-screening]",
    },
    {
      key: "meanings",
      name: "Write column meanings",
      state: modelState,
      label:
        modelState === "now"
          ? `Model · ${model?.seconds ?? 0} s so far`
          : modelState === "ok"
            ? join(
                meant > 0 ? `${meant} of ${columns} columns` : "Model",
                model?.seconds !== undefined ? `${model.seconds} s` : undefined,
              )
            : "Model · not started",
      target: "[data-intake-table]",
    },
  ];

  const allDone = tiles.every((tile) => tile.state === "ok" || tile.state === "warn");
  const working = tiles.some((tile) => tile.state === "now");
  const filename = string(primary?.filename) ?? "the table";
  const major = screening?.major ?? 0;
  const minor = screening?.minor ?? 0;
  const shown = screeningDone || screeningRunning;
  let title = `Reading ${filename} and screening it for risks`;
  if (allDone)
    title = `Table read: ${rows !== undefined ? `${fmt.format(rows)} rows × ` : ""}${columns} columns, ${
      major ? `${major} major ${major === 1 ? "risk" : "risks"} to settle` : "no major risk"
    }`;
  let line = "Starts when the run reads the table.";
  if (tableRunning && table?.line) line = table.line;
  else if (screeningRunning) line = screening?.current ? `Check: ${screening.current}` : "Running the screening checks";
  else if (modelState === "now") line = "A model is writing what each column means; the table above is final.";
  else if (allDone)
    line = [
      table?.blankColumns ? `${table.blankColumns} columns have blank cells.` : "No blank cells.",
      splitWords ? `Split sealed before anyone looks: ${splitWords} rows.` : "",
    ]
      .filter(Boolean)
      .join(" ");

  const counts = [
    ["Columns", `${tableDone ? columns : (table?.profiled ?? 0)}/${columns}`, (table?.profiled ?? 0) > 0, "", "w-16"],
    ["Checks", `${screening?.checked ?? 0}/${screening?.total ?? 0}`, (screening?.checked ?? 0) > 0, "", "w-16"],
    ["Major", String(shown ? major : 0), shown && major > 0, "text-amber-700 dark:text-amber-400", "w-12"],
    ["Minor", String(shown ? minor : 0), shown && minor > 0, "", "w-12"],
  ] as const;

  const pick = (selector: string) =>
    document.querySelector(selector)?.scrollIntoView({ block: "start", behavior: "smooth" });

  return (
    <Card className="flex flex-col gap-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
        <span className="grid size-10 shrink-0 place-items-center">
          {allDone ? (
            <Icon n="circleCheck" className="size-7 text-emerald-700 dark:text-emerald-400" />
          ) : working ? (
            <WorkOrb state="working" size={32} />
          ) : (
            <Icon n="list" className="size-6 text-muted-foreground" />
          )}
        </span>
        <div className="min-w-0 flex-1 basis-64">
          <h3 className="text-balance font-semibold text-[17px] tracking-tight">{title}</h3>
          <M
            as="p"
            key={line}
            in="fade"
            dur={200}
            className={cn(
              "mt-0.5 text-[13px]",
              working ? "truncate text-foreground" : "text-pretty text-muted-foreground",
            )}
          >
            {line}
          </M>
        </div>
        <dl className="flex gap-4">
          {counts.map(([label, value, on, tone, width]) => (
            <div key={label} className={cn("flex flex-col", width)}>
              <dt className="text-muted-foreground text-xs">{label}</dt>
              <dd
                className={cn(
                  "font-semibold text-[22px] tabular-nums leading-tight",
                  on ? tone : "text-muted-foreground",
                )}
              >
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {tiles.map((tile, i) => (
          <li key={tile.key} className={cn(i === tiles.length - 1 && "max-sm:col-span-2")}>
            <button
              type="button"
              onClick={() => (tile.key === "screen" && onOpenRisks ? onOpenRisks() : pick(tile.target))}
              aria-label={`${tile.name}: ${tile.label}`}
              className={cn(
                "flex h-full w-full min-w-0 flex-col gap-2 rounded-lg p-2.5 text-left outline-none ring-1 ring-inset transition-[background-color,box-shadow] duration-500 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                SUMMARY_TILE[tile.state],
              )}
            >
              <span className="flex items-center justify-between">
                <span className="font-medium text-[11px] text-foreground/60 tabular-nums">{i + 1}</span>
                <StateMark k={tile.state} />
              </span>
              <span className="min-w-0">
                <b className="block truncate font-semibold text-[13px] text-foreground">{tile.name}</b>
                <span className={cn("block truncate text-xs", SUMMARY_TILE_TEXT[tile.state])}>{tile.label}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
