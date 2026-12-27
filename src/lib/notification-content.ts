import { CircleDollarSign, Flag, MessageSquare, PlugZap, ShieldCheck, ShieldX, UserPlus, Workflow } from "lucide-react";

import type { NotificationItem } from "@/lib/api/services/fetch-notifications";
import { researchRunUrl } from "@/lib/research-workspace";
import { NotificationKind } from "@/types/enums";

export function getNotificationContent(notification: NotificationItem) {
  const project = notification.project_name;
  const actor = notification.actor_display_name;
  const projectHref = `/projects/${encodeURIComponent(notification.project_id)}`;
  const runHref = notification.run_id
    ? researchRunUrl(notification.project_id, notification.run_id)
    : `${projectHref}/experiments`;

  const datasetHref = notification.dataset_id
    ? `${projectHref}/datasets/${encodeURIComponent(notification.dataset_id)}`
    : `${projectHref}/datasets`;
  const named = notification.dataset_name ? `“${notification.dataset_name}”` : null;
  const workspacesHref = `${projectHref}/workspaces`;
  // a run a Writing Workspace started is that Workspace's writing: its notices open the Workspace
  const workspaceHref = notification.workspace_id
    ? `${workspacesHref}/${encodeURIComponent(notification.workspace_id)}`
    : null;

  switch (notification.kind) {
    case NotificationKind.BudgetWarning:
      return {
        icon: CircleDollarSign,
        text: `${project} is approaching its monthly model budget.`,
        href: `${projectHref}/settings?tab=spending`,
      };
    case NotificationKind.BudgetExceeded:
      return {
        icon: CircleDollarSign,
        text: `${project} has reached its monthly model budget. Check its spending settings.`,
        href: `${projectHref}/settings?tab=spending`,
      };
    case NotificationKind.IntegrationFailed:
      return {
        icon: PlugZap,
        text: `An integration in ${project} stopped posting.`,
        href: projectHref,
      };
    case NotificationKind.ProjectInvited:
      return {
        icon: UserPlus,
        text: actor ? `${actor} invited you to ${project}.` : `You were invited to ${project}.`,
        href: "/projects?tab=invitations",
      };
    case NotificationKind.InviteAccepted:
      return {
        icon: UserPlus,
        text: actor ? `${actor} accepted the invitation to ${project}.` : `An invitation to ${project} was accepted.`,
        href: `${projectHref}/members`,
      };
    case NotificationKind.InviteDeclined:
      return {
        icon: UserPlus,
        text: actor ? `${actor} declined the invitation to ${project}.` : `An invitation to ${project} was declined.`,
        href: `${projectHref}/members`,
      };
    case NotificationKind.MemberRoleChanged:
      return { icon: UserPlus, text: `Your role in ${project} was updated.`, href: projectHref };
    case NotificationKind.RemovedFromProject:
      return { icon: UserPlus, text: `You were removed from ${project}.`, href: "/projects" };
    case NotificationKind.AddedToProject:
      return {
        icon: UserPlus,
        text: actor ? `${actor} added you to ${project}.` : `You were added to ${project}.`,
        href: projectHref,
      };
    case NotificationKind.RunAwaitingReview:
      if (workspaceHref)
        return {
          icon: Workflow,
          text: `The paper being written in ${project} needs your answer.`,
          href: workspaceHref,
        };
      return {
        icon: Workflow,
        text: `A research run in ${project} needs your decision.`,
        href: runHref,
      };
    case NotificationKind.RunFinished:
      // Finished also includes failed and budget-exceeded runs; do not imply success.
      if (workspaceHref) return { icon: Flag, text: `The writing in ${project} has ended.`, href: workspaceHref };
      return { icon: Flag, text: `A run in ${project} has finished.`, href: runHref };
    case NotificationKind.DatasetPendingApproval:
      return {
        icon: ShieldCheck,
        text: `${actor ?? "A member"} uploaded ${named ?? "a dataset"} to ${project}. It waits for your approval.`,
        href: datasetHref,
      };
    case NotificationKind.DatasetApproved:
      return {
        icon: ShieldCheck,
        text: `Your dataset${named ? ` ${named}` : ""} in ${project} was approved.`,
        href: datasetHref,
      };
    case NotificationKind.DatasetRejected:
      return {
        icon: ShieldX,
        text: `Your dataset${named ? ` ${named}` : ""} in ${project} was not approved${notification.note ? `: ${notification.note}` : "."}`,
        href: datasetHref,
      };
    case NotificationKind.ApprovalRequested:
      return {
        icon: ShieldCheck,
        text: `${actor ?? "A member"} asked for your approval in ${project}.`,
        href: projectHref,
      };
    case NotificationKind.ReleaseShared:
      return {
        icon: Flag,
        text: actor
          ? `${actor} shared a release of ${project} with you.`
          : `A release of ${project} was shared with you.`,
        href: projectHref,
      };
    case NotificationKind.LinkRequested:
      return {
        icon: Workflow,
        text: `${actor ?? "A member"} asked to hand work on between workspaces in ${project}. It waits for your decision.`,
        href: workspacesHref,
      };
    case NotificationKind.LinkDecided:
      return {
        icon: Workflow,
        text: `Your hand-on between workspaces in ${project} was decided${notification.note ? `: ${notification.note}` : "."}`,
        href: workspacesHref,
      };
    case NotificationKind.LinkAnswered:
      return {
        icon: Workflow,
        text: `${actor ?? "A member"} answered a hand-on between workspaces in ${project}.`,
        href: workspacesHref,
      };
    case NotificationKind.WorkspaceAssigned:
      return {
        icon: Workflow,
        text: `${actor ?? "The project manager"} gave you a workspace to run in ${project}${notification.note ? `: ${notification.note}` : "."}`,
        href: workspaceHref ?? workspacesHref,
      };
    case NotificationKind.RunCommented:
      return {
        icon: MessageSquare,
        text: actor ? `${actor} commented on a run in ${project}.` : `A run in ${project} has a new comment.`,
        href: runHref,
      };
  }
}
