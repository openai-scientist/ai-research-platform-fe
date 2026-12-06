"use client";

import type { KeyboardEvent, ReactNode } from "react";

import { cn } from "cn";
import {
  ArrowDown,
  ArrowRight,
  Check,
  CircleCheck,
  CircleDashed,
  Clock,
  LockKeyhole,
  LockKeyholeOpen,
  TriangleAlert,
  X,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import type { ExecutionHypothesis, ExecutionModel, ExecutionRecord } from "./execution-model";

/* ---------- plain words ---------- */

const KIND_WORDS: Record<string, string> = {
  main: "Main test",
  "fork-trim_exposure": "Trimmed exposure",
  "fork-no_adjustment": "No adjustment",
  "fork-wide_adjustment": "Wider adjustment",
  sensitivity: "Sensitivity",
  "negative-control": "Negative control",
  validation: "Outside data",
};

const KIND_ORDER = ["main", "fork-", "sensitivity", "doubt", "negative-control", "validation"];

function spaced(value: string) {
  return value.replaceAll("_", " ").replaceAll("-", " ");
}

function capital(value: string) {
  return value ? value[0].toUpperCase() + value.slice(1) : value;
}

/** The analysis kind of an entry id: the part after the hypothesis id (``H1-fork-no_adjustment`` → ``fork-no_adjustment``). */
export function analysisKind(entryId: string, hypothesisId: string) {
  return entryId.startsWith(`${hypothesisId}-`) ? entryId.slice(hypothesisId.length + 1) : entryId;
}

export function analysisKindWords(kind: string) {
  if (KIND_WORDS[kind]) return KIND_WORDS[kind];
  const doubt = /^doubt-(\d+)$/.exec(kind);
  if (doubt) return doubt[1] === "1" ? "Data doubt" : `Data doubt ${doubt[1]}`;
  if (kind.startsWith("fork-")) return capital(spaced(kind.slice(5)));
  return capital(spaced(kind));
}

function kindRank(kind: string) {
  const index = KIND_ORDER.findIndex((prefix) => kind === prefix || kind.startsWith(prefix));
  return index === -1 ? KIND_ORDER.length : index;
}

export function sortKinds(kinds: Iterable<string>) {
  return [...new Set(kinds)].sort((a, b) => kindRank(a) - kindRank(b) || a.localeCompare(b));
}

const VERDICT_WORDS: Record<string, string> = {
  supported: "Supported",
  not_supported: "Not supported",
  not_tested: "Not tested",
  inconclusive: "Inconclusive",
  falsified: "Falsified",
};

export type VerdictTone = "ok" | "bad" | "warn" | "neutral";

export function verdictTone(verdict: string | null | undefined): VerdictTone {
  const value = (verdict ?? "").toLowerCase();
  if (value === "supported") return "ok";
  if (value === "not_supported" || value === "falsified") return "bad";
  if (value === "inconclusive" || value === "not_tested") return "warn";
  return "neutral";
}

export function verdictWords(verdict: string | null | undefined) {
  const value = (verdict ?? "").toLowerCase();
  return VERDICT_WORDS[value] ?? (value ? capital(spaced(value)) : "Not recorded");
}

const FLAG_WORDS: Record<string, string> = {
  adjustment_dependent: "The answer depends on which columns are adjusted for",
  separation: "Some groups are perfectly separated by the outcome",
  not_converged: "The model fit did not settle",
};

export function flagWords(flag: string) {
  return FLAG_WORDS[flag] ?? capital(spaced(flag));
}

const SNAKE = /\b[a-z][a-z0-9]*_[a-z0-9_]+\b/;

/** A limit written by code for code, cut to what a reader needs: no clause that names a tool, no hypothesis prefix
 * when the limit is listed under its hypothesis, and no snake_case words. */
export function readerLimit(text: string) {
  return text
    .replace(/\s*\([^()]*\)/g, (group) => (SNAKE.test(group) ? "" : group))
    .replace(/;\s*[a-z][a-z0-9]*_[a-z0-9_]+\s+(?:makes|asks|records|sets)\b[^;.]*/g, "")
    .replace(/^\s*H\w*\s*:\s*/, "")
    .replace(/\b([a-z][a-z0-9]*_[a-z0-9_]+)\b/g, (token) => spaced(token))
    .replace(/\s{2,}/g, " ")
    .trim()
    .replace(/^./, (letter) => letter.toUpperCase());
}

export type LimitGroup = { key: string; label: string; items: { text: string; count: number }[] };

/** Limits grouped by the hypothesis they name (``H1: …``), the plan-wide ones first; repeats folded into a count. */
export function groupLimits(texts: readonly string[], hypothesisIds: readonly string[]): LimitGroup[] {
  const groups = new Map<string, Map<string, number>>();
  for (const raw of texts) {
    if (!raw.trim()) continue;
    const prefix = /^\s*(H\w*)\s*:/.exec(raw)?.[1];
    const key = prefix && hypothesisIds.includes(prefix) ? prefix : "plan";
    const text = readerLimit(raw);
    if (!text) continue;
    const items = groups.get(key) ?? new Map<string, number>();
    items.set(text, (items.get(text) ?? 0) + 1);
    groups.set(key, items);
  }
  const order = ["plan", ...hypothesisIds];
  return order.flatMap((key) => {
    const items = groups.get(key);
    if (!items) return [];
    return [
      {
        key,
        label: key === "plan" ? "Whole plan" : key,
        items: [...items.entries()].map(([text, count]) => ({ text, count })),
      },
    ];
  });
}

export function formatNumber(value: number, digits = 3) {
  if (value !== 0 && Math.abs(value) < 10 ** -digits) return value.toExponential(1);
  return new Intl.NumberFormat("en-US", { maximumSignificantDigits: digits }).format(value);
}

export function formatClock(value: string | null | undefined) {
  if (!value) return null;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toLocaleString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    day: "numeric",
    month: "short",
  });
}

export function formatDuration(ms: number) {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)} s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes} min ${Math.round(seconds % 60)} s`;
}

/* ---------- step takeaway ---------- */

export type TakeawayTone = "ok" | "live" | "warn" | "sealed" | "neutral" | "bad";

const TAKEAWAY_ICON: Record<TakeawayTone, ReactNode> = {
  ok: <CircleCheck className="size-5" aria-hidden />,
  live: <Clock className="size-5" aria-hidden />,
  warn: <TriangleAlert className="size-5" aria-hidden />,
  sealed: <LockKeyhole className="size-5" aria-hidden />,
  neutral: <CircleDashed className="size-5" aria-hidden />,
  bad: <X className="size-5" aria-hidden />,
};

const TAKEAWAY_TINT: Record<TakeawayTone, string> = {
  ok: "bg-emerald-600 text-white dark:bg-emerald-500 dark:text-emerald-950",
  live: "bg-sky-600 text-white dark:bg-sky-500 dark:text-sky-950",
  warn: "bg-amber-500 text-amber-950",
  sealed: "bg-foreground text-background",
  neutral: "bg-muted text-foreground",
  bad: "bg-rose-600 text-white dark:bg-rose-500 dark:text-rose-950",
};

export type TakeawayStat = { label: string; value: ReactNode; hint?: string };

/** The one thing a step says, in a sentence, with the few numbers behind it. */
export function StepTakeaway({
  tone,
  title,
  detail,
  stats = [],
  action,
}: {
  tone: TakeawayTone;
  title: ReactNode;
  detail?: ReactNode;
  stats?: readonly TakeawayStat[];
  action?: ReactNode;
}) {
  const reducedMotion = useReducedMotion();
  return (
    <motion.section
      initial={reducedMotion ? false : { opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      aria-label="What this step found"
      className="min-w-0 rounded-xl border border-border bg-card p-4 text-card-foreground shadow-xs sm:p-5"
    >
      <div className="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-start gap-3.5">
          <span className={cn("grid size-9 shrink-0 place-items-center rounded-full", TAKEAWAY_TINT[tone])}>
            {TAKEAWAY_ICON[tone]}
          </span>
          <div className="min-w-0">
            <h3 className="text-pretty font-semibold text-foreground text-lg leading-snug tracking-tight">{title}</h3>
            {detail && <p className="mt-1 max-w-[70ch] text-foreground/75 text-sm leading-relaxed">{detail}</p>}
            {action && <div className="mt-3">{action}</div>}
          </div>
        </div>
        {stats.length > 0 && (
          <dl className="grid shrink-0 grid-cols-2 gap-x-6 gap-y-3 border-border border-t pt-3 sm:flex sm:flex-wrap sm:gap-x-8 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
            {stats.map((stat) => (
              <div key={stat.label} className="min-w-0">
                <dt className="text-foreground/65 text-xs">{stat.label}</dt>
                <dd className="mt-0.5 font-semibold text-foreground text-xl tabular-nums leading-tight">
                  {stat.value}
                </dd>
                {stat.hint && <dd className="text-foreground/60 text-xs">{stat.hint}</dd>}
              </div>
            ))}
          </dl>
        )}
      </div>
    </motion.section>
  );
}

/* ---------- verdict badge ---------- */

const VERDICT_SOLID: Record<VerdictTone, string> = {
  ok: "bg-emerald-600 text-white dark:bg-emerald-500 dark:text-emerald-950",
  bad: "bg-rose-600 text-white dark:bg-rose-500 dark:text-rose-950",
  warn: "bg-amber-400 text-amber-950 dark:bg-amber-400",
  neutral: "bg-muted text-foreground",
};

export function VerdictBadge({ verdict, size = "md" }: { verdict: string | null | undefined; size?: "sm" | "md" }) {
  const tone = verdictTone(verdict);
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md font-semibold",
        size === "md" ? "h-7 px-2.5 text-sm" : "h-6 px-2 text-xs",
        VERDICT_SOLID[tone],
      )}
    >
      {tone === "ok" ? (
        <Check className="size-3.5" aria-hidden />
      ) : tone === "bad" ? (
        <X className="size-3.5" aria-hidden />
      ) : null}
      {verdictWords(verdict)}
    </span>
  );
}

export function HypothesisTag({ id }: { id: string }) {
  return (
    <span className="inline-flex h-6 shrink-0 items-center rounded-md bg-foreground px-1.5 font-mono font-semibold text-background text-xs">
      {id}
    </span>
  );
}

/* ---------- what each analysis changes ---------- */

export type AnalysisVariant = { label: string; change: string };

type Row = Record<string, unknown>;

function objectOf(value: unknown): Row | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Row) : null;
}

function rowsOf(value: unknown): Row[] {
  return Array.isArray(value)
    ? value.flatMap((item) => {
        const row = objectOf(item);
        return row ? [row] : [];
      })
    : [];
}

function textOf(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function listOf(value: unknown) {
  return Array.isArray(value) ? value.flatMap((item) => textOf(item) ?? []) : [];
}

function numberOf(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** The rows a fork keeps, from its program's population rules. */
function populationWords(population: unknown) {
  const parts = rowsOf(population).flatMap((rule) => {
    const variable = textOf(rule.variable);
    if (!variable) return [];
    const levels = listOf(rule.levels);
    if (levels.length) return [`${variable} is ${levels.join(" or ")}`];
    const min = numberOf(rule.min);
    const max = numberOf(rule.max);
    // a lower bound just above zero is how the plan writes "above zero"
    const low = min === null ? null : min > 0 && min < 1e-6 ? "above 0" : `at least ${formatNumber(min, 4)}`;
    const high = max === null ? null : `at most ${formatNumber(max, 4)}`;
    const bound = [low, high].filter(Boolean).join(" and ");
    return bound ? [`${variable} ${bound}`] : [];
  });
  return parts.length ? `Only rows where ${parts.join("; ")}` : null;
}

/** How a fork's held-fixed columns differ from the main test's. */
function adjustmentWords(covariates: readonly string[], main: readonly string[]) {
  if (!covariates.length) return main.length ? "Holds no column fixed" : null;
  const added = covariates.filter((column) => !main.includes(column));
  const dropped = main.filter((column) => !covariates.includes(column));
  if (added.length > 3) return `Holds ${covariates.length} columns fixed`;
  if (added.length) return `Also holds ${added.join(", ")} fixed`;
  if (dropped.length) return `${dropped.join(", ")} no longer held fixed`;
  return null;
}

/** Whether the main program already leaves out the rows holding a code: it reads the code as missing,
 * or drops its rows. The engine's doubt fork then reads with those rows (``_read_as_missing`` in
 * logos_execution), not without them. */
function mainLeavesOut(program: Row, column: string, code: number) {
  const missing = rowsOf(program.missing_codes).some(
    (rule) => textOf(rule.variable) === column && rowsOfNumbers(rule.codes).includes(code),
  );
  const dropped = rowsOf(program.drop_rows).some(
    (rule) => textOf(rule.variable) === column && numberOf(rule.value) === code,
  );
  return missing || dropped;
}

function rowsOfNumbers(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is number => typeof item === "number") : [];
}

const DOUBT_KIND_WORDS: Record<string, (column: string, request: Row, program: Row) => string> = {
  missing_not_at_random: () => "Treats missing cells as missing for a reason",
  suspect_code: (column, request, program) => {
    const code = textOf(request.value);
    if (!code) return `Without the suspect code of ${column}`;
    return mainLeavesOut(program, column, Number(code))
      ? `Keeps rows where ${column} is ${code}, which the main test reads as missing`
      : `Without rows where ${column} is ${code}`;
  },
  extreme_values: (column) => `Without the far values of ${column}`,
  unconfirmed_rule: (column) => `Without rows that break the unconfirmed rule on ${column}`,
};

/** The doubts of one hypothesis in the order the engine runs them: the missing-cell doubts as one
 * analysis, then every other doubt alone (``fork_groups`` in logos_execution). */
function doubtGroups(hypothesis: Row) {
  const requests = rowsOf(hypothesis.sensitivity_requests);
  const missing = requests.filter((request) => request.kind === "missing_not_at_random");
  return [
    ...(missing.length ? [missing] : []),
    ...requests.filter((r) => r.kind !== "missing_not_at_random").map((r) => [r]),
  ];
}

/** For every analysis of the locked plan, its name and the one thing it changes, read from the plan. */
export function analysisVariants(plan: Row | null): Map<string, AnalysisVariant> {
  const variants = new Map<string, AnalysisVariant>();
  const robustness = objectOf(plan?.robustness) ?? {};
  for (const hypothesis of rowsOf(plan?.hypotheses)) {
    const hid = textOf(hypothesis.id);
    const program = objectOf(hypothesis.program);
    if (!hid || !program) continue;
    const held = listOf(program.covariates);
    variants.set(textOf(program.experiment_id) ?? `${hid}-main`, {
      label: "Main test",
      change: held.length ? `Holds ${held.join(", ")} fixed` : "Holds no column fixed",
    });
    const options = objectOf(robustness[hid]);
    for (const fork of rowsOf(options?.forks)) {
      const forkProgram = objectOf(fork.program);
      const entryId = textOf(forkProgram?.experiment_id);
      if (!entryId || !forkProgram) continue;
      const kind = analysisKind(entryId, hid);
      const name = textOf(fork.name);
      const label = KIND_WORDS[kind] ?? (name && !name.includes("_") ? capital(name) : analysisKindWords(kind));
      const stated = textOf(fork.change);
      variants.set(entryId, {
        label,
        change:
          populationWords(forkProgram.population) ??
          adjustmentWords(listOf(forkProgram.covariates), held) ??
          (stated ? readerLimit(stated) : "Changes one choice of the main test"),
      });
    }
    const control = textOf(objectOf(options?.negative_control)?.variable);
    if (control)
      variants.set(`${hid}-negative-control`, {
        label: "Negative control",
        change: `Uses ${control}, which the exposure should not move`,
      });
    variants.set(`${hid}-sensitivity`, {
      label: "Missing-data check",
      change: "Fills in missing cells, then shifts them to find a tipping point",
    });
    variants.set(`${hid}-freedman-lane`, {
      label: "Permutation check",
      change: "Re-tests by shuffling what the held-fixed columns leave unexplained",
    });
    const groups = doubtGroups(hypothesis);
    groups.forEach((group, index) => {
      const first = group[0];
      const column = textOf(first?.column) ?? "a column";
      const words = DOUBT_KIND_WORDS[textOf(first?.kind) ?? ""];
      variants.set(`${hid}-doubt-${index + 1}`, {
        label: groups.length > 1 ? `Data doubt ${index + 1}` : "Data doubt",
        change: words ? words(column, first, program) : `Answers a data doubt about ${column}`,
      });
    });
  }
  return variants;
}

export function variantOf(variants: ReadonlyMap<string, AnalysisVariant>, entryId: string, hypothesisId: string) {
  return (
    variants.get(entryId) ?? {
      label: analysisKindWords(analysisKind(entryId, hypothesisId)),
      change: "",
    }
  );
}

/* ---------- sealed board ---------- */

type CellState = "sealed" | "running" | "started" | "queued";

export type AnalysisCell = { entryId: string; hypothesisId: string; kind: string; state: CellState };

/** Every analysis the run knows of (planned, started or sealed), one cell per hypothesis and kind. */
export function analysisCells(model: ExecutionModel, runningEntry: string | null): AnalysisCell[] {
  const hypothesisIds = model.hypotheses.map((hypothesis) => hypothesis.id);
  const owner = (entryId: string, given?: string | null) =>
    given ?? hypothesisIds.find((id) => entryId === id || entryId.startsWith(`${id}-`)) ?? entryId.split("-")[0];
  const entries = new Map<string, string>();
  for (const program of model.programs) entries.set(program.entryId, owner(program.entryId, program.hypothesisId));
  for (const progress of model.progressEvents)
    entries.set(progress.entryId, owner(progress.entryId, progress.hypothesisId));
  for (const receipt of model.receipts)
    if (!entries.has(receipt.entryId)) entries.set(receipt.entryId, owner(receipt.entryId));
  const sealed = new Set(model.receipts.map((receipt) => receipt.entryId));
  const started = new Set(model.progressEvents.map((progress) => progress.entryId));
  return [...entries.entries()].map(([entryId, hypothesisId]) => ({
    entryId,
    hypothesisId,
    kind: analysisKind(entryId, hypothesisId),
    state: sealed.has(entryId)
      ? "sealed"
      : entryId === runningEntry
        ? "running"
        : started.has(entryId)
          ? "started"
          : "queued",
  }));
}

const TILE_STYLE: Record<CellState, string> = {
  sealed: "bg-foreground text-background",
  running: "bg-sky-600 text-white dark:bg-sky-500 dark:text-sky-950",
  started: "bg-sky-600/10 text-foreground ring-1 ring-sky-600/50 ring-inset dark:ring-sky-400/60",
  queued: "border-2 border-border border-dashed text-foreground/75",
};

function SealTile({
  cell,
  variant,
  sealedAt,
  record,
  note,
  opened,
}: {
  cell: AnalysisCell;
  variant: AnalysisVariant;
  sealedAt: string | null;
  record: ExecutionRecord | null;
  /** What an analysis without a verdict record found, from the bundle's robustness entries. */
  note: string | null;
  opened: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const main = cell.kind === "main";
  // Dark means sealed: the number exists and nobody can read it. Once the results are open a tile
  // turns light and shows what its analysis found.
  const open = opened && cell.state === "sealed";
  const missed = Boolean(record?.state && record.state !== "computed");
  const status = open
    ? `Ran ${sealedAt ?? ""}`.trim()
    : cell.state === "sealed"
      ? `Sealed${sealedAt ? ` ${sealedAt}` : ""}`
      : cell.state === "running"
        ? "Running now"
        : cell.state === "started"
          ? "Started"
          : "Waiting its turn";
  // Once open, the whole tile takes the colour of what its analysis found, never a side stripe.
  const tone: VerdictTone | "missed" | "none" = !open
    ? "none"
    : !record
      ? "neutral"
      : missed
        ? "missed"
        : verdictTone(record.verdict);
  const openStyle = tone === "missed" ? VERDICT_SOLID.warn : tone === "none" ? "" : VERDICT_SOLID[tone];
  return (
    <li
      data-cursor={`prog:${cell.entryId}`}
      className={cn(
        "relative flex min-h-28 min-w-0 flex-col gap-1.5 overflow-hidden rounded-xl p-3",
        open ? openStyle : TILE_STYLE[cell.state],
        main &&
          cell.state === "sealed" &&
          (open
            ? "ring-2 ring-foreground ring-offset-2 ring-offset-background"
            : "ring-2 ring-amber-400 ring-offset-2 ring-offset-background"),
      )}
    >
      <div className="flex min-w-0 items-start justify-between gap-2">
        <span className="min-w-0 font-semibold text-sm leading-snug">{variant.label}</span>
        <span aria-hidden className="shrink-0 pt-0.5">
          {open ? (
            tone === "ok" ? (
              <Check className="size-4" />
            ) : tone === "bad" ? (
              <X className="size-4" />
            ) : (
              <LockKeyholeOpen className="size-4 opacity-80" />
            )
          ) : cell.state === "sealed" ? (
            <LockKeyhole className="size-4" />
          ) : cell.state === "running" ? (
            <span className="block size-2.5 rounded-full bg-current motion-safe:animate-pulse" />
          ) : cell.state === "started" ? (
            <Clock className="size-4" />
          ) : (
            <CircleDashed className="size-4" />
          )}
        </span>
      </div>
      {variant.change && <p className="line-clamp-3 text-xs leading-snug opacity-90">{variant.change}</p>}
      <div className="mt-auto flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pt-1">
        {main && (
          <span
            className={cn(
              "rounded px-1.5 py-px font-semibold text-[10px] uppercase tracking-wide",
              open ? "bg-background text-foreground" : "bg-amber-400 text-amber-950",
            )}
          >
            Decides the verdict
          </span>
        )}
        {open && (
          <span className="font-bold text-sm">
            {!record
              ? (note ?? "No result recorded")
              : missed
                ? `Not computed${record.stateReason ? ` · ${readerLimit(record.stateReason).toLowerCase()}` : ""}`
                : verdictWords(record.verdict)}
          </span>
        )}
        <span className="font-mono text-[11px] tabular-nums opacity-80">{status}</span>
      </div>
      {cell.state === "running" && !reducedMotion && (
        <motion.span
          aria-hidden
          initial={{ left: "-40%" }}
          animate={{ left: "100%" }}
          transition={{ duration: 1.4, ease: "easeInOut", repeat: Number.POSITIVE_INFINITY }}
          className="absolute bottom-0 h-1 w-2/5 rounded-full bg-white/80"
        />
      )}
    </li>
  );
}

/** The analyses as a board of tiles, one row of tiles per hypothesis: dark while sealed, light with
 * what each found once the results are open. */
export function SealedBoard({
  model,
  cells,
  variants,
}: {
  model: ExecutionModel;
  cells: readonly AnalysisCell[];
  variants: ReadonlyMap<string, AnalysisVariant>;
}) {
  const ids = [...new Set([...model.hypotheses.map((h) => h.id), ...cells.map((cell) => cell.hypothesisId)])].filter(
    (id) => cells.some((cell) => cell.hypothesisId === id),
  );
  const sealedAt = new Map(model.receipts.map((receipt) => [receipt.entryId, formatClock(receipt.receivedAt)]));
  const opened = Boolean(model.releasedAt);
  const recordOf = (entryId: string) => model.records.find((record) => record.analysisId === entryId) ?? null;
  const robustness = rowsOf(model.bundle?.robustness);
  // an analysis with no verdict record: its estimate (a data-doubt fork) or its status (the missing-data check)
  const noteOf = (entryId: string, hid: string) => {
    const fork = robustness.find((entry) => textOf(entry.experiment_id) === entryId);
    const estimate = objectOf(fork?.estimate);
    const value = numberOf(estimate?.value);
    if (value !== null) {
      const low = numberOf(estimate?.ci_low);
      const high = numberOf(estimate?.ci_high);
      return `${formatNumber(value)}${low !== null && high !== null ? ` (${formatNumber(low)} to ${formatNumber(high)})` : ""} · no verdict`;
    }
    if (entryId.endsWith("-sensitivity")) {
      const check = robustness.find(
        (entry) => entry.kind === "missing_data_sensitivity" && textOf(entry.hypothesis_id) === hid,
      );
      const status = textOf(check?.status);
      if (status === "not_needed")
        return numberOf(check?.incomplete_share) === 0 ? "Not needed · no missing cells" : "Not needed";
      if (status) return capital(spaced(status));
    }
    return null;
  };
  return (
    <div className="flex min-w-0 flex-col gap-6">
      {ids.map((hid) => {
        const own = cells
          .filter((cell) => cell.hypothesisId === hid)
          .sort((a, b) => kindRank(a.kind) - kindRank(b.kind) || a.kind.localeCompare(b.kind));
        const hypothesis = model.hypotheses.find((item) => item.id === hid);
        const sealed = own.filter((cell) => cell.state === "sealed").length;
        // an analysis counts as computed when it has a computed record, or, with no record, an estimate
        const computed = own.filter((cell) => {
          const record = recordOf(cell.entryId);
          if (record) return record.state === null || record.state === "computed";
          const fork = robustness.find((entry) => textOf(entry.experiment_id) === cell.entryId);
          return numberOf(objectOf(fork?.estimate)?.value) !== null;
        }).length;
        return (
          <section key={hid} aria-label={`Analyses of ${hid}`} className="min-w-0">
            <header className="mb-2.5 flex min-w-0 items-center gap-2.5">
              <HypothesisTag id={hid} />
              {hypothesis && (
                <span className="min-w-0 truncate text-foreground/80 text-sm">
                  {hypothesis.exposure.join(", ")} → {outcomeWords(hypothesis.outcome.join(", "))}
                </span>
              )}
              <span className="ml-auto shrink-0 font-mono text-foreground/75 text-xs tabular-nums">
                {opened ? `${computed}/${own.length} computed` : `${sealed}/${own.length} sealed`}
              </span>
            </header>
            <ol className="grid grid-cols-2 gap-2.5 lg:grid-cols-3">
              {own.map((cell) => (
                <SealTile
                  key={cell.entryId}
                  cell={cell}
                  variant={variantOf(variants, cell.entryId, hid)}
                  sealedAt={sealedAt.get(cell.entryId) ?? null}
                  record={recordOf(cell.entryId)}
                  note={noteOf(cell.entryId, hid)}
                  opened={opened}
                />
              ))}
            </ol>
          </section>
        );
      })}
    </div>
  );
}

/* ---------- the locked test, drawn ---------- */

/** ``Target = Dropout`` → ``Target is Dropout``. */
export function outcomeWords(outcome: string) {
  return outcome.replace(/\s*=\s*/, " is ");
}

/** One hypothesis's test: what changes, how it is tested, what is measured and what is held fixed. */
export function TestDiagram({ hypothesis }: { hypothesis: ExecutionHypothesis }) {
  const method = hypothesis.family ? capital(spaced(hypothesis.family)) : "Method not stated";
  return (
    <div className="min-w-0">
      <div className="grid min-w-0 items-stretch gap-1.5 md:grid-cols-[minmax(0,1fr)_minmax(8.5rem,0.7fr)_minmax(0,1fr)] md:gap-0">
        <div className="min-w-0 rounded-xl border-2 border-sky-600 bg-sky-600/10 p-3 dark:border-sky-400">
          <p className="font-semibold text-[11px] text-sky-800 uppercase tracking-wider dark:text-sky-300">
            What differs
          </p>
          <p className="mt-1 break-words font-semibold text-[15px] text-foreground leading-snug">
            {hypothesis.exposure.join(", ") || "Not stated"}
          </p>
        </div>
        <div className="flex min-w-0 flex-col items-center justify-center gap-1.5 px-2 py-1 md:py-0">
          <span className="max-w-full truncate rounded-full bg-foreground px-2.5 py-0.5 font-semibold text-background text-xs">
            {method}
          </span>
          <span aria-hidden className="hidden w-full items-center md:flex">
            <span className="h-0.5 flex-1 rounded-full bg-foreground/70" />
            <ArrowRight className="-ml-1.5 size-4 text-foreground/80" />
          </span>
          <ArrowDown aria-hidden className="size-4 text-foreground/80 md:hidden" />
        </div>
        <div className="min-w-0 rounded-xl bg-foreground p-3 text-background">
          <p className="font-semibold text-[11px] uppercase tracking-wider opacity-75">What is measured</p>
          <p className="mt-1 break-words font-semibold text-[15px] leading-snug">
            {outcomeWords(hypothesis.outcome.join(", ")) || "Not stated"}
          </p>
          {hypothesis.comparedWith && (
            <p className="mt-1 text-xs leading-snug opacity-85">compared with {hypothesis.comparedWith}</p>
          )}
        </div>
      </div>
      <div className="mt-3 flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
        <span className="mr-1 font-medium text-foreground/75">Held fixed</span>
        {hypothesis.covariates.length ? (
          hypothesis.covariates.map((column) => (
            <span
              key={column}
              className="rounded-md bg-muted px-2 py-0.5 font-medium text-foreground ring-1 ring-border ring-inset"
            >
              {column}
            </span>
          ))
        ) : (
          <span className="text-foreground/75">No column</span>
        )}
      </div>
    </div>
  );
}

/* ---------- lock fingerprints ---------- */

export type Fingerprint = { label: string; value: string; means: string };
export type FingerprintState = "match" | "checking" | "differs" | "missing";

const FINGERPRINT_STATE: Record<FingerprintState, { text: string; className: string; icon: ReactNode }> = {
  match: {
    text: "Matches the lock",
    className: "text-emerald-700 dark:text-emerald-300",
    icon: <CircleCheck className="size-3.5" aria-hidden />,
  },
  checking: {
    text: "Checking…",
    className: "text-sky-800 dark:text-sky-300",
    icon: <span aria-hidden className="size-2 rounded-full bg-current motion-safe:animate-pulse" />,
  },
  differs: {
    text: "See the differences above",
    className: "text-rose-700 dark:text-rose-300",
    icon: <TriangleAlert className="size-3.5" aria-hidden />,
  },
  missing: {
    text: "Not recorded",
    className: "text-foreground/70",
    icon: <CircleDashed className="size-3.5" aria-hidden />,
  },
};

/** The lock's fingerprints as tiles: what each one covers, its code and whether the run matches it. */
export function FingerprintTiles({ items, state }: { items: readonly Fingerprint[]; state: FingerprintState }) {
  const look = FINGERPRINT_STATE[state];
  return (
    <ul className="grid min-w-0 grid-cols-2 gap-2.5 lg:grid-cols-4">
      {items.map((item) => (
        <li key={item.label} className="flex min-w-0 flex-col gap-1 rounded-xl border border-border bg-card p-3">
          <span className="font-semibold text-foreground text-sm">{item.label}</span>
          <span className="text-foreground/70 text-xs leading-snug">{item.means}</span>
          <span className="mt-1 truncate font-mono text-foreground text-xs" title={item.value}>
            {item.value || "—"}
          </span>
          <span className={cn("mt-auto flex items-center gap-1 pt-1 font-medium text-xs", look.className)}>
            {look.icon}
            {look.text}
          </span>
        </li>
      ))}
    </ul>
  );
}

/* ---------- latest agent action ---------- */

/** One line with the agent's latest action while a step is working, in place of a full log. */
export function LatestAction({ model }: { model: ExecutionModel }) {
  const latest = agentActions(model).at(-1);
  if (!latest) return null;
  return (
    <p className="flex min-w-0 items-center gap-2 text-sm" aria-live="polite">
      <span aria-hidden className="size-2 shrink-0 rounded-full bg-sky-600 motion-safe:animate-pulse dark:bg-sky-400" />
      <span className="shrink-0 font-semibold text-foreground">Latest</span>
      <span className="min-w-0 truncate text-foreground/80">
        {latest.text}
        {!latest.ok && " · failed, trying another way"}
      </span>
    </p>
  );
}

/* ---------- forest plot ---------- */

export type ForestRow = { key: string; label: string; record: ExecutionRecord | null; main: boolean };

function niceStep(span: number) {
  const raw = span / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const unit = raw / power;
  return (unit >= 5 ? 10 : unit >= 2 ? 5 : unit >= 1 ? 2 : 1) * power;
}

function computed(record: ExecutionRecord | null): record is ExecutionRecord & {
  estimate: number;
  low: number;
  high: number;
} {
  return Boolean(
    record &&
      record.estimate !== null &&
      record.low !== null &&
      record.high !== null &&
      Number.isFinite(record.estimate) &&
      Number.isFinite(record.low) &&
      Number.isFinite(record.high),
  );
}

const DOT_TONE: Record<VerdictTone, string> = {
  ok: "bg-emerald-600 dark:bg-emerald-400",
  bad: "bg-rose-600 dark:bg-rose-400",
  warn: "bg-amber-500",
  neutral: "bg-foreground",
};

const BAR_TONE: Record<VerdictTone, string> = {
  ok: "bg-emerald-600/80 dark:bg-emerald-400/80",
  bad: "bg-rose-600/80 dark:bg-rose-400/80",
  warn: "bg-amber-500/80",
  neutral: "bg-foreground/60",
};

/** The props that make a forest row a button a reader can pick with the mouse or the keyboard. */
function selectable(key: string, selected: boolean, onSelect: (key: string) => void) {
  return {
    id: `forest-${key}`,
    role: "button" as const,
    tabIndex: 0,
    "aria-pressed": selected,
    onClick: () => onSelect(key),
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      onSelect(key);
    },
  };
}

/** Each analysis of one hypothesis on a shared axis: the dot is the estimate, the bar its 95% interval, the dashed
 * line is no effect and the grey band the effects too small to matter (the plan's SESOI). */
export function ForestPlot({
  rows,
  sesoi,
  metric,
  live,
  domain,
  selectedKey,
  onSelect,
}: {
  rows: readonly ForestRow[];
  sesoi: number | null;
  metric: string | null;
  live: boolean;
  domain?: [number, number];
  /** The row shown as selected; with ``onSelect`` every row can be picked by click or keyboard. */
  selectedKey?: string | null;
  onSelect?(key: string): void;
}) {
  const reducedMotion = useReducedMotion();
  const values = rows.flatMap((row) => (computed(row.record) ? [row.record.low, row.record.high] : []));
  if (!values.length) return null;
  const [lo0, hi0] = domain ?? [Math.min(0, ...values, sesoi ? -sesoi : 0), Math.max(0, ...values, sesoi ? sesoi : 0)];
  const pad = (hi0 - lo0 || 1) * 0.06;
  const lo = lo0 - pad;
  const hi = hi0 + pad;
  const x = (value: number) => ((value - lo) / (hi - lo)) * 100;
  const step = niceStep(hi - lo);
  const ticks: number[] = [];
  for (let tick = Math.ceil(lo / step) * step; tick <= hi + 1e-12; tick += step) ticks.push(Number(tick.toFixed(10)));
  const animate = live && !reducedMotion;

  return (
    <figure className="min-w-0">
      <div className="flex flex-col">
        {rows.map((row, index) => {
          const record = row.record;
          const tone = verdictTone(record?.verdict);
          return (
            <div
              key={row.key}
              data-cursor={record ? `rec:${record.analysisId}` : undefined}
              {...(onSelect ? selectable(row.key, selectedKey === row.key, onSelect) : {})}
              className={cn(
                "grid min-w-0 grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] items-stretch gap-x-3 rounded-md sm:grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)_minmax(0,9rem)]",
                row.main && "bg-muted/70",
                onSelect &&
                  "cursor-pointer outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
                onSelect && selectedKey === row.key && "bg-sky-500/12 ring-2 ring-sky-500/50 hover:bg-sky-500/15",
              )}
            >
              <div className="min-w-0 self-center py-2 pl-2">
                <p
                  className={cn(
                    "line-clamp-2 text-sm leading-snug",
                    row.main ? "font-semibold text-foreground" : "text-foreground/85",
                  )}
                >
                  {row.label}
                </p>
                {computed(record) ? (
                  <p className="font-mono text-foreground/70 text-xs tabular-nums sm:hidden">
                    {formatNumber(record.estimate)} [{formatNumber(record.low)}, {formatNumber(record.high)}]
                  </p>
                ) : null}
              </div>
              <div className="relative min-h-10 min-w-0">
                {sesoi !== null && sesoi > 0 && (
                  <span
                    aria-hidden
                    className="absolute inset-y-0 bg-sky-600/10 dark:bg-sky-400/12"
                    style={{ left: `${x(-sesoi)}%`, width: `${x(sesoi) - x(-sesoi)}%` }}
                  />
                )}
                <span
                  aria-hidden
                  className="absolute inset-y-0 border-foreground/45 border-l border-dashed"
                  style={{ left: `${x(0)}%` }}
                />
                {computed(record) ? (
                  <>
                    <motion.span
                      aria-hidden
                      className={cn("absolute top-1/2 h-1 -translate-y-1/2 rounded-full", BAR_TONE[tone])}
                      style={{ left: `${x(record.low)}%`, width: `${Math.max(0.6, x(record.high) - x(record.low))}%` }}
                      initial={animate ? { scaleX: 0, opacity: 0 } : false}
                      animate={{ scaleX: 1, opacity: 1 }}
                      transition={{ duration: 0.5, delay: animate ? index * 0.06 : 0 }}
                    />
                    <motion.span
                      aria-hidden
                      className={cn(
                        "absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card",
                        row.main ? "size-3.5" : "size-2.5",
                        DOT_TONE[tone],
                      )}
                      style={{ left: `${x(record.estimate)}%` }}
                      initial={animate ? { scale: 0 } : false}
                      animate={{ scale: 1 }}
                      transition={{
                        delay: animate ? 0.3 + index * 0.06 : 0,
                        type: "spring",
                        stiffness: 420,
                        damping: 22,
                      }}
                    />
                    <span className="sr-only">
                      {row.label}: {formatNumber(record.estimate)}, 95% interval {formatNumber(record.low)} to{" "}
                      {formatNumber(record.high)}, {verdictWords(record.verdict)}
                    </span>
                  </>
                ) : (
                  <span className="absolute inset-y-0 left-2 flex items-center text-foreground/65 text-xs italic">
                    {record?.state === "not_computed" || record ? "Not computed" : "No result yet"}
                    {record?.stateReason ? ` · ${spaced(record.stateReason)}` : ""}
                  </span>
                )}
              </div>
              <p className="hidden self-center truncate pr-2 text-right font-mono text-foreground/80 text-xs tabular-nums sm:block">
                {computed(record)
                  ? `${formatNumber(record.estimate)} [${formatNumber(record.low)}, ${formatNumber(record.high)}]`
                  : ""}
              </p>
            </div>
          );
        })}
      </div>
      <div className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] gap-x-3 sm:grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)_minmax(0,9rem)]">
        <span />
        <div className="relative mt-1 h-5 border-foreground/25 border-t">
          {ticks
            .filter((tick) => x(tick) > 4 && x(tick) < 96)
            .map((tick) => (
              <span
                key={tick}
                className="absolute top-1 -translate-x-1/2 font-mono text-[11px] text-foreground/65 tabular-nums"
                style={{ left: `${x(tick)}%` }}
              >
                {formatNumber(tick, 2)}
              </span>
            ))}
        </div>
      </div>
      <figcaption className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-foreground/70 text-xs">
        <span>{metric ? capital(spaced(metric)) : "Estimate"} with 95% interval</span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-3 border-foreground/45 border-l border-dashed" />
          No effect
        </span>
        {sesoi !== null && sesoi > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-3 w-4 rounded-sm bg-sky-600/20 dark:bg-sky-400/25" />
            Too small to matter (±{formatNumber(sesoi)})
          </span>
        )}
      </figcaption>
    </figure>
  );
}

/* ---------- agent actions ---------- */

const TOOL_WORDS: Record<string, string> = {
  read_object: "Read",
  evidence_state: "Check the evidence state",
  power: "Check the power",
  interpret: "Write the reading of the results",
  record_finding: "Record a finding",
  run_program: "Run an analysis",
  rerun: "Re-run an analysis",
  accept_claim: "Ask you to accept the claim",
  unseal: "Ask you to open the results",
};

function toolArg(rawArgs: unknown, key: string) {
  if (typeof rawArgs === "string") {
    try {
      const parsed = JSON.parse(rawArgs) as Record<string, unknown>;
      return typeof parsed[key] === "string" ? (parsed[key] as string) : null;
    } catch {
      return null;
    }
  }
  if (rawArgs && typeof rawArgs === "object") {
    const value = (rawArgs as Record<string, unknown>)[key];
    return typeof value === "string" ? value : null;
  }
  return null;
}

export type AgentAction = { key: string; text: string; ok: boolean; ms: number | null; seq: number };

/** The agent's tool calls between two event numbers, in plain words. */
export function agentActions(model: ExecutionModel, after = -1, before = Number.POSITIVE_INFINITY): AgentAction[] {
  return model.stageEvents.flatMap((event) => {
    if (event.type !== "execution.agent.tool" || event.seq <= after || event.seq >= before) return [];
    const payload = event.payload ?? {};
    const tool = typeof payload.tool === "string" ? payload.tool : "";
    if (!tool) return [];
    const name = toolArg(payload.args, "name");
    const hypothesis = toolArg(payload.args, "hypothesis_id");
    const verb = TOOL_WORDS[tool] ?? capital(spaced(tool));
    const object = tool === "read_object" && name ? `the ${spaced(name)}` : null;
    const text = [verb, object, hypothesis ? `for ${hypothesis}` : null].filter(Boolean).join(" ");
    return [
      {
        key: `tool-${event.seq}`,
        text,
        ok: payload.ok !== false,
        ms: typeof payload.ms === "number" ? payload.ms : null,
        seq: event.seq,
      },
    ];
  });
}
