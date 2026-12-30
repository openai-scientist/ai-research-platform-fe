"use client";

import { useEffect, useState } from "react";

import { cn } from "cn";
import { CircleCheck, Flag, Sparkles, Square } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import type { RunState } from "@/lib/run-stream/run-state";

import { AgentAvatar, PulseDot, WorkOrb } from "./run-bits";
import { AGENTS, MODES, PIPELINE, STAGE_SHORT, STOP_INFO, stopsFor, TEAM } from "./run-meta";
import { Bone } from "./scenes/scene-ui";

const EASE = [0.16, 1, 0.3, 1] as const;

const OPENING_OUTPUTS: Record<
  string,
  { label: string; detail: string; primaryWidth: string; secondaryWidth: string }[]
> = {
  scope: [
    {
      label: "Research goal",
      detail: "Working title, problem, objective & criteria",
      primaryWidth: "w-5/6",
      secondaryWidth: "w-3/5",
    },
    {
      label: "Sub-questions",
      detail: "Decomposed questions covering the topic",
      primaryWidth: "w-4/5",
      secondaryWidth: "w-2/3",
    },
    {
      label: "Feasibility score",
      detail: "Clarity, scope & testability evaluation",
      primaryWidth: "w-3/4",
      secondaryWidth: "w-1/2",
    },
  ],
  data: [
    {
      label: "Column profile",
      detail: "Types, ranges & missing value rates",
      primaryWidth: "w-5/6",
      secondaryWidth: "w-3/5",
    },
    {
      label: "Quality checks",
      detail: "Automated screening for anomalies",
      primaryWidth: "w-4/5",
      secondaryWidth: "w-2/3",
    },
    {
      label: "Cleaned version",
      detail: "Immutable snapshot ready for analysis",
      primaryWidth: "w-3/4",
      secondaryWidth: "w-1/2",
    },
  ],
};

function formatClock(seconds: number) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function RunStartingState({
  state,
  runLabel,
  topic,
  datasetReady = false,
}: {
  state: RunState;
  runLabel: string;
  topic?: string | null;
  datasetReady?: boolean;
}) {
  const reduced = Boolean(useReducedMotion());
  const failed = state.lifecycle === "failed";
  const [elapsed, setElapsed] = useState(0);
  const [spotIndex, setSpotIndex] = useState(0);

  useEffect(() => {
    if (failed) return;
    const timer = window.setInterval(() => setElapsed((prev) => prev + 1), 1000);
    return () => window.clearInterval(timer);
  }, [failed]);

  useEffect(() => {
    if (failed || reduced || TEAM.length <= 1) return;
    const timer = window.setInterval(() => setSpotIndex((prev) => (prev + 1) % TEAM.length), 1700);
    return () => window.clearInterval(timer);
  }, [failed, reduced]);

  const cleanTopic = topic?.trim();

  if (failed) {
    return (
      <div className="flex min-h-full w-full flex-col justify-center px-5 py-10 sm:px-8 md:px-10 lg:px-12">
        <motion.section
          initial={reduced ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: EASE }}
          className="flex w-full flex-col gap-6"
        >
          <div className="flex flex-wrap items-center gap-2.5 text-muted-foreground text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 font-medium text-foreground">
              <Square className="size-3" />
              Stopped before first stage
            </span>
            <span className="font-mono">{runLabel}</span>
          </div>
          {cleanTopic && (
            <h1 className="max-w-[44ch] break-words text-pretty font-(family-name:--font-lora) font-normal text-2xl text-foreground leading-[1.35] sm:text-3xl lg:text-[34px]">
              {cleanTopic}
            </h1>
          )}
          <div className="border-t pt-5">
            <h2 className="font-semibold text-base tracking-tight">The run stopped before its first stage</h2>
            <p className="mt-1 max-w-[56ch] text-muted-foreground text-sm leading-relaxed">
              {state.failure ?? "This run could not start."}
            </p>
          </div>
        </motion.section>
      </div>
    );
  }

  const stops = stopsFor(state.mode);
  const firstStage = PIPELINE[0];
  const firstStop = firstStage ? stops.find((k) => STOP_INFO[k].stage === firstStage.stage) : undefined;
  const upcomingOutputs = (firstStage && OPENING_OUTPUTS[firstStage.stage]) ?? [
    {
      label: "Stage plan",
      detail: "Initial scope and agent assignments",
      primaryWidth: "w-5/6",
      secondaryWidth: "w-3/5",
    },
    {
      label: "Initial findings",
      detail: "First structured outputs as they arrive",
      primaryWidth: "w-4/5",
      secondaryWidth: "w-2/3",
    },
    {
      label: "Stage handoff",
      detail: "Verified artifacts passed to the next stage",
      primaryWidth: "w-3/4",
      secondaryWidth: "w-1/2",
    },
  ];
  const highlightedRole = TEAM[spotIndex] ?? TEAM[0];
  const highlightedAgent = highlightedRole ? AGENTS[highlightedRole] : null;

  return (
    <div className="relative flex min-h-full w-full flex-col justify-between overflow-x-clip px-5 py-6 sm:px-8 md:px-10 lg:px-12">
      {/* Subtle full-bleed ambient glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-32 right-8 h-72 w-[32rem] rounded-full bg-sky-500/8 blur-3xl dark:bg-sky-400/10"
      />
      {!reduced && (
        <motion.span
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-sky-500/55 to-transparent"
          initial={{ x: "-55%" }}
          animate={{ x: "55%" }}
          transition={{ duration: 3.6, repeat: Number.POSITIVE_INFINITY, repeatType: "mirror", ease: "easeInOut" }}
        />
      )}

      <div className="relative flex flex-col">
        {/* Band 1: Top live status bar */}
        <motion.div
          initial={reduced ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: EASE }}
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b pb-4"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span
              role="status"
              className="inline-flex items-center gap-2 rounded-full bg-sky-500/10 px-3 py-1 font-medium text-sky-700 text-xs ring-1 ring-sky-500/20 dark:text-sky-300"
            >
              <PulseDot className="bg-sky-500" pulse={!reduced} />
              <span>Starting the agents</span>
              <span aria-hidden className="text-sky-700/35 dark:text-sky-300/35">
                ·
              </span>
              <span className="font-mono tabular-nums">{formatClock(elapsed)}</span>
            </span>
            <span className="text-muted-foreground text-xs">
              The first stage opens here as soon as it begins. You can leave; the run keeps going.
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {datasetReady && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2.5 py-0.5 font-medium text-emerald-700 dark:text-emerald-300">
                <CircleCheck className="size-3" />
                Dataset ready
              </span>
            )}
            <span className="font-mono text-muted-foreground">{runLabel}</span>
            <span aria-hidden className="text-border">
              ·
            </span>
            <span className="text-muted-foreground">{MODES[state.mode].label} review</span>
          </div>
        </motion.div>

        {/* Band 2: Editorial Research Question Hero + Live Orb */}
        <motion.section
          aria-label="Research question and startup status"
          initial={reduced ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05, duration: 0.45, ease: EASE }}
          className="grid gap-8 border-b py-8 sm:py-10 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-12"
        >
          <div className="min-w-0">
            <p className="font-medium text-sky-700 text-xs uppercase tracking-[0.14em] dark:text-sky-300">
              {cleanTopic ? "Research question" : "Preparing session"}
            </p>
            <h1 className="mt-3 max-w-[44ch] break-words text-pretty font-(family-name:--font-lora) font-normal text-2xl text-foreground leading-[1.32] tracking-[-0.01em] sm:text-3xl lg:text-[34px]">
              {cleanTopic || "Waiting for the agents to start"}
            </h1>
            {cleanTopic && (
              <p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-sm">
                <b className="font-medium text-foreground">Waiting for the agents to start</b>
                <span aria-hidden>·</span>
                <span>Assembling agents and preparing the opening stage from this question.</span>
              </p>
            )}
          </div>

          {/* 3D constellation orb + orbital halo */}
          <div className="flex items-center gap-4 lg:flex-col lg:justify-center">
            <div className="relative grid size-28 shrink-0 place-items-center sm:size-32">
              <motion.span
                aria-hidden
                className="absolute inset-0 rounded-full border border-sky-500/25 border-dashed dark:border-sky-400/25"
                animate={reduced ? undefined : { rotate: 360 }}
                transition={reduced ? undefined : { duration: 28, repeat: Number.POSITIVE_INFINITY, ease: "linear" }}
              >
                <span className="absolute -top-1 left-1/2 size-2 -translate-x-1/2 rounded-full bg-sky-500 shadow-xs dark:bg-sky-400" />
              </motion.span>

              <motion.span
                aria-hidden
                className="absolute inset-3 rounded-full bg-sky-500/6 ring-1 ring-sky-500/15 dark:bg-sky-400/8 dark:ring-sky-400/20"
                animate={reduced ? undefined : { scale: [1, 1.05, 1], opacity: [0.65, 1, 0.65] }}
                transition={
                  reduced ? undefined : { duration: 3.4, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }
                }
              />

              <span className="relative grid size-20 place-items-center rounded-full bg-background/90 shadow-xs ring-1 ring-foreground/10 sm:size-22">
                <WorkOrb step="boot" size={64} />
              </span>
            </div>
          </div>
        </motion.section>

        {/* Band 3: Opening stage & pending artifact slots (full-width, no cards) */}
        {firstStage && (
          <motion.section
            aria-label="Opening stage preview"
            initial={reduced ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1, duration: 0.45, ease: EASE }}
            className="grid gap-6 border-b py-7 xl:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] xl:items-start xl:gap-10"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 font-mono font-medium text-[11px] text-sky-700 uppercase tracking-wider dark:text-sky-300">
                  <Sparkles className="size-3" />
                  Up next · Stage 01
                </span>
              </div>
              <h2 className="mt-1.5 font-semibold text-base tracking-tight">{firstStage.title}</h2>
              <p className="mt-1 text-muted-foreground text-sm leading-relaxed">{firstStage.text}</p>
              {firstStop && (
                <p className="mt-3 inline-flex items-center gap-1.5 font-medium text-amber-800 text-xs dark:text-amber-300">
                  <Flag className="size-3.5 shrink-0" />
                  <span>First review stop: {STOP_INFO[firstStop].title}</span>
                </p>
              )}
            </div>

            <div className="grid gap-5 sm:grid-cols-3">
              {upcomingOutputs.map((slot, slotIndex) => (
                <div key={slot.label} className="relative pt-3.5">
                  <span aria-hidden className="absolute inset-x-0 top-0 h-px bg-border" />
                  {!reduced && (
                    <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px overflow-hidden">
                      <motion.span
                        className="block h-full w-1/2 bg-gradient-to-r from-transparent via-sky-500/75 to-transparent"
                        initial={{ x: "-100%" }}
                        animate={{ x: "220%" }}
                        transition={{
                          delay: slotIndex * 0.35,
                          duration: 2.4,
                          repeat: Number.POSITIVE_INFINITY,
                          ease: "linear",
                        }}
                      />
                    </span>
                  )}
                  <span className="block font-medium text-foreground text-xs">{slot.label}</span>
                  <span className="mt-0.5 block text-[11px] text-muted-foreground">{slot.detail}</span>
                  <div className="mt-3 flex flex-col gap-1.5">
                    <Bone active={!reduced} className={cn("h-2", slot.primaryWidth)} />
                    <Bone active={!reduced} className={cn("h-2 opacity-70", slot.secondaryWidth)} />
                  </div>
                </div>
              ))}
            </div>
          </motion.section>
        )}
      </div>

      {/* Band 4: Full-width planned stage rail + agent roster footer */}
      <motion.footer
        initial={reduced ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.14, duration: 0.45, ease: EASE }}
        className="relative flex flex-col gap-6 pt-7 pb-2"
      >
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-muted-foreground">Planned hypothesis flow</span>
            <span className="text-muted-foreground">
              {PIPELINE.length} stages ·{" "}
              {stops.length > 0 ? `${stops.length} review ${stops.length === 1 ? "stop" : "stops"}` : "Autonomous"}
            </span>
          </div>

          <ol
            aria-label="Planned stages"
            className="mt-3.5 grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4 xl:grid-cols-7"
          >
            {PIPELINE.map((item, idx) => {
              const isFirst = idx === 0;
              const stageStop = stops.find((k) => STOP_INFO[k].stage === item.stage);
              return (
                <li key={item.stage} className="min-w-0">
                  <div
                    className={cn("relative h-1 overflow-hidden rounded-full", isFirst ? "bg-sky-500/20" : "bg-border")}
                  >
                    {isFirst && !reduced && (
                      <motion.span
                        aria-hidden
                        className="absolute inset-y-0 left-0 w-1/2 rounded-full bg-gradient-to-r from-transparent via-sky-500 to-transparent"
                        initial={{ x: "-100%" }}
                        animate={{ x: "220%" }}
                        transition={{ duration: 1.8, repeat: Number.POSITIVE_INFINITY, ease: "linear" }}
                      />
                    )}
                  </div>
                  <div className="mt-2 flex items-center gap-1.5">
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <span
                      className={cn(
                        "truncate text-xs",
                        isFirst ? "font-semibold text-foreground" : "font-medium text-muted-foreground",
                      )}
                    >
                      {STAGE_SHORT[item.stage]}
                    </span>
                    {stageStop && (
                      <Flag
                        aria-label={`Review stop: ${STOP_INFO[stageStop].title}`}
                        className="ml-auto size-3 shrink-0 text-amber-700 dark:text-amber-400"
                      />
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                    {isFirst ? "Opening next" : stageStop ? STOP_INFO[stageStop].title : "Queued"}
                  </p>
                </li>
              );
            })}
          </ol>
        </div>

        {/* Multi-agent roster bar */}
        <div className="flex flex-col gap-3 border-t pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground text-xs">
            <span>Research team standing by</span>
            {highlightedAgent && (
              <>
                <span aria-hidden>·</span>
                <span className="inline-flex min-w-28 justify-start">
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span
                      key={highlightedRole}
                      initial={reduced ? false : { opacity: 0, y: 3 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={reduced ? undefined : { opacity: 0, y: -3 }}
                      transition={{ duration: 0.25 }}
                      className={cn("font-medium", highlightedAgent.text)}
                    >
                      {reduced ? `${TEAM.length} agents ready` : highlightedAgent.name}
                    </motion.span>
                  </AnimatePresence>
                </span>
              </>
            )}
          </div>

          <ul aria-label="Research team" className="flex flex-wrap items-center gap-1.5">
            {TEAM.map((role, index) => {
              const active = !reduced && index === spotIndex;
              const agent = AGENTS[role];
              return (
                <li key={role} className="relative">
                  <motion.span
                    animate={active ? { scale: 1.12, y: -1 } : { scale: 1, y: 0 }}
                    transition={{ type: "spring", stiffness: 360, damping: 26 }}
                    className="inline-flex"
                  >
                    <AgentAvatar
                      agent={role}
                      size="md"
                      className={cn(
                        "transition-[opacity,filter,box-shadow] duration-300",
                        active ? "opacity-100 shadow-xs" : "opacity-60 saturate-[.55]",
                      )}
                    />
                  </motion.span>
                  {active && (
                    <span
                      aria-hidden
                      className={cn(
                        "pointer-events-none absolute -inset-0.5 rounded-full opacity-45 ring-2 ring-current",
                        agent.text,
                      )}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </motion.footer>
    </div>
  );
}
