import type { DesignListItem } from "@/lib/api/services/fetch-design";

import { TONES, type Tone } from "./design-hub-shared";
import { STATUS, words } from "./design-labels";
import { STAGES } from "./design-meta";
import type { Viewer } from "./design-steps";

const STATUS_TONE: Record<DesignListItem["status"], keyof typeof TONES> = {
  draft: "muted",
  proposed: "amber",
  approved: "emerald",
  rejected: "rose",
  committed: "emerald",
  superseded: "muted",
};

export function designTone(status: DesignListItem["status"]): Tone {
  return { ...TONES[STATUS_TONE[status]], label: STATUS[status].label, pulse: status === "proposed" };
}

type StageState = "done" | "needs" | "pm" | "open" | "working" | "upcoming";

/** The stages of a design from its step states and its status, as this viewer should read them. */
export function stagesOf(
  design: DesignListItem,
  { canEdit, canManage, closed, handOn, canHandOn }: Viewer,
): { number: string; label: string; state: StageState }[] {
  const mine = canEdit && !closed && (design.status === "draft" || design.status === "rejected");
  const of = (from: number, to: number): StageState => {
    const part = design.steps.slice(from, to);
    if (part.every((s) => s === "done")) return "done";
    if (part.some((s) => s === "running")) return closed ? "open" : "working";
    if (part.some((s) => s === "open")) return mine ? "needs" : "open";
    return "upcoming";
  };
  let lock: StageState = "upcoming";
  if (handOn === "due") lock = canHandOn ? "needs" : "open";
  else if (handOn === "stopped" || handOn === "asked") lock = "open";
  else if (design.status === "committed" || design.status === "approved") lock = "done";
  else if (design.status === "proposed") {
    if (closed) lock = "open";
    else lock = canManage ? "needs" : "pm";
  }
  // the server's steps of the standard: every one but the last two makes the plan; the last two check it
  const n = design.steps.length;
  return STAGES.map((stage, i) => ({
    number: String(stage.number),
    label: stage.label,
    state: [of(0, n - 2), of(n - 2, n), lock][i],
  }));
}

export const STAGE_TONE: Record<StageState, { bar: string; word: string; text: string }> = {
  done: {
    bar: "bg-emerald-500 dark:bg-emerald-400",
    word: "Done",
    text: "font-medium text-emerald-700 dark:text-emerald-300",
  },
  needs: {
    bar: "bg-amber-500 dark:bg-amber-400",
    word: "Needs you",
    text: "font-medium text-amber-700 dark:text-amber-300",
  },
  working: { bar: "bg-sky-500 dark:bg-sky-400", word: "Working", text: "font-medium text-sky-700 dark:text-sky-300" },
  pm: { bar: "bg-amber-500/40", word: "Waiting for PM", text: "text-muted-foreground" },
  open: { bar: "bg-foreground/20", word: "Not done", text: "text-muted-foreground" },
  upcoming: { bar: "bg-muted", word: "Upcoming", text: "text-muted-foreground" },
};

/** The stage a design is at: the last once it waits for approval, else the first one not done, else the last. */
export function currentStage(stages: ReturnType<typeof stagesOf>, status: DesignListItem["status"]): number {
  if (status === "proposed") return stages.length - 1;
  const at = stages.findIndex((s) => s.state !== "done");
  return at === -1 ? stages.length - 1 : at;
}

export function facts(design: DesignListItem): string {
  return [
    design.level ? words(design.level) : null,
    design.metric ? `decides by ${words(design.metric)}` : null,
    design.runs ? `${design.runs} configurations` : null,
    design.dry_run ? `dry run ${design.dry_run}` : "no dry run yet",
  ]
    .filter(Boolean)
    .join(" · ");
}
