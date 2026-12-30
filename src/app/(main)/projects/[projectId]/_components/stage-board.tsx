import type { CSSProperties, ReactNode } from "react";

import { cn } from "cn";
import { ArrowRight, Database, FlaskConical, Lightbulb, type LucideIcon, Play } from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import type { WorkspaceKind } from "@/lib/api/services/fetch-workspaces";

import { type ChipTone, INK } from "./execution/step-parts";

/* The board of Needs you: one column for each stage, with cards that lead to the work. */

/** The icons the project's menu gives the stages. */
export const STAGE_ICON: Record<WorkspaceKind, LucideIcon> = {
  data: Database,
  question: Lightbulb,
  design: FlaskConical,
  execution: Play,
};

export const BOARD_DOT: Record<ChipTone, string> = {
  amber: "bg-amber-500",
  rose: "bg-rose-500",
  sky: "bg-sky-500",
  emerald: "bg-emerald-500",
  muted: "bg-muted-foreground/40",
};

export interface BoardColumnView {
  key: string;
  title: string;
  icon: LucideIcon;
  count: number;
  /** The cards, as list items. */
  cards: ReactNode;
  /** Below the cards, where not all are shown. */
  more?: ReactNode;
}

const grid = "grid items-start gap-3 @xl:grid-cols-2 @4xl:grid-cols-(--columns)";

/**
 * All columns are equally wide. Once they stand side by side they are as high as the room around the board,
 * and each scrolls by itself.
 */
export function StageBoard({ columns }: { readonly columns: readonly BoardColumnView[] }) {
  return (
    <div className="@container h-full">
      <ol
        className={cn(grid, "@4xl:h-full @4xl:grid-rows-[minmax(0,1fr)] @4xl:items-stretch")}
        style={{ "--columns": `repeat(${columns.length}, minmax(0, 1fr))` } as CSSProperties}
      >
        {columns.map(({ key, title, icon: Icon, count, cards, more }) => (
          <li key={key} className="flex min-h-0 min-w-0 flex-col gap-3 rounded-xl bg-muted/60 p-3 dark:bg-muted/30">
            <h3 className="flex items-center gap-2 px-1 pt-0.5 font-medium text-sm">
              <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 leading-tight">{title}</span>
              <span className="ml-auto font-normal text-muted-foreground tabular-nums">{count}</span>
            </h3>
            {count > 0 && (
              // the padding keeps the focus ring and the shadow of a card inside
              <ul className="@4xl:-m-1 flex @4xl:min-h-0 flex-col gap-2 @4xl:overflow-y-auto @4xl:overscroll-contain @4xl:p-1">
                {cards}
              </ul>
            )}
            {more}
          </li>
        ))}
      </ol>
    </div>
  );
}

export function StageBoardSkeleton({ label }: { readonly label: string }) {
  return (
    <div className="@container" role="status" aria-label={label}>
      <div className={grid} style={{ "--columns": "repeat(4, minmax(0, 1fr))" } as CSSProperties}>
        {["a", "b", "c", "d"].map((key) => (
          <Skeleton key={key} className="h-44 w-full rounded-xl" />
        ))}
      </div>
    </div>
  );
}

const TINT = {
  amber:
    "bg-[color-mix(in_oklab,var(--color-amber-500)_9%,var(--card))] dark:bg-amber-500/12 dark:hover:bg-amber-500/18",
  sky: "bg-[color-mix(in_oklab,var(--color-sky-500)_9%,var(--card))] dark:bg-sky-500/12 dark:hover:bg-sky-500/18",
};

/** The look of a card, for the link or the button it is. Tinted when it waits for the reader. */
export const boardCard = (tint?: keyof typeof TINT | null) =>
  cn(
    "flex w-full min-w-0 cursor-pointer flex-col gap-2.5 rounded-lg bg-card p-3.5 text-left shadow-xs outline-none transition-shadow hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none dark:bg-muted dark:hover:bg-accent",
    tint && TINT[tint],
  );

export function BoardCardTitle({ children }: { readonly children: string }) {
  return (
    <span
      className="font-(family-name:--font-lora) line-clamp-4 text-[15px] leading-snug [overflow-wrap:anywhere]"
      title={children}
    >
      {children}
    </span>
  );
}

/** How it stands, what that is about, and what a press on the card does. */
export function BoardCardFoot({
  tone,
  state,
  source,
  action,
}: {
  readonly tone: ChipTone;
  readonly state: string;
  readonly source: ReactNode;
  /** "Review". */
  readonly action: string;
}) {
  return (
    <span className="flex min-w-0 items-start gap-2 text-xs">
      <span aria-hidden="true" className={cn("mt-1 size-2 shrink-0 rounded-full", BOARD_DOT[tone])} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn("font-medium", INK[tone])}>{state}</span>
        <span className="flex items-end justify-between gap-2">
          <span className="min-w-0 text-muted-foreground">{source}</span>
          <span className="flex shrink-0 items-center gap-1 font-medium">
            {action}
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </span>
        </span>
      </span>
    </span>
  );
}
