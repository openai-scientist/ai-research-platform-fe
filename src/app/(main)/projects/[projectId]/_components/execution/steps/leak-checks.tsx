"use client";

import { cn } from "cn";
import { Check, CircleAlert } from "lucide-react";

import type { Part } from "@/lib/api/services/fetch-execution";

import { hypothesisTag, partRuns, tagText } from "../execution-model";
import { alike, checkLines } from "../plan-words";
import { Chip, Panel } from "../step-parts";
import { Ask, forTag } from "./ask";
import type { StepProps } from "./step-props";

/** What the platform checked on every run, so that its scores can be trusted. Runs checked alike are shown once. */
export function LeakChecks({ state, contents, part }: Pick<StepProps, "state" | "contents"> & { part: Part }) {
  const members = state.family?.members ?? [];
  const checked = partRuns(state, part)
    .map(({ member, run }) => ({
      tag: hypothesisTag(member.design_id, members, contents),
      lines: run?.status === "done" ? checkLines(run) : [],
    }))
    .filter(({ lines }) => lines.length);
  return alike(checked, ({ lines }) => JSON.stringify(lines)).map((group) => {
    const { lines } = group[0];
    const passed = lines.filter((l) => l.passed).length;
    const tags = tagText(group.map(({ tag }) => tag));
    return (
      <Panel
        key={tags || "all"}
        title={`${lines.length} checks${tags ? ` on ${tags}` : ""}`}
        aside={
          <>
            <Ask
              about="Checks on the test"
              question={`Explain the checks on the ${part === "sealed" ? "last test" : "test"}${forTag(tags)}: what does each one protect against, and is there anything I should look at?`}
            />
            <Chip tone={passed < lines.length ? "amber" : "emerald"}>
              {passed} passed{passed < lines.length && ` · ${lines.length - passed} to note`}
            </Chip>
          </>
        }
        bodyClassName="p-0"
      >
        <ul className="grid @2xl:grid-cols-2 gap-x-6 gap-y-3.5 border-border/70 border-t px-4 py-4">
          {lines.map((line) => (
            <li
              key={line.code}
              className={cn(
                "grid grid-cols-[1.125rem_minmax(0,1fr)] gap-2.5",
                !line.passed && "@2xl:col-span-2 rounded-lg border border-amber-500/35 bg-amber-500/[0.07] px-3 py-2.5",
              )}
            >
              {line.passed ? (
                <Check className="mt-0.5 size-4 text-teal-700 dark:text-teal-400" aria-label="Passed" />
              ) : (
                <CircleAlert className="mt-0.5 size-4 text-amber-700 dark:text-amber-300" aria-label="To note" />
              )}
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <p className="font-medium text-foreground text-sm leading-snug">{line.title}</p>
                {line.text && <p className="mt-0.5 text-muted-foreground text-xs leading-relaxed">{line.text}</p>}
              </div>
            </li>
          ))}
        </ul>
      </Panel>
    );
  });
}
