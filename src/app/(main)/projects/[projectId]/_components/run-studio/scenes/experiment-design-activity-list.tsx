"use client";

import { useRef } from "react";

import { cn } from "cn";

import type { AgentRole } from "@/lib/run-stream/contract";
import { useRunSession } from "@/lib/run-stream/run-store";

import { AgentAvatar } from "../run-bits";
import { AGENTS } from "../run-meta";
import { useReveal } from "../workspace-context";
import { buildExperimentDesignActivity } from "./experiment-design-activity";

export function useExperimentDesignActivity(runId: string) {
  const session = useRunSession(runId);
  return {
    items: buildExperimentDesignActivity(session?.pipelineEvents),
    loading: session?.datasetStream === "loading",
    unavailable: session?.datasetStream === "unavailable",
    live: session?.followed ?? false,
  };
}

export function ExperimentDesignActivityList(props: ReturnType<typeof useExperimentDesignActivity>) {
  const end = useRef<HTMLDivElement>(null);
  useReveal(end, props.items.at(-1)?.seq, props.live);

  if (!props.items.length) {
    return (
      <p className="text-muted-foreground text-xs">
        {props.loading
          ? "Loading Experiment Design activity…"
          : props.unavailable
            ? "Experiment Design activity is unavailable."
            : "No Experiment Design milestones have been recorded yet."}
      </p>
    );
  }

  return (
    <>
      {props.loading && <p className="mb-3 text-muted-foreground text-xs">Loading more activity…</p>}
      {props.unavailable && (
        <p className="mb-3 text-muted-foreground text-xs">Live activity updates are unavailable.</p>
      )}
      <ol className="flex flex-col gap-3">
        {props.items.map((item) => {
          const you = item.actor === "you";
          const role: AgentRole | undefined = item.actor && item.actor !== "you" ? item.actor : undefined;
          return (
            <li key={`${item.seq}-${item.title}`} className="grid grid-cols-[auto_1fr] gap-2.5 text-xs">
              {role ? (
                <AgentAvatar agent={role} size="sm" />
              ) : you ? (
                <span className="grid size-5 place-items-center rounded-full bg-amber-500/20 font-semibold text-[8.5px] text-amber-800 dark:text-amber-300">
                  You
                </span>
              ) : (
                <span className="grid size-5 place-items-center rounded-full bg-muted font-mono text-[8.5px] text-muted-foreground">
                  P
                </span>
              )}
              <div className="min-w-0">
                <b
                  className={cn(
                    "font-semibold",
                    role ? AGENTS[role].text : you && "text-amber-800 dark:text-amber-300",
                  )}
                >
                  {role ? AGENTS[role].name : you ? "You" : item.source}
                </b>
                <span className="ml-1.5 font-mono text-[10.5px] text-muted-foreground">
                  #{String(item.seq).padStart(4, "0")}
                </span>
                <p className="mt-px leading-relaxed">
                  {item.title}
                  {item.status && (
                    <span
                      className={cn(
                        "ml-1.5 font-medium",
                        item.statusVariant === "destructive"
                          ? "text-rose-700 dark:text-rose-300"
                          : "text-muted-foreground",
                      )}
                    >
                      · {item.status}
                    </span>
                  )}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
      <div ref={end} />
    </>
  );
}
