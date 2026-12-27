"use client";

import { type ReactNode, useState } from "react";

import { cn } from "cn";
import { ChevronDown } from "lucide-react";

import { isWhole, opening } from "../../_components/execution/short-text";
import type { Said } from "./report-model";

export { INK } from "../../_components/execution/step-parts";

/* The pieces the paper is set from: no boxes, only type, rules and space. */

export const focusRing = "rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

export const Tag = ({ children }: { children: ReactNode }) => (
  <span className="mr-1.5 inline-block rounded-md bg-foreground px-1.5 py-0.5 align-[1px] font-mono font-semibold text-[11px] text-background leading-none">
    {children}
  </span>
);

/** The first few of a long list, the rest on demand. */
export function Shortened<T>({
  items,
  first,
  children,
}: {
  items: readonly T[];
  first: number;
  children(items: readonly T[]): ReactNode;
}) {
  const [all, setAll] = useState(false);
  return (
    <>
      {children(all ? items : items.slice(0, first))}
      {items.length > first && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className={cn(
            "inline-flex cursor-pointer items-center gap-1.5 self-start font-sans text-muted-foreground text-sm transition-colors hover:text-foreground",
            focusRing,
          )}
        >
          {all ? "Show fewer" : `Show ${items.length - first} more`}
          <ChevronDown className={cn("size-4 transition-transform", all && "rotate-180")} aria-hidden />
        </button>
      )}
    </>
  );
}

/** A long text by its opening, the rest on demand. */
export function Opening({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  const short = opening(text);
  return (
    <>
      <span className="whitespace-pre-line">{all ? text : short}</span>
      {!isWhole(text, short) && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className={cn(
            "ml-2 cursor-pointer font-sans text-muted-foreground text-sm underline underline-offset-4 hover:text-foreground",
            focusRing,
          )}
        >
          {all ? "Show less" : "Read all of it"}
        </button>
      )}
    </>
  );
}

export function Chapter({
  id,
  number,
  title,
  children,
}: {
  id: string;
  number?: number;
  title: string;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="flex min-w-0 scroll-mt-20 flex-col gap-4">
      <h2 id={`${id}-title`} className="flex items-baseline gap-3 font-semibold text-xl leading-snug">
        {number !== undefined && <span className="text-muted-foreground tabular-nums">{number}</span>}
        {title}
      </h2>
      {children}
    </section>
  );
}

export const Heading = ({ children }: { children: ReactNode }) => (
  <h3 className="mt-2 font-semibold text-base leading-snug">{children}</h3>
);

/** A fact longer than this fills more than five lines. */
const LONG = 420;

/** Facts in order, each once. */
export function Lines({ items, first = 5 }: { items: readonly Said[]; first?: number }) {
  return (
    <Shortened items={items} first={first}>
      {(shown) => (
        <ul className="flex list-disc flex-col gap-2 pl-5 [overflow-wrap:anywhere] marker:text-muted-foreground">
          {shown.map((s) => (
            <li key={s.text}>
              {s.tags.length > 0 && <strong className="font-semibold">{s.tags.join(", ")}: </strong>}
              {s.text.length > LONG ? <Opening text={s.text} /> : s.text}
              {s.unsourced && (
                <span className="text-amber-800 dark:text-amber-300">
                  <span aria-hidden>*</span>
                  <span className="sr-only"> (source not recorded)</span>
                </span>
              )}
            </li>
          ))}
          {shown.some((s) => s.unsourced) && (
            <li className="list-none font-sans text-amber-800 text-xs dark:text-amber-300" aria-hidden>
              * The study did not record where this comes from.
            </li>
          )}
        </ul>
      )}
    </Shortened>
  );
}
