"use client";

import Link from "next/link";

import { cn } from "cn";
import { ArrowRight, CheckCircle2, FlaskConical } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { type ProjectDesign, runLabel } from "@/lib/design-runs";

import { RunStarter } from "../run-starter";
import { StatusBadge } from "./design-hub-shared";
import { currentStage, designTone, facts, STAGE_TONE, stagesOf } from "./design-hub-status";
import { QUESTION_TYPES } from "./design-labels";
import { designUrl } from "./design-links";
import type { Viewer } from "./design-steps";

const FRAME: Partial<Record<ProjectDesign["status"], string>> = {
  proposed: "border-amber-500/35 bg-gradient-to-b from-amber-500/[0.045] via-card to-card ring-1 ring-amber-500/15",
  rejected: "border-rose-500/35 bg-gradient-to-b from-rose-500/[0.045] via-card to-card ring-1 ring-rose-500/15",
  approved:
    "border-emerald-600/25 bg-gradient-to-b from-emerald-500/[0.04] via-card to-card ring-1 ring-emerald-500/10",
  committed:
    "border-emerald-600/25 bg-gradient-to-b from-emerald-500/[0.04] via-card to-card ring-1 ring-emerald-500/10",
};

/** The design that needs attention first, shown as the stage hub shows its latest run. */
export function FeaturedDesign({
  projectId,
  design,
  viewer,
}: {
  projectId: string;
  design: ProjectDesign;
  viewer: Viewer;
}) {
  const href = designUrl(projectId, design.id, design.run?.id);
  const stages = stagesOf(design, viewer);
  const at = currentStage(stages, design.status);
  return (
    <section
      aria-label="Latest design"
      className={cn("flex flex-col gap-4 rounded-xl border p-5", FRAME[design.status] ?? "border-border/80 bg-card")}
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        {design.run && (
          <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/50 px-2 py-0.5 font-mono font-semibold text-xs">
            <FlaskConical className="size-3" aria-hidden />
            {runLabel(design.run)}
          </span>
        )}
        <StatusBadge tone={designTone(design.status)} className="px-2 text-[11px]" />
        <span className="line-clamp-2 min-w-0 break-words font-semibold text-sm" title={design.title}>
          {design.title}
        </span>
        <span className="text-muted-foreground text-xs">
          {QUESTION_TYPES[design.question_type].label} · v{design.version}
        </span>
        <RunStarter
          projectId={projectId}
          starterId={design.created_by}
          verb="Created"
          className="text-muted-foreground text-xs"
        />
        <Button asChild size="sm" variant="outline" className="ml-auto shrink-0 bg-background/80">
          <Link href={href}>
            Open design
            <ArrowRight data-icon="inline-end" />
          </Link>
        </Button>
      </div>

      <h2 className="font-(family-name:--font-lora) line-clamp-2 break-words font-normal text-[21px] leading-snug">
        <Link
          href={href}
          title={design.question.text}
          className="hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {design.question.text}
        </Link>
      </h2>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground text-xs">
          <span className="font-medium text-foreground/80">Design stages</span>
          <span className="inline-flex items-center gap-1 rounded-full border border-border/80 bg-muted/50 px-2 py-0.5 text-[11px]">
            <span>
              Stage {at + 1} of {stages.length}
            </span>
            <span aria-hidden>·</span>
            <strong className="font-semibold">{stages[at].label}</strong>
          </span>
        </div>
        <ol className="grid grid-cols-3 gap-x-2 gap-y-2.5">
          {stages.map((s) => {
            const tone = STAGE_TONE[s.state];
            return (
              <li key={s.label} className="flex min-w-0 flex-col gap-1">
                <span
                  className={cn(
                    "h-1.5 rounded-full",
                    tone.bar,
                    (s.state === "needs" || s.state === "working") && "animate-pulse",
                  )}
                />
                <span className="flex items-center gap-1 text-[13px]">
                  {s.state === "done" && (
                    <CheckCircle2 className="size-3 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                  )}
                  <span className="font-mono text-[11px] text-muted-foreground">{s.number}</span>
                  <span className={cn("truncate", s.state === "upcoming" ? "text-muted-foreground" : "font-medium")}>
                    {s.label}
                  </span>
                </span>
                <span className={cn("text-[11px]", tone.text)}>{tone.word}</span>
              </li>
            );
          })}
        </ol>
      </div>

      <p className="text-muted-foreground text-xs sm:text-sm">{facts(design)}</p>
    </section>
  );
}

export function FeaturedDesignSkeleton() {
  return (
    <div className="flex flex-col gap-4 rounded-xl bg-card p-5 ring-1 ring-foreground/10">
      <div className="flex flex-wrap items-center gap-2.5">
        <Skeleton className="h-5 w-20" />
        <Skeleton className="h-5 w-20 rounded-full" />
        <Skeleton className="h-3.5 w-40" />
        <Skeleton className="ml-auto h-8 w-28 rounded-md" />
      </div>
      <Skeleton className="h-6 w-3/4 max-w-2xl" />
      <div className="grid grid-cols-3 gap-2.5">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="flex flex-col gap-1.5">
            <Skeleton className="h-1.5 w-full rounded-full" />
            <Skeleton className="h-3.5 w-20 max-w-full" />
            <Skeleton className="h-3 w-12" />
          </div>
        ))}
      </div>
      <Skeleton className="h-4 w-72 max-w-full" />
    </div>
  );
}
