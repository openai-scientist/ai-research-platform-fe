"use client";

import { useMutation } from "@tanstack/react-query";
import { CheckCircle2, Clock, LoaderCircle, Play, RotateCcw, ShieldAlert, XCircle } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { toast } from "sonner";

import { RunAnswerNotice, useRunAnswerGate } from "@/components/run-answer-gate";
import { Button } from "@/components/ui/button";
import { showApiError } from "@/hooks/use-api";
import type { StudyRecordItem } from "@/lib/api/services/fetch-design";
import {
  type ExecutionDesign,
  type ExecutionMember,
  fetchExecution,
  type Part,
  type SandboxRun,
} from "@/lib/api/services/fetch-execution";

import { DswLiveScanBeam } from "../../../workspaces/_components/data-studio/sheet/dsw-live-blueprints";
import {
  failureText,
  hypothesisTag,
  type KeptAside,
  keptAside,
  memberName,
  needsRetry,
  neverStarted,
  partRuns,
  runState,
} from "../execution-model";
import { useArrival } from "../live";
import { resultKey } from "../scene-model";
import { Chip, Note, Panel, when } from "../step-parts";
import { Ask, forTag } from "./ask";
import { RunScene } from "./run-scene";
import type { StepProps } from "./step-props";

const STATE = {
  waiting: ["muted", "Not started"],
  running: ["sky", "Running"],
  done: ["emerald", "Done"],
  failed: ["rose", "Failed"],
  interrupted: ["rose", "Interrupted"],
} as const;

/** When a run started, from the study record: the state only says until when it may last. */
const startOf = (records: readonly StudyRecordItem[], run: SandboxRun | undefined) =>
  records.findLast((r) => r.kind === "execution.run_started" && r.payload.job_id === run?.job_id)?.created_at;

/** One design's run: at work, then what it did. */
function RunRow({
  member,
  run,
  design,
  tag,
  name,
  since,
  replays,
  part,
  kept,
  rows,
  first,
  same,
}: {
  member: ExecutionMember;
  run: SandboxRun | undefined;
  design: ExecutionDesign | undefined;
  tag: string | null;
  name: string;
  since: string | undefined;
  replays: number;
  part: Part;
  kept: KeptAside;
  rows: number | undefined;
  first: SandboxRun | undefined;
  /** The hypothesis above whose run is this one again, to the last score. */
  same: string | null;
}) {
  const now = runState(run);
  const [tone, label] = STATE[now];
  const arrival = useArrival(`run:${run?.job_id ?? member.design_id}`, now === "done");
  const checkFailed = run?.check && run.check.status !== "passed";
  return (
    <li className="flex flex-col gap-3 px-4 py-3.5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 basis-56 items-start gap-2.5">
          {tag && (
            <span className="mt-0.5 shrink-0 rounded-md bg-foreground px-1.5 py-0.5 font-mono font-semibold text-[11px] text-background">
              {tag}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="font-medium text-foreground text-sm leading-snug [overflow-wrap:anywhere]">{name}</p>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs">
              {run?.at && <span className="tabular-nums">Finished {when(run.at)}</span>}
              {typeof run?.seconds === "number" && (
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Clock className="size-3" aria-hidden />
                  {Math.max(1, Math.round(run.seconds))} s
                </span>
              )}
              {checkFailed && (
                <span className="inline-flex items-center gap-1 font-medium text-rose-700 dark:text-rose-300">
                  <ShieldAlert className="size-3" aria-hidden /> Code check did not pass
                </span>
              )}
              {now === "waiting" && <span>Waiting for its turn</span>}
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
      {same && (
        <p className="text-foreground/90 text-sm leading-relaxed">
          The same test as {same}, with the same scores: read them above.
        </p>
      )}
      {!same && (now === "running" || now === "done" || now === "waiting") && (
        <RunScene
          run={run}
          design={design}
          part={part}
          since={since}
          play={arrival.play + replays}
          kept={kept}
          rows={rows}
          first={first}
        />
      )}
      {run && (now === "failed" || now === "interrupted") && (
        <Note tone="bad">
          <span className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
            <span className="min-w-0 flex-1 basis-56">{failureText(run)}</span>
            <Ask
              about="The run that did not finish"
              question={`Why did the run${forTag(tag)} not finish, and what should I do now?`}
            />
          </span>
        </Note>
      )}
    </li>
  );
}

/** The runs of one part, one clean row per design, with Retry when one did not finish. */
export function RunRows({
  projectId,
  workspaceId,
  runId,
  state,
  canWrite,
  refresh,
  contents,
  records,
  part,
  arrival,
}: StepProps & {
  part: Part;
  /** The results of all these runs together: what "Replay" writes out again. */
  arrival: { replays: number; replay(): void };
}) {
  const gate = useRunAnswerGate();
  const still = useReducedMotion() ?? false;
  const retry = useMutation({
    mutationFn: () => fetchExecution.retry(projectId, workspaceId, runId, part),
    onSuccess: () => toast.success(part === "sealed" ? "Confirmation run started." : "Development run started."),
    onError: showApiError,
    onSettled: refresh,
  });

  const runs = partRuns(state, part);
  const members = state.family?.members ?? [];
  const kept = keptAside(state);
  const designOf = (id: string) => contents?.designs.find((d) => d.design === id);
  const keys = runs.map(({ member, run }) => resultKey(run, designOf(member.design_id)));
  // nothing ran yet: there is no failed run to repeat
  const fresh = neverStarted(state, part);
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
      note="Each run executes the locked code of one design in a closed sandbox. No AI takes part."
      aside={
        <>
          {doneCount > 0 && (
            <Ask
              about={part === "sealed" ? "Runs on the rows kept aside" : "Development runs"}
              question={
                part === "sealed"
                  ? "Explain the scores of the runs on the rows kept aside: how do they compare with the development runs?"
                  : "Explain the scores of the development runs: how did each model do from turn to turn, and how steady is it?"
              }
            />
          )}
          {canWrite && needsRetry(state, part) && (
            <Button
              size="xs"
              variant="outline"
              className="h-7 gap-1"
              disabled={retry.isPending}
              onClick={async () => {
                if (await gate.confirm(fresh ? "the start of the runs" : "a retry of the runs that did not finish"))
                  retry.mutate();
              }}
            >
              <RotateCcw data-icon="inline-start" className="size-3" /> {fresh ? "Start" : "Retry"}
            </Button>
          )}
          {runs.length > 0 && doneCount === runs.length && (
            <Button size="xs" variant="ghost" className="h-7 gap-1 text-muted-foreground" onClick={arrival.replay}>
              <Play data-icon="inline-start" className="size-3" /> Replay
            </Button>
          )}
        </>
      }
      bodyClassName="p-0"
    >
      {runs.some(({ run }) => runState(run) === "running") && <DswLiveScanBeam reducedMotion={still} />}
      {canWrite && needsRetry(state, part) && <RunAnswerNotice className="px-4 pt-3" />}
      <ul className="divide-y divide-border/70">
        {runs.map(({ member, run }, i) => (
          <RunRow
            key={member.design_id}
            member={member}
            run={run}
            design={designOf(member.design_id)}
            tag={hypothesisTag(member.design_id, members, contents)}
            name={memberName(member, members, contents)}
            since={startOf(records, run)}
            same={
              keys[i] && keys.indexOf(keys[i]) < i
                ? hypothesisTag(runs[keys.indexOf(keys[i])].member.design_id, members, contents)
                : null
            }
            replays={arrival.replays}
            part={part}
            kept={{ ...kept, planned: Boolean(state.family?.confirms.includes(member.design_id)) }}
            rows={contents?.data.rows}
            first={
              part === "sealed"
                ? state.runs.find((r) => r.design === member.design_id && r.part === "development" && !r.fork)
                : undefined
            }
          />
        ))}
      </ul>
    </Panel>
  );
}
