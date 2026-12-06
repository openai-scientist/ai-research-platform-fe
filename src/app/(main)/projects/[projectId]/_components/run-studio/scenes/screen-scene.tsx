"use client";

import { Fragment, useEffect, useRef, useState } from "react";

import { cn } from "cn";
import { Check, ChevronDown, ChevronRight, Search, TriangleAlert, X } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { RejectedPaper, ScreenEligibility, ScreenFlow, ShortlistPaper } from "@/lib/run-stream/contract";
import type { ScreenContent } from "@/lib/run-stream/run-state";

import { AgentCursor, launchFlight } from "../run-bits";
import { useReveal, useWorkspace } from "../workspace-context";
import { ProgressBarRow } from "./harness-live-panel";
import { Bone, Bones, Pane, Placeholder } from "./scene-ui";
import { fmt, plural, StepSummary, type SummaryTile, scrollTo, type TileState, useStep } from "./step-summary";

const W = 420;
const H = 290;
const PAD = { l: 34, r: 12, t: 12, b: 34 };
const px = (v: number) => PAD.l + v * (W - PAD.l - PAD.r);
const py = (v: number) => H - PAD.b - v * (H - PAD.t - PAD.b);

/** Rejected papers shown before "Show all". */
const REJECTED_SHOWN = 6;
/** Papers shown per page in the unified screening list. */
const SCREEN_PAGE_SIZE = 12;

const eligibilityReasons: Record<string, string> = {
  wrong_population: "Studies a different group of people",
  wrong_exposure: "Not about the exposure",
  wrong_outcome: "Not about the outcome",
  wrong_comparator: "No matching comparison",
  wrong_design: "Study design breaks a rule",
  duplicate: "Same paper as another",
  not_empirical: "Not an empirical study",
  no_quantitative_evidence: "No numbers to compare",
  no_abstract: "No abstract to read",
  out_of_date_range: "Outside the publication years",
  language: "Not in a language the review reads",
  retracted: "Retracted",
  researcher: "Left out by you",
};

/** The screening's confidence in its own decision, 0 to 1, as "97% sure". */
export const sure = (score: number) => `${Math.round(score * 100)}% sure`;

/** Below this the screening was unsure of its own decision: the rows your check is most likely to change. */
const UNSURE_BELOW = 0.5;

/** How sure the screening was; an unsure decision stands out in amber, the rest stay quiet. */
function Certainty({ score }: { score: number }) {
  const unsure = score < UNSURE_BELOW;
  return (
    <span
      title="How sure the screening was of this decision"
      className={cn(
        "whitespace-nowrap tabular-nums",
        unsure
          ? "rounded-full bg-amber-500/15 px-2 py-px font-medium text-amber-800 dark:text-amber-300"
          : "text-muted-foreground",
      )}
    >
      {sure(score)}
      {unsure && " · unsure"}
    </span>
  );
}

export function humanReason(reason: string) {
  return eligibilityReasons[reason] ?? reason.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

const bars = (data: ScreenContent) =>
  typeof data.criteria?.relevanceMin === "number" && typeof data.criteria.qualityMin === "number"
    ? { rMin: data.criteria.relevanceMin, qMin: data.criteria.qualityMin }
    : null;

/**
 * Papers the reviewer rejected, each with a reason. Papers ranked below the shortlist cut, set aside before
 * scoring, or never scored are not rejections.
 */
function rejectedPapers(data: ScreenContent) {
  return data.rejected.filter((paper) => (paper.decision ?? "rejected") === "rejected");
}

/**
 * Rejected although their scores fit, inside the keep zone, for a reason such as the right words in the wrong
 * field. Every rejected paper is red; these are the ones drawn full size and labelled.
 */
function wrongField(data: ScreenContent) {
  const thresholds = bars(data);
  if (!thresholds) return [];
  const { rMin, qMin } = thresholds;
  const scores = new Map(data.points.map((p) => [p.id, p]));
  return rejectedPapers(data).filter((paper) => {
    const point = scores.get(paper.id);
    return !!point && point.relevance >= rMin && point.quality >= qMin;
  });
}

/** The shared word of the wrong-field paper under the pointer, placed by its dot. Labels kept up all the time cover
 * the points around them. */
function labelled(data: ScreenContent, hover: string | null) {
  const paper = hover ? wrongField(data).find((p) => p.id === hover && p.false_friend) : undefined;
  const point = paper && data.points.find((p) => p.id === paper.id);
  return paper && point ? [{ paper, x: px(point.relevance), y: py(point.quality) }] : [];
}

function cleanRuleText(rule: string) {
  return rule.replace(
    /^(include|exclude)\s*:\s*\1\b/i,
    (_, word: string) => `${word[0].toUpperCase()}${word.slice(1).toLowerCase()}:`,
  );
}

function EligibilityItem({ paper }: { paper: ScreenEligibility }) {
  const yearText = paper.year ? String(paper.year) : "";
  const showYear = Boolean(yearText && !(paper.citation && paper.citation.includes(yearText)));
  const metaParts = [paper.citation?.trim(), paper.venue?.trim(), showYear ? yearText : null].filter(Boolean);
  return (
    <li className="flex min-w-0 flex-col gap-1.5 border-b py-2.5 last:border-b-0">
      <div className="flex min-w-0 items-start gap-2">
        {paper.included ? (
          <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-700" />
        ) : (
          <X className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
        )}
        <div className="min-w-0 flex-1">
          <b className="block truncate text-sm font-medium">{paper.title || paper.id}</b>
          {metaParts.length > 0 && (
            <span className="block truncate text-xs text-muted-foreground">{metaParts.join(" · ")}</span>
          )}
        </div>
        <span
          className={cn(
            "shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium",
            paper.included
              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "bg-muted text-muted-foreground",
          )}
        >
          {paper.included ? "Kept" : "Left out"}
        </span>
      </div>
      <div className="ml-5.5 flex max-w-[80ch] flex-wrap items-baseline gap-x-3 gap-y-1 text-xs">
        {paper.reason && (
          <span className={paper.included ? "text-foreground" : "text-muted-foreground"}>
            {humanReason(paper.reason)}
          </span>
        )}
        {paper.by === "researcher" ? (
          <span className="font-medium text-amber-700 dark:text-amber-300">Your decision, against the screener</span>
        ) : (
          <Certainty score={paper.score} />
        )}
      </div>
    </li>
  );
}

function Scatter({
  data,
  hover,
  live,
  removed,
}: {
  data: ScreenContent;
  hover: string | null;
  live: boolean;
  /** Papers taken off the shortlist, including those picked while you edit it. */
  removed: string[];
}) {
  const kept = new Set(data.kept.map((p) => p.id));
  const rejected = new Set(wrongField(data).map((p) => p.id));
  const rejectedLow = new Set(rejectedPapers(data).map((p) => p.id));
  // Cleared both bars but ranked below the papers kept for reading: in the zone, but not what it is about.
  const cut = new Set(data.rejected.filter((p) => p.decision === "below_cutoff").map((p) => p.id));
  const dropped = new Set(removed);
  const { rMin, qMin } = bars(data) ?? { rMin: 0.6, qMin: 0.6 };
  const firstNew = useRef(data.points.length);
  useEffect(() => {
    firstNew.current = data.points.length;
  });
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-auto w-full"
      role="img"
      aria-label="Relevance and quality of every paper"
    >
      <rect
        x={px(rMin)}
        y={py(1)}
        width={px(1) - px(rMin)}
        height={py(qMin) - py(1)}
        rx={6}
        className="fill-emerald-500/8 stroke-emerald-500/40"
        strokeDasharray="3 3"
      />
      <text
        x={px(1) - 6}
        y={py(1) + 13}
        textAnchor="end"
        className="fill-emerald-700 font-semibold text-[9px] dark:fill-emerald-300"
      >
        keep zone
      </text>
      <text
        x={px(rMin)}
        y={py(0) - 4}
        textAnchor="middle"
        className="fill-emerald-700/80 font-mono text-[7.5px] dark:fill-emerald-300/80"
      >
        ≥ {rMin}
      </text>
      <line
        x1={px(rMin)}
        x2={px(rMin)}
        y1={py(qMin)}
        y2={py(0) - 12}
        className="stroke-emerald-500/30"
        strokeDasharray="2 3"
      />
      <line
        x1={PAD.l}
        x2={px(rMin)}
        y1={py(qMin)}
        y2={py(qMin)}
        className="stroke-emerald-500/30"
        strokeDasharray="2 3"
      />
      <text
        x={PAD.l + 4}
        y={py(qMin) - 3}
        className="fill-emerald-700/80 font-mono text-[7.5px] dark:fill-emerald-300/80"
      >
        quality ≥ {qMin}
      </text>
      <line x1={PAD.l} x2={W - PAD.r} y1={H - PAD.b} y2={H - PAD.b} className="stroke-border" />
      <line x1={PAD.l} x2={PAD.l} y1={PAD.t} y2={H - PAD.b} className="stroke-border" />
      {[0, 0.25, 0.5, 0.75, 1].map((t) => (
        <Fragment key={t}>
          <text x={px(t)} y={H - PAD.b + 13} textAnchor="middle" className="fill-muted-foreground font-mono text-[8px]">
            {t}
          </text>
          <text x={PAD.l - 6} y={py(t) + 3} textAnchor="end" className="fill-muted-foreground font-mono text-[8px]">
            {t}
          </text>
        </Fragment>
      ))}
      <text x={(PAD.l + W - PAD.r) / 2} y={H - 4} textAnchor="middle" className="fill-muted-foreground text-[9px]">
        Relevance to the sub-questions →
      </text>
      <text
        x={10}
        y={(PAD.t + H - PAD.b) / 2}
        textAnchor="middle"
        transform={`rotate(-90 10 ${(PAD.t + H - PAD.b) / 2})`}
        className="fill-muted-foreground text-[9px]"
      >
        Quality →
      </text>
      {data.points.map((p, i) => {
        const isKept = kept.has(p.id);
        const isRejected = rejected.has(p.id);
        const isCut = cut.has(p.id) && !isKept;
        const isLow = rejectedLow.has(p.id) && !isRejected;
        const inZone = p.relevance >= rMin && p.quality >= qMin;
        const fresh = live && i >= firstNew.current;
        const r = hover === p.id ? 6.5 : isKept || isRejected ? 4.2 : isCut ? 2.6 : 3;
        return (
          <motion.circle
            key={p.id}
            data-point={p.id}
            cx={px(p.relevance)}
            cy={py(p.quality)}
            initial={fresh ? { r: 0, opacity: 0 } : false}
            animate={{ r, opacity: 1 }}
            transition={{ delay: fresh ? (i % 24) * 0.012 : 0, type: "spring", stiffness: 400, damping: 20 }}
            className={cn(
              "transition-colors duration-500",
              isKept && !dropped.has(p.id) && "fill-emerald-500 stroke-card",
              isKept && dropped.has(p.id) && "fill-card stroke-amber-500",
              isRejected && "fill-rose-500 stroke-card",
              isCut && "fill-card stroke-emerald-600/45",
              isLow && "fill-rose-500/45",
              !isKept &&
                !isRejected &&
                !isCut &&
                !isLow &&
                (inZone ? "fill-foreground/70" : "fill-muted-foreground/30"),
            )}
            strokeWidth={isKept && dropped.has(p.id) ? 1.6 : 1.2}
          />
        );
      })}
      {labelled(data, hover).map(({ paper: p, x, y }) => {
        // A label left of a point near the left edge would run off the chart, so it goes on the right.
        const left = x > W / 2;
        const word = p.false_friend.length > 24 ? `${p.false_friend.slice(0, 23)}…` : p.false_friend;
        return (
          <motion.g key={p.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="pointer-events-none">
            <text
              x={left ? x - 7 : x + 7}
              y={y + 3}
              textAnchor={left ? "end" : "start"}
              paintOrder="stroke"
              strokeWidth={3}
              strokeLinejoin="round"
              className="fill-rose-700 stroke-card font-semibold text-[8.5px] dark:fill-rose-300"
            >
              “{word}”
            </text>
          </motion.g>
        );
      })}
    </svg>
  );
}

function Score({ label, value }: { label: string; value: number }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <span className="relative h-1.5 w-12 rounded-full bg-muted">
        <motion.i
          className="absolute inset-y-0 left-0 rounded-full bg-foreground/70"
          initial={{ width: 0 }}
          animate={{ width: `${value * 100}%` }}
          transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
        />
      </span>
      <span className="font-mono text-[10.5px] tabular-nums">{value.toFixed(2)}</span>
    </span>
  );
}

function ShortlistItem({
  paper,
  dropped,
  editing,
  live,
  singleScore = false,
  onHover,
  onToggle,
}: {
  paper: ShortlistPaper;
  dropped: boolean;
  editing: boolean;
  live: boolean;
  /** Current Logos screening uses a single eligibility score rather than separate relevance and quality scores. */
  singleScore?: boolean;
  onHover(id: string | null): void;
  onToggle(): void;
}) {
  return (
    <motion.li
      data-paper={paper.id}
      data-cursor={`paper:${paper.id}`}
      initial={live ? { opacity: 0, y: 8 } : false}
      animate={{ opacity: dropped ? 0.5 : 1, y: 0 }}
      transition={{ duration: 0.35 }}
      onMouseEnter={() => onHover(paper.id)}
      onMouseLeave={() => onHover(null)}
      onClick={editing ? onToggle : undefined}
      onKeyDown={editing ? (e) => (e.key === "Enter" || e.key === " ") && onToggle() : undefined}
      role={editing ? "button" : undefined}
      tabIndex={editing ? 0 : undefined}
      aria-pressed={editing ? dropped : undefined}
      className={cn(
        "grid grid-cols-[16px_minmax(0,1fr)] gap-x-2.5 gap-y-1 border-b py-3 last:border-0",
        editing && "cursor-pointer rounded-lg px-2 hover:bg-muted/70",
      )}
    >
      {dropped ? (
        <X aria-hidden className="mt-0.5 size-4 text-amber-700 dark:text-amber-300" />
      ) : (
        <Check aria-hidden className="mt-0.5 size-4 text-emerald-700 dark:text-emerald-400" />
      )}
      <span className="flex min-w-0 max-w-[80ch] flex-col gap-1">
        <b
          className={cn("line-clamp-2 font-medium text-sm leading-snug", dropped && "line-through")}
          title={paper.title}
        >
          {paper.title || paper.citation}
        </b>
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-muted-foreground text-xs">
          <span className="min-w-0 truncate">
            {paper.citation}
            {paper.venue?.trim() ? (
              <>
                {" · "}
                <i>{paper.venue.trim()}</i>
              </>
            ) : null}
            {paper.year && !paper.citation?.includes(String(paper.year)) ? ` · ${paper.year}` : ""}
          </span>
          {paper.seminal && (
            <span
              title="Kept despite its age, because the field is built on it"
              className="rounded-full bg-amber-500/15 px-2 py-px font-medium text-[10.5px] text-amber-800 dark:text-amber-300"
            >
              Seminal
            </span>
          )}
          {dropped && <span className="font-semibold text-amber-800 dark:text-amber-300">Removed by you</span>}
        </span>
        <span className="text-[13px] leading-relaxed">
          <span className="text-muted-foreground">Kept because </span>
          {paper.reason.charAt(0).toLowerCase() + paper.reason.slice(1)}
        </span>
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-muted-foreground tabular-nums">
          {singleScore && paper.relevance === paper.quality ? (
            <Certainty score={paper.relevance} />
          ) : (
            <>
              <Score label="Relevance" value={paper.relevance} />
              <Score label="Quality" value={paper.quality} />
            </>
          )}
          {paper.citations > 0 && <span>· {paper.citations.toLocaleString("en-US")} citations</span>}
          {paper.source?.trim() && <span>· via {paper.source.trim()}</span>}
          {paper.doi && !editing && (
            <>
              <span aria-hidden>·</span>
              <a
                href={`https://doi.org/${paper.doi}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="font-medium text-cyan-700 underline-offset-2 hover:underline dark:text-cyan-300"
              >
                Open DOI
              </a>
            </>
          )}
        </span>
      </span>
    </motion.li>
  );
}

/** Rows held for the shortlist before any paper is kept. */
const FRAME_ROWS = 3;

function PendingPaper({ index, active }: { index: number; active: boolean }) {
  return (
    <li aria-hidden className="grid grid-cols-[20px_minmax(0,1fr)] gap-x-2.5 border-b py-2.5 last:border-0">
      <span className="pt-px font-mono text-[11px] text-muted-foreground tabular-nums">
        {String(index + 1).padStart(2, "0")}
      </span>
      <span className="flex min-w-0 flex-col gap-2 pt-1">
        <Bone active={active} className="w-2/5" />
        <Bone active={active} className="h-2 w-4/5" />
        <Bone active={active} className="h-2 w-3/5" />
      </span>
    </li>
  );
}

function RejectedItem({
  paper,
  live,
  onHover,
}: {
  paper: RejectedPaper;
  live: boolean;
  onHover(id: string | null): void;
}) {
  const word = paper.false_friend.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = word ? paper.title.split(new RegExp(`(${word})`, "i")) : [paper.title];
  return (
    <motion.li
      data-cursor={`rejected:${paper.id}`}
      onMouseEnter={() => onHover(paper.id)}
      onMouseLeave={() => onHover(null)}
      initial={live ? { opacity: 0, x: -8 } : false}
      animate={{ opacity: 1, x: 0 }}
      className="grid grid-cols-[18px_minmax(0,1fr)] gap-2 rounded-lg bg-rose-500/6 px-2.5 py-2 text-xs"
    >
      <X className="mt-0.5 size-3.5 text-rose-600" />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="relative w-fit text-[12.5px] text-foreground leading-snug">
          {parts.map((part, i) =>
            word && part.toLowerCase() === paper.false_friend.toLowerCase() ? (
              <mark
                // biome-ignore lint/suspicious/noArrayIndexKey: title fragments have no ids
                key={i}
                className="rounded-sm bg-rose-500/20 px-0.5 font-semibold text-rose-800 dark:text-rose-200"
              >
                {part}
              </mark>
            ) : (
              // biome-ignore lint/suspicious/noArrayIndexKey: title fragments have no ids
              <Fragment key={i}>{part}</Fragment>
            ),
          )}
        </span>
        <span className="text-muted-foreground">
          {paper.venue && (
            <>
              <i>{paper.venue}</i> ·{" "}
            </>
          )}
          {paper.reason}
        </span>
      </span>
    </motion.li>
  );
}

/** A part of a whole that grows into place once; still for a reader who asks for less motion. */
function Grow({ share, className, delay = 0 }: { share: number; className: string; delay?: number }) {
  const still = useReducedMotion();
  const width = `${share > 0 ? Math.max(share * 100, 0.8) : 0}%`;
  return (
    <motion.span
      className={cn("block h-full", className)}
      initial={still ? false : { width: 0 }}
      animate={{ width }}
      transition={{ duration: 0.8, delay: still ? 0 : delay, ease: [0.16, 1, 0.3, 1] }}
    />
  );
}

/** Where every paper the search found ended up: one colour per fate, the same in the bar and its legend. */
const FATES = {
  kept: { label: "Kept", dot: "bg-emerald-600 dark:bg-emerald-500" },
  out: { label: "Left out", dot: "bg-rose-300 dark:bg-rose-400/70" },
  unchecked: { label: "Never checked", dot: "bg-amber-300 dark:bg-amber-400/70" },
  duplicate: { label: "Duplicates", dot: "bg-foreground/15" },
} as const;

type Stage = { key: string; label: string; value?: number; drop?: string; warn?: boolean };

/** One step of the narrowing: what is left, big; what the step took away, small, under it. */
function StageTile({ stage, first, kept, live }: { stage: Stage; first: boolean; kept: boolean; live: boolean }) {
  return (
    <li
      className={cn(
        "relative flex min-w-0 flex-col gap-0.5 rounded-lg px-3 py-2.5 ring-1",
        kept ? "bg-emerald-500/10 ring-emerald-600/25 dark:ring-emerald-400/25" : "bg-muted/40 ring-foreground/8",
      )}
    >
      {!first && (
        <ChevronRight
          aria-hidden
          className="absolute top-1/2 -left-[15px] hidden size-4 -translate-y-1/2 text-muted-foreground/60 sm:block"
        />
      )}
      <span
        className={cn(
          "font-semibold text-2xl tabular-nums leading-tight tracking-tight",
          kept && "text-emerald-700 dark:text-emerald-400",
        )}
      >
        {stage.value === undefined ? <Bone active={live} className="my-2 h-4 w-14" /> : fmt.format(stage.value)}
      </span>
      <span
        className={cn("text-xs", kept ? "font-medium text-emerald-800 dark:text-emerald-300" : "text-foreground/80")}
      >
        {stage.label}
      </span>
      {stage.drop && (
        <span
          className={cn(
            "mt-1 text-[11px] tabular-nums",
            stage.warn ? "font-medium text-amber-700 dark:text-amber-300" : "text-muted-foreground",
          )}
        >
          {stage.drop}
        </span>
      )}
    </li>
  );
}

/** The PRISMA flow: the stages stand from the start, each count filled in once the screening records it. */
function PrismaFlow({ flow, live = false }: { flow?: ScreenFlow; live?: boolean }) {
  const unique = flow ? Math.max(flow.identified - flow.duplicates_removed, 0) : undefined;
  const reasons = flow ? Object.entries(flow.excluded_by_reason).sort((a, b) => b[1] - a[1]) : [];
  const most = reasons[0]?.[1] ?? 0;
  const whole = flow?.identified ?? 0;
  const byYou = (n?: number) => (n ? ` · ${fmt.format(n)} by you` : "");
  const stages: Stage[] = [
    { key: "found", label: "Found in the databases", value: flow?.identified },
    {
      key: "unique",
      label: "Different papers",
      value: unique,
      drop: flow ? `−${fmt.format(flow.duplicates_removed)} duplicates` : undefined,
    },
    {
      key: "checked",
      label: "Checked against the rules",
      value: flow?.screened,
      drop: flow?.not_screened ? `−${fmt.format(flow.not_screened)} never checked` : undefined,
      warn: Boolean(flow?.not_screened),
    },
    {
      key: "kept",
      label: "Kept for reading",
      value: flow?.included,
      drop: flow ? `−${fmt.format(flow.excluded)} left out${byYou(flow.excluded_by_researcher)}` : undefined,
    },
  ];
  const fates = flow
    ? ([
        ["kept", flow.included],
        ["out", flow.excluded],
        ["unchecked", flow.not_screened],
        ["duplicate", flow.duplicates_removed],
      ] as const)
    : [];
  return (
    <section
      data-screen-flow=""
      aria-label="How the papers were narrowed"
      className="flex scroll-mt-4 flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
    >
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold text-sm">How the papers were narrowed</h3>
        <span className="text-muted-foreground text-xs">PRISMA 2020 flow</span>
      </header>

      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-x-[22px]">
        {stages.map((stage, i) => (
          <StageTile key={stage.key} stage={stage} first={i === 0} kept={stage.key === "kept"} live={live} />
        ))}
      </ol>

      {flow && whole > 0 && (
        <div className="flex flex-col gap-2">
          <span className="flex h-2.5 w-full gap-px overflow-hidden rounded-full bg-muted" aria-hidden>
            {fates.map(([key, n], i) =>
              n > 0 ? <Grow key={key} share={n / whole} className={FATES[key].dot} delay={i * 0.12} /> : null,
            )}
          </span>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground text-xs">
            {fates.map(([key, n]) =>
              n > 0 ? (
                <li key={key} className="inline-flex items-center gap-1.5">
                  <span aria-hidden className={cn("size-2 rounded-full", FATES[key].dot)} />
                  {FATES[key].label}
                  <b className="font-medium text-foreground tabular-nums">{fmt.format(n)}</b>
                  <span className="tabular-nums">({Math.round((n / whole) * 100)}%)</span>
                </li>
              ) : null,
            )}
          </ul>
        </div>
      )}

      {flow && flow.not_screened > 0 && (
        <p className="flex items-start gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-amber-900 text-xs dark:text-amber-200">
          <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>
            <b className="font-semibold">{plural(flow.not_screened, "paper was", "papers were")} never checked</b>{" "}
            because the round reached its limit, so a study that fits the question may be among them.
          </span>
        </p>
      )}

      {!flow && <Bones n={3} active={live} last="w-1/2" />}
      {reasons.length > 0 && (
        <div className="flex flex-col gap-2 border-t pt-3">
          <h4 className="font-medium text-muted-foreground text-xs">
            Why {plural(flow?.excluded ?? 0, "paper was", "papers were")} left out
          </h4>
          <ul className="grid gap-x-8 gap-y-1.5 lg:grid-cols-2">
            {reasons.map(([reason, n]) => (
              <li
                key={reason}
                className="grid grid-cols-[minmax(0,13rem)_minmax(0,1fr)_2.5rem] items-center gap-x-3 text-[13px]"
              >
                <span className="truncate" title={humanReason(reason)}>
                  {humanReason(reason)}
                </span>
                <span aria-hidden className="block h-2 overflow-hidden rounded-full bg-muted">
                  <Grow
                    share={most ? n / most : 0}
                    className={cn(
                      "rounded-full",
                      reason === "researcher" ? "bg-amber-500" : "bg-rose-300 dark:bg-rose-400/70",
                    )}
                  />
                </span>
                <span className="text-right font-medium tabular-nums">{fmt.format(n)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {flow && <p className="text-muted-foreground text-xs">{agreementLine(flow)}</p>}
    </section>
  );
}

/** How independently the papers were screened, in one sentence from the counts. */
function agreementLine(flow: ScreenFlow) {
  if (flow.screeners < 2)
    return "One screener read each paper (a brief review), so no second reading checks it. Your check below is the second look.";
  const kappa = typeof flow.kappa === "number" ? flow.kappa.toFixed(2) : null;
  const target = typeof flow.kappa_target === "number" ? flow.kappa_target.toFixed(2) : null;
  return [
    `Two screeners read ${fmt.format(flow.dual_screened)} papers on their own`,
    kappa
      ? `they agreed with Cohen's kappa ${kappa}${target ? ` (target ${target}${Number(kappa) < Number(target) ? ", below it" : ""})` : ""}`
      : "too few papers to compute their agreement",
    flow.disagreements ? `a third screener settled ${plural(flow.disagreements, "disagreement", "disagreements")}` : "",
  ]
    .filter(Boolean)
    .join("; ")
    .concat(".");
}

function ScreenSummary({ data, live, running }: { data: ScreenContent; live: boolean; running: boolean }) {
  const step = useStep();
  const search = step.content("search");
  const read = step.content("read");
  const flow = data.flow;
  const checked = flow?.screened ?? data.eligibility.length;
  const kept = flow?.included ?? data.eligibility.filter((d) => d.included).length;
  const out = flow?.excluded ?? checked - kept;
  // the PRISMA flow counts every search round; the search step's own count is its first round only
  const unique = flow ? Math.max(flow.identified - flow.duplicates_removed, 0) : search?.collected?.unique;
  const asking = step.gate?.check?.check === "screening";
  const byYou = (flow?.included_by_researcher ?? 0) + (flow?.excluded_by_researcher ?? 0);
  const yours = flow?.checked_by_researcher ?? 0;
  const kappa = typeof flow?.kappa === "number" ? flow.kappa : undefined;
  const low = kappa !== undefined && typeof flow?.kappa_target === "number" && kappa < flow.kappa_target;
  const done = !running && checked > 0;

  const tiles: SummaryTile[] = [
    {
      key: "from",
      name: "Search",
      link: "from",
      state: unique !== undefined ? "ok" : "wait",
      label: unique !== undefined ? `${plural(unique, "different paper", "different papers")}` : "Still searching",
      onClick: step.open("search"),
    },
    {
      key: "rules",
      name: "Check the rules",
      state: running ? "now" : checked ? "ok" : "wait",
      label:
        running && data.progress?.total
          ? `${fmt.format(data.progress.done)} of ${fmt.format(data.progress.total)} papers`
          : checked
            ? `${plural(checked, "paper", "papers")}`
            : "Not started",
      onClick: scrollTo("[data-screen-list]"),
    },
    ...(flow && flow.screeners > 1
      ? [
          {
            key: "agree",
            name: "Second screener",
            state: (kappa === undefined ? (running ? "now" : "wait") : low ? "warn" : "ok") as TileState,
            label:
              kappa === undefined
                ? `${fmt.format(flow.dual_screened)} read twice`
                : `Agreement ${kappa.toFixed(2)}${low ? " · below target" : ""}`,
            onClick: scrollTo("[data-screen-flow]"),
          },
        ]
      : []),
    {
      key: "you",
      name: "Your check",
      asks: asking,
      state: asking ? "warn" : yours ? "ok" : "wait",
      label: asking
        ? "Waiting for you"
        : yours
          ? `${fmt.format(yours)} checked · ${fmt.format(byYou)} reversed`
          : done
            ? "Not asked"
            : "After the first papers",
    },
    {
      key: "to",
      name: "Reading",
      link: "to",
      state: read?.cards.length ? "ok" : done ? "now" : "wait",
      label: read?.cards.length
        ? `${plural(read.cards.length, "paper", "papers")} read`
        : kept
          ? `${plural(kept, "paper", "papers")} to read`
          : "Waits for kept papers",
      onClick: step.open("read"),
    },
  ];
  const title = asking
    ? "Check the screening decisions the screeners found hardest"
    : done
      ? `${plural(kept, "paper", "papers")} of ${fmt.format(checked)} kept for reading`
      : "Checking each paper against the rules of the plan";
  const line = asking
    ? "Mark any decision you would reverse; the rest stand. The papers are read only after your answer."
    : running
      ? (data.progress?.summary ?? `${fmt.format(checked)} papers checked so far.`)
      : flow
        ? agreementLine(flow)
        : live
          ? "The screening starts once the search has its papers."
          : "Each paper's decision and reason are listed below.";
  return (
    <StepSummary
      label="Screening in numbers"
      title={title}
      line={line}
      counts={[
        { label: "Checked", value: checked },
        { label: "Kept", value: kept, tone: "text-emerald-700 dark:text-emerald-300" },
        { label: "Left out", value: out },
        ...(kappa !== undefined
          ? [{ label: "Agreement", text: kappa.toFixed(2), tone: low ? "text-amber-700 dark:text-amber-300" : "" }]
          : []),
      ]}
      tiles={tiles}
    />
  );
}

export function ScreenScene({
  data,
  live,
  step,
}: {
  data: ScreenContent;
  live: boolean;
  /** The step running now, while the run is followed live. */
  step: string | null;
}) {
  const scene = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [allRejected, setAllRejected] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [screenTab, setScreenTab] = useState<"shortlist" | "decisions" | "excluded" | null>(null);
  const [screenQuery, setScreenQuery] = useState("");
  const [visibleLimit, setVisibleLimit] = useState(SCREEN_PAGE_SIZE);
  const scrollListRef = useRef<HTMLDivElement>(null);
  const { dropMode, dropped, toggleDrop } = useWorkspace();
  const editing = dropMode && live;
  useReveal(listRef, data.kept.length, live);
  const olRef = useRef<HTMLOListElement>(null);
  // While papers are being kept, the list follows the newest one.
  useEffect(() => {
    if (!live || !data.kept.length) return;
    olRef.current?.lastElementChild?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [data.kept.length, live]);

  // Each kept paper flies from its dot to the shortlist.
  const flown = useRef(data.kept.length);
  useEffect(() => {
    if (data.kept.length <= flown.current || !live) {
      flown.current = data.kept.length;
      return;
    }
    flown.current = data.kept.length;
    const paper = data.kept[data.kept.length - 1];
    const host = scene.current;
    launchFlight(
      host?.querySelector(`[data-point="${paper.id}"]`),
      host?.querySelector(`[data-paper="${paper.id}"]`),
      paper.citation.split(",")[0],
      "bg-emerald-600 text-white",
    );
  }, [data.kept, live]);

  const thresholds = bars(data);
  const inZone = thresholds
    ? data.points.filter((p) => p.relevance >= thresholds.rMin && p.quality >= thresholds.qMin).length
    : 0;
  // Red papers first (with a shared word before the rest), then those rejected below a bar.
  const wrong = wrongField(data).sort((a, b) => Number(!a.false_friend) - Number(!b.false_friend));
  const red = new Set(wrong.map((p) => p.id));
  const low = rejectedPapers(data).filter((p) => !red.has(p.id));
  const rejections = [...wrong, ...low];
  const wrongFieldOnly = !low.length && wrong.every((p) => p.false_friend);
  const belowCut = data.rejected.filter((p) => p.decision === "below_cutoff").length;
  const shownRejections = allRejected ? rejections : rejections.slice(0, REJECTED_SHOWN);
  const removed = editing ? dropped : data.dropped;
  // The same papers carry the same name in the legend and above the list.
  const wrongLabel = wrong.every((p) => p.false_friend) ? "Wrong field" : "Rejected in the zone";
  // Scored in the keep zone with no call yet: neither kept, rejected nor ranked below the cut.
  const placed = new Set([...data.kept, ...data.rejected].map((p) => p.id));
  const unplaced = thresholds
    ? data.points.filter((p) => p.relevance >= thresholds.rMin && p.quality >= thresholds.qMin && !placed.has(p.id))
        .length
    : 0;
  const toScore = data.planned?.toScreen ?? data.criteria?.candidates ?? data.points.length;
  const included = data.eligibility.filter((paper) => paper.included).length;
  const excludedEligibility = data.eligibility.filter((paper) => !paper.included);
  const activeTab: "shortlist" | "decisions" | "excluded" =
    screenTab ?? (data.kept.length > 0 ? "shortlist" : "decisions");
  const normalizedQuery = screenQuery.trim().toLowerCase();
  const filteredShortlist = normalizedQuery
    ? data.kept.filter((paper) =>
        `${paper.citation} ${paper.title} ${paper.venue} ${paper.reason}`.toLowerCase().includes(normalizedQuery),
      )
    : data.kept;
  const filteredDecisions = normalizedQuery
    ? data.eligibility.filter((paper) =>
        `${paper.title} ${paper.citation ?? ""} ${paper.venue ?? ""} ${humanReason(paper.reason ?? "")}`
          .toLowerCase()
          .includes(normalizedQuery),
      )
    : data.eligibility;
  const filteredExcluded = normalizedQuery
    ? excludedEligibility.filter((paper) =>
        `${paper.title} ${paper.citation ?? ""} ${paper.venue ?? ""} ${humanReason(paper.reason ?? "")}`
          .toLowerCase()
          .includes(normalizedQuery),
      )
    : excludedEligibility;
  const activeCount =
    activeTab === "shortlist"
      ? filteredShortlist.length
      : activeTab === "excluded"
        ? filteredExcluded.length
        : filteredDecisions.length;
  const totalForActiveTab =
    activeTab === "shortlist"
      ? data.kept.length
      : activeTab === "excluded"
        ? excludedEligibility.length
        : data.eligibility.length;
  const legacyPlot = Boolean(thresholds && (data.points.length || data.criteria));
  const eligibilityView =
    !legacyPlot &&
    ((live && !data.points.length) ||
      data.eligibility.length > 0 ||
      Boolean(data.progress) ||
      Boolean(data.criteria) ||
      data.activities.length > 0 ||
      data.checks.length > 0);
  const hasOutcomeSummary = eligibilityView && data.eligibility.length > 0;

  const progressRunning = Boolean(
    data.progress &&
      (data.progress.running > 0 ||
        data.progress.looking_up > 0 ||
        data.progress.total === 0 ||
        data.progress.done < data.progress.total),
  );
  const switchTab = (next: "shortlist" | "decisions" | "excluded") => {
    setScreenTab(next);
    setVisibleLimit(SCREEN_PAGE_SIZE);
    if (scrollListRef.current) scrollListRef.current.scrollTop = 0;
  };

  let target: string | null = legacyPlot ? "scatter" : null;
  const lastShown = shownRejections[shownRejections.length - 1];
  if (lastShown) target = `rejected:${lastShown.id}`;
  if (data.kept.length) target = `paper:${data.kept[data.kept.length - 1].id}`;

  return (
    <div ref={scene} className="relative flex flex-col gap-4">
      {eligibilityView ? (
        <>
          <ScreenSummary data={data} live={live} running={live && progressRunning} />
          {data.flow && data.flow.screened > 0 ? <PrismaFlow flow={data.flow} /> : live && <PrismaFlow live={live} />}
          <div ref={listRef} data-screen-list="" className="scroll-mt-4">
            <Pane
              title="Every paper checked"
              aside={
                data.eligibility.length > 0
                  ? `${data.eligibility.length} checked · ${included} kept · ${excludedEligibility.length} left out`
                  : data.kept.length > 0
                    ? `${data.kept.length - (editing ? dropped.length : data.dropped.length)} kept for close reading`
                    : data.progress && data.progress.total > 0
                      ? `${data.progress.done} of ${data.progress.total} screened`
                      : "Waiting for screening"
              }
              className={cn(editing && activeTab === "shortlist" && "ring-3 ring-amber-500/40")}
            >
              {data.progress && (progressRunning || (!data.kept.length && !data.eligibility.length)) && (
                <div className="mb-3.5 rounded-lg bg-muted/40 px-3 py-2.5">
                  <ProgressBarRow
                    label={
                      data.progress.looking_up > 0 && data.progress.done === 0
                        ? `Looking up abstracts for ${data.progress.looking_up} papers`
                        : "Checking the papers"
                    }
                    done={data.progress.done}
                    total={data.progress.total}
                    detail={
                      [
                        data.progress.summary,
                        data.progress.looking_up > 0 ? `${data.progress.looking_up} looking up` : null,
                        data.progress.running > 0 ? `${data.progress.running} in flight` : null,
                        !hasOutcomeSummary && data.progress.not_screened > 0
                          ? `${data.progress.not_screened} not screened`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ") || undefined
                    }
                    active={live && progressRunning}
                    tone="bg-cyan-500"
                  />
                </div>
              )}

              {(data.kept.length > 0 || data.eligibility.length > 0) && (
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-muted/60 p-0.5" role="tablist">
                    {data.kept.length > 0 && (
                      <Button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === "shortlist"}
                        variant="ghost"
                        size="xs"
                        onClick={() => switchTab("shortlist")}
                        className={cn(
                          "whitespace-nowrap",
                          activeTab === "shortlist" && "bg-card shadow-xs ring-1 ring-foreground/10 hover:bg-card",
                        )}
                      >
                        Kept
                        <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                          {data.kept.length}
                        </span>
                      </Button>
                    )}
                    {data.eligibility.length > 0 && (
                      <Button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === "decisions"}
                        variant="ghost"
                        size="xs"
                        onClick={() => switchTab("decisions")}
                        className={cn(
                          "whitespace-nowrap",
                          activeTab === "decisions" && "bg-card shadow-xs ring-1 ring-foreground/10 hover:bg-card",
                        )}
                      >
                        All
                        <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                          {data.eligibility.length}
                        </span>
                      </Button>
                    )}
                    {excludedEligibility.length > 0 && (
                      <Button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === "excluded"}
                        variant="ghost"
                        size="xs"
                        onClick={() => switchTab("excluded")}
                        className={cn(
                          "whitespace-nowrap",
                          activeTab === "excluded" && "bg-card shadow-xs ring-1 ring-foreground/10 hover:bg-card",
                        )}
                      >
                        Left out
                        <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                          {excludedEligibility.length}
                        </span>
                      </Button>
                    )}
                  </div>

                  {totalForActiveTab > 8 && (
                    <div className="relative w-full sm:w-64">
                      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        value={screenQuery}
                        onChange={(event) => {
                          setScreenQuery(event.target.value);
                          setVisibleLimit(SCREEN_PAGE_SIZE);
                          if (scrollListRef.current) scrollListRef.current.scrollTop = 0;
                        }}
                        placeholder="Filter by title, author, or reason…"
                        aria-label="Filter screened papers"
                        className="h-7 pl-8 text-xs"
                      />
                    </div>
                  )}
                </div>
              )}

              <div ref={scrollListRef} className="max-h-[34rem] overflow-y-auto overflow-x-hidden">
                {activeTab === "shortlist" ? (
                  filteredShortlist.length > 0 ? (
                    <ol ref={olRef} className="flex flex-col">
                      {filteredShortlist.slice(0, visibleLimit).map((paper) => (
                        <ShortlistItem
                          key={paper.id}
                          paper={paper}
                          dropped={data.dropped.includes(paper.id) || (editing && dropped.includes(paper.id))}
                          editing={editing}
                          live={live}
                          singleScore
                          onHover={setHover}
                          onToggle={() => toggleDrop(paper.id)}
                        />
                      ))}
                    </ol>
                  ) : (
                    <Placeholder>No kept papers match “{screenQuery}”.</Placeholder>
                  )
                ) : activeTab === "excluded" ? (
                  filteredExcluded.length > 0 ? (
                    <ul className="flex flex-col">
                      {filteredExcluded.slice(0, visibleLimit).map((paper) => (
                        <EligibilityItem key={paper.id} paper={paper} />
                      ))}
                    </ul>
                  ) : (
                    <Placeholder>No left-out papers match “{screenQuery}”.</Placeholder>
                  )
                ) : filteredDecisions.length > 0 ? (
                  <ul className="flex flex-col">
                    {filteredDecisions.slice(0, visibleLimit).map((paper) => (
                      <EligibilityItem key={paper.id} paper={paper} />
                    ))}
                  </ul>
                ) : live ? (
                  <>
                    <ol className="flex flex-col">
                      {Array.from({ length: FRAME_ROWS }, (_, i) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: pending rows have no ids
                        <PendingPaper key={i} index={i} active={step === "eligibility" || step === "score"} />
                      ))}
                    </ol>
                    <p className="mt-3 text-center text-muted-foreground text-xs">
                      Checking each paper against the search plan's rules
                    </p>
                  </>
                ) : (
                  <Placeholder>
                    {normalizedQuery ? `No decisions match “${screenQuery}”.` : "No screening decisions were recorded"}
                  </Placeholder>
                )}
              </div>

              {activeCount > visibleLimit || visibleLimit > SCREEN_PAGE_SIZE ? (
                <div className="mt-2.5 flex items-center justify-between border-t pt-2.5 text-muted-foreground text-xs">
                  <span className="tabular-nums">
                    Showing {Math.min(visibleLimit, activeCount)} of {activeCount}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {visibleLimit > SCREEN_PAGE_SIZE && (
                      <Button variant="ghost" size="xs" onClick={() => setVisibleLimit(SCREEN_PAGE_SIZE)}>
                        Show fewer
                      </Button>
                    )}
                    {activeCount > visibleLimit && (
                      <Button variant="outline" size="xs" onClick={() => setVisibleLimit((current) => current + 25)}>
                        Show more ({Math.min(25, activeCount - visibleLimit)})
                      </Button>
                    )}
                  </div>
                </div>
              ) : null}
            </Pane>
          </div>

          {data.criteria && data.criteria.rules.length > 0 && (
            <div className="rounded-xl border bg-card/60 px-3.5 py-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground">
                  Screening rules
                  <span className="ml-1.5 font-normal text-muted-foreground">
                    · {data.criteria.rules.length} {data.criteria.rules.length === 1 ? "rule" : "rules"}
                  </span>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => setShowRules((open) => !open)}
                  className="-my-1"
                >
                  {showRules ? "Hide rules" : "View rules"}
                  <ChevronDown className={cn("size-3.5 transition-transform", showRules && "rotate-180")} />
                </Button>
              </div>
              {showRules && (
                <ul className="mt-2.5 flex flex-col gap-1.5 border-t pt-2.5">
                  {data.criteria.rules.map((rule) => (
                    <li key={rule} className="flex items-start gap-2 text-muted-foreground leading-snug">
                      <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-700" />
                      <span>{cleanRuleText(rule)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          {data.criteria && (
            <motion.div
              initial={live ? { opacity: 0, y: 6 } : false}
              animate={{ opacity: 1, y: 0 }}
              className="flex flex-wrap items-center gap-1.5 text-xs"
            >
              <span className="mr-1 text-muted-foreground">Screening rules:</span>
              {data.criteria.rules.map((rule, i) => (
                <motion.span
                  key={rule}
                  initial={live ? { opacity: 0, scale: 0.85 } : false}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ delay: i * 0.08 }}
                  className="inline-flex items-center gap-1 rounded-md bg-card px-2 py-0.5 ring-1 ring-foreground/10"
                >
                  <Check className="size-3 text-emerald-700" />
                  {cleanRuleText(rule)}
                </motion.span>
              ))}
            </motion.div>
          )}
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(320px,1fr)]">
            <div className="flex min-w-0 flex-col gap-4">
              {/* The chart is drawn once the bars are known, so each score lands on the axes it is read against. */}
              {legacyPlot ? (
                <Pane
                  title="Relevance × quality"
                  aside={
                    data.points.length || toScore
                      ? `${data.points.length} of ${toScore} scored${data.planned?.setAside ? ` (${data.planned.setAside} set aside first)` : ""} · ${inZone} in the keep zone`
                      : "no paper scored yet"
                  }
                >
                  <div data-cursor="scatter">
                    <Scatter data={data} hover={hover} live={live} removed={removed} />
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground text-xs">
                    <span className="inline-flex items-center gap-1.5">
                      <i className="size-2 rounded-full bg-emerald-500" />
                      Kept · {data.kept.length - removed.length}
                    </span>
                    {unplaced > 0 && (
                      <span className="inline-flex items-center gap-1.5">
                        <i className="size-2 rounded-full bg-foreground/70" />
                        In the zone, not yet placed · {unplaced}
                      </span>
                    )}
                    {wrong.length > 0 && (
                      <span className="inline-flex items-center gap-1.5">
                        <i className="size-2 rounded-full bg-rose-500" />
                        {wrongLabel} · {wrong.length}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1.5">
                      <i className="size-2 rounded-full bg-rose-500/45" />
                      Rejected below a bar · {data.points.length - inZone}
                    </span>
                    {belowCut > 0 && (
                      <span className="inline-flex items-center gap-1.5">
                        <i className="size-2 rounded-full bg-card ring-1 ring-emerald-600/45 ring-inset" />
                        Below the shortlist cut · {belowCut}
                      </span>
                    )}
                    {removed.length > 0 && (
                      <span className="inline-flex items-center gap-1.5">
                        <i className="size-2 rounded-full ring-[1.5px] ring-amber-500 ring-inset" />
                        Removed by you · {removed.length}
                      </span>
                    )}
                  </div>
                </Pane>
              ) : (
                <Placeholder>Every paper gets a relevance and a quality score</Placeholder>
              )}
              {rejections.length > 0 && (
                <Pane
                  title={wrongFieldOnly ? "Same words, wrong field" : "Rejected"}
                  aside={
                    wrongFieldOnly
                      ? "cross-domain rejection"
                      : [
                          wrong.length && `${wrong.length} ${wrongLabel.toLowerCase()}`,
                          low.length && `${low.length} below a bar`,
                        ]
                          .filter(Boolean)
                          .join(" · ")
                  }
                >
                  <ul className="flex flex-col gap-1.5">
                    {shownRejections.map((p) => (
                      <RejectedItem key={p.id} paper={p} live={live} onHover={setHover} />
                    ))}
                  </ul>
                  {rejections.length > REJECTED_SHOWN && (
                    <Button variant="ghost" size="xs" className="mt-2" onClick={() => setAllRejected((v) => !v)}>
                      {allRejected ? "Show fewer" : `Show all ${rejections.length}`}
                    </Button>
                  )}
                </Pane>
              )}
            </div>
            <div ref={listRef} className="relative min-h-80">
              {data.kept.length ? (
                <Pane
                  title="Shortlist"
                  aside="each kept with a reason"
                  className={cn(
                    "flex flex-col xl:absolute xl:inset-0 [&>header]:shrink-0",
                    editing && "ring-3 ring-amber-500/40",
                  )}
                  action={
                    <span className="rounded-full bg-background px-2 py-px font-mono font-semibold text-[11px] text-muted-foreground ring-1 ring-foreground/10">
                      {data.kept.length - (editing ? dropped.length : data.dropped.length)}
                    </span>
                  }
                >
                  <ol ref={olRef} className="-mx-1 -mb-2 flex min-h-0 flex-col overflow-y-auto px-1 pb-2">
                    {data.kept.map((paper) => (
                      <ShortlistItem
                        key={paper.id}
                        paper={paper}
                        dropped={data.dropped.includes(paper.id) || (editing && dropped.includes(paper.id))}
                        editing={editing}
                        live={live}
                        onHover={setHover}
                        onToggle={() => toggleDrop(paper.id)}
                      />
                    ))}
                  </ol>
                </Pane>
              ) : (
                <Pane
                  title="Shortlist"
                  aside="each kept with a reason"
                  className="flex flex-col xl:absolute xl:inset-0 [&>header]:shrink-0"
                  action={
                    <span className="rounded-full bg-background px-2 py-px font-mono font-semibold text-[11px] text-muted-foreground ring-1 ring-foreground/10">
                      0
                    </span>
                  }
                >
                  <ol className="-mx-1 flex flex-col px-1">
                    {Array.from({ length: FRAME_ROWS }, (_, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: empty rows have no ids
                      <PendingPaper key={i} index={i} active={step === "shortlist"} />
                    ))}
                  </ol>
                  <p className="mt-3 text-center text-muted-foreground text-xs">
                    Papers that clear both bars are kept here
                  </p>
                </Pane>
              )}
            </div>
          </div>
        </>
      )}
      <AgentCursor
        agent={live && !eligibilityView && !data.progress ? "librarian" : null}
        container={scene}
        target={target}
        version={`${data.points.length}-${data.rejected.length}-${data.kept.length}`}
      />
    </div>
  );
}
