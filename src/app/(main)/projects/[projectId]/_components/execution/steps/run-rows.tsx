"use client";

import { useMutation } from "@tanstack/react-query";
import { LoaderCircle, RotateCcw } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { showApiError } from "@/hooks/use-api";
import { fetchExecution, type Part } from "@/lib/api/services/fetch-execution";

import { failureText, memberName, needsRetry, partRuns, runState } from "../execution-model";
import { Chip, Note, Panel, when } from "../step-parts";
import type { StepProps } from "./step-props";

const STATE = {
  waiting: ["muted", "Not started"],
  running: ["sky", "Running"],
  done: ["emerald", "Done"],
  failed: ["rose", "Failed"],
  interrupted: ["rose", "Interrupted"],
} as const;

/** The runs of one part, one line per design, with Retry when one did not finish. */
export function RunRows({
  projectId,
  workspaceId,
  runId,
  state,
  canWrite,
  refresh,
  contents,
  part,
}: StepProps & { part: Part }) {
  const retry = useMutation({
    mutationFn: () => fetchExecution.retry(projectId, workspaceId, runId, part),
    onSuccess: () => toast.success(part === "sealed" ? "Confirmation run started." : "Development run started."),
    onError: showApiError,
    onSettled: refresh,
  });
  const runs = partRuns(state, part);
  return (
    <Panel
      title={part === "sealed" ? "Runs on the rows kept aside" : "Development runs"}
      note="Each run executes the locked code of one design. No model takes part."
      aside={
        canWrite &&
        needsRetry(state, part) && (
          <Button size="xs" disabled={retry.isPending} onClick={() => retry.mutate()}>
            <RotateCcw data-icon="inline-start" /> Retry
          </Button>
        )
      }
    >
      <ul className="flex flex-col gap-3">
        {runs.map(({ member, run }) => {
          const now = runState(run);
          const [tone, label] = STATE[now];
          const check = run?.check?.status;
          return (
            <li key={member.design_id} className="flex flex-col gap-2 rounded-xl bg-muted/45 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="min-w-0 flex-1 basis-56 text-sm">
                  {memberName(member, state.family?.members ?? [], contents)}
                </p>
                <Chip tone={tone}>
                  {now === "running" && <LoaderCircle className="size-3 animate-spin" aria-hidden />}
                  {label}
                </Chip>
              </div>
              <p className="flex flex-wrap gap-x-3 text-muted-foreground text-xs">
                {run?.at && <span>Finished {when(run.at)}</span>}
                {typeof run?.seconds === "number" && <span>Took {Math.max(1, Math.round(run.seconds))} seconds</span>}
                {check && (
                  <span
                    className={
                      check === "passed" ? "text-emerald-700 dark:text-emerald-300" : "text-rose-700 dark:text-rose-300"
                    }
                  >
                    Code check {check === "passed" ? "passed" : "did not pass"}
                  </span>
                )}
              </p>
              {run && (now === "failed" || now === "interrupted") && <Note tone="bad">{failureText(run)}</Note>}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
