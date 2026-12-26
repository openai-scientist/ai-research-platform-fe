"use client";

import { Fragment, type ReactNode, useEffect, useState } from "react";

import { cn } from "cn";
import { Check, Lock, LockOpen } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import type { ExecutionDesign } from "@/lib/api/services/fetch-execution";

import { type KeptAside, metricOf } from "../execution-model";
import { axisDomain } from "../figures-model";
import {
  apart,
  bestModel,
  cloud,
  partsOf,
  questionOf,
  rowsPerDot,
  type SceneModel,
  type Score,
  STAGES,
  type StageKey,
  sceneModels,
} from "../scene-model";

/* The test as pictures, one kind for each step: a path for the plan, scores landing on a line for a run,
   and lines from the known rows to the unseen ones. A model keeps its colour through all of them.
   They help to follow the work; what may be concluded stays with the interval plots under them. */

const number = (n: number) => n.toLocaleString("en-US");

const BASE = { fill: "bg-stone-500", stroke: "stroke-stone-500" };
const COLORS = [
  { fill: "bg-violet-600 dark:bg-violet-500", stroke: "stroke-violet-600 dark:stroke-violet-500" },
  { fill: "bg-teal-600", stroke: "stroke-teal-600" },
  { fill: "bg-fuchsia-600 dark:bg-fuchsia-500", stroke: "stroke-fuchsia-600 dark:stroke-fuchsia-500" },
  { fill: "bg-lime-600", stroke: "stroke-lime-600" },
];

/** Each model with the colour it keeps: the one to beat is grey, and so is whatever comes after the fourth. */
function painted(design: ExecutionDesign | undefined) {
  let next = 0;
  return sceneModels(design).map((model) => {
    const color = model.baseline ? BASE : (COLORS[next] ?? BASE);
    if (!model.baseline) next += 1;
    return { ...model, color };
  });
}

/* ---- the line of stages ----------------------------------------------------------------------------------------- */

/** The four things a run does, with the one it is at. `at` null: all of them are done. */
export function StageLine({ at }: { at: StageKey | null }) {
  const now = at === null ? STAGES.length : STAGES.findIndex((s) => s.key === at);
  return (
    <ol className="flex flex-wrap items-center gap-x-6 gap-y-1.5" aria-label="What the run goes through">
      {STAGES.map((stage, i) => (
        <li
          key={stage.key}
          aria-current={i === now ? "step" : undefined}
          className={cn(
            "flex items-center gap-1.5 whitespace-nowrap text-xs",
            i === now && "font-semibold text-foreground",
            i !== now && "text-muted-foreground",
          )}
        >
          {i < now ? (
            <Check className="size-3.5 text-teal-700 dark:text-teal-400" aria-hidden />
          ) : (
            <span className="relative grid size-3.5 place-items-center" aria-hidden>
              {i === now && <span className="absolute size-3.5 animate-ping rounded-full bg-sky-500/40" />}
              <span className={cn("size-2 rounded-full", i === now ? "bg-sky-500" : "bg-muted-foreground/35")} />
            </span>
          )}
          {stage.label}
        </li>
      ))}
    </ol>
  );
}

/* ---- the rows ---------------------------------------------------------------------------------------------------- */

/** Which part is the test, turn by turn: how it works, not how far it is. */
export function useTurn(on: boolean, parts: number): number | null {
  const still = useReducedMotion();
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!on || still || parts < 2) return;
    const timer = window.setInterval(() => setTurn((t) => (t + 1) % parts), 1100);
    return () => window.clearInterval(timer);
  }, [on, still, parts]);
  return on && !still && parts > 1 ? turn : null;
}

const SPACING = 6.4;
const radiusOf = (dots: number) => SPACING * Math.sqrt(dots) + 5;

/** The rows as dots: a cloud to learn from, and before it, out of the way of what follows, the one kept aside. */
export function RowCloud({
  development,
  kept,
  parts = 1,
  turn = null,
  className,
}: {
  development: number;
  kept: KeptAside;
  parts?: number;
  /** The part being tested, lit up among the others. */
  turn?: number | null;
  className?: string;
}) {
  const per = rowsPerDot(development + kept.rows);
  const known = cloud(Math.max(1, Math.round(development / per)), SPACING, parts);
  const aside = kept.rows > 0 ? cloud(Math.max(1, Math.round(kept.rows / per)), SPACING) : [];
  const big = radiusOf(known.length);
  const small = aside.length ? Math.max(14, radiusOf(aside.length)) : 0;
  const width = 2 * (big + small) + (small ? 12 : 0);
  const height = 2 * Math.max(big, small);
  const LockIcon = kept.opened ? LockOpen : Lock;
  let state = "locked away";
  if (kept.opened) state = "kept aside, now opened";
  else if (kept.openedBefore) state = "opened before";
  return (
    <figure className={cn("flex min-w-0 flex-col items-center gap-2", className)}>
      <svg
        viewBox={`0 0 ${width.toFixed(1)} ${height.toFixed(1)}`}
        className="w-full"
        style={{ maxWidth: Math.min(260, width * 1.05) }}
        aria-hidden="true"
      >
        <g transform={`translate(${width - big} ${height / 2})`}>
          {known.map((d) => (
            <circle
              key={`${d.x}|${d.y}`}
              cx={d.x}
              cy={d.y}
              r={2.8}
              className={cn(
                "fill-sky-600 transition-opacity duration-500 dark:fill-sky-400",
                turn !== null && d.part !== turn && "opacity-25",
              )}
            />
          ))}
        </g>
        {small > 0 && (
          <g transform={`translate(${small} ${height / 2})`}>
            {aside.map((d) => (
              <circle
                key={`${d.x}|${d.y}`}
                cx={d.x}
                cy={d.y}
                r={2.8}
                className={cn("fill-amber-500 transition-opacity duration-700", !kept.opened && "opacity-45")}
              />
            ))}
          </g>
        )}
      </svg>
      <figcaption className="flex flex-wrap justify-center gap-x-4 gap-y-0.5 text-[11.5px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-sky-600 dark:bg-sky-400" aria-hidden />
          <strong className="font-semibold text-foreground tabular-nums">{number(development)}</strong> to learn from
        </span>
        {kept.rows > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <LockIcon className="size-3 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
            <strong className="font-semibold text-foreground tabular-nums">{number(kept.rows)}</strong>
            {state}
          </span>
        )}
        <span>{per === 1 ? "1 dot is 1 row" : `1 dot is about ${number(per)} rows`}</span>
      </figcaption>
    </figure>
  );
}

/* ---- the plan: a path --------------------------------------------------------------------------------------------- */

type Painted = SceneModel & { color: typeof BASE };

/** Lines that fan out to the models, or come back together from them. */
function Fan({ models, back }: { models: Painted[]; back?: boolean }) {
  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      className="@2xl:block hidden h-full w-full"
      aria-hidden="true"
    >
      {models.map((m, i) => {
        const y = ((i + 0.5) / models.length) * 100;
        const d = back ? `M0 ${y} C 55 ${y}, 45 50, 100 50` : `M0 50 C 55 50, 45 ${y}, 100 ${y}`;
        return (
          <path
            key={m.id}
            d={d}
            fill="none"
            strokeWidth="2"
            strokeDasharray="5 6"
            vectorEffect="non-scaling-stroke"
            className={cn("motion-safe:animate-[dash-flow_1.2s_linear_infinite]", m.color.stroke)}
          />
        );
      })}
    </svg>
  );
}

/** What the plan does with the rows, from left to right: who learns from them, and what is asked at the end. */
export function PlanPath({
  design,
  development,
  kept,
  unit,
}: {
  design: ExecutionDesign;
  development: number;
  kept: KeptAside;
  unit: string | null;
}) {
  const models = painted(design);
  if (!models.length) return <RowCloud development={development} kept={kept} />;
  const down = (
    <span className="@2xl:hidden mx-auto h-5 border-muted-foreground/50 border-l-2 border-dotted" aria-hidden />
  );
  return (
    <div className="grid @2xl:grid-cols-[minmax(0,13rem)_3.5rem_minmax(0,1fr)_3.5rem_9.5rem] grid-cols-1 items-stretch gap-y-2">
      <style>{"@keyframes dash-flow { to { stroke-dashoffset: -11 } }"}</style>
      <RowCloud development={development} kept={kept} className="self-center" />
      {down}
      <Fan models={models} />
      <ul className="grid auto-rows-fr gap-3 @2xl:gap-0">
        {models.map((m) => (
          <li key={m.id} className="flex min-w-0 items-center gap-3 @2xl:py-2.5">
            <span className={cn("size-6 shrink-0 rounded-full", m.color.fill)} aria-hidden />
            <span className="min-w-0 text-xs leading-snug">
              <span className="block font-semibold text-foreground [overflow-wrap:anywhere]">{m.name}</span>
              <span className="block text-muted-foreground [overflow-wrap:anywhere]">
                {m.baseline ? `${m.reads}. The one to beat` : m.reads}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {down}
      <Fan models={models} back />
      <p className="mx-auto grid size-36 place-items-center self-center rounded-full border-4 border-muted-foreground/25 border-t-teal-600 border-r-teal-600 p-3 text-center font-semibold text-[12.5px] text-foreground leading-snug dark:border-t-teal-500 dark:border-r-teal-500">
        {questionOf(design, unit)}
      </p>
    </div>
  );
}

/* ---- a run: scores landing on a line ------------------------------------------------------------------------------- */

function Best({ higher }: { higher: boolean }) {
  return (
    <span className="ml-1.5 whitespace-nowrap font-normal text-teal-800 dark:text-teal-300">
      {higher ? "· highest" : "· lowest"}
    </span>
  );
}

/** One line for each model: a dot for each score on rows it had not seen, and a mark for their average. */
export function ScoreLanes({
  design,
  scores,
  given = Number.POSITIVE_INFINITY,
}: {
  design: ExecutionDesign;
  scores: Map<string, Score>;
  /** How many scores to show so far, part after part. */
  given?: number;
}) {
  const models = painted(design);
  const higher = design.rule.higher_is_better;
  const metric = metricOf(design.metric);
  const all = [...scores.values()].flatMap((s) => [s.value, ...s.byPart]);
  const { from, to } = axisDomain(Math.min(...all), Math.max(...all));
  const at = (v: number) => `${Math.max(0, Math.min(1, (v - from) / (to - from || 1))) * 100}%`;
  const rounds = Math.max(1, ...[...scores.values()].map((s) => s.byPart.length));
  const complete = given >= rounds * models.length;
  const best = complete ? bestModel(scores, higher) : null;
  const base = models.find((m) => m.baseline);
  const beat = complete && base ? scores.get(base.id)?.value : undefined;
  const many = rounds > 12;
  return (
    <div className="flex min-w-0 flex-col">
      <ul className="flex flex-col" aria-label={`${metric.short} of each model`}>
        {models.map((m, row) => {
          const score = scores.get(m.id);
          const values = score?.byPart.length ? score.byPart : [];
          return (
            <li key={m.id} className="flex flex-col gap-1.5 pb-1">
              <p className="font-semibold text-foreground text-xs leading-snug [overflow-wrap:anywhere]">
                {m.name}
                {best === m.id && <Best higher={higher} />}
              </p>
              <div className="relative mx-2 h-11">
                <span className="absolute inset-x-0 top-3 h-0.5 rounded-full bg-muted-foreground/20" aria-hidden />
                {beat !== undefined && !m.baseline && (
                  <span
                    className="absolute -top-1 h-8 border-stone-500/60 border-l border-dashed"
                    style={{ left: at(beat) }}
                    aria-hidden
                  />
                )}
                {values.map((v, i) => {
                  const here = i * models.length + row < given;
                  return (
                    here && (
                      <motion.span
                        // biome-ignore lint/suspicious/noArrayIndexKey: the scores are in the order of the parts
                        key={i}
                        className={cn(
                          "absolute top-3 rounded-full ring-1 ring-background",
                          many ? "-ml-1 -mt-1 size-2" : "-ml-1.5 -mt-1.5 size-3.5",
                          m.color.fill,
                        )}
                        style={{ left: at(v) }}
                        initial={given === Number.POSITIVE_INFINITY ? false : { opacity: 0, y: -22 }}
                        animate={{ opacity: many ? 0.55 : 0.8, y: 0 }}
                        transition={{ type: "spring", stiffness: 260, damping: 18 }}
                        title={v.toFixed(2)}
                      />
                    )
                  );
                })}
                {score && complete && (
                  <motion.span
                    className="absolute -top-0.5 flex -translate-x-1/2 flex-col items-center gap-0.5"
                    style={{ left: at(score.value) }}
                    initial={given === Number.POSITIVE_INFINITY ? false : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                  >
                    <span className={cn("h-7 w-1 rounded-full ring-1 ring-background", m.color.fill)} aria-hidden />
                    <span className="font-mono font-semibold text-[12px] text-foreground leading-none tabular-nums">
                      {score.value.toFixed(2)}
                    </span>
                  </motion.span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-1 flex justify-between gap-3 text-[11.5px] text-muted-foreground">
        <span>
          ← lower {metric.short}
          {!higher && ", better"}
        </span>
        <span className="text-right">
          higher {metric.short}
          {higher && ", better"} →
        </span>
      </p>
      <p className="mt-1.5 text-[11.5px] text-muted-foreground leading-relaxed">
        {scores.size > 0 && rounds > 1 && `Dot: one of the ${rounds} tests. Upright mark: their average. `}
        {beat !== undefined && base && `Dashed line: the average of “${base.name}”. `}
        <strong className="font-medium text-foreground">{metric.short}</strong> is {metric.meaning}.
      </p>
    </div>
  );
}

/** The models while nothing is known of them yet; at work, their lines breathe. */
export function WaitingLanes({ design, working }: { design: ExecutionDesign; working: boolean }) {
  return (
    <ul className="flex flex-col gap-4" aria-label="Models in this run">
      {painted(design).map((m, i) => (
        <li key={m.id} className="flex flex-col gap-2.5">
          <p className="flex items-center gap-2 font-semibold text-foreground text-xs leading-snug">
            <span className={cn("size-2.5 shrink-0 rounded-full", m.color.fill)} aria-hidden />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {m.name} <span className="font-normal text-muted-foreground">· {m.reads}</span>
            </span>
          </p>
          <span
            className={cn(
              "mx-2 h-0.5 rounded-full",
              working ? cn("opacity-60 motion-safe:animate-pulse", m.color.fill) : "bg-muted-foreground/20",
            )}
            style={{ animationDelay: `${i * 350}ms` }}
            aria-hidden
          />
        </li>
      ))}
    </ul>
  );
}

/* ---- the rows kept aside: from the known to the unseen --------------------------------------------------------------- */

const TALL = 190;

/** Each model's score on the rows of the run, and where it went on the rows kept aside; closed, they are a wall. */
export function UnseenLines({
  design,
  development,
  sealed,
  kept,
  locked,
  given = Number.POSITIVE_INFINITY,
}: {
  design: ExecutionDesign;
  development: Map<string, Score>;
  sealed: Map<string, Score>;
  kept: number;
  locked: boolean;
  given?: number;
}) {
  const models = painted(design).filter((m) => development.has(m.id) || sealed.has(m.id));
  const all = [...development.values(), ...sealed.values()].map((s) => s.value);
  if (!models.length || !all.length) return null;
  const higher = design.rule.higher_is_better;
  const metric = metricOf(design.metric);
  const { from, to } = axisDomain(Math.min(...all), Math.max(...all));
  const y = (v: number) => 12 + (1 - (v - from) / (to - from || 1)) * (TALL - 24);
  const place = (scores: Map<string, Score>) => {
    const there = models.filter((m) => scores.has(m.id));
    const moved = apart(
      there.map((m) => y(scores.get(m.id)?.value ?? 0)),
      18,
      TALL - 8,
    );
    return new Map(there.map((m, i) => [m.id, moved[i]]));
  };
  const left = place(development);
  const right = place(sealed);
  const best = given >= models.length ? bestModel(sealed, higher) : null;
  const drawing = given !== Number.POSITIVE_INFINITY;
  const LockIcon = locked ? Lock : LockOpen;
  const value =
    "absolute -translate-y-1/2 whitespace-nowrap font-mono font-semibold text-foreground text-xs tabular-nums";
  return (
    <figure className="flex min-w-0 flex-col gap-2">
      <div className="grid @xl:grid-cols-[3.5rem_minmax(0,1fr)_13rem] grid-cols-[3.25rem_minmax(0,1fr)_8.5rem] gap-x-3">
        <span className="col-span-2 font-semibold text-foreground text-xs">Development rows, on average</span>
        <span className="flex items-start gap-1.5 font-semibold text-foreground text-xs">
          <LockIcon className="mt-px size-3.5 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
          {number(kept)} rows kept aside
        </span>

        <div className="relative" style={{ height: TALL }}>
          {models.map((m) => (
            <Fragment key={m.id}>
              {left.has(m.id) && (
                <span className={cn(value, "right-0")} style={{ top: left.get(m.id) }}>
                  {development.get(m.id)?.value.toFixed(2)}
                </span>
              )}
            </Fragment>
          ))}
        </div>

        <div className="relative border-muted-foreground/25 border-x-2" style={{ height: TALL }}>
          <svg
            viewBox={`0 0 100 ${TALL}`}
            preserveAspectRatio="none"
            className="absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            {models.map((m, i) => {
              const a = development.get(m.id);
              const b = sealed.get(m.id);
              if (!a) return null;
              const start = y(a.value);
              if (!b || locked)
                return (
                  <path
                    key={m.id}
                    d={`M0 ${start} H 88`}
                    fill="none"
                    strokeWidth="2"
                    strokeDasharray="4 6"
                    vectorEffect="non-scaling-stroke"
                    className={cn("opacity-60", m.color.stroke)}
                  />
                );
              if (i >= given) return null;
              return (
                <path
                  key={m.id}
                  d={`M0 ${start} C 45 ${start}, 55 ${y(b.value)}, 100 ${y(b.value)}`}
                  fill="none"
                  strokeWidth={best === m.id ? 3.5 : 2.5}
                  vectorEffect="non-scaling-stroke"
                  className={cn(drawing && "fade-in animate-in duration-700", m.color.stroke)}
                />
              );
            })}
          </svg>
          {models.map((m, i) => {
            const a = development.get(m.id);
            const b = sealed.get(m.id);
            const dot = cn("-translate-y-1/2 absolute size-3 rounded-full ring-2 ring-background", m.color.fill);
            return (
              <Fragment key={m.id}>
                {a && <span className={cn(dot, "-left-[7px]")} style={{ top: y(a.value) }} aria-hidden />}
                {b && !locked && i < given && (
                  <span
                    className={cn(dot, "-right-[7px]", drawing && "zoom-in animate-in duration-500")}
                    style={{ top: y(b.value) }}
                    aria-hidden
                  />
                )}
              </Fragment>
            );
          })}
        </div>

        <div className="relative" style={{ height: TALL }}>
          {locked ? (
            <span className="absolute top-1/2 left-1 flex -translate-y-1/2 flex-col gap-1.5 text-muted-foreground text-xs leading-snug">
              <span className="grid size-10 place-items-center rounded-full bg-amber-500/15 text-amber-700 ring-1 ring-amber-500/40 dark:text-amber-300">
                <Lock className="size-4.5" aria-hidden />
              </span>
              Nobody knows yet where each line ends.
            </span>
          ) : (
            models.map(
              (m, i) =>
                right.has(m.id) &&
                i < given && (
                  <span
                    key={m.id}
                    className={cn(value, "right-0 left-1 flex min-w-0 items-baseline gap-1.5")}
                    style={{ top: right.get(m.id) }}
                  >
                    {sealed.get(m.id)?.value.toFixed(2)}
                    <span
                      className={cn(
                        "min-w-0 truncate font-normal font-sans text-[11.5px] text-muted-foreground",
                        best === m.id && "font-semibold text-foreground",
                      )}
                      title={m.name}
                    >
                      {m.name}
                    </span>
                  </span>
                ),
            )
          )}
        </div>
      </div>
      <figcaption className="text-[11.5px] text-muted-foreground leading-relaxed">
        <strong className="font-medium text-foreground">{metric.short}</strong> is {metric.meaning}.
        {!locked && " The results below show how sure each difference is."}
      </figcaption>
      {/* the names at the ends of the lines are cut on a narrow screen, and absent before the opening */}
      <ul
        className={cn("flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-muted-foreground", !locked && "@xl:hidden")}
        aria-label="Models"
      >
        {models.map((m) => (
          <li key={m.id} className="inline-flex items-center gap-1.5">
            <span className={cn("size-2 shrink-0 rounded-full", m.color.fill)} aria-hidden />
            {m.name}
          </li>
        ))}
      </ul>
    </figure>
  );
}

/* ---- the frame ------------------------------------------------------------------------------------------------------- */

/** What happens now, in one sentence, over the picture of it. */
export function Scene({
  line,
  now,
  aside,
  children,
}: {
  line?: ReactNode;
  now: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {(line || aside) && (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">{line}</div>
          {aside}
        </div>
      )}
      <p
        className="text-balance font-heading font-semibold text-[15px] text-foreground leading-snug"
        aria-live="polite"
      >
        {now}
      </p>
      {children}
    </div>
  );
}

/** Parts of the rows a cloud can show: none when each test cuts the rows its own way. */
export const cloudParts = (design: ExecutionDesign | undefined) =>
  design?.validation?.scheme.startsWith("rolling_origin")
    ? 1
    : Math.max(1, design?.validation?.folds ?? (partsOf(design) > 1 ? partsOf(design) : 1));
