"use client";

import { useQueries } from "@tanstack/react-query";
import { BookOpen, CircleCheck, CircleSlash, Lightbulb } from "lucide-react";

import { useApiErrorToast, useApiQuery } from "@/hooks/use-api";
import { fetchArtifacts, type RunArtifactItem } from "@/lib/api/services/fetch-artifacts";
import { ApiError } from "@/types/api";

import { Pane, Placeholder } from "./scene-ui";

const schemas = {
  hypotheses: "hypothesis.hypotheses/v2",
  set: "hypothesis.set/v1",
  evidence: "hypothesis.evidence/v1",
  review: "review.findings/v1",
  story: "stage.story/v1",
} as const;

const empty: Record<string, unknown> = {};
const readOptions = {
  retry: (count: number, error: Error) =>
    count < 1 && (!(error instanceof ApiError) || error.code === "RATE_LIMITED" || error.status >= 500),
  retryDelay: (_attempt: number, error: Error) =>
    error instanceof ApiError && error.retryAfter !== null ? error.retryAfter * 1000 : 1000,
  refetchOnWindowFocus: false,
};

type JsonRecord = Record<string, unknown>;
type HypothesisArtifacts = Record<keyof typeof schemas, JsonRecord | null>;

const record = (value: unknown): JsonRecord | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : null;

const byLatest = (a: RunArtifactItem, b: RunArtifactItem) => {
  const version = (b.version ?? 0) - (a.version ?? 0);
  return version || Date.parse(b.created_at) - Date.parse(a.created_at);
};

export function useLogosHypothesisArtifacts(projectId: string, runId: string, ready: boolean) {
  const list = useApiQuery(
    ["logos-hypothesis-artifacts", projectId, runId],
    (signal) => fetchArtifacts.getList(projectId, runId, signal),
    { ...readOptions, enabled: ready, staleTime: 30_000 },
  );
  const available = (list.data?.data ?? []).filter((item) => item.schema_id && item.stage_run_id);
  const hypothesisItems = available
    .filter((item) => item.schema_id === schemas.hypotheses)
    .sort((a, b) => Number(b.primary) - Number(a.primary) || byLatest(a, b));
  const anchor = hypothesisItems[0];
  const stageItems = anchor ? available.filter((item) => item.stage_run_id === anchor.stage_run_id) : [];
  const keys = Object.keys(schemas) as (keyof typeof schemas)[];
  const chosen = keys.map(
    (key) =>
      stageItems
        .filter((item) => item.schema_id === schemas[key])
        .sort((a, b) => Number(b.primary) - Number(a.primary) || byLatest(a, b))[0],
  );
  const queries = useQueries({
    queries: chosen.map((artifact) => ({
      ...readOptions,
      queryKey: ["logos-hypothesis-artifact", projectId, runId, artifact?.id],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        artifact ? fetchArtifacts.readJson(projectId, runId, artifact.id, signal) : Promise.resolve(null),
      enabled: Boolean(artifact),
      staleTime: Infinity,
    })),
  });
  const contentError = queries.find((query) => query.error)?.error ?? null;
  useApiErrorToast(["logos-hypothesis-artifact-content", runId], contentError);
  const artifacts = Object.fromEntries(
    keys.map((key, index) => [key, record(queries[index]?.data) ?? null]),
  ) as HypothesisArtifacts;
  return {
    artifacts,
    hasHypothesisArtifact: Boolean(chosen[0]),
    available: Object.fromEntries(keys.map((key, index) => [key, Boolean(chosen[index])])) as Record<
      keyof typeof schemas,
      boolean
    >,
    failed: Object.fromEntries(keys.map((key, index) => [key, Boolean(queries[index]?.isError)])) as Record<
      keyof typeof schemas,
      boolean
    >,
    listFailed: Boolean(list.isError),
    loading: (list.isFetching && !list.data) || queries.some((query) => query.isLoading),
  };
}

function records(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? value.map(record).filter((item): item is JsonRecord => Boolean(item)) : [];
}

function text(value: unknown) {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

function strings(value: unknown) {
  return Array.isArray(value) ? value.map(text).filter(Boolean) : [];
}

function HypothesisCard({
  hypothesis,
  primary,
  evidenceTitles,
}: {
  hypothesis: JsonRecord;
  primary: boolean;
  evidenceTitles: Map<string, string>;
}) {
  const id = text(hypothesis.id) || "Hypothesis";
  const falsify = record(hypothesis.falsify);
  const constructs = records(hypothesis.constructs);
  const evidenceRefs = strings(hypothesis.evidence_refs);
  const exposure = strings(hypothesis.exposure);
  const outcome = strings(hypothesis.outcome);
  return (
    <article className="flex min-w-0 flex-col gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <header className="flex min-w-0 items-start gap-2">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-amber-500/12 text-amber-700 dark:text-amber-300">
          <Lightbulb className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-semibold text-muted-foreground">{id}</span>
            {primary && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium">Primary</span>}
            {text(hypothesis.origin) && (
              <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                {text(hypothesis.origin)}
              </span>
            )}
          </div>
          <h3 className="mt-1 text-sm font-semibold leading-snug">
            {text(hypothesis.statement) || "Statement unavailable"}
          </h3>
        </div>
      </header>
      <dl className="grid gap-x-5 gap-y-3 border-t pt-3 text-xs sm:grid-cols-2">
        {text(hypothesis.prediction) && (
          <div>
            <dt className="text-muted-foreground">Prediction</dt>
            <dd className="mt-1 font-medium">{text(hypothesis.prediction)}</dd>
          </div>
        )}
        {text(hypothesis.estimand) && (
          <div>
            <dt className="text-muted-foreground">Estimand</dt>
            <dd className="mt-1 leading-snug">{text(hypothesis.estimand)}</dd>
          </div>
        )}
        {exposure.length > 0 && (
          <div>
            <dt className="text-muted-foreground">Exposure</dt>
            <dd className="mt-1 leading-snug">{exposure.join(", ")}</dd>
          </div>
        )}
        {outcome.length > 0 && (
          <div>
            <dt className="text-muted-foreground">Outcome</dt>
            <dd className="mt-1 leading-snug">{outcome.join(", ")}</dd>
          </div>
        )}
        {text(falsify?.text) && (
          <div className="sm:col-span-2">
            <dt className="text-muted-foreground">What would falsify it</dt>
            <dd className="mt-1 leading-snug">{text(falsify?.text)}</dd>
          </div>
        )}
        {text(hypothesis.basis) && (
          <div>
            <dt className="text-muted-foreground">Basis</dt>
            <dd className="mt-1">{text(hypothesis.basis)}</dd>
          </div>
        )}
        {constructs.length > 0 && (
          <div className="sm:col-span-2">
            <dt className="text-muted-foreground">Constructs</dt>
            <dd className="mt-1 flex flex-wrap gap-1.5">
              {constructs.map((construct, index) => (
                <span
                  key={`${text(construct.concept)}-${index}`}
                  className="rounded-md bg-muted px-2 py-1 leading-snug"
                >
                  {text(construct.concept)}
                  {text(construct.variable) ? ` · ${text(construct.variable)}` : ""}
                  {text(construct.fit) ? ` · ${text(construct.fit)}` : ""}
                </span>
              ))}
            </dd>
          </div>
        )}
        <div className="sm:col-span-2">
          <dt className="text-muted-foreground">Evidence references</dt>
          <dd className="mt-1">
            {evidenceRefs.length > 0 ? (
              <ul className="flex flex-wrap gap-1.5">
                {evidenceRefs.map((ref) => (
                  <li key={ref} className="rounded-md bg-muted px-2 py-1">
                    {evidenceTitles.get(ref) ?? ref}
                  </li>
                ))}
              </ul>
            ) : (
              <span className="text-muted-foreground">No evidence references in this artifact.</span>
            )}
          </dd>
        </div>
      </dl>
    </article>
  );
}

export function LogosEvidenceCards({
  artifacts,
  hasHypothesisArtifact,
  available,
  failed,
  listFailed,
  loading,
}: {
  artifacts: HypothesisArtifacts;
  hasHypothesisArtifact: boolean;
  available?: Record<keyof typeof schemas, boolean>;
  failed?: Record<keyof typeof schemas, boolean>;
  listFailed?: boolean;
  loading: boolean;
}) {
  const cards = records(artifacts.evidence?.cards);
  const evidenceAvailable = available?.evidence ?? Boolean(artifacts.evidence);
  const evidenceFailed = failed?.evidence ?? false;
  const artifactListFailed = listFailed ?? false;
  if (loading)
    return (
      <Pane title="Evidence cards" aside="Loading stage artifacts">
        <div className="h-20 animate-pulse rounded-lg bg-muted" />
      </Pane>
    );
  return (
    <Pane
      title="Evidence cards"
      aside={
        evidenceFailed || artifactListFailed
          ? "Load failed"
          : artifacts.evidence
            ? `${cards.length} published`
            : evidenceAvailable
              ? "Artifact unavailable"
              : "Not published"
      }
    >
      {cards.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {cards.map((card) => (
            <li
              key={text(card.card_id)}
              className="flex min-w-0 items-start gap-2 rounded-lg bg-muted/50 p-2.5 text-xs"
            >
              <BookOpen className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <b className="block leading-snug">{text(card.title) || text(card.card_id)}</b>
                <span className="text-muted-foreground">
                  {[card.year, card.venue, card.doi].map(text).filter(Boolean).join(" · ") || text(card.paper_id)}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : artifacts.evidence ? (
        <Placeholder>No evidence cards were published in this stage artifact.</Placeholder>
      ) : evidenceFailed || artifactListFailed ? (
        <Placeholder>The evidence artifact is unavailable.</Placeholder>
      ) : hasHypothesisArtifact ? (
        <Placeholder>No evidence artifact was published for this stage.</Placeholder>
      ) : (
        <Placeholder>No hypothesis artifact was published for this stage.</Placeholder>
      )}
    </Pane>
  );
}

export function LogosHypothesisOutput({
  artifacts,
  hasHypothesisArtifact,
  available,
  failed,
  listFailed,
  loading,
  mode,
}: {
  artifacts: HypothesisArtifacts;
  hasHypothesisArtifact: boolean;
  available: Record<keyof typeof schemas, boolean>;
  failed: Record<keyof typeof schemas, boolean>;
  listFailed: boolean;
  loading: boolean;
  mode?: "auto" | "light";
}) {
  if (loading)
    return (
      <Pane title="Published Hypothesis output" aside="Loading stage artifacts">
        <div className="flex flex-col gap-3">
          <div className="h-16 animate-pulse rounded-lg bg-muted" />
          <div className="h-24 animate-pulse rounded-lg bg-muted" />
        </div>
      </Pane>
    );
  if (!hasHypothesisArtifact)
    return (
      <Pane
        title="Published Hypothesis output"
        aside={listFailed ? "Load failed" : mode ? `${mode === "auto" ? "Auto" : "Light"} mode` : "Not published"}
      >
        <Placeholder>
          {listFailed ? "The stage artifacts are unavailable." : "No hypothesis artifact was published for this stage."}
        </Placeholder>
      </Pane>
    );

  const hypotheses = records(artifacts.hypotheses?.hypotheses);
  const hypothesisFailed = failed.hypotheses || (available.hypotheses && !artifacts.hypotheses);
  if (hypothesisFailed)
    return (
      <Pane title="Published Hypothesis output" aside="Load failed">
        <Placeholder>The hypothesis artifact is unavailable.</Placeholder>
      </Pane>
    );
  const setEntries = records(artifacts.set?.hypotheses);
  const primary = new Set(setEntries.filter((item) => item.primary === true).map((item) => text(item.id)));
  const evidenceCards = records(artifacts.evidence?.cards);
  const evidenceTitles = new Map(
    evidenceCards.map((card) => [text(card.card_id), text(card.title) || text(card.card_id)]),
  );
  const findings = records(artifacts.review?.findings);
  const decisions = records(artifacts.story?.decisions);
  const limitations = records(artifacts.story?.limitations);
  const reviewPassed = artifacts.review?.passed;
  const reviewFailed = failed.review || listFailed;
  return (
    <div className="flex flex-col gap-4">
      <Pane
        title="Published hypotheses"
        aside={`${hypotheses.length} ${hypotheses.length === 1 ? "hypothesis" : "hypotheses"}${mode ? ` · ${mode === "auto" ? "Auto" : "Light"} mode` : ""}`}
      >
        {hypotheses.length > 0 ? (
          <div className="flex flex-col gap-3">
            {hypotheses.map((hypothesis, index) => (
              <HypothesisCard
                key={text(hypothesis.id) || index}
                hypothesis={hypothesis}
                primary={primary.has(text(hypothesis.id))}
                evidenceTitles={evidenceTitles}
              />
            ))}
          </div>
        ) : (
          <Placeholder>No hypotheses are present in this readable artifact.</Placeholder>
        )}
      </Pane>

      <div className="grid gap-4 xl:grid-cols-2">
        <LogosEvidenceCards
          artifacts={artifacts}
          hasHypothesisArtifact={hasHypothesisArtifact}
          available={available}
          failed={failed}
          listFailed={listFailed}
          loading={loading}
        />
        <Pane
          title="Independent review"
          aside={
            reviewFailed
              ? "Load failed"
              : artifacts.review
                ? typeof reviewPassed === "boolean"
                  ? reviewPassed
                    ? "Passed"
                    : "Needs changes"
                  : `${findings.length} findings`
                : "Artifact unavailable"
          }
        >
          {findings.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {findings.map((finding) => (
                <li key={text(finding.finding_id)} className="rounded-lg bg-muted/50 p-2.5 text-xs">
                  <div className="flex items-center gap-2">
                    {finding.open === false ? (
                      <CircleCheck className="size-3.5 text-emerald-600" />
                    ) : (
                      <CircleSlash className="size-3.5 text-amber-600" />
                    )}
                    <b>{text(finding.severity) || "Finding"}</b>
                    {text(finding.finding_id) && (
                      <span className="font-mono text-muted-foreground">{text(finding.finding_id)}</span>
                    )}
                  </div>
                  <p className="mt-1.5 leading-snug">{text(finding.issue)}</p>
                  {text(finding.suggestion) && <p className="mt-1 text-muted-foreground">{text(finding.suggestion)}</p>}
                </li>
              ))}
            </ul>
          ) : artifacts.review ? (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <CircleCheck className="size-3.5 text-emerald-600" />
              {reviewPassed === true
                ? "The published review passed with no findings."
                : "The review artifact contains no findings."}
            </p>
          ) : reviewFailed ? (
            <Placeholder>The review artifact is unavailable.</Placeholder>
          ) : available.review ? (
            <Placeholder>The review artifact could not be read.</Placeholder>
          ) : (
            <Placeholder>No review findings artifact was published for this stage.</Placeholder>
          )}
        </Pane>
      </div>

      {(decisions.length > 0 || limitations.length > 0) && (
        <div className="grid gap-4 xl:grid-cols-2">
          {decisions.length > 0 && (
            <Pane title="Stage decisions" aside={`${decisions.length} recorded`}>
              <ul className="flex flex-col gap-2">
                {decisions.map((decision, index) => (
                  <li key={`${text(decision.action)}-${index}`} className="rounded-lg bg-muted/50 p-2.5 text-xs">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <b>{text(decision.action)}</b>
                      <span className="text-muted-foreground">by {text(decision.actor) || "unknown actor"}</span>
                      {decision.confirmed === true ? (
                        <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-emerald-700 dark:text-emerald-300">
                          Researcher confirmed
                        </span>
                      ) : (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">
                          Not researcher-confirmed
                        </span>
                      )}
                    </div>
                    {text(decision.outcome) && <p className="mt-1.5 leading-snug">{text(decision.outcome)}</p>}
                    {text(decision.reason) && <p className="mt-1 text-muted-foreground">{text(decision.reason)}</p>}
                    {text(decision.typed) && <p className="mt-1 text-muted-foreground">Note: {text(decision.typed)}</p>}
                  </li>
                ))}
              </ul>
            </Pane>
          )}
          {limitations.length > 0 && (
            <Pane title="Stage limitations" aside={`${limitations.length} recorded`}>
              <ul className="flex flex-col gap-2">
                {limitations.map((limitation, index) => (
                  <li
                    key={`${text(limitation.kind)}-${index}`}
                    className="flex items-start gap-2 rounded-lg bg-muted/50 p-2.5 text-xs"
                  >
                    <CircleSlash className="mt-0.5 size-3.5 shrink-0 text-amber-600" />
                    <span>
                      <b>{text(limitation.kind)}</b>
                      <span className="block mt-1 leading-snug">{text(limitation.text)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Pane>
          )}
        </div>
      )}
    </div>
  );
}
