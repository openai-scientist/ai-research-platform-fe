"use client";

import { cn } from "cn";
import { Check, FileSearch, Lock } from "lucide-react";
import { motion } from "motion/react";

/**
 * GPU-composited vertical scanner sweep (`transform: translateY` only, zero layout reflow).
 */
function BlueprintVerticalScan({ duration = 3.0 }: { duration?: number }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <motion.div
        className="absolute inset-0 flex items-center will-change-transform"
        initial={{ y: "-38%" }}
        animate={{ y: ["-38%", "38%", "-38%"] }}
        transition={{ duration, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }}
      >
        <div className="relative flex w-full items-center">
          <div className="h-7 w-full bg-gradient-to-b from-transparent via-foreground/[0.07] to-transparent" />
          <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-foreground/55" />
        </div>
      </motion.div>
    </div>
  );
}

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

/**
 * Scientific monochrome blueprint shown in DSW Critique while the independent Critic
 * runs its blind pass and replays cited recipes before debate threads arrive.
 */
export function DswCritiqueBlueprint({ reducedMotion = false }: { reducedMotion?: boolean }) {
  const checks = [
    {
      num: "01",
      label: "Blind dataset audit",
      hint: "Inspecting data independently before reading Data agent",
      done: false,
      active: true,
    },
    {
      num: "02",
      label: "Replay cited runs",
      hint: "Re-executing recorded transforms & verifying numbers",
      done: false,
      active: false,
    },
    {
      num: "03",
      label: "Leakage & guardrails",
      hint: "Checking holdout boundary, timing & outcome isolation",
      done: false,
      active: false,
    },
    {
      num: "04",
      label: "Debate threads",
      hint: "Surfacing reproducible disagreements for your decision",
      done: false,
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
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-violet-500/60 opacity-75" />
            )}
            <span className="relative inline-flex size-1.5 rounded-full bg-violet-600 dark:bg-violet-400" />
          </span>
          <span className="truncate font-mono text-[10.5px] font-medium text-muted-foreground uppercase tracking-widest">
            Independent blind critique
          </span>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-muted/50 px-2 py-0.5 font-mono text-[10px] font-medium text-foreground/80">
          <span>CR</span>
          <span className="text-muted-foreground">·</span>
          <span className="text-muted-foreground">Critic</span>
        </span>
      </div>

      <div className="grid items-start gap-5 @md:grid-cols-[9.5rem_minmax(0,1fr)]">
        {/* Left: Archival A4 Audit Sheet with GPU vertical scan */}
        <div className="relative mx-auto w-[9.5rem] shrink-0 select-none @md:mx-0">
          <div
            aria-hidden
            className="absolute inset-0 translate-x-1 translate-y-1 rounded-lg border border-border/50 bg-muted/45"
          />
          <div className="relative aspect-[210/250] w-full overflow-hidden rounded-lg border border-border bg-background p-3 shadow-2xs">
            <svg aria-hidden viewBox="0 0 18 18" className="pointer-events-none absolute top-0 right-0 size-4.5">
              <polygon points="0,0 18,0 18,18" className="fill-card" />
              <polygon points="0,0 18,18 0,18" className="fill-muted/85" />
              <polyline points="0,0 0,18 18,18" fill="none" className="stroke-border" strokeWidth="1.2" />
            </svg>

            <div className="flex items-center gap-1.5 pr-4">
              <FileSearch className="size-3 shrink-0 text-muted-foreground" aria-hidden />
              <span className="rounded-xs border border-border/80 bg-muted/70 px-1.5 py-px font-mono text-[8px] font-medium text-foreground/80 uppercase tracking-widest">
                BLIND AUDIT
              </span>
            </div>

            <div className="mt-3 flex flex-col gap-2" aria-hidden>
              {[
                { ok: true, id: "c1" },
                { ok: true, id: "c2" },
                { ok: false, id: "c3" },
                { ok: true, id: "c4" },
                { ok: true, id: "c5" },
              ].map((row) => (
                <div key={row.id} className="flex items-center gap-1.5">
                  <div className={cn("h-[5px] flex-1 rounded-xs", row.ok ? "bg-foreground/15" : "bg-amber-600/35")} />
                  <span
                    className={cn(
                      "grid size-3.5 shrink-0 place-items-center rounded-full border text-[8px] font-semibold",
                      row.ok
                        ? "border-border bg-muted/60 text-teal-800 dark:text-teal-300"
                        : "border-amber-600/40 bg-amber-500/10 text-amber-800 dark:text-amber-300",
                    )}
                  >
                    {row.ok ? <Check className="size-2 stroke-[3]" /> : "!"}
                  </span>
                </div>
              ))}
            </div>

            {!reducedMotion && <BlueprintVerticalScan duration={2.9} />}
          </div>
        </div>

        {/* Right: Independent Critique Checkpoints */}
        <div className="flex min-w-0 flex-col gap-2.5">
          <div className="flex flex-col gap-0.5">
            <span className="font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-widest">
              Separate model · Independent verification
            </span>
            <p className="font-heading text-sm font-semibold text-foreground tracking-tight">
              Reviewing dataset blind &amp; replaying cited runs
            </p>
            <p className="text-xs text-muted-foreground">
              Runs in the background — verified disagreements stream into the debate panel automatically.
            </p>
          </div>

          <div className="grid gap-2 @lg:grid-cols-2">
            {checks.map((item) => (
              <div
                key={item.num}
                className={cn(
                  "flex min-w-0 items-start gap-2 rounded-lg border px-2.5 py-2 text-xs",
                  item.active ? "border-foreground/30 bg-muted/35" : "border-dashed border-border/75 bg-muted/15",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border font-mono text-[9px] font-semibold",
                    item.active
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-background text-muted-foreground",
                  )}
                >
                  {item.num}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-[9.5px] font-medium text-muted-foreground uppercase tracking-wider">
                    {item.label}
                  </div>
                  <p className="truncate text-[11.5px] text-foreground/85">{item.hint}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
