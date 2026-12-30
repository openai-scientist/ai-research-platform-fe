"use client";

import Link from "next/link";

import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowRight, Check } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { stageRuns } from "@/lib/api/services/stage-runs";
import { projectRefOf } from "@/lib/projects/project-ref";
import { projectUrl, stageUrl, withStageQuery } from "@/lib/projects/project-url";

type Step = {
  title: string;
  text: string;
  done: boolean;
  href: string;
  action: string;
};

/**
 * The three steps of a study for someone new to the platform, each ticked from what the project
 * already holds: data uploaded, a Data Card published by a Data run, a Hypothesis run started.
 * Hidden once all three are done.
 */
export function GettingStartedCard({
  projectId,
  datasetCount,
  canWrite,
}: {
  projectId: string;
  datasetCount: number | null;
  canWrite: boolean;
}) {
  const history = useQuery({
    queryKey: ["stage-history", projectId],
    queryFn: ({ signal }) => stageRuns.history(projectId, signal),
  });
  if (datasetCount === null || history.isPending) return null;
  const runs = history.data?.data ?? [];
  const dataCardReady = runs.some((run) => run.workspace?.kind === "data" && run.status === "completed");
  const questionStarted = runs.some((run) => run.workspace?.kind === "question");
  const base = projectUrl(projectRefOf(projectId));
  const steps: Step[] = [
    {
      title: "Upload your data",
      text: "A CSV or Excel file, or several files that belong together.",
      done: datasetCount > 0,
      href: `${base}/datasets#upload-dataset`,
      action: "Upload dataset",
    },
    {
      title: "Prepare a Data Card",
      text: "A Data run checks and cleans the data with the agent, then publishes a Data Card.",
      done: dataCardReady,
      href: withStageQuery(stageUrl(projectRefOf(projectId), "data"), { new: "1" }),
      action: "Start a Data run",
    },
    {
      title: "Ask a research question",
      text: "A Hypothesis run turns the Data Card and the literature into a question and hypotheses.",
      done: questionStarted,
      href: withStageQuery(stageUrl(projectRefOf(projectId), "question"), { new: "1" }),
      action: "Start a Hypothesis run",
    },
  ];
  if (steps.every((step) => step.done)) return null;
  const next = steps.findIndex((step) => !step.done);

  return (
    <Card aria-label="Get started" className="gap-4">
      <CardHeader>
        <CardTitle>Get started</CardTitle>
        <CardDescription>
          Three steps take you to your first hypotheses. Design and Execution come after them.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="grid gap-3 md:grid-cols-3">
          {steps.map((step, index) => {
            const current = index === next;
            return (
              <li
                key={step.title}
                aria-current={current ? "step" : undefined}
                className={cn(
                  "flex flex-col gap-2 rounded-xl border p-3.5",
                  current ? "border-primary/40 bg-primary/[0.03]" : "border-border/80",
                )}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      "grid size-6 shrink-0 place-items-center rounded-full font-semibold text-xs tabular-nums",
                      step.done ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-muted",
                      current && "bg-primary text-primary-foreground",
                    )}
                  >
                    {step.done ? <Check className="size-3.5" aria-label="Done" /> : index + 1}
                  </span>
                  <span className={cn("font-medium text-sm", step.done && "text-muted-foreground")}>{step.title}</span>
                </div>
                <p className="text-muted-foreground text-xs leading-relaxed">{step.text}</p>
                {current && canWrite && (
                  <Button asChild size="sm" className="mt-auto self-start">
                    <Link prefetch={false} href={step.href}>
                      {step.action}
                      <ArrowRight data-icon="inline-end" />
                    </Link>
                  </Button>
                )}
              </li>
            );
          })}
        </ol>
      </CardContent>
    </Card>
  );
}
