"use client";

import { useState } from "react";

import { cn } from "cn";
import { motion } from "motion/react";

import type { QuestionPhaseItem, ResearchQuestionItem } from "@/lib/api/services/hsw";

import { AnimatedNumber } from "../../../_components/run-studio/animated-number";

/* ============================================================================
 * 1. INTERACTIVE ANIMATED BÉZIER DISCOURSE FLOW GRAPH (Context & Questions)
 * ========================================================================== */
export function DiscourseFlowGraph({
  dataLabel,
  columns,
  questions,
  hypothesesCount,
  linkedQuestions,
  onOpenHypotheses,
}: {
  dataLabel: string;
  columns: string[];
  questions: ResearchQuestionItem[];
  hypothesesCount: number;
  linkedQuestions: ReadonlySet<string>;
  onOpenHypotheses?: () => void;
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const leftNodes = columns.length > 0 ? columns.slice(0, 4) : [dataLabel || "Pinned Data Card"];
  const midNodes =
    questions.length > 0
      ? questions.slice(0, 3).map((q, i) => ({
          id: q.id,
          tag: `Q${i + 1}`,
          label: q.text.length > 42 ? `${q.text.slice(0, 42)}…` : q.text,
          sub: q.family,
          primary: Boolean(q.chosen || q.chosen_by),
          cols: Object.values(q.targets ?? {}).flat(),
        }))
      : [
          {
            id: "q-placeholder",
            tag: "Q1",
            label: "Awaiting research question",
            sub: "propose or run agent",
            primary: false,
            cols: [] as string[],
          },
        ];

  const rightLabel =
    hypothesesCount > 0
      ? `${hypothesesCount} formal ${hypothesesCount === 1 ? "hypothesis" : "hypotheses"}`
      : "Hypotheses (Phase 5)";

  const H = Math.max(206, Math.max(leftNodes.length, midNodes.length) * 52 + 48);
  const W = 760;

  const yPos = (idx: number, total: number) => {
    const top = 46;
    const bottom = H - 26;
    if (total === 1) return (top + bottom) / 2;
    return top + (idx * (bottom - top)) / (total - 1);
  };

  const rightY = H / 2;

  const isEdgeHighlighted = (col: string, mid: (typeof midNodes)[number]) => {
    if (!hoveredId) return mid.primary;
    if (hoveredId === `col:${col}`) return mid.cols.length === 0 || mid.cols.includes(col);
    if (hoveredId === `q:${mid.id}`) return mid.cols.length === 0 || mid.cols.includes(col);
    return false;
  };

  return (
    <div className="w-full overflow-x-auto rounded-xl border border-border/70 bg-card p-3 shadow-2xs">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full min-w-[540px]"
        aria-label="Research discourse flow from data signals to questions and hypotheses"
      >
        <text x={16} y={16} className="fill-muted-foreground font-mono text-[9.5px] uppercase tracking-wider">
          Data signals
        </text>
        <text x={276} y={16} className="fill-muted-foreground font-mono text-[9.5px] uppercase tracking-wider">
          Research questions
        </text>
        <text x={590} y={16} className="fill-muted-foreground font-mono text-[9.5px] uppercase tracking-wider">
          Testable claims
        </text>

        {/* Animated Bézier curves: Left → Mid */}
        {leftNodes.map((col, li) => {
          const ly = yPos(li, leftNodes.length);
          return midNodes.map((m, mi) => {
            if (!m.cols.includes(col)) return null;
            const my = yPos(mi, midNodes.length);
            const x1 = 196;
            const x2 = 276;
            const cx = (x1 + x2) / 2;
            const active = isEdgeHighlighted(col, m);
            return (
              <motion.path
                key={`lm-${li}-${mi}`}
                d={`M ${x1} ${ly} C ${cx} ${ly}, ${cx} ${my}, ${x2} ${my}`}
                fill="none"
                strokeWidth={active ? 2 : 1.1}
                initial={{ pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: hoveredId && !active ? 0.2 : 1 }}
                transition={{ duration: 0.55, delay: 0.08 * li + 0.06 * mi, ease: [0.16, 1, 0.3, 1] }}
                className={active ? "stroke-sky-500/75" : "stroke-border"}
              />
            );
          });
        })}

        {/* Animated Bézier curves: Mid → Right */}
        {midNodes.map((m, mi) => {
          if (hypothesesCount > 0 && !linkedQuestions.has(m.id)) return null;
          const my = yPos(mi, midNodes.length);
          const x1 = 524;
          const x2 = 590;
          const cx = (x1 + x2) / 2;
          const active = !hoveredId ? m.primary : hoveredId === `q:${m.id}` || hoveredId === "right";
          return (
            <motion.path
              key={`mr-${mi}`}
              d={`M ${x1} ${my} C ${cx} ${my}, ${cx} ${rightY}, ${x2} ${rightY}`}
              fill="none"
              strokeWidth={active ? 2 : 1.1}
              strokeDasharray={hypothesesCount === 0 ? "4 4" : undefined}
              initial={{ pathLength: 0, opacity: 0 }}
              animate={{ pathLength: 1, opacity: hoveredId && !active ? 0.2 : 1 }}
              transition={{ duration: 0.55, delay: 0.25 + 0.08 * mi, ease: [0.16, 1, 0.3, 1] }}
              className={active ? "stroke-emerald-500/75" : "stroke-border"}
            />
          );
        })}

        {/* Left nodes (Data columns — hoverable) */}
        {leftNodes.map((col, i) => {
          const y = yPos(i, leftNodes.length);
          const isHover = hoveredId === `col:${col}`;
          return (
            <motion.g
              key={`l-${col}-${i}`}
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.32, delay: i * 0.07, ease: [0.16, 1, 0.3, 1] }}
              onMouseEnter={() => setHoveredId(`col:${col}`)}
              onMouseLeave={() => setHoveredId(null)}
              className="cursor-pointer"
            >
              <g transform={`translate(16, ${y - 15})`}>
                <rect
                  width={180}
                  height={30}
                  rx={8}
                  className={cn(
                    "transition-colors",
                    isHover ? "fill-sky-500/10 stroke-sky-500" : "fill-background stroke-sky-500/35",
                  )}
                  strokeWidth={isHover ? 1.5 : 1}
                />
                <circle cx={14} cy={15} r={3.5} className="fill-sky-500/80" />
                <text x={25} y={18.5} className="fill-foreground font-mono text-[11px]">
                  {col.length > 20 ? `${col.slice(0, 20)}…` : col}
                </text>
              </g>
            </motion.g>
          );
        })}

        {/* Mid nodes (Research questions — hoverable) */}
        {midNodes.map((m, i) => {
          const y = yPos(i, midNodes.length);
          const isHover = hoveredId === `q:${m.id}`;
          return (
            <motion.g
              key={m.id}
              role={questions[i] ? "button" : undefined}
              tabIndex={questions[i] ? 0 : undefined}
              aria-label={questions[i]?.text}
              onClick={() => document.getElementById("question-" + m.id)?.focus()}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  document.getElementById("question-" + m.id)?.focus();
                }
              }}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: 0.14 + i * 0.08, ease: [0.16, 1, 0.3, 1] }}
              onMouseEnter={() => setHoveredId(`q:${m.id}`)}
              onMouseLeave={() => setHoveredId(null)}
              className="cursor-pointer"
            >
              <title>{questions[i]?.text ?? m.label}</title>
              <g transform={`translate(276, ${y - 21})`}>
                <rect
                  width={248}
                  height={42}
                  rx={10}
                  className={cn(
                    "transition-colors",
                    isHover
                      ? "fill-emerald-500/[0.06] stroke-emerald-500"
                      : m.primary
                        ? "fill-background stroke-emerald-500/55"
                        : "fill-background stroke-border",
                  )}
                  strokeWidth={m.primary || isHover ? 1.5 : 1}
                />
                <text
                  x={12}
                  y={17}
                  className={cn(
                    "font-mono text-[10px] font-semibold",
                    m.primary ? "fill-emerald-700 dark:fill-emerald-300" : "fill-muted-foreground",
                  )}
                >
                  {m.tag} · {m.sub}
                </text>
                <text x={12} y={32} className="fill-foreground text-[11px]">
                  {m.label}
                </text>
              </g>
            </motion.g>
          );
        })}

        {/* Right node (Clickable → jumps to Hypotheses tab) */}
        <motion.g
          initial={{ opacity: 0, x: 8 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.35, delay: 0.28, ease: [0.16, 1, 0.3, 1] }}
          onMouseEnter={() => setHoveredId("right")}
          onMouseLeave={() => setHoveredId(null)}
          role="button"
          aria-label="Open hypotheses"
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              onOpenHypotheses?.();
            }
          }}
          onClick={() => onOpenHypotheses?.()}
          className={onOpenHypotheses ? "cursor-pointer" : undefined}
        >
          <g transform={`translate(590, ${rightY - 21})`}>
            <rect
              width={154}
              height={42}
              rx={10}
              strokeDasharray={hypothesesCount === 0 ? "4 3" : undefined}
              className={cn(
                "transition-colors",
                hoveredId === "right"
                  ? "fill-emerald-500/12 stroke-emerald-500"
                  : hypothesesCount > 0
                    ? "fill-emerald-500/8 stroke-emerald-500/45"
                    : "fill-background stroke-border",
              )}
              strokeWidth={1.25}
            />
            <text x={12} y={18} className="fill-muted-foreground font-mono text-[9.5px] uppercase">
              Next stage →
            </text>
            <text x={12} y={32} className="fill-foreground text-[11px] font-medium">
              {rightLabel}
            </text>
          </g>
        </motion.g>
      </svg>
    </div>
  );
}

/* ============================================================================
 * Phase readiness
 * ========================================================================== */
export function ReadinessRingSvg({
  phases,
  selectedPhase,
  onSelectPhase,
  metExits,
  totalExits,
}: {
  phases: QuestionPhaseItem[];
  selectedPhase: string | null;
  onSelectPhase: (key: string | null) => void;
  metExits: number;
  totalExits: number;
}) {
  const pct = totalExits > 0 ? Math.round((metExits / totalExits) * 100) : 0;
  const cx = 64;
  const cy = 64;
  const r = 48;
  const count = Math.max(1, phases.length || 7);
  const gapDeg = 6;
  const segDeg = (360 - count * gapDeg) / count;

  const arcPath = (startDeg: number, endDeg: number) => {
    const rad = (d: number) => ((d - 90) * Math.PI) / 180;
    const x1 = cx + r * Math.cos(rad(startDeg));
    const y1 = cy + r * Math.sin(rad(startDeg));
    const x2 = cx + r * Math.cos(rad(endDeg));
    const y2 = cy + r * Math.sin(rad(endDeg));
    const large = endDeg - startDeg > 180 ? 1 : 0;
    return `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`;
  };

  return (
    <div className="relative size-28 shrink-0">
      <svg viewBox="0 0 128 128" className="size-full" aria-label={`${pct}% of readiness exit conditions met`}>
        {(phases.length > 0 ? phases : Array.from({ length: 7 })).map((raw, i) => {
          const p = typeof raw === "object" && raw !== null && "key" in raw ? (raw as QuestionPhaseItem) : null;
          const start = i * (segDeg + gapDeg);
          const end = start + segDeg;
          const ratio = p && p.exit.length > 0 ? p.exit.filter((e) => e.met).length / p.exit.length : 0;
          const isSelected = p ? selectedPhase === p.key : false;
          const tone =
            ratio >= 1
              ? "stroke-emerald-500"
              : ratio >= 0.5
                ? "stroke-sky-500/85"
                : ratio > 0
                  ? "stroke-amber-500/80"
                  : "stroke-muted-foreground/20";

          return (
            <motion.path
              key={p?.key ?? i}
              d={arcPath(start, end)}
              fill="none"
              strokeWidth={isSelected ? 10 : 7.5}
              strokeLinecap="round"
              initial={{ pathLength: 0, opacity: 0.3 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={{ duration: 0.55, delay: i * 0.06, ease: [0.16, 1, 0.3, 1] }}
              role={p ? "button" : undefined}
              aria-label={p?.name}
              tabIndex={p ? 0 : undefined}
              aria-pressed={isSelected}
              onKeyDown={(event) => {
                if (p && (event.key === "Enter" || event.key === " ")) {
                  event.preventDefault();
                  onSelectPhase(p.key);
                }
              }}
              onClick={() => p && onSelectPhase(p.key)}
              className={cn(tone, p && "cursor-pointer transition-opacity hover:opacity-80")}
            />
          );
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-mono text-lg font-semibold text-foreground tabular-nums leading-none">
          <AnimatedNumber value={pct} duration={650} />%
        </span>
        <span className="mt-1 font-mono text-[9.5px] text-muted-foreground tabular-nums">
          {metExits}/{totalExits} met
        </span>
      </div>
    </div>
  );
}
