import type { AuditListParams, UserListParams } from "@/lib/api/services/fetch-admin";
import type { CommentListParams } from "@/lib/api/services/fetch-comments";
import type { NotificationListParams } from "@/lib/api/services/fetch-notifications";
import type { ProjectListParams } from "@/lib/api/services/fetch-project";

import type { ListParams, TimeRangeParams } from "./types";

export const authKeys = { all: ["auth"] as const, me: ["auth", "me"] as const, csrf: ["auth", "csrf"] as const };
export const connectionKeys = {
  project: (id: string) => ["projects", "detail", id, "connections"] as const,
  lists: (id: string) => ["projects", "detail", id, "connections", "list"] as const,
  list: (id: string, q?: string) => ["projects", "detail", id, "connections", "list", q] as const,
};
export const studyKeys = {
  list: (projectId: string) => ["project-studies", projectId] as const,
  report: (projectId: string, study: string, line: string) => ["project-research", projectId, study, line] as const,
  comments: (projectId: string, study: string) => ["report-comments", projectId, study] as const,
  approvals: (projectId: string) => ["report-approvals", projectId] as const,
  closing: (projectId: string, workspaceId: string, runId: string) =>
    ["run-closing", projectId, workspaceId, runId] as const,
};
export const inboxKeys = { all: ["inbox"] as const };
export const invitationKeys = {
  all: ["invitations"] as const,
  list: (params?: ListParams) => ["invitations", params] as const,
};
export const workspaceKeys = {
  preferenceLists: (id: string) => ["projects", "detail", id, "notification-preferences"] as const,
  activity: (id: string) => ["projects", "detail", id, "activity"] as const,
  spending: (id: string) => ["projects", "detail", id, "spending"] as const,
  allowance: (id: string) => ["projects", "detail", id, "spending", "allowance"] as const,
  tokenRequests: (id: string) => ["projects", "detail", id, "spending", "requests"] as const,
  usage: (id: string, month?: string) => ["projects", "detail", id, "spending", "usage", month] as const,
  preferences: (id: string, userId: string) => ["projects", "detail", id, "notification-preferences", userId] as const,
};
export const projectKeys = {
  all: ["projects"] as const,
  lists: () => ["projects", "list"] as const,
  list: (params?: ProjectListParams) => ["projects", "list", params] as const,
  /** Under the lists, so that whatever renews them renews it. */
  progress: () => ["projects", "list", "progress"] as const,
  details: () => ["projects", "detail"] as const,
  detail: (id: string) => ["projects", "detail", id] as const,
  memberLists: (id: string) => ["projects", "detail", id, "members"] as const,
  members: (id: string, params?: ListParams) => ["projects", "detail", id, "members", params] as const,
  fileLists: (id: string) => ["projects", "detail", id, "files"] as const,
  datasetLists: (id: string) => ["projects", "detail", id, "datasets", "list"] as const,
  datasets: (id: string, params?: ListParams) => ["projects", "detail", id, "datasets", "list", params] as const,
  dataset: (id: string, datasetId: string) => ["projects", "detail", id, "datasets", datasetId] as const,
  datasetVersions: (id: string, datasetId: string, params?: ListParams) =>
    ["projects", "detail", id, "datasets", datasetId, "versions", params] as const,
  runLists: (id: string) => ["projects", "detail", id, "runs", "list"] as const,
  runs: (id: string, params?: ListParams) => ["projects", "detail", id, "runs", "list", params] as const,
  run: (id: string, runId: string) => ["projects", "detail", id, "runs", runId] as const,
  frameReview: (id: string, runId: string) => ["projects", "detail", id, "runs", runId, "frame-review"] as const,
  frameReviews: (id: string, runId: string) => ["projects", "detail", id, "runs", runId, "frame-reviews"] as const,
  artifacts: (id: string, runId: string) => ["projects", "detail", id, "runs", runId, "artifacts"] as const,
  comments: (id: string, runId: string, params?: CommentListParams) =>
    ["projects", "detail", id, "runs", runId, "comments", params] as const,
};
export const notificationKeys = {
  all: ["notifications"] as const,
  list: (params?: NotificationListParams) => ["notifications", "list", params] as const,
  unreadCount: ["notifications", "unread-count"] as const,
};
export const adminKeys = {
  all: ["admin"] as const,
  auditLists: () => ["admin", "audit"] as const,
  usageLists: () => ["admin", "usage"] as const,
  users: (params?: UserListParams) => ["admin", "users", params] as const,
  audit: (params?: AuditListParams) => ["admin", "audit", params] as const,
  project: (id: string) => ["admin", "project", id] as const,
  usage: (params?: TimeRangeParams & { q?: string }) => ["admin", "usage", params] as const,
  models: () => ["admin", "models"] as const,
  modelCredentials: (role: string) => ["admin", "models", role, "credentials"] as const,
  providerMetrics: () => ["admin", "provider-metrics"] as const,
  settings: () => ["admin", "settings"] as const,
  integrations: () => ["admin", "integrations"] as const,
};
export const writingBankKeys = {
  all: ["admin", "writing-bank"] as const,
  status: () => ["admin", "writing-bank", "status"] as const,
  journals: () => ["admin", "writing-bank", "journals"] as const,
  journal: (journalId: string) => ["admin", "writing-bank", "journal", journalId] as const,
  context: (journalId: string, contextId: string) =>
    ["admin", "writing-bank", "journal", journalId, "context", contextId] as const,
  checks: () => ["admin", "writing-bank", "checks"] as const,
  library: (collection: string) => ["admin", "writing-bank", "library", collection] as const,
  entry: (collection: string, id: string) => ["admin", "writing-bank", "library", collection, id] as const,
};

/** What a researcher reads of the writing bank, and the frame a run is written to (logos spec 11, WB-101 to WB-108). */
export const writingFrameKeys = {
  all: ["writing-frame"] as const,
  offered: () => ["writing-frame", "offered"] as const,
  context: (journalId: string, contextId: string) => ["writing-frame", "context", journalId, contextId] as const,
  library: (collection: string) => ["writing-frame", "library", collection] as const,
  entry: (collection: string, id: string) => ["writing-frame", "library", collection, id] as const,
  run: (projectId: string, runId: string) => ["writing-frame", "run", projectId, runId] as const,
};
export const designKeys = {
  workspaces: (projectId: string) => ["projects", "detail", projectId, "workspaces"] as const,
  all: (projectId: string, workspaceId: string) => ["projects", "detail", projectId, "design", workspaceId] as const,
  standard: (projectId: string, workspaceId: string) =>
    ["projects", "detail", projectId, "design", workspaceId, "standard"] as const,
  list: (projectId: string, workspaceId: string) =>
    ["projects", "detail", projectId, "design", workspaceId, "list"] as const,
  /** Under the list, so whatever changes a design reads both again. */
  reviews: (projectId: string, workspaceId: string) =>
    ["projects", "detail", projectId, "design", workspaceId, "list", "reviews"] as const,
  detail: (projectId: string, workspaceId: string, designId: string) =>
    ["projects", "detail", projectId, "design", workspaceId, "detail", designId] as const,
  family: (projectId: string, workspaceId: string, key: string) =>
    ["projects", "detail", projectId, "design", workspaceId, "family", key] as const,
  assignments: (projectId: string, workspaceId: string) =>
    ["projects", "detail", projectId, "design", workspaceId, "assignments"] as const,
  compare: (projectId: string, workspaceId: string, a: string, b: string) =>
    ["projects", "detail", projectId, "design", workspaceId, "compare", a, b] as const,
  document: (projectId: string, workspaceId: string, designId: string, seq: number) =>
    ["projects", "detail", projectId, "design", workspaceId, "detail", designId, "document", seq] as const,
  why: (projectId: string, workspaceId: string, designId: string, field: string) =>
    ["projects", "detail", projectId, "design", workspaceId, "detail", designId, "why", field] as const,
};
