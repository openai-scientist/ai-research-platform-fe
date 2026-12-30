"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { cn } from "cn";
import { ArrowRight, Check, RotateCcw } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import type { HypothesisItem, QuestionPhaseItem, ResearchQuestionItem } from "@/lib/api/services/hsw";

import { AnimatedNumber } from "../../../_components/run-studio/animated-number";

/* ============================================================================
 * 1. CRISP HTML + PIXEL-EXACT DOM-MEASURED BÉZIER DISCOURSE FLOW (Step 2)
 * ========================================================================== */
interface EdgeGeom {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: "left" | "right";
  col?: string;
  hypId?: string;
  rival?: boolean;
}

export function DiscourseFlowGraph({
  dataLabel,
  columns,
  questions,
  hypotheses = [],
  hypothesesCount,
  linkedQuestions,
  onOpenHypotheses,
  animateOnMount = false,
}: {
  dataLabel: string;
  columns: string[];
  questions: ResearchQuestionItem[];
  hypotheses?: HypothesisItem[];
  hypothesesCount: number;
  linkedQuestions: ReadonlySet<string>;
  onOpenHypotheses?: () => void;
  animateOnMount?: boolean;
}) {
  const [hoveredCol, setHoveredCol] = useState<string | null>(null);
  const [hoveredHyp, setHoveredHyp] = useState<string | null>(null);
  const [edges, setEdges] = useState<EdgeGeom[]>([]);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [replayTick, setReplayTick] = useState(0);
  const reducedMotion = Boolean(useReducedMotion());
  const skipAssemblyAnim = reducedMotion || (!animateOnMount && replayTick === 0);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const leftRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const midRef = useRef<HTMLDivElement | null>(null);
  const rightRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const leftNodes = columns.length > 0 ? columns.slice(0, 6) : [dataLabel || "Pinned Data Card"];
  const primaryQ = questions.find((q) => Boolean(q.chosen || q.chosen_by)) ?? questions[0] ?? null;
  const primaryIdx = primaryQ
    ? Math.max(
        0,
        questions.findIndex((q) => q.id === primaryQ.id),
      )
    : 0;
  const hypNodes = hypotheses.slice(0, 4);

  const hypUsesCol = (h: HypothesisItem, col: string) =>
    Object.values(h.columns ?? {})
      .flat()
      .includes(col);

  const leftKey = leftNodes.join("|");
  const rightKey = hypNodes.map((h) => h.id).join("|");
  const primaryId = primaryQ?.id ?? "";
  const assemblyKey = `${leftKey}::${primaryId}::${rightKey}::${replayTick}`;

  // Stagger timings for piece-by-piece assembly:
  // 1. Left signals snap in -> 2. Left Bézier wires draw -> 3. Primary Question locks in -> 4. Right wires & claims snap in.
  const signalStep = 0.085;
  const leftWireStart = 0.1;
  const midDelay = leftWireStart + Math.max(1, leftNodes.length) * signalStep + 0.16;
  const rightWireDelay = midDelay + 0.24;
  const rightCardDelay = rightWireDelay + 0.14;

  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure whenever node keys change
  const measure = useCallback(() => {
    const stage = stageRef.current;
    const midEl = midRef.current;
    if (!stage || !midEl) {
      setEdges([]);
      return;
    }
    const sRect = stage.getBoundingClientRect();
    if (sRect.width === 0 || sRect.height === 0) return;

    const mRect = midEl.getBoundingClientRect();
    const midLeftX = mRect.left - sRect.left;
    const midRightX = mRect.right - sRect.left;
    const midCenterY = mRect.top - sRect.top + mRect.height / 2;

    const next: EdgeGeom[] = [];

    for (const col of leftNodes) {
      const el = leftRefs.current.get(col);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.right < mRect.left - 4) {
        next.push({
          id: `l:${col}`,
          x1: r.right - sRect.left,
          y1: r.top - sRect.top + r.height / 2,
          x2: midLeftX,
          y2: midCenterY,
          kind: "left",
          col,
        });
      }
    }

    const targets =
      hypNodes.length > 0
        ? hypNodes.map((h) => ({ id: h.id, rival: Boolean(h.rival) }))
        : [{ id: "__empty__", rival: false }];
    for (const t of targets) {
      const el = rightRefs.current.get(t.id);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (mRect.right < r.left - 4) {
        next.push({
          id: `r:${t.id}`,
          x1: midRightX,
          y1: midCenterY,
          x2: r.left - sRect.left,
          y2: r.top - sRect.top + r.height / 2,
          kind: "right",
          hypId: t.id === "__empty__" ? undefined : t.id,
          rival: t.rival,
        });
      }
    }

    setStageSize({ w: sRect.width, h: sRect.height });
    setEdges(next);
  }, [leftKey, rightKey, primaryId]);

  useLayoutEffect(() => {
    measure();
  }, [measure]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(stage);
    return () => observer.disconnect();
  }, [measure]);

  return (
    <section
      aria-label="Research discourse flow from data signals to questions and hypotheses"
      className="flex flex-col gap-3 rounded-xl border border-border/80 bg-muted/20 p-4"
    >
      {/* Column headers */}
      <div className="hidden items-center font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-wider @2xl:grid @2xl:grid-cols-[12rem_minmax(0,1.2fr)_minmax(0,1.15fr)] @2xl:gap-x-10">
        <span>Data signals ({leftNodes.length})</span>
        <span>Primary question</span>
        <span className="flex items-center justify-between gap-2">
          <span>Testable claims</span>
          <span className="flex items-center gap-2">
            <span className="tabular-nums">{hypothesesCount}</span>
            {!reducedMotion && (
              <button
                type="button"
                onClick={() => setReplayTick((n) => n + 1)}
                title="Replay flow assembly"
                className="inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-[9.5px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <RotateCcw className="size-2.5" aria-hidden />
                <span>Replay</span>
              </button>
            )}
          </span>
        </span>
      </div>

      <div
        ref={stageRef}
        className="relative grid grid-cols-1 items-center gap-3 @2xl:grid-cols-[12rem_minmax(0,1.2fr)_minmax(0,1.15fr)] @2xl:gap-x-10"
      >
        {/* Pixel-exact SVG Bézier overlay measured from stationary DOM wrappers */}
        {edges.length > 0 && stageSize.w > 0 && (
          <svg
            aria-hidden
            width={stageSize.w}
            height={stageSize.h}
            viewBox={`0 0 ${stageSize.w} ${stageSize.h}`}
            className="pointer-events-none absolute inset-0 hidden overflow-visible @2xl:block"
            fill="none"
          >
            {edges.map((e, edgeIdx) => {
              const cx = (e.x1 + e.x2) / 2;
              const d = `M ${e.x1} ${e.y1} C ${cx} ${e.y1}, ${cx} ${e.y2}, ${e.x2} ${e.y2}`;
              if (e.kind === "left") {
                const col = e.col ?? "";
                const colIdx = Math.max(0, leftNodes.indexOf(col));
                const wireDelay = leftWireStart + colIdx * signalStep;
                const active =
                  hoveredCol === col ||
                  (hoveredHyp !== null && hypNodes.some((h) => h.id === hoveredHyp && hypUsesCol(h, col)));
                const dimmed = (hoveredCol !== null && !active) || (hoveredHyp !== null && !active);
                return (
                  <g key={`${assemblyKey}:${e.id}`}>
                    <motion.path
                      d={d}
                      initial={skipAssemblyAnim ? false : { pathLength: 0, opacity: 0 }}
                      animate={{ pathLength: 1, opacity: 1 }}
                      transition={{
                        pathLength: {
                          duration: skipAssemblyAnim ? 0 : 0.36,
                          delay: skipAssemblyAnim ? 0 : wireDelay,
                          ease: [0.22, 1, 0.36, 1],
                        },
                        opacity: { duration: skipAssemblyAnim ? 0 : 0.14, delay: skipAssemblyAnim ? 0 : wireDelay },
                      }}
                      strokeWidth={active ? 2 : 1.3}
                      className={cn(
                        "transition-colors duration-150",
                        active
                          ? "stroke-teal-700 dark:stroke-teal-400"
                          : dimmed
                            ? "stroke-border/45"
                            : "stroke-foreground/30",
                      )}
                    />
                    <motion.circle
                      cx={e.x1}
                      cy={e.y1}
                      r={2.5}
                      initial={skipAssemblyAnim ? false : { scale: 0, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{
                        duration: skipAssemblyAnim ? 0 : 0.2,
                        delay: skipAssemblyAnim ? 0 : Math.max(0, wireDelay - 0.04),
                      }}
                      className={active ? "fill-teal-700 dark:fill-teal-400" : "fill-foreground/45"}
                    />
                  </g>
                );
              }
              const h = e.hypId ? hypNodes.find((item) => item.id === e.hypId) : undefined;
              const rightIdx = h
                ? Math.max(
                    0,
                    hypNodes.findIndex((item) => item.id === h.id),
                  )
                : edgeIdx;
              const wireDelay = rightWireDelay + rightIdx * 0.08;
              const active =
                Boolean(h) &&
                (hoveredHyp === h?.id || (hoveredCol !== null && Boolean(h && hypUsesCol(h, hoveredCol))));
              const dimmed = Boolean(h) && ((hoveredHyp !== null && !active) || (hoveredCol !== null && !active));
              const isLinked = !primaryQ || linkedQuestions.size === 0 || linkedQuestions.has(primaryQ.id);
              const strokeCls =
                !h || !isLinked || dimmed
                  ? "stroke-border/75"
                  : e.rival
                    ? active
                      ? "stroke-amber-600 dark:stroke-amber-400"
                      : "stroke-amber-600/50"
                    : active
                      ? "stroke-teal-700 dark:stroke-teal-400"
                      : "stroke-teal-700/50 dark:stroke-teal-400/50";
              const dotCls =
                !h || !isLinked || dimmed
                  ? "fill-border"
                  : e.rival
                    ? "fill-amber-600"
                    : "fill-teal-700 dark:fill-teal-400";
              return (
                <g key={`${assemblyKey}:${e.id}`}>
                  <motion.path
                    d={d}
                    initial={skipAssemblyAnim ? false : { pathLength: 0, opacity: 0 }}
                    animate={{ pathLength: 1, opacity: 1 }}
                    transition={{
                      pathLength: {
                        duration: skipAssemblyAnim ? 0 : 0.34,
                        delay: skipAssemblyAnim ? 0 : wireDelay,
                        ease: [0.22, 1, 0.36, 1],
                      },
                      opacity: { duration: skipAssemblyAnim ? 0 : 0.14, delay: skipAssemblyAnim ? 0 : wireDelay },
                    }}
                    strokeWidth={active ? 2 : 1.3}
                    strokeDasharray={!h || e.rival ? "4 3" : undefined}
                    className={cn("transition-colors duration-150", strokeCls)}
                  />
                  <motion.circle
                    cx={e.x2}
                    cy={e.y2}
                    r={2.5}
                    initial={skipAssemblyAnim ? false : { scale: 0, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{
                      duration: skipAssemblyAnim ? 0 : 0.2,
                      delay: skipAssemblyAnim ? 0 : wireDelay + 0.22,
                    }}
                    className={dotCls}
                  />
                </g>
              );
            })}
          </svg>
        )}

        {/* Column 1: Data signals (each piece slides & snaps in sequentially) */}
        <div className="relative z-10 flex flex-col justify-center gap-2">
          <span className="font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-wider @2xl:hidden">
            Data signals
          </span>
          {leftNodes.map((col, idx) => {
            const active =
              hoveredCol === col ||
              (hoveredHyp !== null && hypNodes.some((h) => h.id === hoveredHyp && hypUsesCol(h, col)));
            const dimmed = (hoveredCol !== null && !active) || (hoveredHyp !== null && !active);
            return (
              <div
                key={col}
                ref={(el) => {
                  if (el) leftRefs.current.set(col, el);
                  else leftRefs.current.delete(col);
                }}
              >
                <motion.button
                  key={`${assemblyKey}:l:${col}`}
                  type="button"
                  initial={skipAssemblyAnim ? false : { opacity: 0, x: -16, scale: 0.96 }}
                  animate={{ opacity: 1, x: 0, scale: 1 }}
                  transition={{
                    type: "spring",
                    stiffness: 380,
                    damping: 28,
                    delay: skipAssemblyAnim ? 0 : idx * signalStep,
                  }}
                  onMouseEnter={() => setHoveredCol(col)}
                  onMouseLeave={() => setHoveredCol(null)}
                  onFocus={() => setHoveredCol(col)}
                  onBlur={() => setHoveredCol(null)}
                  className={cn(
                    "flex w-full cursor-default items-center gap-2 rounded-lg border bg-card px-2.5 py-2 text-left font-mono text-xs transition-colors",
                    active
                      ? "border-teal-700/55 bg-teal-500/[0.05] text-foreground shadow-2xs dark:border-teal-400/55"
                      : "border-border/80 text-foreground/90 hover:border-foreground/35",
                    dimmed && "opacity-45",
                  )}
                >
                  <span
                    className={cn(
                      "size-1.5 shrink-0 rounded-full",
                      active ? "bg-teal-700 dark:bg-teal-400" : "bg-foreground/50",
                    )}
                    aria-hidden
                  />
                  <span className="truncate" title={col}>
                    {col}
                  </span>
                </motion.button>
              </div>
            );
          })}
        </div>

        {/* Column 2: Primary Question (locks into place right as left wires converge) */}
        <div className="relative z-10 flex flex-col justify-center">
          <span className="mb-1.5 font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-wider @2xl:hidden">
            Primary question
          </span>
          <div
            ref={(el) => {
              midRef.current = el;
            }}
          >
            {primaryQ ? (
              <motion.button
                key={`${assemblyKey}:mid:${primaryQ.id}`}
                type="button"
                initial={skipAssemblyAnim ? false : { opacity: 0, scale: 0.95, y: 8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{
                  type: "spring",
                  stiffness: 340,
                  damping: 26,
                  delay: skipAssemblyAnim ? 0 : midDelay,
                }}
                onClick={() => document.getElementById(`question-${primaryQ.id}`)?.focus()}
                className="flex w-full cursor-pointer flex-col gap-2 rounded-xl border border-teal-700/35 bg-card p-3.5 text-left shadow-2xs transition-colors hover:border-teal-700/60 dark:border-teal-400/35 dark:hover:border-teal-400/60"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 font-mono text-[10.5px]">
                    <span className="rounded bg-foreground px-1.5 py-px font-semibold text-background">
                      Q{primaryIdx + 1}
                    </span>
                    <span className="text-muted-foreground capitalize">{primaryQ.family}</span>
                  </div>
                  {Boolean(primaryQ.chosen || primaryQ.chosen_by) && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-teal-500/12 px-2 py-px font-mono text-[10px] font-medium text-teal-800 dark:text-teal-300">
                      <Check className="size-2.5" aria-hidden />
                      Primary
                    </span>
                  )}
                </div>
                <p className="font-heading text-[13.5px] font-medium text-foreground leading-snug">{primaryQ.text}</p>
                {primaryQ.unit && (
                  <span className="font-mono text-[10.5px] text-muted-foreground">Unit: {primaryQ.unit}</span>
                )}
              </motion.button>
            ) : (
              <motion.div
                key={`${assemblyKey}:mid:empty`}
                initial={skipAssemblyAnim ? false : { opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: skipAssemblyAnim ? 0 : 0.25, delay: skipAssemblyAnim ? 0 : midDelay }}
                className="rounded-xl border border-dashed bg-card px-4 py-5 text-center text-muted-foreground text-xs"
              >
                Awaiting primary research question
              </motion.div>
            )}
          </div>
        </div>

        {/* Column 3: Individual Testable Hypotheses (slide in from right as right wires arrive) */}
        <div className="relative z-10 flex flex-col justify-center gap-2">
          <span className="font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-wider @2xl:hidden">
            Testable hypotheses ({hypothesesCount})
          </span>
          {hypNodes.length > 0 ? (
            hypNodes.map((h, idx) => {
              const active = hoveredHyp === h.id || (hoveredCol !== null && hypUsesCol(h, hoveredCol));
              const dimmed = (hoveredHyp !== null && !active) || (hoveredCol !== null && !active);
              return (
                <div
                  key={h.id}
                  ref={(el) => {
                    if (el) rightRefs.current.set(h.id, el);
                    else rightRefs.current.delete(h.id);
                  }}
                >
                  <motion.button
                    key={`${assemblyKey}:r:${h.id}`}
                    type="button"
                    initial={skipAssemblyAnim ? false : { opacity: 0, x: 16, scale: 0.96 }}
                    animate={{ opacity: 1, x: 0, scale: 1 }}
                    transition={{
                      type: "spring",
                      stiffness: 360,
                      damping: 28,
                      delay: skipAssemblyAnim ? 0 : rightCardDelay + idx * 0.085,
                    }}
                    onMouseEnter={() => setHoveredHyp(h.id)}
                    onMouseLeave={() => setHoveredHyp(null)}
                    onFocus={() => setHoveredHyp(h.id)}
                    onBlur={() => setHoveredHyp(null)}
                    onClick={() => onOpenHypotheses?.()}
                    className={cn(
                      "group flex w-full cursor-pointer flex-col gap-1 rounded-lg border bg-card px-3 py-2 text-left transition-colors",
                      h.rival
                        ? active
                          ? "border-amber-600/60 bg-amber-500/[0.06] dark:border-amber-400/60"
                          : "border-border/80 hover:border-amber-600/45"
                        : active
                          ? "border-teal-700/60 bg-teal-500/[0.06] dark:border-teal-400/60"
                          : "border-teal-700/25 hover:border-teal-700/50 dark:border-teal-400/25",
                      dimmed && "opacity-45",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                      <span className="flex items-center gap-1.5">
                        <span
                          className={cn(
                            "font-semibold",
                            h.rival ? "text-amber-800 dark:text-amber-300" : "text-teal-800 dark:text-teal-300",
                          )}
                        >
                          H{idx + 1}
                        </span>
                        <span className="text-muted-foreground">{h.rival ? "Rival" : "Main"}</span>
                      </span>
                      <ArrowRight
                        className="size-3 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100"
                        aria-hidden
                      />
                    </div>
                    <p className="line-clamp-2 text-foreground/90 text-[11.5px] leading-snug">{h.statement}</p>
                  </motion.button>
                </div>
              );
            })
          ) : (
            <div
              ref={(el) => {
                if (el) rightRefs.current.set("__empty__", el);
                else rightRefs.current.delete("__empty__");
              }}
            >
              <motion.button
                key={`${assemblyKey}:r:empty`}
                type="button"
                initial={skipAssemblyAnim ? false : { opacity: 0, x: 16, scale: 0.96 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                transition={{
                  type: "spring",
                  stiffness: 360,
                  damping: 28,
                  delay: skipAssemblyAnim ? 0 : rightCardDelay,
                }}
                onClick={() => onOpenHypotheses?.()}
                className="flex w-full cursor-pointer flex-col gap-1 rounded-xl border border-dashed bg-card px-3.5 py-4 text-left transition-colors hover:border-foreground/30"
              >
                <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">Next stage</span>
                <span className="font-medium text-foreground text-xs">
                  {hypothesesCount > 0
                    ? `${hypothesesCount} formal ${hypothesesCount === 1 ? "hypothesis" : "hypotheses"}`
                    : "Form hypotheses in Step 5 →"}
                </span>
              </motion.button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/* ============================================================================
 * Phase readiness
 * ========================================================================== */
export function ReadinessRingSvg({
  phases,
  onSelectPhase,
  metExits,
  totalExits,
}: {
  phases: QuestionPhaseItem[];
  selectedPhase?: string | null;
  onSelectPhase: (key: string | null) => void;
  metExits: number;
  totalExits: number;
}) {
  const pct = totalExits > 0 ? Math.round((metExits / totalExits) * 100) : 0;
  const r = 46;
  const circumference = 2 * Math.PI * r;
  const ratio = totalExits > 0 ? Math.min(1, Math.max(0, metExits / totalExits)) : 0;
  const firstOpenPhase = phases.find((p) => p.exit.some((e) => !e.met))?.key ?? phases[0]?.key ?? null;

  return (
    <button
      type="button"
      onClick={() => onSelectPhase(firstOpenPhase)}
      aria-label={`${pct}% of readiness exit conditions met (${metExits} of ${totalExits}). Click to inspect requirements.`}
      className="group relative size-24 shrink-0 cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-teal-600"
    >
      <svg viewBox="0 0 112 112" className="size-full -rotate-90" aria-hidden>
        <circle cx="56" cy="56" r={r} fill="none" strokeWidth="7.5" className="stroke-muted" />
        <motion.circle
          cx="56"
          cy="56"
          r={r}
          fill="none"
          strokeWidth="7.5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: circumference * (1 - ratio) }}
          transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
          className={cn(
            "transition-opacity group-hover:opacity-85",
            ratio >= 1 ? "stroke-teal-600 dark:stroke-teal-400" : "stroke-teal-600/90 dark:stroke-teal-400/90",
          )}
        />
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-mono text-lg font-semibold text-foreground tabular-nums leading-none">
          <AnimatedNumber value={pct} duration={650} />%
        </span>
        <span className="mt-1 font-mono text-[10px] text-muted-foreground tabular-nums">
          {metExits}/{totalExits} met
        </span>
      </div>
    </button>
  );
}
