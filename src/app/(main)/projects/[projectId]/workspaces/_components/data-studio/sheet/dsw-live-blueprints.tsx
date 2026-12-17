"use client";

import { useEffect, useState } from "react";

import { cn } from "cn";
import { AlertCircle, ArrowLeftRight, Check, EyeOff, Lock, Scale } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type OrbState, ThinkingOrb } from "thinking-orbs";

import type { LiveActorKind, LiveAgentChoreography } from "./live-agent-choreography";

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

/**
 * Flush 2px top-edge scanning shimmer beam for DSW V2 cards while the agent or critic is actively working.
 */
export function DswLiveScanBeam({
  actor = "agent",
  reducedMotion = false,
}: {
  actor?: LiveActorKind;
  reducedMotion?: boolean;
}) {
  if (reducedMotion) return null;
  const isCritic = actor === "critic";
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-px overflow-hidden">
      <motion.span
        className={cn(
          "block h-full w-2/5 bg-gradient-to-r from-transparent to-transparent",
          isCritic ? "via-violet-500/65" : "via-sky-500/65",
        )}
        animate={{ x: ["-110%", "310%"] }}
        transition={{ duration: 1.9, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }}
      />
    </span>
  );
}

/**
 * Compact 1-line live action strip displayed above populated DSW V2 cards while the agent is streaming updates.
 */
export function DswLiveActionStrip({
  choreography,
  reducedMotion = false,
}: {
  choreography: LiveAgentChoreography;
  reducedMotion?: boolean;
}) {
  const isCritic = choreography.actor === "critic";
  const cols = choreography.focusedColumns.slice(0, 3);
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-[11.5px]",
        isCritic ? "border-violet-500/30 bg-violet-500/[0.04]" : "border-sky-500/30 bg-sky-500/[0.04]",
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className="relative flex size-1.5 shrink-0" aria-hidden>
          {!reducedMotion && (
            <span
              className={cn(
                "absolute inline-flex size-full animate-ping rounded-full opacity-75",
                isCritic ? "bg-violet-500" : "bg-sky-500",
              )}
            />
          )}
          <span
            className={cn(
              "relative inline-flex size-1.5 rounded-full",
              isCritic ? "bg-violet-600 dark:bg-violet-400" : "bg-sky-600 dark:bg-sky-400",
            )}
          />
        </span>
        <span className="truncate font-medium text-foreground">{choreography.action}</span>
        {cols.length > 0 && (
          <span className="hidden items-center gap-1 sm:inline-flex">
            {cols.map((col) => (
              <code
                key={col}
                className="rounded border border-border/70 bg-background/80 px-1.5 py-px font-mono text-[10px] text-foreground/85"
              >
                {col}
              </code>
            ))}
          </span>
        )}
      </div>
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border/80 bg-background/80 px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
        <span className="font-semibold text-foreground/85">{choreography.actorCode}</span>
        <span>·</span>
        <span>{choreography.actorName}</span>
      </span>
    </div>
  );
}

export type DswBlueprintPhase = "survey" | "diagnose" | "treat" | "verify" | "handoff";

const DSW_PHASE_BLUEPRINT_META: Record<
  DswBlueprintPhase,
  {
    eyebrow: string;
    badge: string;
    tag: string;
    caption: string;
    stages: readonly { num: string; label: string; hint: string }[];
  }
> = {
  survey: {
    eyebrow: "Scanning dataset profile & coverage",
    badge: "PROFILE SCAN",
    tag: "25 CHECKS",
    caption: "Computing column distributions, gaps, and check suite coverage.",
    stages: [
      { num: "01", label: "Column types & gaps", hint: "Measuring missingness, cardinality, and value ranges" },
      { num: "02", label: "Distributions & skew", hint: "Building histograms and category share profiles" },
      { num: "03", label: "Check suite coverage", hint: "Accounting for every error class in the catalogue" },
      { num: "04", label: "Leakage pre-screen", hint: "Checking timing availability and post-outcome risk" },
    ],
  },
  diagnose: {
    eyebrow: "Triaging data quality findings",
    badge: "QUALITY TRIAGE",
    tag: "DIAGNOSE",
    caption: "Grouping detected anomalies by check family and assessing severity.",
    stages: [
      { num: "01", label: "Aggregate signals", hint: "Collecting findings across missingness, duplicates & outliers" },
      { num: "02", label: "Inspect affected rows", hint: "Tracing impact across columns and observation units" },
      { num: "03", label: "Classify each finding", hint: "Separating true errors from valid data features" },
      { num: "04", label: "Record rationale", hint: "Preparing transparent audit notes for every decision" },
    ],
  },
  treat: {
    eyebrow: "Drafting cleaning recipe & cell diff",
    badge: "RECIPE BUILDER",
    tag: "CLEAN DIFF",
    caption: "Composing reversible transformation steps and verifying cell-level diffs.",
    stages: [
      { num: "01", label: "Propose cleaning steps", hint: "Mapping approved findings to deterministic transforms" },
      { num: "02", label: "Verify handling rules", hint: "Ensuring steps obey leakage and holdout constraints" },
      { num: "03", label: "Preview cell diff", hint: "Computing exact rows dropped and cells patched" },
      { num: "04", label: "Stage clean revision", hint: "Preparing reproducible pipeline from Raw v0" },
    ],
  },
  verify: {
    eyebrow: "Running verification & clearance audit",
    badge: "3-GATE AUDIT",
    tag: "REPRODUCIBLE",
    caption: "Rebuilding from Raw v0 and checking Exploration, Analysis & Confirmation gates.",
    stages: [
      { num: "01", label: "Deterministic rebuild", hint: "Confirming source + recipe reproduces Clean revision" },
      { num: "02", label: "Re-run quality checks", hint: "Verifying no untreated issues remain after cleaning" },
      { num: "03", label: "Score 3 clearance gates", hint: "Evaluating Exploration, Analysis & Confirmation rules" },
      { num: "04", label: "Compile limitations", hint: "Carrying forward unresolved notes for downstream stages" },
    ],
  },
  handoff: {
    eyebrow: "Assembling research handoff package",
    badge: "HANDOFF SEAL",
    tag: "DATA CARD",
    caption: "Sealing holdout boundaries, downstream guardrails, and carried limitations.",
    stages: [
      { num: "01", label: "Lock holdout boundary", hint: "Verifying exploration vs. sealed confirmatory split" },
      { num: "02", label: "Bind column guardrails", hint: "Enforcing outcome, time order & leakage exclusions" },
      { num: "03", label: "Attach audit evidence", hint: "Linking notebook, review pack & carried limitations" },
      { num: "04", label: "Ready for Hypothesis", hint: "Publishing immutable Data Card for downstream runs" },
    ],
  },
};

function DswPhaseSchematicSvg({ phase, activeIdx }: { phase: DswBlueprintPhase; activeIdx: number }) {
  if (phase === "survey") {
    return (
      <svg aria-hidden viewBox="0 0 130 96" className="mt-2.5 h-auto w-full" fill="none">
        {[12, 34, 56, 78].map((y, idx) => (
          <g key={y}>
            <rect
              x="6"
              y={y}
              width="34"
              height="12"
              rx="2.5"
              className={idx === activeIdx ? "fill-foreground/18 stroke-foreground/55" : "fill-muted stroke-border"}
              strokeWidth="0.9"
            />
            {[46, 56, 66, 76, 86, 96, 106, 116].map((x, b) => {
              const h = ((idx * 3 + b * 5) % 9) + 3;
              return (
                <rect
                  key={`${y}-${x}`}
                  x={x}
                  y={y + 12 - h}
                  width="6"
                  height={h}
                  rx="1"
                  className={idx === activeIdx ? "fill-teal-600/75 dark:fill-teal-400/75" : "fill-foreground/20"}
                />
              );
            })}
          </g>
        ))}
      </svg>
    );
  }

  if (phase === "diagnose") {
    return (
      <svg aria-hidden viewBox="0 0 130 96" className="mt-2.5 h-auto w-full" fill="none">
        {[
          { x: 6, y: 10, w: 56, h: 36, tone: "stroke-rose-500/60 fill-rose-500/8" },
          { x: 68, y: 10, w: 56, h: 36, tone: "stroke-amber-500/60 fill-amber-500/8" },
          { x: 6, y: 52, w: 56, h: 36, tone: "stroke-teal-600/50 fill-teal-500/8" },
          { x: 68, y: 52, w: 56, h: 36, tone: "stroke-border fill-muted/50" },
        ].map((box, idx) => (
          <g key={`${box.x}-${box.y}`}>
            <rect
              x={box.x}
              y={box.y}
              width={box.w}
              height={box.h}
              rx="4"
              className={idx === activeIdx ? box.tone : "fill-muted/35 stroke-border"}
              strokeWidth={idx === activeIdx ? "1.3" : "0.9"}
            />
            <line
              x1={box.x + 8}
              y1={box.y + 13}
              x2={box.x + 36}
              y2={box.y + 13}
              className="stroke-foreground/45"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <line
              x1={box.x + 8}
              y1={box.y + 23}
              x2={box.x + 44}
              y2={box.y + 23}
              className="stroke-foreground/20"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </g>
        ))}
      </svg>
    );
  }

  if (phase === "treat") {
    return (
      <svg aria-hidden viewBox="0 0 130 96" className="mt-2.5 h-auto w-full" fill="none">
        <line x1="20" y1="30" x2="110" y2="30" className="stroke-border" strokeWidth="1.5" strokeDasharray="3 3" />
        {[16, 48, 80, 112].map((cx, idx) => (
          <circle
            key={cx}
            cx={cx}
            cy="30"
            r="9"
            className={
              idx <= activeIdx ? "fill-teal-500/15 stroke-teal-600 dark:stroke-teal-400" : "fill-muted stroke-border"
            }
            strokeWidth="1.3"
          />
        ))}
        {/* Cell diff grid below */}
        {[54, 66, 78].map((y, r) =>
          [10, 38, 66, 94].map((x, c) => (
            <rect
              key={`${r}-${c}`}
              x={x}
              y={y}
              width="24"
              height="8"
              rx="1.5"
              className={
                (r + c) % 3 === activeIdx % 3
                  ? "fill-amber-500/35 stroke-amber-600/50"
                  : "fill-muted/70 stroke-border/70"
              }
              strokeWidth="0.7"
            />
          )),
        )}
      </svg>
    );
  }

  if (phase === "verify") {
    return (
      <svg aria-hidden viewBox="0 0 130 96" className="mt-2.5 h-auto w-full" fill="none">
        {[
          { x: 6, label: "G1" },
          { x: 47, label: "G2" },
          { x: 88, label: "G3" },
        ].map((gate, idx) => (
          <g key={gate.label}>
            <rect
              x={gate.x}
              y="10"
              width="36"
              height="76"
              rx="4"
              className={
                idx === activeIdx % 3
                  ? "fill-teal-500/10 stroke-teal-600/70 dark:stroke-teal-400/70"
                  : "fill-muted/35 stroke-border"
              }
              strokeWidth={idx === activeIdx % 3 ? "1.3" : "0.9"}
            />
            {[24, 40, 56, 70].map((ly) => (
              <line
                key={`${gate.label}-${ly}`}
                x1={gate.x + 7}
                y1={ly}
                x2={gate.x + 29}
                y2={ly}
                className={idx <= activeIdx % 3 ? "stroke-teal-600/55 dark:stroke-teal-400/55" : "stroke-foreground/20"}
                strokeWidth="2"
                strokeLinecap="round"
              />
            ))}
          </g>
        ))}
      </svg>
    );
  }

  // handoff: 2D table X-ray + sealed confirmatory band
  return (
    <svg aria-hidden viewBox="0 0 130 96" className="mt-2.5 h-auto w-full" fill="none">
      <rect
        x="6"
        y="10"
        width="84"
        height="52"
        rx="3.5"
        className="fill-teal-500/10 stroke-teal-600/50"
        strokeWidth="1"
      />
      <rect
        x="94"
        y="10"
        width="30"
        height="52"
        rx="3.5"
        className="fill-rose-500/12 stroke-rose-500/50"
        strokeWidth="1"
      />
      <rect
        x="6"
        y="68"
        width="118"
        height="18"
        rx="3.5"
        className={activeIdx >= 2 ? "fill-amber-500/15 stroke-amber-600/70" : "fill-muted/50 stroke-border"}
        strokeWidth="1.1"
        strokeDasharray="3 2"
      />
      {[24, 38, 52].map((y) => (
        <line
          key={y}
          x1="14"
          y1={y}
          x2="82"
          y2={y}
          className="stroke-foreground/20"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      ))}
    </svg>
  );
}

/**
 * Scientific monochrome streaming blueprint for DSW V2 phases (Survey, Diagnose, Treat, Validate, Handoff).
 * Renders cleanly while the agent is computing the phase's primary artifacts, then yields immediately once data arrives.
 */
export function DswPhaseBlueprint({
  phase,
  choreography,
  reducedMotion = false,
}: {
  phase: DswBlueprintPhase;
  choreography?: LiveAgentChoreography | null;
  reducedMotion?: boolean;
}) {
  const meta = DSW_PHASE_BLUEPRINT_META[phase];
  const [beat, setBeat] = useState(0);

  useEffect(() => {
    if (reducedMotion) return;
    const id = window.setInterval(() => {
      setBeat((prev) => (prev + 1) % meta.stages.length);
    }, 2400);
    return () => window.clearInterval(id);
  }, [meta.stages.length, reducedMotion]);

  const activeIdx = reducedMotion ? 0 : beat;

  return (
    <div
      role="status"
      aria-live="polite"
      className="@container relative flex flex-col gap-4 overflow-hidden rounded-xl border border-border bg-card p-5"
    >
      <DswLiveScanBeam actor={choreography?.actor ?? "agent"} reducedMotion={reducedMotion} />

      <div className="flex flex-wrap items-center justify-between gap-2 border-border/60 border-b pb-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="relative flex size-1.5 shrink-0" aria-hidden>
            {!reducedMotion && (
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-sky-500/60 opacity-75" />
            )}
            <span className="relative inline-flex size-1.5 rounded-full bg-sky-600 dark:bg-sky-400" />
          </span>
          <span className="truncate font-mono font-medium text-[10.5px] text-muted-foreground uppercase tracking-widest">
            {choreography?.action ? choreography.action : meta.eyebrow}
          </span>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-muted/50 px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
          <span>{choreography?.actorCode ?? "DA"}</span>
          <span>·</span>
          <span>{choreography?.actorName ?? "Data agent"}</span>
        </span>
      </div>

      <div className="grid items-start gap-5 @md:grid-cols-[13rem_minmax(0,1fr)]">
        {/* Left: Phase schematic with sweeping laser scan */}
        <div className="relative mx-auto w-full max-w-[14rem] overflow-hidden rounded-lg border border-border bg-background p-3 shadow-2xs @md:mx-0">
          <div className="flex items-center justify-between gap-2">
            <span className="rounded-xs border border-border/80 bg-muted/70 px-1.5 py-px font-mono font-medium text-[8px] text-foreground/80 uppercase tracking-widest">
              {meta.badge}
            </span>
            <span className="font-mono text-[9px] text-muted-foreground">{meta.tag}</span>
          </div>

          <DswPhaseSchematicSvg phase={phase} activeIdx={activeIdx} />

          {!reducedMotion && <BlueprintHorizontalScan duration={3.4} />}
        </div>

        {/* Right: 4-stage live progress list */}
        <div className="flex min-w-0 flex-col gap-2">
          <p className="text-muted-foreground text-xs leading-relaxed">{meta.caption}</p>
          <ol className="flex flex-col gap-1.5">
            {meta.stages.map((stage, idx) => {
              const isActive = idx === activeIdx;
              const isDone = idx < activeIdx;
              return (
                <li
                  key={stage.num}
                  className={cn(
                    "flex items-start gap-2.5 rounded-lg border px-3 py-2 text-xs transition-colors",
                    isActive
                      ? "border-sky-500/35 bg-sky-500/[0.04]"
                      : isDone
                        ? "border-teal-600/20 bg-teal-500/[0.03]"
                        : "border-border/60 bg-muted/20",
                  )}
                >
                  <span
                    className={cn(
                      "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full font-mono text-[9.5px] font-semibold",
                      isActive
                        ? "bg-foreground text-background"
                        : isDone
                          ? "bg-teal-600/15 text-teal-800 dark:text-teal-300"
                          : "bg-muted text-muted-foreground",
                    )}
                  >
                    {isDone ? <Check className="size-2.5" aria-hidden /> : stage.num}
                  </span>
                  <div className="min-w-0">
                    <div
                      className={cn("font-medium leading-snug", isActive ? "text-foreground" : "text-foreground/85")}
                    >
                      {stage.label}
                    </div>
                    <div className="text-[11px] text-muted-foreground leading-snug">{stage.hint}</div>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </div>
  );
}
