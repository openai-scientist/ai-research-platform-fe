"use client";

import { type ReactNode, type RefObject, useEffect, useImperativeHandle, useRef, useState } from "react";

import Link from "next/link";

import { cn } from "cn";
import { ChevronLeft, Lock, SlidersHorizontal } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { Design } from "@/lib/api/services/fetch-design";
import type { StageRun } from "@/lib/api/services/stage-runs";
import { runLabel } from "@/lib/design-runs";
import { projectRefOf } from "@/lib/projects/project-ref";
import { stageUrl } from "@/lib/projects/project-url";

import { useStudioPanel } from "../../workspaces/_components/studio-layout";
import { RunStarter } from "../run-starter";
import { PulseDot } from "../run-studio/run-bits";
import { STATUS } from "./design-labels";
import { FamilySwitch } from "./design-reading";

const STATUS_TONE: Record<Design["status"], { chip: string; dot: string }> = {
  draft: { chip: "bg-muted text-foreground/80", dot: "bg-foreground/50" },
  proposed: { chip: "bg-amber-500/15 text-amber-900 dark:text-amber-200", dot: "bg-amber-500" },
  approved: { chip: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300", dot: "bg-emerald-500" },
  rejected: { chip: "bg-rose-500/12 text-rose-800 dark:text-rose-300", dot: "bg-rose-500" },
  committed: { chip: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300", dot: "bg-emerald-500" },
  superseded: { chip: "bg-muted text-muted-foreground", dot: "bg-muted-foreground" },
};

export function DesignBackLink({ projectId }: { projectId: string }) {
  return (
    <Button
      asChild
      variant="ghost"
      size="xs"
      className="h-7 shrink-0 px-1.5 text-muted-foreground text-xs hover:text-foreground"
    >
      <Link href={stageUrl(projectRefOf(projectId), "design")}>
        <ChevronLeft data-icon="inline-start" className="size-3.5" />
        <span className="max-sm:sr-only">Design</span>
      </Link>
    </Button>
  );
}

/** The bar over a design, built like the RunBar of a run: a design has its own statuses. */
export function DesignBar({
  projectId,
  design,
  run,
  onChangeDecisions,
  approving,
  onApprove,
}: {
  projectId: string;
  design: Design;
  run: StageRun | undefined;
  /** Absent when the decisions cannot be changed. */
  onChangeDecisions?: () => void;
  approving: boolean;
  /** Absent when this viewer has nothing to approve. */
  onApprove?: () => void;
}) {
  const tone = STATUS_TONE[design.status];
  const title = run ? `${runLabel(run)} · ${design.title}` : design.title;
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1 py-0.5 sm:gap-2">
      <DesignBackLink projectId={projectId} />
      <span aria-hidden className="text-muted-foreground/60 text-xs">
        /
      </span>
      <div className="flex min-w-16 flex-1 items-baseline gap-2 overflow-hidden">
        <h1 className="min-w-0 shrink truncate font-medium text-[13px]" title={title}>
          {title}
        </h1>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <RunStarter
          projectId={projectId}
          starterId={design.created_by}
          verb="Created"
          className="max-w-40 text-muted-foreground text-xs max-xl:hidden"
        />
        {onChangeDecisions && (
          <Button size="xs" variant="outline" className="h-7" onClick={onChangeDecisions}>
            <SlidersHorizontal data-icon="inline-start" />
            <span className="max-sm:sr-only">Change decisions</span>
          </Button>
        )}
        <span
          className={cn(
            "inline-flex h-6 shrink-0 items-center gap-2 rounded-full px-2.5 font-medium text-xs",
            tone.chip,
          )}
        >
          {design.status === "committed" ? (
            <Lock className="size-3" aria-hidden />
          ) : (
            <PulseDot className={tone.dot} pulse={design.dry_run.running || design.status === "proposed"} />
          )}
          {STATUS[design.status].label}
        </span>
        <span className="font-mono text-muted-foreground text-xs max-sm:hidden">
          v{design.versions.at(-1)?.version}
        </span>
        <span className="max-sm:hidden">
          <FamilySwitch projectId={projectId} design={design} />
        </span>
        {onApprove && (
          <Button size="xs" className="h-7 max-sm:hidden" disabled={approving} onClick={onApprove}>
            <Lock data-icon="inline-start" />
            Approve and lock
          </Button>
        )}
      </div>
    </div>
  );
}

export type PanelControls = { open(): void; closeIfCompact(): void };

/** Lets the screen that renders the StudioLayout reach its side panel: render this inside the layout. */
export function PanelBridge({ controls }: { controls: RefObject<PanelControls | null> }) {
  const panel = useStudioPanel();
  useImperativeHandle(
    controls,
    () => ({
      open: () => panel?.setOpen(true),
      closeIfCompact: () => {
        if (panel?.compact) panel.setOpen(false);
      },
    }),
    [panel],
  );
  return null;
}

// the width of the Hypothesis studio's panel, kept under the same key so both open alike
const WIDTH_KEY = "dsw-steward-width";
const MIN = 340;
const MAX = 600;

/** The side panel's box: 352 px and resizable on a desktop, the whole drawer on a narrow screen. */
export function DesignPanel({ children }: { children: ReactNode }) {
  const panel = useStudioPanel();
  const drawer = panel?.compact ?? false;
  const collapsed = panel ? !panel.open : false;
  const [width, setWidth] = useState(352);
  const [max, setMax] = useState(MAX);
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(WIDTH_KEY));
      if (saved >= MIN && saved <= MAX) setWidth(saved);
    } catch {
      /* Storage is optional. */
    }
  }, []);
  useEffect(() => {
    const frame = box.current?.closest<HTMLElement>("[data-workspace-studio]");
    if (collapsed || drawer || !frame) return;
    const observer = new ResizeObserver(() => {
      const steps = frame.querySelector('nav[aria-label="Steps of the design"]')?.getBoundingClientRect().width ?? 0;
      setMax(Math.max(MIN, Math.min(MAX, frame.clientWidth - steps - 400)));
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, [collapsed, drawer]);

  const visible = Math.min(width, max);
  const resize = (to: number) => {
    const next = Math.max(MIN, Math.min(max, to));
    setWidth(next);
    try {
      localStorage.setItem(WIDTH_KEY, String(next));
    } catch {
      /* Storage is optional. */
    }
  };

  return (
    <section
      ref={box}
      aria-label="Agents and activity"
      style={drawer ? undefined : { width: visible }}
      className={cn("relative flex min-h-0 flex-col bg-sidebar", drawer ? "flex-1" : "h-full")}
    >
      {!drawer && (
        // biome-ignore lint/a11y/useSemanticElements: the splitter takes keyboard and pointer resizing
        <div
          role="separator"
          aria-label="Resize assistant panel"
          aria-orientation="vertical"
          aria-valuemin={MIN}
          aria-valuemax={max}
          aria-valuenow={visible}
          tabIndex={0}
          className="absolute inset-y-0 left-0 z-10 w-2 -translate-x-1/2 cursor-col-resize touch-none outline-none hover:bg-primary/20 focus-visible:bg-primary/30"
          onKeyDown={(event) => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            resize(visible + (event.key === "ArrowLeft" ? 16 : -16));
          }}
          onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId))
              resize((box.current?.getBoundingClientRect().right ?? event.clientX) - event.clientX);
          }}
        />
      )}
      {children}
    </section>
  );
}
