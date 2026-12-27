import { notFound, redirect } from "next/navigation";

import type { Metadata } from "next";

import { getProjectAccess } from "@/lib/auth/project-access";
import { getAuthenticatedUser, loginAddress } from "@/server/auth";
import { getWorkspaceProject } from "@/server/projects";

import { StudyReportPage } from "../_components/study-report-page";

export const metadata: Metadata = { title: "Research report" };

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string; study: string }>;
  searchParams: Promise<{ result?: string | string[] }>;
}) {
  const { projectId, study } = await params;
  const { result } = await searchParams;
  const user = await getAuthenticatedUser(projectId);
  if (!user) redirect(await loginAddress());
  const project = await getWorkspaceProject(projectId);
  if (!project) notFound();
  if (!getProjectAccess(project.my_role, project.status).canRead) redirect("/projects");

  return (
    <StudyReportPage
      project={project}
      segment={decodeURIComponent(study)}
      result={typeof result === "string" ? result : null}
    />
  );
}
