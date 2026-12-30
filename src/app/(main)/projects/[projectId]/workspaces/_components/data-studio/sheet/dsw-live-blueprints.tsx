"use client";

import type { CSSProperties, ReactNode } from "react";

import { cn } from "cn";
import { Lock } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import { Skeleton } from "@/components/ui/skeleton";

import { AgentAvatar } from "../../../../_components/run-studio/run-bits";
import type { LiveActorKind, LiveAgentChoreography } from "./live-agent-choreography";

/** Release the space immediately so the outgoing skeleton never pushes the results down. */
export function BlueprintTransition({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <AnimatePresence initial={false} mode="popLayout">
      {children && (
        <motion.div
          key="blueprint"
          data-dsw-blueprint=""
          exit={{ opacity: 0 }}
          transition={{ duration: reduced ? 0 : 0.16 }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Quiet pulsing status dot matching real workstream state (no fake progress timers). */
function StatusDot({ actor = "agent", paused = false }: { actor?: LiveActorKind; paused?: boolean }) {
  const isCritic = actor === "critic";
  return (
    <span className="relative flex size-2 shrink-0" aria-hidden>
      {!paused && (
        <span
          className={cn(
            "absolute inline-flex size-full animate-ping rounded-full opacity-55",
            isCritic ? "bg-violet-500" : "bg-teal-600 dark:bg-teal-400",
          )}
        />
      )}
      <span
        className={cn(
          "relative inline-flex size-2 rounded-full",
          isCritic ? "bg-violet-600 dark:bg-violet-400" : "bg-teal-600 dark:bg-teal-400",
        )}
      />
    </span>
  );
}

function SkelBar({ className, paused, style }: { className?: string; paused?: boolean; style?: CSSProperties }) {
  return <Skeleton className={cn("bg-muted/80", paused && "animate-none", className)} style={style} />;
}

/**
 * Ghost-to-Real structural skeleton for DSW Explore while `Run EDA` computes
 * distributions, pairwise correlations, and outcome patterns on the exploration split.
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
  const systemReducedMotion = useReducedMotion();
  const paused = reducedMotion ? true : Boolean(systemReducedMotion);

  const statusLine = declaredOutcome
    ? `Exploring ${columnCount > 0 ? `${columnCount} columns` : "features"} against ${declaredOutcome}…`
    : columnCount > 0
      ? `Computing exploratory distributions across ${columnCount} columns…`
      : "Running exploratory analysis on the exploration split…";

  return (
    <section
      role="status"
      aria-live="polite"
      className="@container relative overflow-hidden rounded-xl border border-border/80 bg-card"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-border/70 border-b px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <StatusDot actor="agent" paused={paused} />
          <span className="truncate font-medium text-foreground text-xs">{statusLine}</span>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border/80 bg-muted/40 px-2 py-0.5 font-mono text-[10.5px] text-muted-foreground">
          <Lock className="size-2.5" aria-hidden />
          <span>Holdout sealed</span>
        </span>
      </header>

      {/* Matches ExploreScene real layout: 4 correlation rows (left) + saved observations (right) */}
      <div className="grid grid-cols-1 divide-y divide-border/70 @2xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] @2xl:divide-x @2xl:divide-y-0">
        <div className="flex flex-col gap-3 p-4">
          <div className="flex items-center justify-between">
            <span className="font-medium text-muted-foreground text-xs">Pairwise associations</span>
            <SkelBar paused={paused} className="h-3 w-16 rounded-full" />
          </div>
          <div className="flex flex-col gap-3 pt-1">
            {[78, 62, 48, 36].map((pct, idx) => (
              <div key={pct} className="grid grid-cols-[minmax(0,7rem)_1fr_2.5rem] items-center gap-3">
                <SkelBar paused={paused} className={cn("h-3", idx % 2 === 0 ? "w-24" : "w-20")} />
                <div className="h-2 overflow-hidden rounded-full bg-muted/50">
                  <SkelBar paused={paused} className="h-full rounded-full" style={{ width: `${pct}%` }} />
                </div>
                <SkelBar paused={paused} className="ml-auto h-3 w-8" />
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-3 p-4">
          <span className="font-medium text-muted-foreground text-xs">Exploratory notes</span>
          <div className="flex flex-col gap-2.5 pt-0.5">
            {[92, 78, 84].map((w, idx) => (
              <div key={idx} className="flex flex-col gap-1.5 border-border/70 border-l-2 pl-3">
                <SkelBar paused={paused} className="h-3" style={{ width: `${w}%` }} />
                <SkelBar paused={paused} className="h-2.5" style={{ width: `${Math.max(45, w - 24)}%` }} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * Ghost-to-Real structural skeleton for DSW Agent Debate while the Independent Critic
 * replays cited runs and audits the raw data. Mirrors the exact flat comment-thread layout.
 */
export function DswCritiqueBlueprint({ reducedMotion = false }: { reducedMotion?: boolean }) {
  const prefersReducedMotion = useReducedMotion();
  const paused = reducedMotion ? true : Boolean(prefersReducedMotion);

  return (
    <section
      aria-label="Independent review"
      role="status"
      aria-live="polite"
      className="flex flex-col divide-y divide-border/70"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 bg-muted/20 px-4 py-2.5 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          <StatusDot actor="critic" paused={paused} />
          <span className="font-medium text-foreground">
            Independent Critic is auditing the raw dataset and replaying cited runs…
          </span>
        </div>
        <span className="font-mono text-[11px] text-muted-foreground">Blind audit</span>
      </div>

      {/* Ghost comment thread matching DisagreementCard flat structure */}
      {[0, 1].map((threadIdx) => (
        <div key={threadIdx} className="flex flex-col gap-3 px-4 py-3.5">
          <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
            <div className="flex flex-col items-center">
              <AgentAvatar agent="skeptic" size="md" className="opacity-70" />
              <span className="mt-1.5 w-px flex-1 bg-border/70" aria-hidden />
            </div>
            <div className="flex flex-col gap-2 pt-0.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-foreground/75 text-xs">Critic</span>
                  <SkelBar paused={paused} className="h-3 w-28" />
                </div>
                <SkelBar paused={paused} className="h-4 w-16 rounded-full" />
              </div>
              <SkelBar paused={paused} className={cn("h-3", threadIdx === 0 ? "w-11/12" : "w-10/12")} />
              <SkelBar paused={paused} className={cn("h-3", threadIdx === 0 ? "w-3/4" : "w-2/3")} />
            </div>
          </div>

          <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
            <AgentAvatar agent="methodologist" size="md" className="opacity-60" />
            <div className="flex flex-col gap-1.5 pt-0.5">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-muted-foreground text-xs">Data agent</span>
                <SkelBar paused={paused} className="h-2.5 w-20" />
              </div>
              <SkelBar paused={paused} className="h-2.5 w-4/5" />
            </div>
          </div>
        </div>
      ))}
    </section>
  );
}

/**
 * Flush 1px top-edge scanning shimmer beam for DSW cards while the agent or critic is actively working.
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
          isCritic ? "via-violet-500/65" : "via-teal-600/60 dark:via-teal-400/60",
        )}
        animate={{ x: ["-110%", "310%"] }}
        transition={{ duration: 2.1, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }}
      />
    </span>
  );
}

/**
 * Compact 1-line live action strip displayed above populated DSW cards while the agent is streaming updates.
 */
export function DswLiveActionStrip({
  choreography,
  reducedMotion = false,
}: {
  choreography: LiveAgentChoreography;
  reducedMotion?: boolean;
}) {
  const cols = choreography.focusedColumns.slice(0, 3);
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 bg-muted/25 px-3 py-1.5 text-[11.5px]"
    >
      <div className="flex min-w-0 items-center gap-2">
        <StatusDot actor={choreography.actor} paused={reducedMotion} />
        <span className="truncate font-medium text-foreground">{choreography.action}</span>
        {cols.length > 0 && (
          <span className="hidden items-center gap-1 sm:inline-flex">
            {cols.map((col) => (
              <code
                key={col}
                className="rounded border border-border/70 bg-background px-1.5 py-px font-mono text-[10px] text-foreground/85"
              >
                {col}
              </code>
            ))}
          </span>
        )}
      </div>
      <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground">{choreography.actorName}</span>
    </div>
  );
}

export type DswBlueprintPhase = "survey" | "diagnose" | "treat" | "verify" | "handoff";

const DSW_PHASE_LABEL: Record<DswBlueprintPhase, string> = {
  survey: "Profiling column distributions and check coverage…",
  diagnose: "Scanning data quality checks across columns…",
  treat: "Drafting cleaning pipeline and previewing diffs…",
  verify: "Running readiness audit and independent verification…",
  handoff: "Assembling Data Card guardrails and holdout summary…",
};

function DswPhaseGhostBody({ phase, paused }: { phase: DswBlueprintPhase; paused: boolean }) {
  if (phase === "survey") {
    return (
      <div className="overflow-x-auto">
        <div className="grid grid-cols-[minmax(0,1.2fr)_5.5rem_minmax(0,1.3fr)_4.5rem_5rem] gap-3 border-border/70 border-b bg-muted/25 px-4 py-2 font-mono text-[10.5px] text-muted-foreground uppercase tracking-wider">
          <span>Column</span>
          <span>Type</span>
          <span>Distribution</span>
          <span className="text-right">Missing</span>
          <span className="text-right">Findings</span>
        </div>
        <div className="divide-y divide-border/60">
          {[74, 58, 86, 44].map((w, idx) => (
            <div
              key={idx}
              className="grid grid-cols-[minmax(0,1.2fr)_5.5rem_minmax(0,1.3fr)_4.5rem_5rem] items-center gap-3 px-4 py-3"
            >
              <SkelBar paused={paused} className={cn("h-3", idx % 2 === 0 ? "w-28" : "w-24")} />
              <SkelBar paused={paused} className="h-5 w-16 rounded-full" />
              <div className="h-2 overflow-hidden rounded-full bg-muted/50">
                <SkelBar paused={paused} className="h-full rounded-full" style={{ width: `${w}%` }} />
              </div>
              <SkelBar paused={paused} className="ml-auto h-3 w-8" />
              <SkelBar paused={paused} className="ml-auto h-5 w-12 rounded-full" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (phase === "diagnose") {
    return (
      <div className="overflow-x-auto">
        <div className="grid grid-cols-[minmax(0,1.1fr)_repeat(4,minmax(0,1fr))] gap-3 border-border/70 border-b bg-muted/25 px-4 py-2 font-mono text-[10.5px] text-muted-foreground uppercase tracking-wider">
          <span>Check family</span>
          <span>Col 1</span>
          <span>Col 2</span>
          <span>Col 3</span>
          <span>Col 4</span>
        </div>
        <div className="divide-y divide-border/60">
          {[0, 1, 2, 3].map((row) => (
            <div
              key={row}
              className="grid grid-cols-[minmax(0,1.1fr)_repeat(4,minmax(0,1fr))] items-center gap-3 px-4 py-3"
            >
              <SkelBar paused={paused} className={cn("h-3", row % 2 === 0 ? "w-28" : "w-24")} />
              {[0, 1, 2, 3].map((col) => (
                <SkelBar
                  key={col}
                  paused={paused}
                  className={cn("h-6 rounded-md", (row + col) % 3 === 0 ? "w-full" : "w-10 opacity-45")}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (phase === "treat") {
    return (
      <div className="flex flex-col divide-y divide-border/70">
        {/* Pipeline strip */}
        <div className="flex flex-wrap items-center gap-2 bg-muted/20 px-4 py-3">
          <span className="rounded-md border border-border/80 bg-background px-2.5 py-1 font-mono text-[11px] text-muted-foreground">
            Raw v0
          </span>
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="text-muted-foreground/50">→</span>
              <SkelBar paused={paused} className="h-6 w-24 rounded-md" />
            </div>
          ))}
        </div>
        {/* Recipe table */}
        <div className="divide-y divide-border/60">
          {[0, 1, 2].map((row) => (
            <div
              key={row}
              className="grid grid-cols-[3rem_minmax(0,1.4fr)_minmax(0,1fr)_5rem] items-center gap-3 px-4 py-3"
            >
              <SkelBar paused={paused} className="h-5 w-7 rounded" />
              <SkelBar paused={paused} className={cn("h-3", row === 0 ? "w-44" : "w-36")} />
              <SkelBar paused={paused} className="h-3 w-24" />
              <SkelBar paused={paused} className="ml-auto h-5 w-16 rounded-full" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (phase === "verify") {
    return (
      <div className="grid grid-cols-1 divide-y divide-border/70 @2xl:grid-cols-[minmax(0,1.7fr)_minmax(15rem,0.9fr)] @2xl:divide-x @2xl:divide-y-0">
        {/* Left: Agent debate ghost */}
        <div className="divide-y divide-border/60">
          {[0, 1].map((idx) => (
            <div key={idx} className="flex items-start gap-3 px-4 py-3.5">
              <SkelBar paused={paused} className="size-7 shrink-0 rounded-full" />
              <div className="flex flex-1 flex-col gap-2 pt-0.5">
                <div className="flex items-center justify-between gap-2">
                  <SkelBar paused={paused} className="h-3 w-36" />
                  <SkelBar paused={paused} className="h-4 w-16 rounded-full" />
                </div>
                <SkelBar paused={paused} className="h-3 w-11/12" />
                <SkelBar paused={paused} className="h-3 w-3/4" />
              </div>
            </div>
          ))}
        </div>

        {/* Right: 3 vertical readiness gates ghost */}
        <div className="divide-y divide-border/60">
          {["1. Exploration", "2. Analysis", "3. Confirmation"].map((label) => (
            <div key={label} className="flex flex-col gap-2 px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-muted-foreground text-xs">{label}</span>
                <SkelBar paused={paused} className="h-4 w-10 rounded-full" />
              </div>
              <SkelBar paused={paused} className="h-1.5 w-full rounded-full" />
              <SkelBar paused={paused} className="h-3 w-3/4" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  // handoff: Dataset geometry + guardrails ghost
  return (
    <div className="grid grid-cols-1 divide-y divide-border/70 @2xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] @2xl:divide-x @2xl:divide-y-0">
      <div className="flex flex-col gap-3 p-4">
        <span className="font-medium text-muted-foreground text-xs">Dataset split &amp; guardrails</span>
        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted/50">
          <SkelBar paused={paused} className="h-full w-4/5 rounded-none" />
        </div>
        <div className="divide-y divide-border/60 pt-1">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center justify-between gap-3 py-2.5">
              <SkelBar paused={paused} className="h-3 w-28" />
              <SkelBar paused={paused} className="h-3 w-40" />
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2.5 p-4">
        <span className="font-medium text-muted-foreground text-xs">Handoff checklist</span>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex items-center justify-between gap-2 py-1">
            <SkelBar paused={paused} className="h-3 w-32" />
            <SkelBar paused={paused} className="h-4 w-12 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Ghost-to-Real structural skeleton for DSW phases (Survey, Diagnose, Treat, Verify, Handoff).
 * Mirrors each phase's real table/layout cleanly without decorative SVG scanners or fake timers.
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
  const systemReduced = useReducedMotion();
  const paused = reducedMotion ? true : Boolean(systemReduced);
  const cols = choreography?.focusedColumns.slice(0, 3) ?? [];

  return (
    <section
      role="status"
      aria-live="polite"
      className="@container relative overflow-hidden rounded-xl border border-border/80 bg-card"
    >
      <DswLiveScanBeam actor={choreography?.actor ?? "agent"} reducedMotion={paused} />

      <header className="flex flex-wrap items-center justify-between gap-2 border-border/70 border-b px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <StatusDot actor={choreography?.actor ?? "agent"} paused={paused} />
          <span className="truncate font-medium text-foreground text-xs">
            {choreography?.action ? choreography.action : DSW_PHASE_LABEL[phase]}
          </span>
          {cols.length > 0 && (
            <span className="hidden items-center gap-1 sm:inline-flex">
              {cols.map((col) => (
                <code
                  key={col}
                  className="rounded border border-border/70 bg-muted/40 px-1.5 py-px font-mono text-[10px] text-foreground/85"
                >
                  {col}
                </code>
              ))}
            </span>
          )}
        </div>
        <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground">
          {choreography?.actorName ?? "Data agent"}
        </span>
      </header>

      <DswPhaseGhostBody phase={phase} paused={paused} />
    </section>
  );
}
