import type { ApiResult } from "@/types/api";

import apiService from "../core";
import { projectPath } from "../request";

/* What people say about the report of a study: comments, and a Project Manager's approval. */

export interface ReportComment {
  id: string;
  study_id: string;
  author_user_id: string;
  author_name: string;
  author_avatar_url: string | null;
  body: string;
  created_at: string;
  edited_at: string | null;
}

/** A label on a report: it opens and blocks nothing. */
export interface ReportApproval {
  study_id: string;
  line_id: string;
  approved_by_user_id: string;
  approved_by_name: string;
  approved_at: string;
  /** False when a stage of the report changed since. */
  current: boolean;
}

/** What a comment holds at most. */
export const COMMENT_LENGTH = 4000;

const path = (projectId: string) => `${projectPath(projectId)}/research`;
/** The study, and the line of it, that a write is about. */
const about = (choice: { study: string; line?: string }) => new URLSearchParams(choice).toString();
const commentPath = (projectId: string, id: string) => `${path(projectId)}/comments/${encodeURIComponent(id)}`;

export const fetchReportFeedback = {
  comments: async (projectId: string, study: string, signal?: AbortSignal) =>
    (await apiService.get<ApiResult<ReportComment[]>>(`${path(projectId)}/comments`, { study }, { signal })).data.data,
  addComment: async (projectId: string, study: string, body: string) =>
    (await apiService.post<ApiResult<ReportComment>>(`${path(projectId)}/comments?${about({ study })}`, { body })).data
      .data,
  editComment: async (projectId: string, id: string, body: string) =>
    (await apiService.patch<ApiResult<ReportComment>>(commentPath(projectId, id), { body })).data.data,
  deleteComment: async (projectId: string, id: string) => {
    await apiService.delete<ApiResult<null>>(commentPath(projectId, id));
  },
  approvals: async (projectId: string, signal?: AbortSignal) =>
    (await apiService.get<ApiResult<ReportApproval[]>>(`${path(projectId)}/approvals`, undefined, { signal })).data
      .data,
  approve: async (projectId: string, study: string, line: string) =>
    (await apiService.put<ApiResult<ReportApproval>>(`${path(projectId)}/approval?${about({ study, line })}`)).data
      .data,
  withdrawApproval: async (projectId: string, study: string, line: string) => {
    await apiService.delete<ApiResult<null>>(`${path(projectId)}/approval?${about({ study, line })}`);
  },
};
