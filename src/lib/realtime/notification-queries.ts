import type { QueryFilters } from "@tanstack/react-query";

import { adminKeys, authKeys, invitationKeys, projectKeys, workspaceKeys } from "@/lib/api/query-keys";
import type { NotificationItem } from "@/lib/api/services/fetch-notifications";
import { NotificationKind } from "@/types/enums";

export function getNotificationQueryFilters(notification: NotificationItem): QueryFilters[] {
  const projectId = notification.project_id;
  const project = { queryKey: projectKeys.detail(projectId), exact: true };
  const members = { queryKey: projectKeys.memberLists(projectId) };
  const lists = { queryKey: projectKeys.lists() };
  const research = { queryKey: ["stage-history", projectId] };
  const review = { queryKey: [...projectKeys.detail(projectId), "review-workspace"] };
  const audit = [
    { queryKey: adminKeys.auditLists() },
    { queryKey: [...projectKeys.detail(projectId), "audit"] },
    { queryKey: workspaceKeys.activity(projectId) },
  ];

  switch (notification.kind) {
    case NotificationKind.BudgetWarning:
    case NotificationKind.BudgetExceeded:
    case NotificationKind.TokensRequested:
      return [{ queryKey: workspaceKeys.spending(projectId) }, { queryKey: projectKeys.runLists(projectId) }, ...audit];
    case NotificationKind.IntegrationFailed:
      return audit;
    case NotificationKind.ProjectInvited:
      return [{ queryKey: invitationKeys.all }, ...audit];
    case NotificationKind.InviteAccepted:
    case NotificationKind.InviteDeclined:
      return [{ queryKey: invitationKeys.all }, members, project, lists, research, ...audit];
    case NotificationKind.MemberRoleChanged:
    case NotificationKind.RemovedFromProject:
    case NotificationKind.AddedToProject:
      return [{ queryKey: authKeys.me }, { queryKey: projectKeys.detail(projectId) }, lists, ...audit];
    case NotificationKind.RunAwaitingReview:
    case NotificationKind.RunFinished:
      return [
        { queryKey: workspaceKeys.spending(projectId) },
        project,
        lists,
        research,
        { queryKey: ["project-inbox-sessions", projectId] },
        { queryKey: ["workspace-sessions", projectId] },
        review,
        { queryKey: projectKeys.runLists(projectId) },
        { queryKey: adminKeys.usageLists() },
        ...audit,
      ];
    case NotificationKind.DatasetPendingApproval:
    case NotificationKind.DatasetApproved:
    case NotificationKind.DatasetRejected:
      return [{ queryKey: projectKeys.detail(projectId) }, lists, ...audit];
    case NotificationKind.LinkRequested:
    case NotificationKind.LinkDecided:
    case NotificationKind.LinkAnswered:
    case NotificationKind.StudyFinished:
      return [{ queryKey: ["project-links", projectId] }, { queryKey: ["stage-history", projectId] }, ...audit];
    case NotificationKind.DesignSubmitted:
    case NotificationKind.DesignDecided:
    case NotificationKind.DesignAssigned:
      return [{ queryKey: ["projects", "detail", projectId, "design"] }, ...audit];
    case NotificationKind.ApprovalRequested:
      return audit;
    case NotificationKind.ReleaseShared:
      return [];
    case NotificationKind.RunCommented:
      return [{ queryKey: ["report-comments", projectId] }, ...audit];
  }
}

export function notificationChangesMembership(notification: NotificationItem) {
  return (
    notification.kind === NotificationKind.MemberRoleChanged ||
    notification.kind === NotificationKind.RemovedFromProject ||
    notification.kind === NotificationKind.AddedToProject
  );
}
