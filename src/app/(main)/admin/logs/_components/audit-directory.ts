"use client";

import { useProjectUsageQuery, useUsersQuery } from "@/hooks/use-admin-query";
import { useProjectsQuery } from "@/hooks/use-projects-query";
import type { AuditItem } from "@/lib/api/services/fetch-admin";
import { useAppSelector } from "@/lib/redux/hooks";
import { selectUser } from "@/lib/redux/slices/auth-slice";

import { ACTIONS } from "../../../projects/[projectId]/_components/workspace-activity";
import type { AuditEventView } from "./audit-details";
import { auditTitle, readableValue } from "./audit-presentation";

/** Nouns read without an article: "delivered data", not "delivered a data". */
const MASS_NOUNS = new Set(["data", "settings", "access", "budget"]);

/**
 * What the actor did, as the project log words it: "updated a dataset". Known codes come from the project
 * log's phrases; others are read from their shape, or fall back to the activity's title.
 */
export function actionPhrase(item: AuditItem) {
  const known = ACTIONS[item.action];
  if (known) return known;
  // "run.decision_recorded" reads "recorded a run decision": the last word is the verb, the rest its object.
  const words = item.action.split(/[._]/).filter(Boolean);
  const verb = words.at(-1) ?? "";
  if (words.length > 1 && /^[a-z]+ed$/.test(verb)) {
    const thing = words.slice(0, -1).join(" ");
    if (MASS_NOUNS.has(words[0] ?? "")) return `${verb} ${thing}`;
    return `${verb} ${/^[aeiou]/.test(thing) ? "an" : "a"} ${thing}`;
  }
  const title = auditTitle(item);
  return title.charAt(0).toLowerCase() + title.slice(1);
}

const CATEGORY_OF: Record<string, string> = {
  run: "Research",
  decision: "Research",
  review: "Research",
  execution: "Research",
  approval: "Research",
  dataset: "Data",
  data: "Data",
  data_use: "Data",
  connection: "Data",
  file: "Data",
  user: "People",
  member: "People",
  platform_admin: "People",
  access: "People",
  project: "Projects",
  model: "Settings",
  integration: "Settings",
  settings: "Settings",
  budget: "Settings",
};

export function auditCategory(item: AuditItem) {
  return CATEGORY_OF[item.action.split(".")[0] ?? ""] ?? "Other";
}

/**
 * Names for the people and projects an event points at, from the first hundred users and projects.
 * An id the directory does not hold reads as its short form.
 */
export function useAuditDirectory(enabled: boolean) {
  const currentUser = useAppSelector(selectUser);
  const users = useUsersQuery({ limit: 100, offset: 0 }, { enabled });
  const projects = useProjectsQuery({ limit: 100, offset: 0, include_archived: true }, { enabled });
  // An admin is no member of most projects, so the project list leaves those out; the usage list names every one.
  const usage = useProjectUsageQuery({ limit: 100, offset: 0 }, { enabled });
  const userDirectory = new Map(users.data?.data.map((user) => [user.id, user]));
  const userNames = new Map(users.data?.data.map((user) => [user.id, user.display_name?.trim() || user.email]));
  if (currentUser) userNames.set(currentUser.id, currentUser.display_name?.trim() || currentUser.email);
  const projectNames = new Map(usage.data?.data.map((project) => [project.project_id, project.project_name]));
  for (const project of projects.data?.data ?? []) projectNames.set(project.id, project.name);
  const userName = (id: string) => userNames.get(id) ?? `User ${id.slice(0, 8)}`;
  const projectName = (id: string) => projectNames.get(id) ?? `Project ${id.slice(0, 8)}`;

  const subjectName = (item: AuditItem) => {
    if (item.resource_type === "user") return userName(item.resource_id);
    if (item.resource_type === "project") return projectName(item.resource_id);
    return `${readableValue(item.resource_type)} ${item.resource_id.slice(0, 8)}`;
  };

  const view = (item: AuditItem): AuditEventView => ({
    item,
    actor: item.actor_user_id ? userName(item.actor_user_id) : "System",
    actorEmail: item.actor_user_id
      ? (userDirectory.get(item.actor_user_id)?.email ??
        (currentUser?.id === item.actor_user_id ? currentUser.email : undefined))
      : undefined,
    subject: subjectName(item),
    subjectEmail: item.resource_type === "user" ? userDirectory.get(item.resource_id)?.email : undefined,
    project: item.project_id && item.resource_type !== "project" ? projectName(item.project_id) : undefined,
  });

  return { view, projects: projects.data?.data ?? [] };
}
