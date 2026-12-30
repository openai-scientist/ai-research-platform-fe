import { useQuery } from "@tanstack/react-query";

import { shouldRetryApiQuery, useApiErrorToast } from "@/hooks/use-api";
import { studyKeys } from "@/lib/api/query-keys";
import { fetchResearch } from "@/lib/api/services/fetch-research";

/** The research questions of a project, with the runs that worked on each. */
export function useStudies(projectId: string) {
  const key = studyKeys.list(projectId);
  const found = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => fetchResearch.studies(projectId, signal),
    retry: shouldRetryApiQuery,
    refetchOnMount: "always",
  });
  useApiErrorToast(key, found.error);
  return found;
}
