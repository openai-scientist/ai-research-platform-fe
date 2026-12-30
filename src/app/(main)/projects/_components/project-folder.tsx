import type { CSSProperties } from "react";

import { cn } from "cn";

import { type ReachedStage, STAGE_NAMES, type StageKind } from "./project-progress";

export const STAGE_COLOURS: Record<StageKind, string> = {
  data: "bg-[color-mix(in_oklab,var(--color-sky-400)_80%,var(--color-stone-300))]",
  question: "bg-[color-mix(in_oklab,var(--color-rose-300)_85%,var(--color-stone-300))]",
  design: "bg-[color-mix(in_oklab,var(--color-emerald-400)_75%,var(--color-stone-300))]",
  execution: "bg-[color-mix(in_oklab,var(--color-violet-400)_80%,var(--color-stone-300))]",
};

const FULL = {
  back: "text-[color-mix(in_oklab,var(--color-amber-300)_42%,var(--color-stone-300))] dark:text-[color-mix(in_oklab,var(--color-amber-200)_24%,var(--color-stone-600))]",
  front:
    "bg-[color-mix(in_oklab,var(--color-amber-200)_48%,var(--color-stone-100))] dark:bg-[color-mix(in_oklab,var(--color-amber-200)_42%,var(--color-stone-500))]",
};
const EMPTY = { back: "text-stone-200 dark:text-stone-700", front: "bg-stone-100 dark:bg-stone-800" };

const move = "transition-[translate,rotate,height] duration-300 ease-out motion-reduce:transition-none";

/**
 * A project as a folder: every stage there is work in is a sheet of paper in it, the first in front. Under the
 * pointer, or with the focus on the project, the folder opens and the sheets rise and say which stage they are.
 * It is grey while there is none, and `reached` is null when that is not known. It moves with the nearest `group`.
 * What it shows is said in words beside it, so it is hidden from readers.
 */
export function ProjectFolder({ reached }: { readonly reached: readonly ReachedStage[] | null }) {
  const look = reached?.length === 0 ? EMPTY : FULL;
  return (
    <div aria-hidden="true" className="perspective-normal relative h-37 w-full select-none">
      <svg viewBox="0 0 104 16" className={cn("absolute top-5.5 left-0 h-4 w-26 fill-current", look.back)}>
        <title>Folder</title>
        <path d="M0 12Q0 0 12 0H70Q78 0 83 6L88 12Q91 16 98 16H0Z" />
      </svg>
      <div className={cn("absolute inset-x-0 top-9 bottom-0 rounded-xl rounded-tl-none bg-current", look.back)} />
      {reached
        ?.map((stage, index) => (
          <div
            key={stage.kind}
            style={{ "--i": index } as CSSProperties}
            className={cn(
              "absolute inset-x-[calc(7%+var(--i)*3%)] top-12 bottom-2 overflow-hidden rounded-lg bg-white shadow-xs ring-1 ring-black/10 dark:bg-stone-200",
              "translate-y-[calc(var(--i)*-0.75rem)] group-focus-within:translate-y-[calc(var(--i)*-1.25rem-0.5rem)] group-hover:translate-y-[calc(var(--i)*-1.25rem-0.5rem)]",
              move,
            )}
          >
            <div
              className={cn(
                "flex h-2 items-center overflow-hidden px-2.5 font-medium text-[11px] text-black/80 leading-5 group-focus-within:h-5 group-hover:h-5",
                STAGE_COLOURS[stage.kind],
                stage.state === "working" && "animate-pulse motion-reduce:animate-none",
                move,
              )}
            >
              <span className="opacity-0 transition-opacity duration-300 group-focus-within:opacity-100 group-hover:opacity-100 motion-reduce:transition-none">
                {STAGE_NAMES[stage.kind]}
              </span>
            </div>
          </div>
        ))
        .reverse()}
      <div
        className={cn(
          "absolute inset-x-0 top-16 bottom-0 origin-bottom rounded-xl bg-linear-to-b from-white/35 to-transparent shadow-[0_-3px_8px_-4px] shadow-black/25 group-focus-within:-rotate-x-20 group-hover:-rotate-x-20 dark:from-white/8",
          look.front,
          move,
        )}
      />
    </div>
  );
}
