"use client";

import { FlaskConical } from "lucide-react";

import type { Design } from "@/lib/api/services/fetch-design";
import type { StageRun } from "@/lib/api/services/stage-runs";

import { StudioSteps } from "../../workspaces/_components/studio-steps";
import { PulseDot } from "../run-studio/run-bits";
import { QUESTION_TYPES } from "./design-labels";
import type { DesignView } from "./design-meta";
import { designSteps, type Viewer } from "./design-steps";

const RUN_DOT: Record<string, string> = {
  running: "bg-sky-500",
  completed: "bg-emerald-500",
  failed: "bg-rose-500",
};

export function DesignSidebar({
  design,
  view,
  onView,
  run,
  outside,
  viewer,
}: {
  design: Design;
  view: DesignView;
  onView(view: DesignView): void;
  run: StageRun | undefined;
  /** The design was made outside any run. */
  outside: boolean;
  viewer: Viewer;
}) {
  const type = QUESTION_TYPES[design.question.question_type].label;
  return (
    <nav aria-label="Steps of the design" className="flex min-h-0 w-[15.5rem] flex-1 flex-col bg-sidebar">
      <div className="flex shrink-0 flex-col gap-1.5 border-border/70 border-b px-2 pt-2.5 pb-2.5">
        <div className="flex items-center gap-2 px-1.5 py-1">
          <span className="grid size-7 shrink-0 place-items-center rounded-md border border-teal-700/25 bg-teal-500/10 text-teal-800 dark:border-teal-400/30 dark:text-teal-300">
            <FlaskConical aria-hidden className="size-3.5" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <b className="truncate font-semibold text-[13px] leading-tight" title={design.title}>
              {design.title}
            </b>
            <span className="truncate text-[11px] text-muted-foreground">
              {type} · Standard {design.protocol?.standard ?? "–"}
            </span>
          </span>
        </div>
        <p
          className="line-clamp-3 break-words px-1.5 text-[11px] text-muted-foreground leading-snug"
          title={design.question.text}
        >
          {design.question.text}
        </p>
        {outside && <p className="px-2 py-1 text-muted-foreground text-xs">Made outside a run</p>}
        {run && (
          <div className="flex items-center gap-1.5 px-2 py-1 text-xs">
            <PulseDot className={RUN_DOT[run.status] ?? "bg-muted-foreground"} pulse={run.status === "running"} />
            <span className="font-mono text-muted-foreground">#{String(run.number).padStart(3, "0")}</span>
            <span className="min-w-0 flex-1 truncate font-medium">{run.title}</span>
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <StudioSteps foldable compact steps={designSteps(design, viewer)} active={view} onSelect={onView} />
      </div>
    </nav>
  );
}
