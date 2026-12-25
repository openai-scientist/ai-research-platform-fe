"use client";

import type { ReactNode } from "react";

import { ChevronDown } from "lucide-react";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

import { Chip, type ChipTone, Panel } from "./step-parts";

/** What stands beside the results, one line each until someone wants more. */
export function Folds({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <Panel title={title} note={note} bodyClassName="p-0">
      <div className="divide-y divide-border/70 border-border/70 border-t empty:hidden">{children}</div>
    </Panel>
  );
}

export function Fold({
  title,
  reading,
  chip,
  children,
}: {
  title: string;
  /** What it says, for whoever does not open it. */
  reading: string;
  chip?: { label: string; tone: ChipTone };
  children: ReactNode;
}) {
  return (
    <Collapsible className="group">
      <CollapsibleTrigger className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
        <span className="min-w-0">
          <span className="block font-medium text-foreground text-sm">{title}</span>
          <span className="mt-0.5 block text-muted-foreground text-xs leading-relaxed">{reading}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {chip && <Chip tone={chip.tone}>{chip.label}</Chip>}
          <ChevronDown
            className="size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180"
            aria-hidden
          />
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className="flex min-w-0 flex-col gap-4 px-4 pt-1 pb-4">{children}</CollapsibleContent>
    </Collapsible>
  );
}
