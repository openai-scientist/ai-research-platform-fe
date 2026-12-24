"use client";

import { useMutation } from "@tanstack/react-query";
import { CheckCircle2, Clock, LoaderCircle, RotateCcw, ShieldAlert, ShieldCheck, XCircle } from "lucide-react";
import { toast } from "sonner";

import { RunAnswerNotice, useRunAnswerGate } from "@/components/run-answer-gate";
import { Button } from "@/components/ui/button";
import { showApiError } from "@/hooks/use-api";
import { fetchExecution, type Part } from "@/lib/api/services/fetch-execution";

import { failureText, hypothesisTag, memberName, needsRetry, partRuns, runState } from "../execution-model";
import { Chip, Note, Panel, when } from "../step-parts";
import type { StepProps } from "./step-props";

const STATE = {
  waiting: ["muted", "Not started"],
  running: ["sky", "Running"],
  done: ["emerald", "Done"],
  failed: ["rose", "Failed"],
  interrupted: ["rose", "Interrupted"],
} as const;

/** The runs of one part, one clean row per design, with Retry when one did not finish. */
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
  const gate = useRunAnswerGate();
  const retry = useMutation({
    mutationFn: () => fetchExecution.retry(projectId, workspaceId, runId, part),
    onSuccess: () => toast.success(part === "sealed" ? "Confirmation run started." : "Development run started."),
    onError: showApiError,
    onSettled: refresh,
  });

  const runs = partRuns(state, part);
  const members = state.family?.members ?? [];
  const doneCount = runs.filter(({ run }) => runState(run) === "done").length;

  return (
    <Panel
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span>{part === "sealed" ? "Runs on the rows kept aside" : "Development runs"}</span>
          {runs.length > 0 && (
            <span className="rounded bg-secondary px-1.5 py-px font-mono font-normal text-[11px] text-muted-foreground tabular-nums">
              {doneCount}/{runs.length} done
            </span>
          )}
        </span>
      }
      note="Each run executes the locked code of one design in the sandbox. No model takes part."
      aside={
        canWrite &&
        needsRetry(state, part) && (
          <Button
            size="xs"
            variant="outline"
            className="h-7 gap-1"
            disabled={retry.isPending}
            onClick={async () => {
              if (await gate.confirm("a retry of the runs that did not finish")) retry.mutate();
            }}
          >
            <RotateCcw data-icon="inline-start" className="size-3" /> Retry
          </Button>
        )
      }
      bodyClassName="p-0"
    >
      {canWrite && needsRetry(state, part) && <RunAnswerNotice className="px-4 pt-3" />}
      <ul className="divide-y divide-border/70">
        {runs.map(({ member, run }) => {
          const now = runState(run);
          const [tone, label] = STATE[now];
          const check = run?.check?.status;
          const tag = hypothesisTag(member.design_id, members, contents);

          return (
            <li key={member.design_id} className="flex flex-col gap-2 px-4 py-3.5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-1 basis-56 items-start gap-2.5">
                  {tag && (
                    <span className="mt-0.5 shrink-0 rounded-md bg-foreground px-1.5 py-0.5 font-mono font-semibold text-[11px] text-background">
                      {tag}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-foreground text-sm leading-snug [overflow-wrap:anywhere]">
                      {memberName(member, members, contents)}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs">
                      {run?.at && (
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <CheckCircle2 className="size-3 text-teal-700 dark:text-teal-400" aria-hidden />
                          Finished {when(run.at)}
                        </span>
                      )}
                      {typeof run?.seconds === "number" && (
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums">
                          <Clock className="size-3" aria-hidden />
                          {Math.max(1, Math.round(run.seconds))}s
                        </span>
                      )}
                      {check && (
                        <span
                          className={
                            check === "passed"
                              ? "inline-flex items-center gap-1 font-medium text-teal-800 dark:text-teal-300"
                              : "inline-flex items-center gap-1 font-medium text-rose-700 dark:text-rose-300"
                          }
                        >
                          {check === "passed" ? (
                            <ShieldCheck className="size-3" aria-hidden />
                          ) : (
                            <ShieldAlert className="size-3" aria-hidden />
                          )}
                          Code check {check === "passed" ? "passed" : "did not pass"}
                        </span>
                      )}
                      {!run?.at && !check && now === "waiting" && <span>Queued to run in sandbox</span>}
                    </div>
                  </div>
                </div>

                <Chip tone={tone}>
                  {now === "running" && <LoaderCircle className="size-3 animate-spin" aria-hidden />}
                  {now === "done" && <CheckCircle2 className="size-3" aria-hidden />}
                  {(now === "failed" || now === "interrupted") && <XCircle className="size-3" aria-hidden />}
                  {label}
                </Chip>
              </div>

              {run && (now === "failed" || now === "interrupted") && <Note tone="bad">{failureText(run)}</Note>}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
