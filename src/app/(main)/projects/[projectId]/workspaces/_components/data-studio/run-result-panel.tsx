import Link from "next/link";

import { ArrowRight, Check, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";

import type { RunResult } from "./run-result";

/** The Now tab of a finished run: what it came to and where to go from here. */
export function RunResultPanel({
  result,
  activityCount,
  onOpenActivity,
}: {
  result: RunResult;
  activityCount: number;
  onOpenActivity: () => void;
}) {
  return (
    <>
      <section
        aria-label="What this run came to"
        className="flex flex-col gap-3 rounded-xl border border-border/70 bg-background px-3.5 py-3.5 shadow-2xs"
      >
        <div>
          <p className="text-[11px] text-muted-foreground">Run finished</p>
          <h3 className="mt-0.5 font-heading font-semibold text-foreground text-sm leading-snug">{result.title}</h3>
        </div>
        {result.points.length > 0 && (
          <ul className="flex flex-col gap-2">
            {result.points.map(({ text, careful }) => (
              <li key={text} className="flex items-start gap-2 text-foreground/90 text-xs leading-relaxed">
                {careful ? (
                  <TriangleAlert
                    className="mt-0.5 size-3.5 shrink-0 text-amber-700 dark:text-amber-300"
                    aria-label="Keep in mind"
                  />
                ) : (
                  <Check className="mt-0.5 size-3.5 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden />
                )}
                <span className="min-w-0 [overflow-wrap:anywhere]">{text}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        aria-label="Next step"
        className="flex flex-col gap-2.5 rounded-xl border border-border/70 bg-background px-3.5 py-3.5 shadow-2xs"
      >
        <div>
          <p className="text-[11px] text-muted-foreground">Next step</p>
          <p className="mt-0.5 text-foreground text-xs leading-relaxed">{result.next.text}</p>
        </div>
        {result.next.onOpen ? (
          <Button
            type="button"
            size="sm"
            variant={result.next.handoff?.waiting ? "outline" : "default"}
            className="w-full justify-between"
            onClick={result.next.onOpen}
          >
            {result.next.label}
            <ArrowRight data-icon="inline-end" />
          </Button>
        ) : (
          <Button asChild size="sm" className="w-full justify-between">
            <Link href={result.next.href}>
              {result.next.label}
              <ArrowRight data-icon="inline-end" />
            </Link>
          </Button>
        )}
      </section>

      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="w-full justify-between text-muted-foreground text-xs"
        onClick={onOpenActivity}
      >
        See what was done in this run
        <span className="tabular-nums">{activityCount} entries</span>
      </Button>
    </>
  );
}
