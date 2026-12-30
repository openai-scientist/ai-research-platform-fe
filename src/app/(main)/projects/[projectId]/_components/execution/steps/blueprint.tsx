"use client";

import type { ReactNode } from "react";

import { cn } from "cn";
import { useReducedMotion } from "motion/react";

import { Skeleton } from "@/components/ui/skeleton";
import type { ExecutionDesign } from "@/lib/api/services/fetch-execution";

import { DswLiveScanBeam } from "../../../workspaces/_components/data-studio/sheet/dsw-live-blueprints";
import { PulseDot } from "../../run-studio/run-bits";
import { sceneModels } from "../scene-model";

/* What a block will look like, in the place it will take, until its result comes: as in Data and Hypothesis. What the
   plan fixed is written out; only what nobody knows yet is grey. */

const Bar = ({ className }: { className: string }) => (
  <Skeleton className={cn("bg-muted-foreground/12 motion-reduce:animate-none", className)} />
);
const LINES = ["w-11/12", "w-4/5", "w-10/12", "w-3/4", "w-9/12", "w-4/5", "w-11/12", "w-10/12"];

/** The frame of a block that has no result yet; `by` works on it now, without it the block waits its turn. */
export function Blueprint({
  title,
  by,
  when = "After the test",
  critic = false,
  children,
}: {
  title: string;
  by?: string;
  /** When its turn comes. */
  when?: string;
  critic?: boolean;
  children: ReactNode;
}) {
  const still = useReducedMotion() ?? false;
  return (
    <section
      aria-label={title}
      aria-busy="true"
      className="@container relative overflow-hidden rounded-xl border border-border/80 bg-card"
    >
      {by && <DswLiveScanBeam actor={critic ? "critic" : "agent"} reducedMotion={still} />}
      <header className="flex items-center justify-between gap-3 border-border/70 border-b px-4 py-3">
        <span className="flex min-w-0 items-center gap-2.5">
          <PulseDot
            className={cn(!by && "bg-muted-foreground/40", by && (critic ? "bg-violet-500" : "bg-teal-600"))}
            pulse={Boolean(by) && !still}
          />
          <span className="min-w-0 font-medium text-foreground text-xs [overflow-wrap:anywhere]">{title}</span>
        </span>
        <span className="shrink-0 text-[11px] text-muted-foreground">{by ?? when}</span>
      </header>
      <div className="px-4 py-4">{children}</div>
    </section>
  );
}

/** Every model of the plan on one line, its score still to come. */
export function ModelsGhost({ design }: { design: ExecutionDesign | undefined }) {
  const models = sceneModels(design);
  return (
    <div className="flex flex-col gap-3">
      <Bar className="mb-1 h-3.5 w-3/5" />
      {(models.length ? models : [null, null, null]).map((model, i) => (
        <div key={model?.id ?? i} className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-3 text-xs">
            {model ? <span className="font-medium text-foreground">{model.name}</span> : <Bar className="h-3 w-32" />}
            <Bar className="h-3 w-24" />
          </div>
          <div className="relative h-5 rounded-md bg-muted/50">
            <Bar className="absolute top-1/2 left-1/3 h-1 w-1/3 -translate-y-1/2" />
          </div>
        </div>
      ))}
      <Bar className="mt-1 h-2.5 w-4/5" />
    </div>
  );
}

/** The differences around the line of zero. */
export function DifferenceGhost({ count = 2 }: { count?: number }) {
  return (
    <div className="flex flex-col gap-3.5">
      {LINES.slice(0, count).map((width, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the lines stand for nothing yet
        <div key={i} className="flex flex-col gap-1.5">
          <div className="flex justify-between gap-3">
            <span className="w-1/2">
              <Bar className={cn("h-3", width)} />
            </span>
            <Bar className="h-3 w-24" />
          </div>
          <div className="relative h-6 rounded-lg border border-border/60">
            <span className="absolute inset-y-0 left-1/2 w-px bg-foreground/30" />
            <Bar className="absolute top-1/2 left-1/4 h-1 w-1/5 -translate-y-1/2" />
          </div>
        </div>
      ))}
      <p className="text-center font-mono text-[10.5px] text-muted-foreground">0 = no difference</p>
    </div>
  );
}

export function ChecksGhost() {
  return (
    <ul className="grid @2xl:grid-cols-2 gap-x-6 gap-y-4">
      {LINES.map((width, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the lines stand for nothing yet
        <li key={i} className="grid grid-cols-[1.125rem_minmax(0,1fr)] gap-2.5">
          <span className="mt-0.5 size-4 rounded-full border border-border" />
          <span className="flex flex-col gap-1.5">
            <Bar className="h-3.5 w-2/5" />
            <Bar className={cn("h-2.5", width)} />
            <Bar className="h-2.5 w-1/2" />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The rows that stay after each step. */
export function RowsGhost() {
  return (
    <div className="flex flex-col gap-3">
      {["w-full", "w-4/5", "w-4/5"].map((width, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the lines stand for nothing yet
        <div key={i} className="flex flex-col gap-1.5">
          <div className="flex justify-between gap-3">
            <Bar className="h-3 w-36" />
            <Bar className="h-3 w-10" />
          </div>
          <Bar className={cn("h-3 rounded-sm", width)} />
        </div>
      ))}
    </div>
  );
}

export function TextGhost({ lines = 3 }: { lines?: number }) {
  return (
    <div className="flex flex-col gap-2">
      {LINES.slice(0, lines).map((width, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the lines stand for nothing yet
        <Bar key={i} className={cn("h-3", width)} />
      ))}
    </div>
  );
}

/** The answer under the question it is to. */
export function AnswerGhost({ question }: { question: string | null | undefined }) {
  return (
    <div className="flex flex-col gap-4">
      {question && (
        <p className="font-(family-name:--font-lora) font-normal text-[19px] text-foreground leading-snug [overflow-wrap:anywhere]">
          {question}
        </p>
      )}
      <div className="flex flex-col gap-2.5 rounded-xl border border-border/75 bg-muted/20 px-4 py-4">
        <Bar className="h-5 w-3/5" />
        <Bar className="h-3 w-4/5" />
      </div>
    </div>
  );
}

/** The reviewer's points as they are written, and the one on its way. */
export function PointsGhost({ points }: { points: readonly string[] }) {
  return (
    <ol className="flex flex-col gap-3 text-foreground/90 text-sm leading-relaxed">
      {points.map((point, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: points are only added, in their order
        <li key={i} className="fade-in grid animate-in grid-cols-[1.25rem_minmax(0,1fr)] gap-2 duration-300">
          <span className="text-muted-foreground tabular-nums">{i + 1}</span>
          <span className="[overflow-wrap:anywhere]">{point}</span>
        </li>
      ))}
      <li className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-2" aria-hidden>
        <span />
        <TextGhost lines={2} />
      </li>
    </ol>
  );
}

const FILES = ["The report", "Figures", "The locked plan", "Code and scores"];

export function FilesGhost() {
  return (
    <ul className="divide-y divide-border/60">
      {FILES.map((name) => (
        <li key={name} className="flex items-center justify-between gap-3 py-2.5 text-sm first:pt-0 last:pb-0">
          <span className="text-foreground/90">{name}</span>
          <Bar className="h-3 w-24" />
        </li>
      ))}
    </ul>
  );
}
