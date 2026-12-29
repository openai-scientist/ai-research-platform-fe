import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { exploreKeys } from "@/hooks/use-explore";
import { type ExploreSession, type ExploreSource, fetchExplore } from "@/lib/api/services/fetch-explore";

import { pollReadableExploreSource, resolveIngestSessionCapacity } from "./explore-ingest";
import {
  buildNextDatasetResources,
  resolveAutoSelectedCollectionResource,
  shouldSendDatasetResources,
} from "./explore-model";

/**
 * Finishes a dataset the reader added in Explore and then left: loads it into the analysis they had open, and says so on
 * the page they are on now. It reads the analysis again first, since they may have changed it meanwhile. Without an
 * open analysis the dataset stays in the project, for them to choose.
 */
export async function finishIngestAfterLeaving({
  projectId,
  sessionId,
  datasetId,
  versionId,
  datasetName,
  queryClient,
}: {
  projectId: string;
  sessionId: string | null;
  datasetId: string;
  versionId: string | null;
  datasetName: string;
  queryClient: QueryClient;
}): Promise<void> {
  const inProject = (what: string) => toast.success("Dataset added to the project", { description: what });
  const chooseIt = `${datasetName} · Choose it in Explore to ask about it.`;
  if (!sessionId) {
    inProject(chooseIt);
    return;
  }
  try {
    let sources: readonly ExploreSource[] = [];
    const found = await pollReadableExploreSource({
      fetchSources: async () => {
        sources = (await fetchExplore.listSources(projectId)).data;
        return sources;
      },
      datasetId,
      versionId,
    });
    if (found.kind !== "ready") {
      inProject(chooseIt);
      return;
    }
    const { source } = found;
    const { session } = (await fetchExplore.getSession(projectId, sessionId)).data;
    const capacity = resolveIngestSessionCapacity(session.dataset_version_ids, source.version_id, sources, source);
    if (capacity.kind === "limit_reached") {
      inProject(`${datasetName} · Your analysis is full. Remove a source there to load it.`);
      return;
    }
    if (capacity.kind === "load") {
      const resource = resolveAutoSelectedCollectionResource(source);
      const current = session.dataset_resources ?? {};
      const resources = buildNextDatasetResources(
        capacity.nextVersionIds,
        current,
        resource ? { [source.version_id]: [resource] } : undefined,
      );
      const updated = (
        await fetchExplore.updateSession(projectId, sessionId, {
          dataset_version_ids: capacity.nextVersionIds,
          ...(shouldSendDatasetResources(current, resources) ? { dataset_resources: resources } : {}),
        })
      ).data;
      queryClient.setQueryData<ExploreSession[]>(exploreKeys.sessions(projectId), (sessions) =>
        sessions?.map((item) => (item.id === updated.id ? updated : item)),
      );
      await queryClient.invalidateQueries({ queryKey: exploreKeys.session(projectId, sessionId) });
    }
    toast.success("Dataset added to your analysis", { description: datasetName });
  } catch {
    // the file is in the project all the same
    inProject(chooseIt);
  }
}
