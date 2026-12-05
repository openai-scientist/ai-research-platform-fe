"use client";

import type { ReactNode } from "react";

import { cn } from "cn";
import { Check, CircleCheck, FileText, Flag, LockKeyhole } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import type { AgentRole } from "@/lib/run-stream/contract";

import { AgentAvatar, PulseDot, WorkOrb } from "../run-bits";
import { AGENTS } from "../run-meta";
import { TypeText } from "./scene-ui";

export type SoftTone = "neutral" | "live" | "ok" | "warn" | "bad";

const SOFT_TONE: Record<SoftTone, string> = {
  neutral: "bg-muted text-muted-foreground",
  live: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
  ok: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  warn: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  bad: "bg-rose-500/12 text-rose-700 dark:text-rose-300",
};

const DOT_TONE: Record<SoftTone, string> = {
  neutral: "bg-muted-foreground/60",
  live: "bg-sky-500",
  ok: "bg-emerald-500",
  warn: "bg-amber-500",
  bad: "bg-rose-500",
};

/** Borderless semantic pill matching Stage 2 StageHeader and Popper Research Runs. */
export function SoftPill({
  tone = "neutral",
  pulse = false,
  icon,
  children,
  className,
}: {
  tone?: SoftTone;
  pulse?: boolean;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 font-medium text-xs",
        SOFT_TONE[tone],
        className,
      )}
    >
      {pulse ? <PulseDot className={DOT_TONE[tone]} /> : icon}
      {children}
    </span>
  );
}

/** Animated Writes pill for stage Lineage headers (matches Stage 1 Dataset & Stage 2 Hypothesis). */
export function LiveWritesPill({ label, done, working }: { label: string; done: boolean; working: boolean }) {
  const reducedMotion = useReducedMotion();
  return (
    <motion.span
      layout={!reducedMotion}
      className={cn(
        "relative inline-flex h-6 items-center gap-1 overflow-hidden rounded-md border px-2 transition-colors duration-500",
        done
          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
          : "border-foreground/20 border-dashed text-muted-foreground",
        working && !done && "border-sky-500/50 border-solid text-foreground",
      )}
    >
      {working && !done && !reducedMotion && (
        <motion.span
          aria-hidden
          className="absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-sky-500/15 to-transparent"
          initial={{ x: "-100%" }}
          animate={{ x: "220%" }}
          transition={{ duration: 1.4, repeat: Number.POSITIVE_INFINITY, ease: "linear" }}
        />
      )}
      {done ? (
        <motion.span
          initial={reducedMotion ? false : { scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ type: "spring", stiffness: 500, damping: 20 }}
        >
          <Check className="size-3" aria-hidden />
        </motion.span>
      ) : (
        <FileText className="size-3" aria-hidden />
      )}
      <span className="relative">{label}</span>
    </motion.span>
  );
}

/** Elevated card section matching Stage 1 Dataset & Stage 2 Hypothesis panes. */
export function FlatSection({
  title,
  subtitle,
  aside,
  children,
  className,
}: {
  title: ReactNode;
  subtitle?: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("min-w-0 rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10", className)}>
      <header className="mb-3 flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h3 className="font-semibold text-sm tracking-tight">{title}</h3>
          {subtitle && <p className="mt-0.5 text-muted-foreground text-xs leading-relaxed">{subtitle}</p>}
        </div>
        {aside && <div className="flex shrink-0 items-center gap-2 text-muted-foreground text-xs">{aside}</div>}
      </header>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/** Compact live agent action strip: shows who is analyzing what, with role tint, typing text and WorkOrb. */
export function LiveAgentStrip({
  agent,
  actorLabel,
  action,
  detail,
  working = false,
  typing = false,
  accent = "sky",
  orbStep,
}: {
  agent?: AgentRole | null;
  actorLabel?: string;
  action: string;
  detail?: string;
  working?: boolean;
  typing?: boolean;
  accent?: "sky" | "indigo";
  orbStep?: string;
}) {
  const reducedMotion = useReducedMotion();
  const roleInfo = agent ? AGENTS[agent] : null;
  const label = roleInfo ? roleInfo.name : (actorLabel ?? "Platform");
  const surfaceClass =
    working && roleInfo
      ? cn("ring-1 ring-inset", roleInfo.soft)
      : working && accent === "indigo"
        ? "bg-indigo-500/[0.06] ring-1 ring-indigo-500/20 ring-inset"
        : working
          ? "bg-sky-500/[0.06] ring-1 ring-sky-500/20 ring-inset"
          : "bg-muted/45 ring-1 ring-foreground/10 ring-inset";

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn("flex min-w-0 items-center gap-3 rounded-xl px-3.5 py-2.5 transition-colors", surfaceClass)}
    >
      {agent && agent !== "code" ? (
        <AgentAvatar agent={agent} size="sm" />
      ) : agent === "code" ? (
        <span className="inline-flex h-5 shrink-0 items-center rounded-md bg-muted px-1.5 font-mono font-medium text-[10px] text-muted-foreground">
          Code
        </span>
      ) : (
        <span className="grid size-5 shrink-0 place-items-center rounded-full bg-muted font-mono font-semibold text-[9px] text-muted-foreground">
          {label.slice(0, 2).toUpperCase()}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
          <span className={cn("font-semibold", roleInfo ? roleInfo.text : "text-foreground")}>{label}</span>
          <span className="text-muted-foreground">·</span>
          <span className="font-medium text-foreground/90">{action}</span>
          {working && !reducedMotion && (
            <span aria-hidden className="inline-flex items-center gap-0.5 pl-0.5">
              {[0, 1, 2].map((dot) => (
                <motion.span
                  key={dot}
                  className={cn(
                    "size-1 rounded-full",
                    roleInfo ? roleInfo.solid : accent === "indigo" ? "bg-indigo-500" : "bg-sky-500",
                  )}
                  animate={{ opacity: [0.25, 1, 0.25], y: [0, -2, 0] }}
                  transition={{
                    duration: 1.1,
                    delay: dot * 0.16,
                    repeat: Number.POSITIVE_INFINITY,
                    ease: "easeInOut",
                  }}
                />
              ))}
            </span>
          )}
        </div>
        {detail && (
          <p className="mt-0.5 max-w-[82ch] text-muted-foreground text-xs leading-relaxed">
            <TypeText text={detail} live={typing && !reducedMotion} speed={110} />
          </p>
        )}
      </div>
      {working && !reducedMotion && <WorkOrb step={orbStep} size={20} />}
    </div>
  );
}

/** Indeterminate running progress bar matching Popper Research Runs' active node bar. */
export function RunningBar({
  active,
  accent = "sky",
  className,
}: {
  active: boolean;
  accent?: "sky" | "indigo";
  className?: string;
}) {
  const reducedMotion = useReducedMotion();
  return (
    <span className={cn("relative block h-[3px] w-full overflow-hidden rounded-full bg-muted", className)}>
      {active &&
        (reducedMotion ? (
          <span
            className={cn(
              "absolute inset-y-0 left-0 w-1/2 rounded-full",
              accent === "indigo" ? "bg-indigo-500" : "bg-sky-500",
            )}
          />
        ) : (
          <motion.span
            className={cn(
              "absolute inset-y-0 w-2/5 rounded-full",
              accent === "indigo" ? "bg-indigo-500" : "bg-sky-500",
            )}
            animate={{ x: ["-100%", "260%"] }}
            transition={{ duration: 1.2, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }}
          />
        ))}
    </span>
  );
}

/** Soft light sweep passing over a table or active analysis panel while an agent scans it. */
export function ScanSweep({ active, accent = "sky" }: { active: boolean; accent?: "sky" | "indigo" }) {
  const reducedMotion = useReducedMotion();
  if (!active || reducedMotion) return null;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-10 overflow-hidden rounded-[inherit]">
      <motion.div
        className={cn(
          "absolute inset-x-0 h-12",
          accent === "indigo"
            ? "bg-gradient-to-b from-transparent via-indigo-500/14 to-transparent"
            : "bg-gradient-to-b from-transparent via-sky-500/14 to-transparent",
        )}
        initial={{ top: "-28%", opacity: 0 }}
        animate={{ top: ["-28%", "105%"], opacity: [0, 0.95, 0.95, 0] }}
        transition={{ duration: 2.2, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut", repeatDelay: 0.4 }}
      />
    </div>
  );
}

/** Popper-style spring seal stamp for locked plans or released confirmatory results. */
export function SealStamp({
  label,
  tone = "dark",
  live = false,
}: {
  label: string;
  tone?: "dark" | "ok";
  live?: boolean;
}) {
  const reducedMotion = useReducedMotion();
  return (
    <motion.span
      initial={live && !reducedMotion ? { opacity: 0, scale: 1.35, rotate: -5 } : false}
      animate={{ opacity: 1, scale: 1, rotate: 0 }}
      transition={{ type: "spring", stiffness: 380, damping: 22 }}
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 font-semibold text-xs",
        tone === "ok"
          ? "bg-emerald-600 text-white dark:bg-emerald-500 dark:text-emerald-950"
          : "bg-primary text-primary-foreground",
      )}
    >
      <LockKeyhole className="size-3" aria-hidden />
      {label}
    </motion.span>
  );
}

/** Flat key-value table with hairline rows only (matches Popper .frame / .repro, no nested bordered boxes). */
export function KeyValueList({
  rows,
  className,
}: {
  rows: readonly { label: string; value: ReactNode; mono?: boolean }[];
  className?: string;
}) {
  const visible = rows.filter((row) => row.value !== null && row.value !== undefined && row.value !== "");
  if (!visible.length) return null;
  return (
    <dl
      className={cn("grid grid-cols-1 border-border/60 border-t text-sm sm:grid-cols-[11rem_minmax(0,1fr)]", className)}
    >
      {visible.map((row) => (
        <div key={row.label} className="contents">
          <dt className="border-border/50 pt-2.5 text-muted-foreground text-xs sm:border-b sm:py-2.5 sm:pr-4">
            {row.label}
          </dt>
          <dd
            className={cn(
              "min-w-0 break-words border-border/50 border-b pb-2.5 sm:py-2.5",
              row.mono && "font-mono text-xs",
            )}
          >
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** 3-bar severity meter matching Popper Research Runs' Skeptic risk meter. */
export function RiskMeter({ level }: { level: 1 | 2 | 3 }) {
  const reducedMotion = useReducedMotion();
  const fill = level === 3 ? "bg-rose-500" : level === 2 ? "bg-amber-500" : "bg-emerald-500";
  return (
    <span aria-hidden className="inline-flex items-center gap-0.5">
      {[1, 2, 3].map((slot) => (
        <motion.span
          key={slot}
          initial={reducedMotion ? false : { scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ duration: 0.3, delay: (slot - 1) * 0.08 }}
          className={cn("h-1.5 w-3.5 origin-left rounded-[2px]", slot <= level ? fill : "bg-muted")}
        />
      ))}
    </span>
  );
}

/** Segmented horizontal pipeline bar matching Research Flow's Pipeline stages strip. */
export function FlowStepper({
  steps,
  accent = "sky",
  title = "Pipeline steps",
  embedded = false,
}: {
  steps: readonly {
    key: string;
    label: string;
    sub: string;
    state: "done" | "active" | "waiting" | "pending";
  }[];
  accent?: "sky" | "indigo";
  title?: string;
  embedded?: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const isIndigo = accent === "indigo";
  const allDone = steps.length > 0 && steps.every((step) => step.state === "done");
  const focusIndex = steps.findIndex((step) => step.state === "waiting" || step.state === "active");
  const currentStep = focusIndex >= 0 ? steps[focusIndex] : null;
  const doneCount = steps.filter((step) => step.state === "done").length;

  const content = (
    <div className="flex min-w-0 flex-col gap-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold text-muted-foreground text-xs uppercase tracking-wider">{title}</span>
        <span className="text-[13px] text-muted-foreground tabular-nums">
          {allDone ? (
            <>
              {steps.length} of {steps.length} <span aria-hidden="true">·</span>{" "}
              <strong className="font-semibold text-emerald-700 dark:text-emerald-300">Complete</strong>
            </>
          ) : currentStep ? (
            <>
              Step {focusIndex + 1} of {steps.length} <span aria-hidden="true">·</span>{" "}
              <strong
                className={cn(
                  "font-semibold",
                  currentStep.state === "waiting"
                    ? "text-amber-700 dark:text-amber-300"
                    : isIndigo
                      ? "text-indigo-700 dark:text-indigo-300"
                      : "text-sky-700 dark:text-sky-300",
                )}
              >
                {currentStep.label}
              </strong>
            </>
          ) : (
            <>
              {doneCount} of {steps.length} completed
            </>
          )}
        </span>
      </div>

      <ol
        className={cn(
          "grid grid-cols-1 gap-x-2.5 gap-y-3 sm:gap-x-2",
          steps.length === 4 ? "sm:grid-cols-4" : steps.length === 2 ? "sm:grid-cols-2" : "sm:grid-cols-3",
        )}
        aria-label={title}
      >
        {steps.map((step, index) => {
          const done = step.state === "done";
          const active = step.state === "active";
          const waiting = step.state === "waiting";
          const pending = step.state === "pending";
          const code = String(index + 1).padStart(2, "0");

          return (
            <li
              key={step.key}
              aria-current={active || waiting ? "step" : undefined}
              className="flex min-w-0 flex-col gap-1.5"
            >
              {/* Top segmented progress bar */}
              {pending ? (
                <span aria-hidden="true" className="mt-[2px] block h-0 border-foreground/15 border-t-2 border-dashed" />
              ) : active ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "relative block h-1.5 overflow-hidden rounded-full",
                    isIndigo ? "bg-indigo-500/20" : "bg-sky-500/20",
                  )}
                >
                  <span
                    className={cn(
                      "absolute inset-y-0 left-0 w-[42%] rounded-full",
                      isIndigo ? "bg-indigo-500" : "bg-sky-500",
                    )}
                  />
                  {!reducedMotion && (
                    <motion.span
                      className={cn(
                        "absolute inset-y-0 w-2/5 rounded-full",
                        isIndigo ? "bg-indigo-400/80" : "bg-sky-400/80",
                      )}
                      animate={{ x: ["-100%", "260%"] }}
                      transition={{ duration: 1.5, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }}
                    />
                  )}
                </span>
              ) : (
                <span
                  aria-hidden="true"
                  className={cn("block h-1.5 rounded-full", done ? "bg-foreground" : "bg-amber-500")}
                />
              )}

              {/* Icon + label */}
              <div className="flex min-w-0 items-center gap-1.5">
                {done ? (
                  <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : active ? (
                  <PulseDot className={isIndigo ? "bg-indigo-500" : "bg-sky-500"} />
                ) : waiting ? (
                  <Flag
                    aria-hidden="true"
                    className="size-4 shrink-0 fill-amber-500/25 text-amber-600 dark:text-amber-400"
                  />
                ) : (
                  <span className="shrink-0 font-mono text-muted-foreground/75 text-xs tabular-nums">{code}</span>
                )}
                <span
                  className={cn(
                    "truncate text-sm leading-snug",
                    active || waiting
                      ? "font-semibold text-foreground"
                      : done
                        ? "font-medium text-foreground"
                        : "text-muted-foreground",
                  )}
                >
                  {step.label}
                </span>
              </div>

              {/* Status / sub line */}
              <span
                className={cn(
                  "truncate pl-5 text-xs leading-tight",
                  active
                    ? isIndigo
                      ? "font-medium text-indigo-700 dark:text-indigo-300"
                      : "font-medium text-sky-700 dark:text-sky-300"
                    : waiting
                      ? "font-medium text-amber-700 dark:text-amber-300"
                      : "text-muted-foreground/85",
                )}
              >
                {step.sub}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );

  if (embedded) return content;

  return <div className="min-w-0 rounded-xl bg-card px-4 py-3.5 ring-1 ring-foreground/10">{content}</div>;
}
