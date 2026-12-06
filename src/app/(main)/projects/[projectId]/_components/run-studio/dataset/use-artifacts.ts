import { useQueries } from "@tanstack/react-query";

import { useApiErrorToast, useApiQuery } from "@/hooks/use-api";
import { fetchArtifacts } from "@/lib/api/services/fetch-artifacts";
import {
  type DatasetArtifact,
  type DatasetState,
  mergeDatasetLiveViews,
  record,
  records,
} from "@/lib/run-stream/dataset-model";
import { ApiError } from "@/types/api";

const schemas = {
  card: "dataset.data_card/v1",
  snapshot: "dataset.snapshot/v1",
  findings: "review.findings/v1",
  revision: "revision.response/v1",
  story: "stage.story/v1",
} as const;
const empty: Record<string, unknown> = {};

export type DatasetArtifacts = Record<keyof typeof schemas, Record<string, unknown>>;
const readOptions = {
  retry: (count: number, error: Error) =>
    count < 1 && (!(error instanceof ApiError) || error.code === "RATE_LIMITED" || error.status >= 500),
  retryDelay: (_attempt: number, error: Error) =>
    error instanceof ApiError && error.retryAfter !== null ? error.retryAfter * 1000 : 1000,
  refetchOnWindowFocus: false,
};

export function useDatasetArtifacts(
  projectId: string,
  runId: string,
  state: DatasetState,
  ready: boolean,
  asOfSeq?: number,
) {
  const list = useApiQuery(
    ["dataset-artifacts", projectId, runId, state.stageId],
    (signal) => fetchArtifacts.getList(projectId, runId, signal),
    { ...readOptions, enabled: ready && Boolean(state.stageId), staleTime: 30_000 },
  );
  const stored = (list.data?.data ?? []).flatMap((item): DatasetArtifact[] =>
    item.stage_run_id === state.stageId &&
    item.schema_id &&
    (asOfSeq === undefined || (state.artifacts[item.id]?.deliveredSeq ?? Number.POSITIVE_INFINITY) <= asOfSeq)
      ? [{ id: item.id, schema: item.schema_id, version: item.version ?? undefined, primary: item.primary ?? false }]
      : [],
  );
  const delivered = Object.values(state.artifacts).filter(
    (artifact) => asOfSeq === undefined || (artifact.deliveredSeq !== undefined && artifact.deliveredSeq <= asOfSeq),
  );
  const keys = Object.keys(schemas) as (keyof typeof schemas)[];
  const chosen = keys.map((key) => {
    const schema = schemas[key];
    const matching = [...stored, ...delivered].filter((artifact) => artifact.schema === schema);
    return matching.reduce<DatasetArtifact | undefined>(
      (latest, next) => (!latest || (next.version ?? 0) >= (latest.version ?? 0) ? next : latest),
      undefined,
    );
  });
  const queries = useQueries({
    queries: chosen.map((artifact, index) => ({
      ...readOptions,
      // a schema with no artifact yet keys its idle query by the schema, so two never share a key
      queryKey: ["dataset-artifact", projectId, runId, artifact?.id ?? `none:${keys[index]}`],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        artifact ? fetchArtifacts.readJson(projectId, runId, artifact.id, signal) : Promise.resolve(null),
      enabled: Boolean(artifact),
      staleTime: Infinity,
    })),
  });
  const error = queries.find((query) => query.error)?.error ?? null;
  useApiErrorToast(["dataset-artifact-content", runId], error);
  const live = mergeDatasetLiveViews(state.liveViews, asOfSeq);
  const published = Object.fromEntries(
    keys.map((key, index) => [key, queries[index].data ? record(queries[index].data) : empty]),
  ) as DatasetArtifacts;
  const publishedFigures = records(published.story.figures);
  const artifacts: DatasetArtifacts = {
    card: Object.keys(published.card).length ? { ...live.card, ...published.card } : live.card,
    snapshot: Object.keys(published.snapshot).length ? { ...live.snapshot, ...published.snapshot } : live.snapshot,
    findings: Object.keys(published.findings).length ? { ...live.findings, ...published.findings } : live.findings,
    revision: published.revision,
    story: publishedFigures.length || Object.keys(published.story).length ? published.story : live.story,
  };
  const loading = (list.isFetching && !list.data) || queries.some((query) => query.isLoading);
  return { artifacts, loading };
}
