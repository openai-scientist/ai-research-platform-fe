import {
  ArrowRightLeft,
  Bell,
  CircleDollarSign,
  FileCheck2,
  FileX2,
  Flag,
  FlaskConical,
  MessageSquare,
  PackageOpen,
  PlugZap,
  ShieldCheck,
  ShieldX,
  UserPlus,
  Workflow,
} from "lucide-react";

import type { NotificationItem } from "@/lib/api/services/fetch-notifications";
import { projectRefOf } from "@/lib/projects/project-ref";
import { projectUrl, runUrl, withStageQuery, workspaceUrl } from "@/lib/projects/project-url";
import { NotificationKind } from "@/types/enums";

/** The note reads "approved", "changes requested: why" or "rejected: why". */
function handoffDecision(note: string | null | undefined) {
  // an approval goes on with what is left to do: "approved: reason. Accept it so Hypothesis can use it"
  const [, said, next] = /^([\s\S]*?)(?:\. (Accept it so [\s\S]+|[^.]+ has it now))?$/.exec(note ?? "") ?? [];
  const [state, ...rest] = (said ?? "").split(": ");
  const outcome = {
    approved: "was approved",
    "approved with conditions": "was approved with conditions",
    "changes requested": "was sent back for changes",
    rejected: "was rejected",
  }[state];
  if (!outcome) return "has a decision.";
  const told = rest.length ? `${outcome}: ${rest.join(": ")}` : `${outcome}.`;
  if (!next) return told;
  return `${/[.!?]$/.test(told) ? told : `${told}.`} ${next}.`;
}

/** Why a run waits: the note reads "asks: title", "paused: title" or "failed: title". */
const RUN_WAITS: Record<string, string> = {
  asks: "asks you a question",
  paused: "stopped and waits for you",
  failed: "broke off before it was done and waits for you",
};
const RUN_ENDS: Record<string, string> = {
  completed: "finished",
  failed: "closed",
  stopped: "stopped",
  abandoned: "closed",
};

/** "asks: My run" → the word before the colon and the run's title. */
function runNote(note: string | null | undefined): [string, string | null] {
  const at = (note ?? "").indexOf(": ");
  return at < 0 ? ["", null] : [(note ?? "").slice(0, at), `“${(note ?? "").slice(at + 2)}”`];
}

export function getNotificationContent(notification: NotificationItem) {
  const project = notification.project_name;
  const actor = notification.actor_display_name;
  const projectHref = projectUrl(projectRefOf(notification.project_id));

  const datasetHref = notification.dataset_id
    ? `${projectHref}/datasets/${encodeURIComponent(notification.dataset_id)}`
    : `${projectHref}/datasets`;
  const named = notification.dataset_name ? `“${notification.dataset_name}”` : null;

  // What waits for a person has no page of its own; it is decided and answered from the Needs you list.
  const needsYouHref = `${projectHref}/needs-you`;

  // The run a notice is about; without one, the list that holds what waits.
  const runHref =
    notification.workspace_id && notification.subject_id
      ? runUrl(projectRefOf(notification.project_id), {
          workspaceId: notification.workspace_id,
          id: notification.subject_id,
        })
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
    case NotificationKind.TokensRequested:
      return {
        icon: CircleDollarSign,
        text: `${actor ?? "A member"} asks for more tokens in ${project}${notification.note ? `: ${notification.note}` : "."}`,
        href: needsYouHref,
      };
    case NotificationKind.TokensDecided: {
      // "approved: the limit is now …" or "rejected: why"
      const [, state, said] = /^(approved|rejected): ([\s\S]+)$/.exec(notification.note ?? "") ?? [];
      return {
        icon: CircleDollarSign,
        text:
          state === "rejected"
            ? `${actor ?? "A Project Manager"} turned down your request for more tokens in ${project}: ${said}`
            : `${actor ?? "A Project Manager"} gave ${project} more tokens${said ? `: ${said}` : ""}.`,
        href: projectHref,
      };
    }
    case NotificationKind.DocumentsRead: {
      // "ready: 3: the latest file" or "failed: 1: the file"
      const [, outcome, count, file] = /^(ready|failed): (\d+): ([\s\S]+)$/.exec(notification.note ?? "") ?? [];
      const failed = outcome === "failed";
      const one = !count || count === "1";
      const what = one ? (file ? `“${file}”` : "A document") : `${count} documents`;
      const how = failed
        ? "could not be read. Open Documents to see why"
        : `${one ? "is" : "are"} read and ready to search`;
      return {
        icon: failed ? FileX2 : FileCheck2,
        text: `${what} in ${project} ${how}.`,
        href: `${projectHref}/files`,
      };
    }
    case NotificationKind.StudyFinished:
      return {
        icon: Flag,
        text: `${actor ?? "A member"} finished a study in ${project}${notification.note ? `: ${notification.note}` : "."}`,
        // the finished run, which leads on to the study's report
        href: runHref ?? `${projectHref}/report`,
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
    case NotificationKind.RunAwaitingReview: {
      const [why, title] = runNote(notification.note);
      return {
        icon: Workflow,
        text: title
          ? `Your run ${title} in ${project} ${RUN_WAITS[why] ?? "waits for you"}.`
          : `A research run in ${project} needs your decision.`,
        href: runHref ? withStageQuery(runHref, { decision: why === "asks" ? "1" : null }) : needsYouHref,
      };
    }
    case NotificationKind.RunFinished: {
      // Finished also includes failed and budget-exceeded runs; do not imply success.
      const [how, title] = runNote(notification.note);
      return {
        icon: Flag,
        text: title
          ? `${actor ?? "A member"} ${RUN_ENDS[how] ?? "ended"} your run ${title} in ${project}${how === "failed" ? " as failed" : ""}.`
          : `A run in ${project} has finished.`,
        href: runHref ?? projectHref,
      };
    }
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
    case NotificationKind.LinkRequested:
      return {
        icon: ArrowRightLeft,
        text: `${actor ?? "A member"} asked for a handoff in ${project} to be approved${notification.note ? `: ${notification.note}` : "."}`,
        href: needsYouHref,
      };
    case NotificationKind.LinkDecided:
      return {
        icon: ArrowRightLeft,
        text: `Your handoff request in ${project} ${handoffDecision(notification.note)}`,
        href: needsYouHref,
      };
    case NotificationKind.LinkAnswered: {
      const answer =
        notification.note === "accepted to run"
          ? "accepted"
          : notification.note === "not run"
            ? "declined"
            : "answered";
      return {
        icon: ArrowRightLeft,
        text: `${actor ?? "A member"} ${answer} an approved handoff in ${project}.`,
        href: needsYouHref,
      };
    }
    case NotificationKind.DesignSubmitted:
      return {
        icon: FlaskConical,
        text: `${actor ?? "A member"} submitted a design in ${project} for approval${notification.note ? `: ${notification.note}` : "."}`,
        href: needsYouHref,
      };
    case NotificationKind.DesignDecided: {
      const reason = notification.note?.startsWith("returned: ") ? notification.note.slice("returned: ".length) : null;
      return {
        icon: FlaskConical,
        text: reason
          ? `Your design in ${project} was returned: ${reason}`
          : `Your design in ${project} was approved and locked.`,
        href: reason ? needsYouHref : `${projectHref}/design`,
      };
    }
    case NotificationKind.DesignAssigned:
      return {
        icon: FlaskConical,
        text: `${actor ?? "A Project Manager"} gave you a question to design in ${project}${notification.note ? `: ${notification.note}` : "."}`,
        href: needsYouHref,
      };
    case NotificationKind.WorkspaceAssigned: {
      // the note reads "name" or "name, due 2027-01-10"
      const [, name, due] = /^([\s\S]*?)(?:, due (\d{4}-\d{2}-\d{2}))?$/.exec(notification.note ?? "") ?? [];
      const by = due
        ? `, due ${new Date(`${due}T00:00:00Z`).toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "UTC" })}`
        : "";
      return {
        icon: Workflow,
        text: `${actor ?? "A Project Manager"} gave you ${name ? `the workspace “${name}”` : "a workspace"} in ${project}${by}.`,
        href: notification.workspace_id
          ? workspaceUrl(projectRefOf(notification.project_id), notification.workspace_id)
          : projectHref,
      };
    }
    case NotificationKind.ApprovalRequested:
      return { icon: ShieldCheck, text: `A request in ${project} waits for your approval.`, href: projectHref };
    case NotificationKind.ReleaseShared:
      // The recipient may not be a member of the project, so the link cannot lead into it.
      return {
        icon: PackageOpen,
        text: actor
          ? `${actor} shared a release of ${project} with you.`
          : `A release of ${project} was shared with you.`,
        href: "/projects",
      };
    case NotificationKind.RunCommented:
      return {
        icon: MessageSquare,
        text: actor ? `${actor} commented on a report in ${project}.` : `A report in ${project} has a new comment.`,
        href: notification.subject_id
          ? `${projectHref}/report/${encodeURIComponent(notification.subject_id)}#comments`
          : `${projectHref}/report`,
      };
    // a kind the backend added later: the list still opens, and the notice leads to its project
    default:
      return { icon: Bell, text: `There is news in ${project}.`, href: projectHref };
  }
}
