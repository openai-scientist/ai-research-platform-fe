import { useRef } from "react";

import { ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useRunDetailQuery } from "@/hooks/use-runs-query";
import { isActiveRun } from "@/lib/research-workspace";
import { words } from "@/lib/run-stream/dataset-model";
import type { RunSession } from "@/lib/run-stream/run-store";
import { displayStatus, platformDisplayStatus } from "@/lib/run-stream/selectors";

import { Signal } from "./dataset/scene-ui";
import { StatusPill } from "./run-bits";
import { compactNumber } from "./run-stats";

const stages = [
  ["dataset", "Dataset"],
  ["hypothesis", "Hypothesis"],
  ["experiment_design", "Experiment design"],
  ["execution", "Execution"],
  ["writing", "Writing"],
] as const;

function stageTone(status: string | undefined) {
  if (status === "ACCEPTED" || status === "COMPLETED") return "good";
  if (status === "STOPPED" || status === "FAILED") return "bad";
  if (status === "GAP" || status === "AWAITING_REVIEW") return "warn";
  return "normal";
}

export function PipelineRunOverview({
  session,
  onOpen,
}: {
  session: RunSession;
  onOpen: (from: HTMLElement | null) => void;
}) {
  const anchor = useRef<HTMLElement>(null);
  const detail = useRunDetailQuery(session.projectId, session.runId).data?.data;
  const platformStatus = detail?.status ?? session.platformStatus;
  const status = platformStatus ? platformDisplayStatus(platformStatus) : displayStatus(session.state);
  const dataset = session.dataset;
  const current = detail?.current_stage;
  const mode = detail?.interaction_mode ?? session.interactionMode;
  const problem = detail?.recovery?.state === "needs_you" ? detail.recovery.reason : detail?.failure_message;
  const checks = Object.values(dataset?.items ?? {});
  const decisions = dataset?.decisions.filter(({ status }) => status === "answered").length ?? 0;
  const metrics = [
    ...(checks.length > 0 ? [{ label: "Dataset checks", value: checks.length.toLocaleString("en-US") }] : []),
    ...(dataset?.review?.findings === undefined
      ? []
      : [{ label: "Dataset review findings", value: dataset.review.findings.toLocaleString("en-US") }]),
    ...(decisions > 0 ? [{ label: "Researcher decisions", value: decisions.toLocaleString("en-US") }] : []),
    ...(detail?.tokens_used === undefined
      ? []
      : [
          {
            label: "Tokens used",
            value:
              detail.token_budget === undefined
                ? compactNumber(detail.tokens_used)
                : `${compactNumber(detail.tokens_used)} of ${compactNumber(detail.token_budget)}`,
          },
        ]),
  ];
  const historical = platformStatus ? !isActiveRun(platformStatus) : session.state.completed;

  return (
    <section ref={anchor} className="flex min-w-0 flex-col gap-4 rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-center gap-2.5">
        <b className="font-mono text-sm">{session.label}</b>
        <StatusPill status={status} />
        {(mode === "light" || mode === "auto") && (
          <span className="text-muted-foreground text-xs">Review mode · {mode === "light" ? "Light" : "Auto"}</span>
        )}
        <Button className="ml-auto" size="sm" onClick={() => onOpen(anchor.current)}>
          {status === "waiting" ? "Review run" : historical ? "Open run record" : "Open live run"}
          <ArrowRight data-icon="inline-end" />
        </Button>
      </div>
      {session.state.topic && <p className="font-(family-name:--font-lora) text-lg">{session.state.topic}</p>}
      <ol className="grid gap-2 lg:grid-cols-5" aria-label="Research pipeline">
        {stages.map(([key, label]) => {
          const stageStatus =
            current && key === current.stage_key
              ? current.status
              : (session.pipelineStages?.[key] ?? (key === "dataset" ? dataset?.status : undefined));
          return (
            <li key={key} className="flex min-w-0 flex-col items-start gap-1.5 rounded-md border bg-muted/30 p-2.5">
              <span className="font-medium text-sm">{label}</span>
              {stageStatus ? (
                <Signal tone={stageTone(stageStatus)}>
                  <span className="capitalize">{words(stageStatus.toLowerCase())}</span>
                </Signal>
              ) : (
                <span className="text-muted-foreground text-xs">No status recorded</span>
              )}
            </li>
          );
        })}
      </ol>
      {problem && (
        <p className="break-words border-l-2 border-destructive/60 pl-3 text-muted-foreground text-sm">{problem}</p>
      )}
      {metrics.length > 0 && (
        <dl className="grid gap-3 border-t pt-3 lg:grid-cols-4">
          {metrics.map(({ label, value }) => (
            <div key={label}>
              <dt className="text-muted-foreground text-xs">{label}</dt>
              <dd className="font-medium text-sm tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
