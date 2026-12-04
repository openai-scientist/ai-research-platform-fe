"use client";

import { type ReactNode, useMemo } from "react";

import { useQueries, useQueryClient } from "@tanstack/react-query";
import { Activity, ArrowUpRight, ClipboardCheck, FileCheck2, LockKeyhole, ShieldAlert } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useApiErrorToast, useApiQuery } from "@/hooks/use-api";
import { useRunDetailQuery } from "@/hooks/use-runs-query";
import { fetchArtifacts } from "@/lib/api/services/fetch-artifacts";
import { fetchRuns } from "@/lib/api/services/fetch-runs";
import type { PipelineEnvelope } from "@/lib/run-stream/pipeline-adapter";
import { ApiError } from "@/types/api";

import { AgentAvatar } from "../run-bits";
import { AGENTS } from "../run-meta";
import {
  artifactLabel,
  EXPERIMENT_DESIGN_SCHEMAS,
  type ExperimentDesignArtifact,
  formatDesignLabel,
  isExperimentDesignArtifact,
  parseExperimentDesignModel,
  parsePipelineEnvelope,
  pipelineEnvelopeStageKey,
} from "./experiment-design-model";

const PAGE_SIZE = 500;
const ACTIVE_REFRESH_MS = 8000;
const DESIGN_JSON_SCHEMAS = new Set<string>([
  EXPERIMENT_DESIGN_SCHEMAS.plan,
  EXPERIMENT_DESIGN_SCHEMAS.index,
  EXPERIMENT_DESIGN_SCHEMAS.diagnosis,
  EXPERIMENT_DESIGN_SCHEMAS.lock,
  EXPERIMENT_DESIGN_SCHEMAS.decisions,
  EXPERIMENT_DESIGN_SCHEMAS.findings,
  EXPERIMENT_DESIGN_SCHEMAS.story,
]);
const readOptions = {
  retry: (count: number, error: Error) =>
    count < 1 && (!(error instanceof ApiError) || error.code === "RATE_LIMITED" || error.status >= 500),
  retryDelay: (_attempt: number, error: Error) =>
    error instanceof ApiError && error.retryAfter !== null ? error.retryAfter * 1000 : 1000,
  refetchOnWindowFocus: false,
};

export type ExperimentDesignSceneProps = {
  projectId: string;
  runId: string;
  /** Platform stage identity seed, used to keep reruns and saved artifacts separate. */
  stageRunId?: string | null;
  /** Platform stage status seed, if the workspace already has it. */
  status?: string | null;
  interactionMode?: "light" | "auto" | null;
  /** True while this stage is the current, non-terminal Platform stage. */
  isActive?: boolean;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function valueText(value: unknown) {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

function listText(value: string[]) {
  return value.length ? value.join(", ") : "—";
}

function stageStatus(value: string | null) {
  const normalized = value?.toUpperCase();
  if (normalized === "RUNNING") return "In progress";
  if (normalized === "COMPLETED" || normalized === "ACCEPTED") return "Complete";
  if (normalized === "STOPPED" || normalized === "CANCELLED") return "Stopped";
  if (normalized === "FAILED") return "Failed";
  if (normalized === "PENDING") return "Queued";
  return value ? formatDesignLabel(value) : "Status unavailable";
}

function stageTone(value: string | null): "default" | "secondary" | "destructive" | "outline" {
  const normalized = value?.toUpperCase();
  if (normalized === "FAILED") return "destructive";
  if (normalized === "COMPLETED" || normalized === "ACCEPTED") return "secondary";
  if (normalized === "STOPPED" || normalized === "CANCELLED") return "outline";
  return "outline";
}

function checkTone(value: string): "default" | "secondary" | "destructive" | "outline" {
  if (value === "green") return "secondary";
  if (value === "red") return "destructive";
  if (value === "not_applicable") return "outline";
  return "outline";
}

function actorName(actor: string) {
  if (actor === "researcher" || actor === "user") return "Researcher";
  if (actor === "agent") return "Design agent";
  if (actor === "code") return AGENTS.code.name;
  if (actor === "reviewer") return AGENTS.reviewer.name;
  if (actor === "experiment_design") return "Experiment Design";
  return formatDesignLabel(actor);
}

function Actor({ actor }: { actor: string }) {
  if (actor === "reviewer")
    return (
      <span className="inline-flex items-center gap-2">
        <AgentAvatar agent="reviewer" size="sm" />
        <span>{AGENTS.reviewer.name}</span>
      </span>
    );
  if (actor === "code")
    return (
      <span className="inline-flex items-center gap-2">
        <AgentAvatar agent="code" size="sm" />
        <span>{AGENTS.code.name}</span>
      </span>
    );
  return <span>{actorName(actor)}</span>;
}

function useExperimentDesignEvents(projectId: string, runId: string, enabled: boolean, isActive: boolean) {
  const queryClient = useQueryClient();
  const queryKey = ["logos-experiment-design-events", projectId, runId] as const;
  return useApiQuery<PipelineEnvelope[]>(
    queryKey,
    async (signal) => {
      const previous = queryClient.getQueryData<PipelineEnvelope[]>(queryKey) ?? [];
      let cursor = previous.at(-1)?.seq ?? 0;
      const received = [...previous];
      let pages = 0;
      while (pages < 20) {
        const page = await fetchRuns.getEvents(projectId, runId, { after: cursor, limit: PAGE_SIZE }, signal);
        const events = (page.data ?? []).flatMap((event) => {
          const parsed = parsePipelineEnvelope(event);
          return parsed ? [parsed] : [];
        });
        if (!events.length) break;
        received.push(...events.filter((event) => event.seq > cursor));
        const nextCursor = events.at(-1)?.seq ?? cursor;
        if (nextCursor <= cursor) break;
        cursor = nextCursor;
        pages += 1;
        if (events.length < PAGE_SIZE) break;
      }
      return received.sort((a, b) => a.seq - b.seq);
    },
    {
      ...readOptions,
      enabled,
      staleTime: 0,
      refetchInterval: isActive ? ACTIVE_REFRESH_MS : false,
    },
  );
}

export function ExperimentDesignScene({
  projectId,
  runId,
  stageRunId: stageRunIdSeed,
  status: statusSeed,
  interactionMode,
  isActive = false,
}: ExperimentDesignSceneProps) {
  const runQuery = useRunDetailQuery(projectId, runId);
  const currentPlatformStage = runQuery.data?.data.current_stage;
  const currentInteractionMode = runQuery.data?.data.interaction_mode;
  const eventQuery = useExperimentDesignEvents(projectId, runId, Boolean(projectId && runId), isActive);
  const artifactQuery = useApiQuery(
    ["logos-experiment-design-artifacts", projectId, runId],
    (signal) => fetchArtifacts.getList(projectId, runId, signal),
    {
      ...readOptions,
      enabled: Boolean(projectId && runId),
      refetchInterval: isActive ? 12_000 : false,
      staleTime: 10_000,
    },
  );

  const eventRows = eventQuery.data ?? [];
  const available = useMemo(
    () =>
      (artifactQuery.data?.data ?? []).filter((item) => Boolean(item.stage_run_id && isExperimentDesignArtifact(item))),
    [artifactQuery.data?.data],
  );
  const stageRunId = useMemo(() => {
    if (stageRunIdSeed) return stageRunIdSeed;
    const latestDesignEvent = eventRows.findLast((event) => pipelineEnvelopeStageKey(event) === "experiment_design");
    if (latestDesignEvent?.stage_run_id) return latestDesignEvent.stage_run_id;
    const latestArtifact = [...available]
      .filter(isExperimentDesignArtifact)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
    return latestArtifact?.stage_run_id ?? null;
  }, [available, eventRows, stageRunIdSeed]);

  const stageItems = useMemo(
    () => (stageRunId ? available.filter((item) => item.stage_run_id === stageRunId) : []),
    [available, stageRunId],
  );
  const jsonItems = stageItems.filter((item) => item.schema_id && DESIGN_JSON_SCHEMAS.has(item.schema_id));
  const artifactQueries = useQueries({
    queries: jsonItems.map((item) => ({
      ...readOptions,
      queryKey: ["logos-experiment-design-artifact", projectId, runId, item.id],
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchArtifacts.readJson(projectId, runId, item.id, signal),
      staleTime: Number.POSITIVE_INFINITY,
    })),
  });
  const artifacts: ExperimentDesignArtifact[] = useMemo(
    () =>
      stageItems.map((item) => {
        const index = jsonItems.findIndex((candidate) => candidate.id === item.id);
        return {
          item,
          body: index < 0 ? null : asRecord(artifactQueries[index]?.data),
        };
      }),
    [artifactQueries, jsonItems, stageItems],
  );
  const model = useMemo(
    () =>
      parseExperimentDesignModel({
        events: eventRows,
        artifacts,
        stageRunId: stageRunIdSeed,
        status:
          statusSeed ??
          (currentPlatformStage?.stage_key === "experiment_design" ? currentPlatformStage.status : undefined),
        interactionMode:
          interactionMode ??
          (currentInteractionMode === "light" || currentInteractionMode === "auto" ? currentInteractionMode : null),
      }),
    [artifacts, currentInteractionMode, currentPlatformStage, eventRows, interactionMode, stageRunIdSeed, statusSeed],
  );

  const artifactError = artifactQuery.error ?? artifactQueries.find((query) => query.error)?.error ?? null;
  useApiErrorToast(["logos-experiment-design-artifacts-content", projectId, runId], artifactError);
  const loading = (artifactQuery.isLoading && !artifactQuery.data) || artifactQueries.some((query) => query.isLoading);
  const designEvents = eventRows.filter((event) => event.stage_run_id === model.stageRunId);
  const latestGateClosed = designEvents.findLast((event) => event.type === "run.gate_closed");
  const recoveryAction = runQuery.data?.data.recovery?.action;
  const nextAction = model.openGate
    ? "Answer the open design question in Now to continue."
    : model.status?.toUpperCase() === "STOPPED" || model.status?.toUpperCase() === "CANCELLED"
      ? recoveryAction === "rerun"
        ? "Experiment Design is stopped. Rerun this stage from the run controls to continue."
        : recoveryAction === "raise_budget"
          ? "Raise the run budget from the run controls to continue this stage."
          : recoveryAction === "wait"
            ? "The Platform scheduled another attempt. Wait for that retry."
            : recoveryAction === "answer_gate"
              ? "Answer the waiting gate in Now before the stage continues."
              : "Experiment Design is stopped. Check the run recovery state for its next permitted action."
      : model.status?.toUpperCase() === "FAILED"
        ? "Review the failure and recovery guidance in the run controls."
        : model.status?.toUpperCase() === "COMPLETED" || model.status?.toUpperCase() === "ACCEPTED"
          ? model.isLocked
            ? "The plan is locked. Review the saved design before execution continues."
            : "The stage is complete, but this attempt has no recorded plan lock."
          : isActive
            ? "Design work is still in progress; no researcher decision is currently open."
            : "No researcher action is recorded for this stage yet.";

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-5 py-6 lg:px-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-5">
        <div className="max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight">Experiment Design</h1>
            <Badge variant={stageTone(model.status)}>
              {model.status?.toUpperCase() === "RUNNING" && isActive && (
                <span
                  aria-hidden
                  className="relative inline-flex size-1.5 rounded-full bg-current motion-reduce:animate-none"
                >
                  <span className="absolute inset-0 animate-ping rounded-full bg-current motion-reduce:animate-none" />
                </span>
              )}
              {stageStatus(model.status)}
            </Badge>
            {model.interactionMode && <Badge variant="outline">{formatDesignLabel(model.interactionMode)} mode</Badge>}
          </div>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Turn the accepted hypotheses into a precise analysis plan, validate it, and record whether the researcher
            locked it before any execution.
          </p>
          {model.stageRunId && (
            <p className="mt-2 font-mono text-xs text-muted-foreground">Stage run {model.stageRunId}</p>
          )}
        </div>
        <div className="flex min-w-52 items-center gap-3 rounded-lg border bg-muted/30 px-3 py-2.5">
          <Activity className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">Current phase</p>
            <p className="truncate text-sm font-medium">
              {[model.phase, model.stepKey].filter(Boolean).map(formatDesignLabel).join(" · ") || "Not reported"}
            </p>
          </div>
        </div>
      </header>

      <section aria-label="Next permitted action" className="flex items-start gap-3 border-l-2 border-primary pl-3">
        <ClipboardCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Next action</p>
          <p className="mt-1 text-sm">{nextAction}</p>
          {model.openGate?.prompt && (
            <p className="mt-1 max-w-3xl text-xs leading-relaxed text-muted-foreground">
              {model.openGate.prompt.split("\n")[0]}
            </p>
          )}
          {latestGateClosed && !model.openGate && (
            <p className="mt-1 text-xs text-muted-foreground">
              Latest gate closed at event {latestGateClosed.seq}; the recorded decision remains in the history below.
            </p>
          )}
        </div>
      </section>

      <section aria-label="Design state" className="grid gap-4 sm:grid-cols-3">
        <StateBlock
          icon={<LockKeyhole className="size-4" aria-hidden />}
          label="Plan lock"
          value={model.isLocked ? "Locked" : "Not locked"}
          detail={model.isLocked ? lockSummary(model.lock, true) : "Validation does not count as a recorded lock."}
          tone={model.isLocked ? "secondary" : "outline"}
        />
        <StateBlock
          icon={<FileCheck2 className="size-4" aria-hidden />}
          label="Validation"
          value={validationLabel(model.checks)}
          detail={
            model.checks.length
              ? `${model.checks.length} recorded checks from stage events.`
              : "No validation checks recorded for this attempt."
          }
          tone={model.checks.some((check) => check.state === "red") ? "destructive" : "outline"}
        />
        <StateBlock
          icon={<ShieldAlert className="size-4" aria-hidden />}
          label={
            model.findings ? (
              <span className="inline-flex items-center gap-1.5">
                <AgentAvatar agent="reviewer" size="sm" />
                Independent review
              </span>
            ) : (
              "Independent review"
            )
          }
          value={reviewLabel(model.findings)}
          detail={reviewDetail(model.findings)}
          tone={model.findings?.passed === false ? "destructive" : model.findings?.passed ? "secondary" : "outline"}
        />
      </section>

      <section aria-labelledby="test-map-heading" className="min-w-0">
        <SectionHeading
          id="test-map-heading"
          title="Hypotheses mapped to tests"
          detail="The experiment index links each accepted hypothesis to its planned analysis."
          count={model.tests.length}
        />
        {model.tests.length ? (
          <Table className="min-w-[900px]">
            <TableHeader>
              <TableRow>
                <TableHead>Hypothesis</TableHead>
                <TableHead>Exposure → outcome</TableHead>
                <TableHead>Analysis</TableHead>
                <TableHead>Rows and adjustment</TableHead>
                <TableHead>Decision rule</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {model.tests.map((test) => (
                <TableRow key={test.id}>
                  <TableCell className="align-top">
                    <p className="font-medium">{test.hypotheses.length ? test.hypotheses.join(", ") : test.id}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{formatDesignLabel(test.role ?? test.type)}</p>
                  </TableCell>
                  <TableCell className="max-w-64 align-top whitespace-normal">
                    <p>
                      {listText(test.exposure)} <span className="text-muted-foreground">→</span>{" "}
                      {listText(test.outcome)}
                    </p>
                    {test.reference && (
                      <p className="mt-1 text-xs text-muted-foreground">Reference: {test.reference}</p>
                    )}
                  </TableCell>
                  <TableCell className="align-top">
                    <p>{formatDesignLabel(test.method)}</p>
                    <p className="mt-1 text-xs text-muted-foreground">α {test.alpha ?? "—"}</p>
                  </TableCell>
                  <TableCell className="max-w-72 align-top whitespace-normal">
                    <p>{formatDesignLabel(test.rows)}</p>
                    <p className="mt-1 text-xs text-muted-foreground">Adjust for: {listText(test.covariates)}</p>
                  </TableCell>
                  <TableCell className="align-top">
                    <p>{test.sesoi === undefined ? "Not specified" : `SESOI ${test.sesoi}`}</p>
                    {test.section && (
                      <p className="mt-1 max-w-44 truncate text-xs text-muted-foreground">{test.section}</p>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <EmptyLine loading={loading} text="No test mapping has been published for this stage run." />
        )}
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(20rem,0.85fr)]">
        <section aria-labelledby="checklist-heading" className="min-w-0">
          <SectionHeading
            id="checklist-heading"
            title="Design checks"
            detail="Event-recorded readiness checks; passing a check does not create a plan lock."
            count={model.checks.length}
          />
          {model.checks.length ? (
            <div className="divide-y rounded-lg border">
              {model.checks.map((check) => (
                <div
                  key={check.key}
                  className="grid gap-2 px-3 py-2.5 sm:grid-cols-[10rem_7rem_minmax(0,1fr)] sm:items-start"
                >
                  <span className="text-sm font-medium">{formatDesignLabel(check.key)}</span>
                  <Badge className="w-fit" variant={checkTone(check.state)}>
                    {formatDesignLabel(check.state)}
                  </Badge>
                  <span className="text-xs leading-relaxed text-muted-foreground">
                    {check.reason || "No reason was recorded."}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyLine
              loading={eventQuery.isLoading}
              text="Validation results are not available for this attempt yet."
            />
          )}
        </section>

        <section aria-labelledby="decision-history-heading" className="min-w-0">
          <SectionHeading
            id="decision-history-heading"
            title="Recorded design decisions"
            detail="Light and Auto decisions are shown from the stage story or stored events."
            count={model.decisions.length}
          />
          {model.decisions.length ? (
            <div className="divide-y rounded-lg border">
              {model.decisions
                .slice(-5)
                .reverse()
                .map((decision, index) => (
                  <div
                    key={`${decision.seq ?? decision.action}:${index}`}
                    className="flex min-w-0 items-start gap-2.5 px-3 py-2.5"
                  >
                    <Actor actor={decision.actor} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{formatDesignLabel(decision.action)}</p>
                      <p className="mt-0.5 break-words text-xs leading-relaxed text-muted-foreground">
                        {decision.choice || decision.outcome || "Recorded; no choice text was supplied."}
                      </p>
                    </div>
                    <Badge variant={decision.level === "auto" ? "secondary" : "outline"}>
                      {decision.level ? formatDesignLabel(decision.level) : "Mode not recorded"}
                    </Badge>
                  </div>
                ))}
            </div>
          ) : (
            <EmptyLine loading={eventQuery.isLoading} text="No decision record is available for this stage run." />
          )}
        </section>
      </div>

      <section aria-labelledby="artifacts-heading" className="min-w-0">
        <SectionHeading
          id="artifacts-heading"
          title="Saved design evidence"
          detail="Artifacts are scoped to this exact Platform stage run. Files from an earlier attempt are not mixed in."
          count={model.documents.length}
        />
        {model.documents.length ? (
          <div className="divide-y rounded-lg border">
            {model.documents.map(({ item }) => (
              <div key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5">
                <span className="min-w-40 flex-1 text-sm font-medium">{artifactLabel(item.schema_id)}</span>
                <span className="font-mono text-xs text-muted-foreground">{item.filename}</span>
                <span className="text-xs text-muted-foreground">v{item.version ?? "—"}</span>
                {item.primary && <Badge variant="secondary">Primary</Badge>}
                <a
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  href={fetchArtifacts.getDownloadUrl(projectId, runId, item.id)}
                  download
                >
                  Open file <ArrowUpRight className="size-3" aria-hidden />
                </a>
              </div>
            ))}
          </div>
        ) : (
          <EmptyLine
            loading={loading}
            text={
              model.status?.toUpperCase() === "STOPPED"
                ? "No artifacts were published for this stopped attempt."
                : "No design artifacts have been published for this stage run yet."
            }
          />
        )}
        {model.diagnosis && <DiagnosisNote diagnosis={model.diagnosis} />}
      </section>
    </div>
  );
}

function StateBlock({
  icon,
  label,
  value,
  detail,
  tone,
}: {
  icon: ReactNode;
  label: ReactNode;
  value: string;
  detail: string;
  tone: "default" | "secondary" | "destructive" | "outline";
}) {
  return (
    <div className="min-w-0 rounded-lg border px-3 py-3">
      <div className="flex items-center gap-2 text-muted-foreground">
        {icon}
        <span className="text-xs">{label}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Badge variant={tone}>{value}</Badge>
      </div>
      <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{detail}</p>
    </div>
  );
}

function SectionHeading({ id, title, detail, count }: { id: string; title: string; detail: string; count: number }) {
  return (
    <header className="mb-2.5 flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <h2 id={id} className="text-sm font-semibold">
        {title}
      </h2>
      <Badge variant="outline" className="font-mono">
        {count}
      </Badge>
      <p className="basis-full text-xs text-muted-foreground">{detail}</p>
    </header>
  );
}

function EmptyLine({ loading, text }: { loading: boolean; text: string }) {
  return (
    <div className="rounded-lg border border-dashed px-3 py-3" aria-live="polite">
      {loading ? (
        <div className="flex flex-col gap-2">
          <span className="sr-only">Loading saved design records.</span>
          <Skeleton aria-hidden className="h-3 w-48 motion-reduce:animate-none" />
          <Skeleton aria-hidden className="h-3 w-72 max-w-full motion-reduce:animate-none" />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{text}</p>
      )}
    </div>
  );
}

function validationLabel(checks: { state: string }[]) {
  if (!checks.length) return "Not reported";
  if (checks.some((check) => check.state === "red")) return "Needs work";
  if (checks.some((check) => check.state === "needs_you")) return "Needs researcher input";
  if (checks.some((check) => check.state === "amber")) return "Needs review";
  if (checks.every((check) => check.state === "green" || check.state === "not_applicable")) return "Ready";
  return "Checks recorded";
}

function reviewLabel(review: { available: boolean; passed?: boolean; findings: unknown[] } | null) {
  if (!review) return "Not reported";
  if (review.passed === true) return "Passed";
  if (review.passed === false) return "Not passed";
  return `${review.findings.length} findings`;
}

function reviewDetail(review: { available: boolean; passed?: boolean; round?: number; findings: unknown[] } | null) {
  if (!review) return "No review artifact was found for this attempt.";
  const detail = review.available
    ? `${review.findings.length} recorded findings`
    : "Review event recorded; findings artifact unavailable";
  return [review.round ? `Round ${review.round}` : null, detail].filter(Boolean).join(" · ");
}

function lockSummary(lock: Record<string, unknown> | null, isLocked: boolean) {
  if (!lock)
    return isLocked
      ? "A lock artifact is present; its metadata is unavailable."
      : "A published lock artifact was not found.";
  const at = valueText(lock.locked_at);
  const by = valueText(lock.locked_by);
  const hash = valueText(lock.spec_hash);
  return (
    [at ? `Locked ${at}` : null, by ? `by ${by}` : null, hash ? `spec ${hash.slice(0, 10)}…` : null]
      .filter(Boolean)
      .join(" · ") || "A lock artifact is present; its metadata is incomplete."
  );
}

function DiagnosisNote({ diagnosis }: { diagnosis: Record<string, unknown> }) {
  const hypotheses = asRecord(diagnosis.hypotheses);
  if (!hypotheses || !Object.keys(hypotheses).length) return null;
  const rows = Object.entries(hypotheses).map(([id, value]) => {
    const row = asRecord(value) ?? {};
    const golden = asRecord(row.golden);
    const estimate = asRecord(golden?.estimate);
    const power = asRecord(row.power);
    return {
      id,
      value: typeof estimate?.value === "number" ? estimate.value : null,
      n: typeof estimate?.n_used === "number" ? estimate.n_used : null,
      power: typeof power?.value === "number" ? power.value : null,
    };
  });
  return (
    <div className="mt-3 rounded-lg bg-muted/40 px-3 py-2.5">
      <p className="text-xs font-medium">Design diagnosis · pre-execution only</p>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        These values describe the recorded design rehearsal or twin diagnosis, not results from running the research
        analysis.
      </p>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs">
        {rows.map((row) => (
          <span key={row.id}>
            {row.id}
            {row.value === null ? "" : ` · twin estimate ${row.value}`}
            {row.n === null ? "" : ` · n ${row.n}`}
            {row.power === null ? "" : ` · power ${row.power}`}
          </span>
        ))}
      </div>
    </div>
  );
}
