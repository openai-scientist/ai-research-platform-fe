"use client";

import type { CSSProperties } from "react";

import { cn } from "cn";

import { Skeleton } from "@/components/ui/skeleton";

import { AgentAvatar } from "../../../_components/run-studio/run-bits";
import type { LiveAgentChoreography } from "../data-studio/sheet/live-agent-choreography";
import type { BlueprintSlot, HswLiveFeedData } from "./hsw-live-effects";

export type VisualSceneKind =
  | "auto"
  | "page_scan"
  | "decision_fork"
  | "ethics_shield"
  | "question_forge"
  | "literature_scanner"
  | "synthesis_matrix"
  | "hypothesis_anatomy"
  | "critic_lens"
  | "handoff_dossier";

function Skel({ className, paused, style }: { className?: string; paused?: boolean; style?: CSSProperties }) {
  return <Skeleton className={cn("bg-muted/80", paused && "animate-none", className)} style={style} />;
}

function slotValue(slots: readonly BlueprintSlot[], id: string): string | null {
  const found = slots.find((s) => s.id === id)?.value?.trim();
  return found ? found : null;
}

function resolveGhostKind(
  hint: VisualSceneKind,
  choreography: LiveAgentChoreography,
): Exclude<VisualSceneKind, "auto"> {
  if (hint !== "auto") return hint;
  if (choreography.actor === "critic") return "critic_lens";
  return "page_scan";
}

/**
 * Ghost-to-Real structural skeleton for HSW Step 01 · Context & Governance.
 * Mirrors the real Objective quote block + 3-column Facts Band (Dataset, Holdout, Governance).
 */
function ContextGhost({ slots, paused }: { slots: readonly BlueprintSlot[]; paused: boolean }) {
  const objective = slotValue(slots, "objective");
  const dataVal = slotValue(slots, "data_card");
  const decisionVal = slotValue(slots, "decision");
  const ethicsVal = slotValue(slots, "ethics");

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex flex-col gap-2 border-teal-600/60 border-l-2 pl-3.5 dark:border-teal-400/60">
        <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">Study objective</span>
        {objective ? (
          <p
            className={cn(
              "font-(family-name:--font-lora) font-normal text-foreground leading-snug",
              objective.length > 160 ? "text-base" : "text-[19px]",
            )}
          >
            {objective}
          </p>
        ) : (
          <>
            <Skel paused={paused} className="h-4 w-4/5" />
            <Skel paused={paused} className="h-3 w-3/5" />
          </>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 @xl:grid-cols-3">
        {[
          { label: "Pinned dataset", value: dataVal },
          { label: "Decision criteria", value: decisionVal },
          { label: "Governance", value: ethicsVal },
        ].map((card) => (
          <div
            key={card.label}
            className="flex flex-col gap-1.5 rounded-lg border border-border/75 bg-muted/20 px-3.5 py-3"
          >
            <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">{card.label}</span>
            {card.value ? (
              <span className="font-semibold text-foreground text-sm">{card.value}</span>
            ) : (
              <Skel paused={paused} className="h-4 w-24" />
            )}
            <Skel paused={paused} className="h-2.5 w-4/5" />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Ghost-to-Real structural skeleton for HSW Step 02 · Candidate Questions.
 * Mirrors the real Candidate questions table (Question | Family | Selection).
 */
function QuestionGhost({ paused }: { paused: boolean }) {
  return (
    <div className="overflow-x-auto">
      <div className="grid grid-cols-[minmax(0,1fr)_7.5rem_6rem] gap-3 border-border/70 border-b bg-muted/25 px-4 py-2 font-mono text-[10.5px] text-muted-foreground uppercase tracking-wider">
        <span>Question</span>
        <span>Family</span>
        <span className="text-right">Selection</span>
      </div>
      <div className="divide-y divide-border/60">
        {[88, 76, 82].map((w, idx) => (
          <div key={idx} className="grid grid-cols-[minmax(0,1fr)_7.5rem_6rem] items-center gap-3 px-4 py-3.5">
            <div className="flex flex-col gap-1.5">
              <Skel paused={paused} className="h-3.5" style={{ width: `${w}%` }} />
              <Skel paused={paused} className="h-2.5" style={{ width: `${Math.max(45, w - 26)}%` }} />
            </div>
            <Skel paused={paused} className="h-3 w-20" />
            <Skel paused={paused} className="ml-auto h-5 w-16 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Ghost-to-Real structural skeleton for HSW Step 03 · Literature Screening.
 * Mirrors the real PRISMA 4-tile KPI strip + Screened papers table (Year | Paper | Decision | Reason).
 */
function LiteratureGhost({ slots, paused }: { slots: readonly BlueprintSlot[]; paused: boolean }) {
  const kpis = [
    { label: "Identified", value: slotValue(slots, "search") },
    { label: "Screened", value: slotValue(slots, "screen") },
    { label: "Verified", value: slotValue(slots, "verify") },
    { label: "Excluded", value: slotValue(slots, "log") },
  ];

  return (
    <div className="flex flex-col">
      <div className="grid grid-cols-2 gap-2.5 border-border/70 border-b p-4 @xl:grid-cols-4">
        {kpis.map((item) => (
          <div
            key={item.label}
            className="flex flex-col gap-1 rounded-lg border border-border/70 bg-muted/20 px-3 py-2.5"
          >
            {item.value ? (
              <span className="truncate font-mono font-semibold text-foreground text-sm tabular-nums">
                {item.value}
              </span>
            ) : (
              <Skel paused={paused} className="h-4 w-14" />
            )}
            <span className="text-[11px] text-muted-foreground">{item.label}</span>
          </div>
        ))}
      </div>

      <div className="overflow-x-auto">
        <div className="grid grid-cols-[3.5rem_minmax(0,1.4fr)_5.5rem_minmax(0,1fr)] gap-3 border-border/70 border-b bg-muted/25 px-4 py-2 font-mono text-[10.5px] text-muted-foreground uppercase tracking-wider">
          <span>Year</span>
          <span>Paper</span>
          <span>Decision</span>
          <span>Reason</span>
        </div>
        <div className="divide-y divide-border/60">
          {[86, 74, 90, 68].map((w, idx) => (
            <div
              key={idx}
              className="grid grid-cols-[3.5rem_minmax(0,1.4fr)_5.5rem_minmax(0,1fr)] items-center gap-3 px-4 py-3"
            >
              <Skel paused={paused} className="h-3 w-9" />
              <div className="flex flex-col gap-1.5">
                <Skel paused={paused} className="h-3" style={{ width: `${w}%` }} />
                <Skel paused={paused} className="h-2.5 w-32" />
              </div>
              <Skel paused={paused} className="h-5 w-16 rounded-full" />
              <Skel paused={paused} className="h-3 w-4/5" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Ghost-to-Real structural skeleton for HSW Step 04 · Synthesis Matrix.
 * Mirrors the real 3-column table (Linked sources | Research gap | Hypothesis).
 */
function SynthesisGhost({ paused }: { paused: boolean }) {
  return (
    <div className="overflow-x-auto">
      <div className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,1.3fr)] gap-3 border-border/70 border-b bg-muted/25 px-4 py-2 font-mono text-[10.5px] text-muted-foreground uppercase tracking-wider">
        <span>Linked sources</span>
        <span>Research gap</span>
        <span>Hypothesis</span>
      </div>
      <div className="divide-y divide-border/60">
        {[0, 1, 2].map((idx) => (
          <div
            key={idx}
            className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,1.3fr)] items-center gap-3 px-4 py-3.5"
          >
            <div className="flex flex-col gap-1.5">
              <Skel paused={paused} className="h-3 w-28" />
              <Skel paused={paused} className="h-3 w-24" />
            </div>
            <div className="flex flex-col gap-1.5">
              <Skel paused={paused} className="h-3 w-11/12" />
              <Skel paused={paused} className="h-2.5 w-2/3" />
            </div>
            <div className="flex items-start gap-2">
              <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 font-mono font-semibold text-[10.5px] text-muted-foreground">
                H{idx + 1}
              </span>
              <div className="flex flex-1 flex-col gap-1.5">
                <Skel paused={paused} className="h-3 w-11/12" />
                <Skel paused={paused} className="h-2.5 w-3/4" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Ghost-to-Real structural skeleton for HSW Step 05 · Hypotheses.
 * Mirrors the real 2-column H1/H2 hypothesis anatomy cards.
 */
function HypothesisGhost({ paused }: { paused: boolean }) {
  return (
    <div className="grid grid-cols-1 gap-3 p-4 @2xl:grid-cols-2">
      {["H1", "H2"].map((tag) => (
        <div key={tag} className="flex flex-col gap-3 rounded-xl border border-border/75 bg-background p-4">
          <div className="flex items-center justify-between border-border/60 border-b pb-2.5">
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono font-semibold text-[11px] text-muted-foreground">
                {tag}
              </span>
              <Skel paused={paused} className="h-3 w-28" />
            </div>
            <Skel paused={paused} className="h-5 w-16 rounded-full" />
          </div>
          {["Claim", "Anchored question", "Reasoning", "Wrong if"].map((label, i) => (
            <div key={label} className="flex items-start gap-2.5">
              <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-muted font-mono text-[9.5px] text-muted-foreground">
                {i + 1}
              </span>
              <div className="flex flex-1 flex-col gap-1.5">
                <span className="font-mono text-[9.5px] text-muted-foreground uppercase tracking-wider">{label}</span>
                <Skel paused={paused} className={cn("h-3", i === 0 ? "w-11/12" : "w-4/5")} />
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * Ghost-to-Real structural skeleton for HSW Step 06 · Independent Critique.
 * Mirrors the real 2-column Agent Debate (left) + Pre-flight Checks (right) layout.
 */
function CritiqueGhost({ paused }: { paused: boolean }) {
  return (
    <div className="grid grid-cols-1 divide-y divide-border/70 @2xl:grid-cols-[minmax(0,1.7fr)_minmax(14rem,0.85fr)] @2xl:divide-x @2xl:divide-y-0">
      <div className="divide-y divide-border/60">
        {[0, 1].map((idx) => (
          <div key={idx} className="flex flex-col gap-3 px-4 py-3.5">
            <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
              <div className="flex flex-col items-center">
                <AgentAvatar agent="skeptic" size="md" className="opacity-70" />
                <span className="mt-1.5 w-px flex-1 bg-border/70" aria-hidden />
              </div>
              <div className="flex flex-col gap-2 pt-0.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-foreground/75 text-xs">Critic</span>
                    <Skel paused={paused} className="h-3 w-28" />
                  </div>
                  <Skel paused={paused} className="h-4 w-14 rounded-full" />
                </div>
                <Skel paused={paused} className="h-3 w-11/12" />
                <Skel paused={paused} className="h-3 w-3/4" />
              </div>
            </div>

            <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
              <AgentAvatar agent="theorist" size="md" className="opacity-60" />
              <div className="flex flex-col gap-1.5 pt-0.5">
                <span className="font-semibold text-muted-foreground text-xs">Hypothesis agent</span>
                <Skel paused={paused} className="h-2.5 w-4/5" />
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="divide-y divide-border/60">
        {["Independent review", "Review responses", "Test feasibility", "Handoff brief", "Ethics review"].map(
          (check) => (
            <div key={check} className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs">
              <span className="truncate text-muted-foreground">{check}</span>
              <Skel paused={paused} className="h-4 w-12 shrink-0 rounded-full" />
            </div>
          ),
        )}
      </div>
    </div>
  );
}

/**
 * Ghost-to-Real structural skeleton for HSW Step 07 · Handoff Brief.
 * Mirrors the real 2-column Research Package + Provenance (left) & Open Checks (right).
 */
function HandoffGhost({ paused }: { paused: boolean }) {
  return (
    <div className="grid grid-cols-1 divide-y divide-border/70 @2xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] @2xl:divide-x @2xl:divide-y-0">
      <div className="divide-y divide-border/60">
        <div className="flex flex-col gap-1.5 bg-muted/15 px-4 py-3">
          <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">Primary question</span>
          <Skel paused={paused} className="h-3.5 w-11/12" />
        </div>
        {["H1", "H2", "H3"].map((tag) => (
          <div key={tag} className="flex items-center justify-between gap-3 px-4 py-2.5">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono font-semibold text-[10.5px] text-muted-foreground">
                {tag}
              </span>
              <Skel paused={paused} className="h-3 w-3/4" />
            </div>
            <Skel paused={paused} className="h-4 w-16 shrink-0 rounded-full" />
          </div>
        ))}
      </div>

      <div className="divide-y divide-border/60">
        {["Literature", "Data evidence", "Pinned data", "Critique", "Handoff brief"].map((label) => (
          <div key={label} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
            <span className="font-medium text-muted-foreground">{label}</span>
            <Skel paused={paused} className="h-3 w-28" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function HswVisualBlueprintStage({
  scene = "auto",
  choreography,
  slots = [],
  reducedMotion = false,
}: {
  scene?: VisualSceneKind;
  choreography: LiveAgentChoreography;
  slots?: readonly BlueprintSlot[];
  liveFeed?: HswLiveFeedData | null;
  reducedMotion?: boolean;
}) {
  const resolved = resolveGhostKind(scene, choreography);

  if (resolved === "question_forge") return <QuestionGhost paused={reducedMotion} />;
  if (resolved === "literature_scanner") return <LiteratureGhost slots={slots} paused={reducedMotion} />;
  if (resolved === "synthesis_matrix") return <SynthesisGhost paused={reducedMotion} />;
  if (resolved === "hypothesis_anatomy") return <HypothesisGhost paused={reducedMotion} />;
  if (resolved === "critic_lens") return <CritiqueGhost paused={reducedMotion} />;
  if (resolved === "handoff_dossier") return <HandoffGhost paused={reducedMotion} />;
  return <ContextGhost slots={slots} paused={reducedMotion} />;
}
