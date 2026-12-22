"use client";

import type { ReactNode } from "react";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** Research words a newcomer meets in the studios, each said in one plain sentence. */
export const GLOSSARY = {
  dataCard: "What a Data run checked, cleaned and found in the data, published so the next stages can build on it.",
  handoff: "Passing a finished result (a Data Card, a set of hypotheses) to the next stage, once someone approves it.",
  holdout:
    "Part of the rows is set aside before anyone looks at the data, so a pattern found on the rest can be checked on rows nobody has seen.",
  sealed: "Rows kept aside and not read until a result is confirmed on them.",
  exploration:
    "Rows you may look at freely to find patterns. A result found here still needs the sealed rows to be confirmed.",
  explorationOnly: "Results from this data are for finding patterns, not for confirming them.",
  leakage:
    "Columns that would give the answer away (known only after the outcome, or IDs of the row) are blocked from being used as predictors.",
  readiness:
    "How far the data may be used: exploration (look for patterns), analysis (test on the exploration rows) or confirmation (test on the sealed rows).",
  ceiling: "The strongest kind of claim the question and the data allow: describe, association or cause.",
  sesoi: "The smallest difference that would change your decision. A smaller one is treated as no difference.",
  rival: "Another explanation that predicts a different result, tested next to the main hypothesis.",
  pi: "The lead AI agent of a run (PI: principal investigator). It plans the work and gives you its advice at each stop.",
} as const;

export type GlossaryKey = keyof typeof GLOSSARY;

/** A word with a dotted underline that explains itself on hover or focus. */
export function GlossaryTerm({ term, children }: { term: GlossaryKey; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the explanation must be reachable by keyboard.
          tabIndex={0}
          className="cursor-help underline decoration-muted-foreground/60 decoration-dotted underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs text-xs">{GLOSSARY[term]}</TooltipContent>
    </Tooltip>
  );
}
