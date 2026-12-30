import { studyKeys } from "@/lib/api/query-keys";
import { fetchReportFeedback } from "@/lib/api/services/fetch-report-feedback";

import { useApiMutation, useApiQuery } from "./use-api";

// A backend that does not have comments and approvals yet answers 404: the report then shows without them.
const options = { silentErrorCodes: ["NOT_FOUND"], refetchOnMount: "always" as const };

export function useReportComments(projectId: string, study: string) {
  return useApiQuery(
    studyKeys.comments(projectId, study),
    (signal) => fetchReportFeedback.comments(projectId, study, signal),
    // the comments stay in view beside the report: what others write or delete shows by itself
    { ...options, refetchInterval: 10_000 },
  );
}
export function useReportApprovals(projectId: string) {
  return useApiQuery(
    studyKeys.approvals(projectId),
    (signal) => fetchReportFeedback.approvals(projectId, signal),
    options,
  );
}
export function useAddReportComment(projectId: string, study: string) {
  return useApiMutation(
    (body: string) => fetchReportFeedback.addComment(projectId, study, body),
    [studyKeys.comments(projectId, study)],
  );
}
export function useEditReportComment(projectId: string, study: string) {
  return useApiMutation(
    (comment: { id: string; body: string }) => fetchReportFeedback.editComment(projectId, comment.id, comment.body),
    [studyKeys.comments(projectId, study)],
  );
}
export function useDeleteReportComment(projectId: string, study: string) {
  return useApiMutation(
    (id: string) => fetchReportFeedback.deleteComment(projectId, id),
    [studyKeys.comments(projectId, study)],
  );
}
export function useApproveReport(projectId: string) {
  return useApiMutation(
    (report: { study: string; line: string }) =>
      fetchReportFeedback.approve(projectId, report.study, report.line).then(() => undefined),
    [studyKeys.approvals(projectId)],
  );
}
export function useWithdrawReportApproval(projectId: string) {
  return useApiMutation(
    (report: { study: string; line: string }) =>
      fetchReportFeedback.withdrawApproval(projectId, report.study, report.line),
    [studyKeys.approvals(projectId)],
  );
}
