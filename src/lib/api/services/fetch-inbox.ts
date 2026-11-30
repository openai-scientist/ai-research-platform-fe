import type { ApiResult } from "@/types/api";

import apiService from "../core";

/**
 * One thing waiting for the signed-in user. `kind` says what it is; `data` holds what is needed to
 * act on it and depends on the kind. A kind the client does not know is shown by `title` and `summary`.
 */
export interface InboxItem {
  kind: string;
  id: string;
  created_at: string;
  project_id: string | null;
  project_name: string | null;
  title: string;
  summary: string | null;
  data: Record<string, unknown>;
}

export const fetchInbox = {
  /** Project invitations and data-use requests; `meta.pagination.total` is the count for a badge. */
  getList: async (signal?: AbortSignal): Promise<ApiResult<InboxItem[]>> => {
    const response = await apiService.get<ApiResult<InboxItem[]>>("/inbox/platform", undefined, { signal });
    return response.data;
  },
};
