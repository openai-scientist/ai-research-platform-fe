"use client";

import { PencilLine } from "lucide-react";

import { Button } from "@/components/ui/button";

import { DEVIATION_KEY } from "../execution-gate-queue";
import { hypothesisTag, plain } from "../execution-model";
import { Chip, Panel, when } from "../step-parts";
import { Ask } from "./ask";
import type { StepProps } from "./step-props";

/** What was done otherwise than the locked plan says, and where to write it down. */
export function DeviationsPanel({ state, contents, canWrite, onReview }: StepProps & { onReview(key: string): void }) {
  const members = state.family?.members ?? [];
  const found = state.deviations;
  if (!found.length && !canWrite) return null;
  return (
    <Panel
      title="Departures from the plan"
      note={found.length ? undefined : "None recorded. If something was done differently, write it down here."}
      aside={
        <>
          {found.length > 0 && (
            <Ask
              about="Departures from the plan"
              question="Explain the recorded departures from the plan: do they change what the test can show, and how should I report them?"
            />
          )}
          {canWrite && (
            <Button size="sm" variant="outline" onClick={() => onReview(DEVIATION_KEY)}>
              <PencilLine data-icon="inline-start" /> Record a departure
            </Button>
          )}
        </>
      }
      bodyClassName={found.length ? "p-0" : "pb-0"}
    >
      {found.length > 0 && (
        <ul className="divide-y divide-border/70 border-border/70 border-t">
          {found.map((d) => {
            const tag = hypothesisTag(d.design, members, contents);
            return (
              <li key={`${d.design}-${d.at}`} className="flex flex-col gap-1.5 px-4 py-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  {tag && (
                    <span className="rounded-md bg-foreground px-1.5 py-0.5 font-mono font-semibold text-[11px] text-background">
                      {tag}
                    </span>
                  )}
                  <Chip tone={d.changes_test ? "amber" : "muted"}>
                    {d.changes_test ? "Changes the test" : "Reporting only"}
                  </Chip>
                  {d.after_results && <Chip tone="amber">After seeing a result</Chip>}
                  <span className="text-muted-foreground text-xs">{when(d.at)}</span>
                </div>
                <p className="text-foreground text-sm leading-relaxed [overflow-wrap:anywhere]">{plain(d.what)}</p>
                <p className="text-muted-foreground text-xs leading-relaxed [overflow-wrap:anywhere]">{plain(d.why)}</p>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
