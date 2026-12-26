"use client";

import { cn } from "cn";
import { Check, ChevronDown, CircleAlert } from "lucide-react";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { ExecutionDesign, SandboxRun } from "@/lib/api/services/fetch-execution";

import { Caret, LOG_MS, useStreamed } from "../live";
import { type LogLine, leakChecks, runLog } from "../plan-words";

const box = "overflow-hidden rounded-xl border border-border/75 bg-muted/20";

/** One line, as much of it as has been written out. The rest holds its place, so that nothing below it moves. */
function Line({ line, shown }: { line: LogLine; shown: number }) {
  const text = line.text.slice(0, shown);
  const left = shown - line.text.length;
  const splits = line.splits ?? [];
  // each score is one stroke, however many digits it has
  const scored = Math.max(0, Math.floor(left / STROKE));
  const value = left >= splits.length * STROKE && left >= 0;
  const writing = shown < lengthOf(line);
  return (
    <li
      className={cn("grid grid-cols-[1rem_minmax(0,1fr)] gap-2 text-xs leading-relaxed", shown <= 0 && "invisible")}
      aria-hidden={shown <= 0 || undefined}
    >
      <span className="mt-0.5">
        {!writing &&
          (line.mark === "warn" ? (
            <CircleAlert className="size-3.5 text-amber-600 dark:text-amber-400" aria-hidden />
          ) : (
            <Check className="size-3.5 text-teal-700 dark:text-teal-400" aria-hidden />
          ))}
      </span>
      <span className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3">
        <span className="min-w-0 text-foreground/90 [overflow-wrap:anywhere]">
          {text}
          {writing && <Caret />}
          {writing && <span className="invisible">{line.text.slice(shown)}</span>}
        </span>
        <span className="flex flex-wrap items-baseline gap-x-2 font-mono text-[11.5px] text-muted-foreground tabular-nums">
          {splits.map((s, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the scores are in the order of the splits
            <span key={i} className={cn(i >= scored && "invisible")}>
              {s}
            </span>
          ))}
          {line.value && (
            <span className={cn("font-semibold text-foreground", !value && "invisible")}>{line.value}</span>
          )}
        </span>
      </span>
    </li>
  );
}

const STROKE = 6;
const lengthOf = (line: LogLine) => line.text.length + (line.splits?.length ?? 0) * STROKE + 1;

/** What a finished run did, written out line by line when it has just come in. */
export function RunLog({
  run,
  design,
  play,
}: {
  run: SandboxRun;
  design: ExecutionDesign | undefined;
  /** Grows each time it should be written out again. */
  play: number;
}) {
  const lines = runLog(run, design);
  const total = lines.reduce((sum, line) => sum + lengthOf(line), 0);
  const shown = useStreamed(total, play, LOG_MS);
  if (!lines.length) return null;
  let at = 0;
  const written = lines.map((line) => {
    const mine = Math.min(lengthOf(line), shown - at);
    at += lengthOf(line);
    return { line, mine };
  });
  const checks = leakChecks(run);
  return (
    <div className={box}>
      <ol className="flex flex-col gap-1.5 px-3.5 py-3" aria-label="What this run did" aria-busy={shown < total}>
        {written.map(({ line, mine }) => (
          <Line key={line.key} line={line} shown={Math.max(0, mine)} />
        ))}
      </ol>
      {checks.length > 0 && (
        <Collapsible className="group border-border/60 border-t">
          <CollapsibleTrigger className="flex w-full cursor-pointer items-center justify-between gap-2 px-3.5 py-2 text-left text-muted-foreground text-xs outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
            The {checks.length} checks for leaks
            <ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" aria-hidden />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="flex flex-col gap-2.5 px-3.5 pt-1 pb-3.5">
              {checks.map((c) => (
                <li key={c.code} className="grid grid-cols-[1rem_minmax(0,1fr)] gap-2 text-xs leading-relaxed">
                  {c.status === "pass" ? (
                    <Check className="mt-0.5 size-3.5 text-teal-700 dark:text-teal-400" aria-hidden />
                  ) : (
                    <CircleAlert className="mt-0.5 size-3.5 text-amber-600 dark:text-amber-400" aria-hidden />
                  )}
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    <span className="text-foreground/90">{c.text}</span>
                    {c.status !== "pass" && c.detail && (
                      <span className="mt-0.5 block text-amber-900 dark:text-amber-200">To note: {c.detail}</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}
