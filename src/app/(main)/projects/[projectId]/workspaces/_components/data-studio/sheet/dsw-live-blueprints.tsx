"use client";

import { useEffect, useState } from "react";

import { cn } from "cn";
import { AlertCircle, ArrowLeftRight, Check, EyeOff, Lock, Scale } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type OrbState, ThinkingOrb } from "thinking-orbs";

/**
 * GPU-composited horizontal scanner sweep (`transform: translateX` only).
 */
function BlueprintHorizontalScan({ duration = 3.2 }: { duration?: number }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <motion.div
        className="absolute inset-0 flex justify-center will-change-transform"
        initial={{ x: "-38%" }}
        animate={{ x: ["-38%", "38%", "-38%"] }}
        transition={{ duration, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }}
      >
        <div className="relative flex h-full justify-center">
          <div className="h-full w-7 bg-gradient-to-r from-transparent via-foreground/[0.07] to-transparent" />
          <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-foreground/55" />
        </div>
      </motion.div>
    </div>
  );
}

const HISTOGRAM_BARS = [
  { x: 10, h: 16 },
  { x: 24, h: 28 },
  { x: 38, h: 42 },
  { x: 52, h: 36 },
  { x: 66, h: 48 },
  { x: 80, h: 32 },
  { x: 94, h: 22 },
  { x: 108, h: 14 },
];

/**
 * Scientific monochrome blueprint shown in DSW Explore while `Run EDA` is computing
 * exploratory distributions, feature patterns, and outcome relations.
 * Yields immediately once `edaStory` arrives.
 */
export function DswEdaBlueprint({
  columnCount,
  declaredOutcome,
  reducedMotion = false,
}: {
  columnCount: number;
  declaredOutcome?: string | null;
  reducedMotion?: boolean;
}) {
  const stages = [
    {
      num: "01",
      label: "Distributions & skew",
      hint:
        columnCount > 0 ? `Profiling ${columnCount} columns on exploration split` : "Profiling column distributions",
      active: true,
    },
    {
      num: "02",
      label: "Pairwise correlations",
      hint: "Measuring linear & rank associations across features",
      active: false,
    },
    {
      num: "03",
      label: "Feature patterns",
      hint: "Detecting subgroup drift, outliers & missingness structure",
      active: false,
    },
    {
      num: "04",
      label: "Outcome relations",
      hint: declaredOutcome ? `Auditing signals against ${declaredOutcome}` : "Summarizing target relationships",
      active: false,
    },
  ];

  return (
    <div
      role="status"
      aria-live="polite"
      className="@container relative flex flex-col gap-4 overflow-hidden rounded-xl border border-border bg-card p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="relative flex size-1.5 shrink-0" aria-hidden>
            {!reducedMotion && (
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-foreground/45 opacity-75" />
            )}
            <span className="relative inline-flex size-1.5 rounded-full bg-foreground/75" />
          </span>
          <span className="truncate font-mono text-[10.5px] font-medium text-muted-foreground uppercase tracking-widest">
            Running exploratory analysis
          </span>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-muted/50 px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
          <Lock className="size-2.5" aria-hidden />
          <span>Holdout sealed</span>
        </span>
      </div>

      <div className="grid items-start gap-5 @md:grid-cols-[13rem_minmax(0,1fr)]">
        {/* Left: Distribution + Correlation Matrix Schematic */}
        <div className="relative mx-auto w-full max-w-[14rem] overflow-hidden rounded-lg border border-border bg-background p-3 shadow-2xs @md:mx-0">
          <div className="flex items-center justify-between gap-2">
            <span className="rounded-xs border border-border/80 bg-muted/70 px-1.5 py-px font-mono text-[8px] font-medium text-foreground/80 uppercase tracking-widest">
              EDA COMPUTE
            </span>
            <span className="font-mono text-[9px] text-muted-foreground">EXPLORE ONLY</span>
          </div>

          <svg aria-hidden viewBox="0 0 130 116" className="mt-2.5 h-auto w-full" fill="none">
            {/* Histogram + smooth density curve */}
            <line x1="6" y1="58" x2="124" y2="58" className="stroke-border" strokeWidth="1" />
            {HISTOGRAM_BARS.map((bar, idx) => (
              <motion.rect
                key={bar.x}
                x={bar.x}
                y={58 - bar.h}
                width="10"
                height={bar.h}
                rx="1.5"
                className={idx === 4 ? "fill-teal-600/35 dark:fill-teal-400/35" : "fill-foreground/15"}
                initial={false}
                animate={reducedMotion ? undefined : { opacity: [0.55, 1, 0.55] }}
                transition={{
                  duration: 2.2,
                  delay: idx * 0.14,
                  repeat: Number.POSITIVE_INFINITY,
                  ease: "easeInOut",
                }}
              />
            ))}
            <path
              d="M 10 46 Q 36 16, 66 12 T 120 46"
              className="stroke-foreground/60"
              strokeWidth="1.25"
              strokeDasharray="3 2.5"
            />

            {/* Divider */}
            <line x1="6" y1="68" x2="124" y2="68" className="stroke-border/80" strokeWidth="0.8" />

            {/* Miniature 4x4 Correlation Matrix */}
            {[0, 1, 2, 3].map((row) =>
              [0, 1, 2, 3].map((col) => {
                const isDiag = row === col;
                const isStrong = Math.abs(row - col) === 1;
                return (
                  <rect
                    key={`${row}-${col}`}
                    x={16 + col * 25}
                    y={74 + row * 10}
                    width="21"
                    height="7.5"
                    rx="1.5"
                    className={cn(
                      isDiag
                        ? "fill-foreground/30"
                        : isStrong
                          ? "fill-teal-600/30 dark:fill-teal-400/30"
                          : "fill-muted",
                    )}
                  />
                );
              }),
            )}
          </svg>

          {!reducedMotion && <BlueprintHorizontalScan duration={3.2} />}
        </div>

        {/* Right: Computation Stages */}
        <div className="flex min-w-0 flex-col gap-2.5">
          <div className="flex flex-col gap-0.5">
            <span className="font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-widest">
              Exploration split computation
            </span>
            <p className="font-heading text-sm font-semibold text-foreground tracking-tight">
              Computing exploratory distributions &amp; outcome relations
            </p>
            <p className="text-xs text-muted-foreground">
              Interactive charts and narrative findings will appear automatically once the job finishes.
            </p>
          </div>

          <div className="grid gap-2 @lg:grid-cols-2">
            {stages.map((stage) => (
              <div
                key={stage.num}
                className={cn(
                  "flex min-w-0 items-start gap-2 rounded-lg border px-2.5 py-2 text-xs",
                  stage.active ? "border-foreground/30 bg-muted/35" : "border-dashed border-border/75 bg-muted/15",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border font-mono text-[9px] font-semibold",
                    stage.active
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-background text-muted-foreground",
                  )}
                >
                  {stage.num}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-[9.5px] font-medium text-muted-foreground uppercase tracking-wider">
                    {stage.label}
                  </div>
                  <p className="truncate text-[11.5px] text-foreground/85">{stage.hint}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

const CRITIQUE_BEATS = [
  {
    num: "01",
    label: "Blind audit",
    headline: "Critic inspects raw data behind the blind wall",
    bridgeLabel: "BLIND WALL",
    bridgeSub: "No peeking",
  },
  {
    num: "02",
    label: "Replay runs",
    headline: "Wall opens — replaying cited transforms & numbers",
    bridgeLabel: "REPLAYING",
    bridgeSub: "Cross-checking",
  },
  {
    num: "03",
    label: "Guardrails",
    headline: "Cross-examining holdout timing & leakage boundaries",
    bridgeLabel: "CROSS-CHECK",
    bridgeSub: "Weighing proof",
  },
  {
    num: "04",
    label: "Debate threads",
    headline: "Surfacing reproducible disagreements for your ruling",
    bridgeLabel: "DEBATE",
    bridgeSub: "Ready to stream",
  },
] as const;

type ArenaRowState = "shielded" | "queued" | "active" | "aligned" | "challenge";

function ArenaRowBadge({ state, reducedMotion }: { state: ArenaRowState; reducedMotion: boolean }) {
  if (state === "shielded") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[9.5px] text-muted-foreground/75">
        <Lock className="size-2.5" aria-hidden />
        <span>Sealed</span>
      </span>
    );
  }
  if (state === "aligned") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-teal-500/25 bg-teal-500/10 px-1.5 py-px font-mono text-[9.5px] font-medium text-teal-800 dark:text-teal-300">
        <Check className="size-2.5 stroke-[2.5]" aria-hidden />
        <span>Aligned</span>
      </span>
    );
  }
  if (state === "challenge") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/10 px-1.5 py-px font-mono text-[9.5px] font-medium text-amber-800 dark:text-amber-300">
        <AlertCircle className="size-2.5" aria-hidden />
        <span>Challenge</span>
      </span>
    );
  }
  if (state === "active") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[9.5px] font-medium text-foreground/80">
        <span className="relative flex size-1.5" aria-hidden>
          {!reducedMotion && (
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-foreground/50 opacity-75" />
          )}
          <span className="relative inline-flex size-1.5 rounded-full bg-foreground/80" />
        </span>
        <span>Checking</span>
      </span>
    );
  }
  return <span className="shrink-0 font-mono text-[9.5px] text-muted-foreground/65">Queued</span>;
}

const DATA_AGENT_STATES: readonly [ArenaRowState, ArenaRowState, ArenaRowState][] = [
  ["shielded", "shielded", "shielded"],
  ["active", "queued", "queued"],
  ["aligned", "active", "queued"],
  ["aligned", "aligned", "challenge"],
];

const CRITIC_STATES: readonly [ArenaRowState, ArenaRowState, ArenaRowState][] = [
  ["active", "queued", "queued"],
  ["aligned", "active", "queued"],
  ["aligned", "aligned", "active"],
  ["aligned", "aligned", "challenge"],
];

const DATA_AGENT_STATUS_LABELS = ["Shielded", "Citing runs", "Defending", "Defending"] as const;
const CRITIC_STATUS_LABELS = ["Blind scan", "Replaying", "Probing", "Filing debate"] as const;
const DATA_ORB_STATES: readonly OrbState[] = ["breathing", "composing", "working", "working"];
const CRITIC_ORB_STATES: readonly OrbState[] = ["searching", "solving", "solving", "weaving"];

/**
 * Blind-wall Split Arena blueprint shown in DSW Critique while the independent Critic
 * runs its blind pass and cross-examines Data agent's cited runs before debate threads arrive.
 */
export function DswCritiqueBlueprint({ reducedMotion = false }: { reducedMotion?: boolean }) {
  const [beat, setBeat] = useState(reducedMotion ? 1 : 0);

  useEffect(() => {
    if (reducedMotion) return;
    const timer = window.setInterval(() => {
      setBeat((prev) => (prev + 1) % CRITIQUE_BEATS.length);
    }, 3200);
    return () => window.clearInterval(timer);
  }, [reducedMotion]);

  const currentBeat = CRITIQUE_BEATS[beat] ?? CRITIQUE_BEATS[0];
  const isBlindWallClosed = beat === 0;
  const dataStates = DATA_AGENT_STATES[beat] ?? DATA_AGENT_STATES[0];
  const criticStates = CRITIC_STATES[beat] ?? CRITIC_STATES[0];

  const dataAgentRows: { label: string; detail: string; state: ArenaRowState }[] = [
    { label: "Cleaning recipe", detail: "Recorded transforms & counts", state: dataStates[0] },
    { label: "Holdout & timing", detail: "Seal split & outcome boundary", state: dataStates[1] },
    { label: "Diagnosed findings", detail: "Signal vs error calls", state: dataStates[2] },
  ];

  const criticRows: { label: string; detail: string; state: ArenaRowState }[] = [
    { label: "Blind dataset pass", detail: "Raw table scan without notes", state: criticStates[0] },
    { label: "Transform replay", detail: "Re-executing cited code runs", state: criticStates[1] },
    { label: "Leakage & counter-check", detail: "Probing edge cases & drift", state: criticStates[2] },
  ];

  const dataOrbState = DATA_ORB_STATES[beat] ?? "working";
  const criticOrbState = CRITIC_ORB_STATES[beat] ?? "solving";
  const dataStatusLabel = DATA_AGENT_STATUS_LABELS[beat] ?? "Defending";
  const criticStatusLabel = CRITIC_STATUS_LABELS[beat] ?? "Replaying";

  return (
    <div
      role="status"
      aria-live="polite"
      className="@container relative flex flex-col gap-4 overflow-hidden rounded-xl border border-border bg-card p-4 sm:p-5"
    >
      {/* Top header strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="relative flex size-1.5 shrink-0" aria-hidden>
            {!reducedMotion && (
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-violet-500/60 opacity-75" />
            )}
            <span className="relative inline-flex size-1.5 rounded-full bg-violet-600 dark:bg-violet-400" />
          </span>
          <span className="truncate font-mono text-[10.5px] font-medium text-muted-foreground uppercase tracking-widest">
            Independent blind critique
          </span>
          <span className="hidden text-muted-foreground/50 sm:inline">·</span>
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={currentBeat.num}
              initial={reducedMotion ? false : { opacity: 0, y: 3 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -3 }}
              transition={{ duration: 0.2 }}
              className="hidden truncate text-xs font-medium text-foreground sm:inline"
            >
              {currentBeat.headline}
            </motion.span>
          </AnimatePresence>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-muted/50 px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
          Separate model · Reproducible check
        </span>
      </div>

      {/* Center Split Arena: Data agent | Blind Wall / Cross-Check Bridge | Critic */}
      <div className="grid grid-cols-1 items-stretch gap-3 @xl:grid-cols-[minmax(0,1fr)_8.75rem_minmax(0,1fr)]">
        {/* Left Wing: Data agent (Primary record) */}
        <div
          className={cn(
            "relative flex min-w-0 flex-col gap-2.5 rounded-xl border p-3.5 transition-colors duration-300",
            isBlindWallClosed
              ? "border-dashed border-border/80 bg-muted/20"
              : "border-sky-500/25 bg-background shadow-2xs",
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <ThinkingOrb
                state={dataOrbState}
                size={32}
                paused={Boolean(reducedMotion) || isBlindWallClosed}
                aria-label="Data agent"
                className="shrink-0"
              />
              <div className="min-w-0">
                <p className="truncate font-semibold text-foreground text-xs leading-tight">Data agent</p>
                <p className="truncate font-mono text-[10px] text-muted-foreground">Primary record</p>
              </div>
            </div>
            <span
              className={cn(
                "shrink-0 rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-medium",
                isBlindWallClosed
                  ? "border-border bg-muted/60 text-muted-foreground"
                  : "border-sky-500/30 bg-sky-500/8 text-sky-800 dark:text-sky-300",
              )}
            >
              {dataStatusLabel}
            </span>
          </div>

          <ul className="flex flex-col gap-1.5">
            {dataAgentRows.map((row) => (
              <li
                key={row.label}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-colors duration-300",
                  row.state === "active"
                    ? "border-sky-500/30 bg-sky-500/[0.05]"
                    : row.state === "challenge"
                      ? "border-amber-500/30 bg-amber-500/[0.05]"
                      : "border-border/60 bg-muted/20",
                  row.state === "shielded" && "opacity-65",
                )}
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-[11.5px] text-foreground">{row.label}</div>
                  <div className="truncate text-[10.5px] text-muted-foreground">{row.detail}</div>
                </div>
                <ArenaRowBadge state={row.state} reducedMotion={reducedMotion} />
              </li>
            ))}
          </ul>
        </div>

        {/* Center Axis: Blind Wall (sealed) -> Open Cross-Examination Bridge */}
        <div className="relative flex flex-row items-center justify-center gap-2 py-1 @xl:flex-col @xl:py-0">
          {/* Vertical Blind Wall / Divider track on desktop */}
          <div
            aria-hidden
            className={cn(
              "hidden @xl:block absolute inset-y-1 left-1/2 -translate-x-1/2 transition-all duration-500",
              isBlindWallClosed
                ? "w-0.5 border-l-2 border-dashed border-amber-600/45 dark:border-amber-400/45"
                : "w-px bg-border/80",
            )}
          />

          {/* Horizontal exchange tracks (only active once the Blind Wall opens) */}
          {!isBlindWallClosed && (
            <div
              aria-hidden
              className="pointer-events-none hidden @xl:flex absolute inset-x-0 top-1/2 -translate-y-1/2 flex-col gap-7"
            >
              {/* Left -> Right claim pulse */}
              <div className="relative h-px w-full overflow-hidden bg-border/70">
                {!reducedMotion && (
                  <motion.span
                    className="absolute inset-y-0 w-7 rounded-full bg-gradient-to-r from-transparent via-sky-600/75 to-transparent dark:via-sky-400/75"
                    animate={{ x: ["-100%", "460%"] }}
                    transition={{ duration: 1.8, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }}
                  />
                )}
              </div>
              {/* Right -> Left counter-check pulse */}
              <div className="relative h-px w-full overflow-hidden bg-border/70">
                {!reducedMotion && (
                  <motion.span
                    className="absolute inset-y-0 w-7 rounded-full bg-gradient-to-r from-transparent via-violet-600/75 to-transparent dark:via-violet-400/75"
                    animate={{ x: ["460%", "-100%"] }}
                    transition={{ duration: 1.8, delay: 0.7, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }}
                  />
                )}
              </div>
            </div>
          )}

          {/* Central status emblem */}
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={isBlindWallClosed ? "wall" : `bridge-${beat}`}
              initial={reducedMotion ? false : { scale: 0.94, opacity: 0.6 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={reducedMotion ? { opacity: 0 } : { scale: 0.94, opacity: 0.6 }}
              transition={{ duration: 0.25 }}
              className={cn(
                "relative z-10 flex flex-col items-center gap-1 rounded-xl border bg-card px-3 py-2 text-center shadow-2xs",
                isBlindWallClosed
                  ? "border-amber-500/40 bg-amber-500/[0.06]"
                  : beat === 3
                    ? "border-violet-500/35 bg-card"
                    : "border-border bg-card",
              )}
            >
              <span
                className={cn(
                  "grid size-6 place-items-center rounded-full border",
                  isBlindWallClosed
                    ? "border-amber-500/35 bg-amber-500/12 text-amber-800 dark:text-amber-300"
                    : "border-border bg-muted/60 text-foreground",
                )}
              >
                {isBlindWallClosed ? (
                  <EyeOff className="size-3" aria-hidden />
                ) : beat === 1 ? (
                  <ArrowLeftRight className="size-3" aria-hidden />
                ) : (
                  <Scale className="size-3" aria-hidden />
                )}
              </span>
              <span className="font-mono text-[9.5px] font-semibold text-foreground uppercase tracking-wider">
                {currentBeat.bridgeLabel}
              </span>
              <span className="font-mono text-[9px] text-muted-foreground">{currentBeat.bridgeSub}</span>
            </motion.div>
          </AnimatePresence>

          {/* Mini verdict tally chips when open */}
          {!isBlindWallClosed && (
            <div className="relative z-10 flex items-center gap-1">
              <span className="inline-flex items-center gap-0.5 rounded-full border border-teal-500/25 bg-card px-1.5 py-px font-mono text-[9px] text-teal-800 dark:text-teal-300">
                <Check className="size-2.5" aria-hidden />
                {beat >= 2 ? "2" : "1"}
              </span>
              {beat >= 3 && (
                <span className="inline-flex items-center gap-0.5 rounded-full border border-amber-500/35 bg-card px-1.5 py-px font-mono text-[9px] text-amber-800 dark:text-amber-300">
                  <AlertCircle className="size-2.5" aria-hidden />1
                </span>
              )}
            </div>
          )}
        </div>

        {/* Right Wing: Critic (Independent model) */}
        <div className="relative flex min-w-0 flex-col gap-2.5 rounded-xl border border-violet-500/30 bg-background p-3.5 shadow-2xs transition-colors duration-300">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <ThinkingOrb
                state={criticOrbState}
                size={32}
                paused={reducedMotion}
                aria-label="Critic"
                className="shrink-0"
              />
              <div className="min-w-0">
                <p className="truncate font-semibold text-foreground text-xs leading-tight">Critic</p>
                <p className="truncate font-mono text-[10px] text-muted-foreground">Independent model</p>
              </div>
            </div>
            <span className="shrink-0 rounded-full border border-violet-500/30 bg-violet-500/8 px-2 py-0.5 font-mono text-[9.5px] font-medium text-violet-800 dark:text-violet-300">
              {criticStatusLabel}
            </span>
          </div>

          <ul className="flex flex-col gap-1.5">
            {criticRows.map((row) => (
              <li
                key={row.label}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-colors duration-300",
                  row.state === "active"
                    ? "border-violet-500/30 bg-violet-500/[0.06]"
                    : row.state === "challenge"
                      ? "border-amber-500/30 bg-amber-500/[0.05]"
                      : "border-border/60 bg-muted/20",
                )}
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-[11.5px] text-foreground">{row.label}</div>
                  <div className="truncate text-[10.5px] text-muted-foreground">{row.detail}</div>
                </div>
                <ArenaRowBadge state={row.state} reducedMotion={reducedMotion} />
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Bottom 4-step live cadence bar + footnote */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-border/60 pt-2.5">
        <ol aria-label="Critique sequence" className="flex flex-wrap items-center gap-1.5">
          {CRITIQUE_BEATS.map((step, idx) => {
            const isActive = idx === beat;
            const isDone = idx < beat;
            return (
              <li
                key={step.num}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px] transition-colors",
                  isActive
                    ? "border-foreground/40 bg-foreground text-background font-medium"
                    : isDone
                      ? "border-teal-500/30 bg-teal-500/8 text-teal-800 dark:text-teal-300"
                      : "border-border/75 bg-muted/30 text-muted-foreground",
                )}
              >
                {isDone ? <Check className="size-2.5 stroke-[2.5]" aria-hidden /> : <span>{step.num}</span>}
                <span>{step.label}</span>
              </li>
            );
          })}
        </ol>
        <p className="text-[11px] text-muted-foreground">
          Runs in background — verified disagreements stream into the debate panel automatically.
        </p>
      </div>
    </div>
  );
}
