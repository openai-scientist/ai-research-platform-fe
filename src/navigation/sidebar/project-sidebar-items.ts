import {
  Database,
  FileText,
  FlaskConical,
  History,
  LayoutDashboard,
  Lightbulb,
  Play,
  Plug,
  Settings,
  Telescope,
  Users,
  Workflow,
} from "lucide-react";

import { projectRefOf } from "@/lib/projects/project-ref";
import { projectUrl } from "@/lib/projects/project-url";
import { ProjectRole } from "@/types/enums";

import type { NavGroup, NavMainLinkItem } from "./sidebar-items";

export const PROJECT_RESEARCH_GROUP_ID = 2;

export function getProjectSidebarItems(projectId: string): NavGroup[] {
  const baseUrl = projectUrl(projectRefOf(projectId));

  return [
    {
      id: 1,
      items: [{ id: "project-overview", title: "Overview", url: baseUrl, icon: LayoutDashboard }],
    },
    {
      id: PROJECT_RESEARCH_GROUP_ID,
      label: "RESEARCH",
      items: [
        // The route keeps its old name so existing links still work.
        {
          id: "project-experiments",
          title: "Research flow",
          url: `${baseUrl}/experiments`,
          icon: Workflow,
          activeMatch: "prefix",
        },
        {
          id: "project-explore",
          title: "Explore",
          url: `${baseUrl}/explore`,
          icon: Telescope,
          activeMatch: "prefix",
        },
        {
          id: "project-data",
          title: "Data preparation",
          url: `${baseUrl}/dataset`,
          icon: Database,
          activeMatch: "prefix",
        },
        {
          id: "project-hypothesis",
          title: "Hypothesis",
          url: `${baseUrl}/hypothesis`,
          icon: Lightbulb,
          activeMatch: "prefix",
        },
        {
          id: "project-design",
          title: "Design",
          url: `${baseUrl}/design`,
          icon: FlaskConical,
          activeMatch: "prefix",
        },
        {
          id: "project-execution",
          title: "Execution",
          url: `${baseUrl}/execution`,
          icon: Play,
          activeMatch: "prefix",
        },
      ],
    },
    {
      id: 3,
      label: "LIBRARY",
      items: [
        {
          id: "project-datasets",
          title: "Datasets",
          url: `${baseUrl}/datasets`,
          icon: Database,
          activeMatch: "prefix",
        },
        {
          id: "project-connections",
          title: "Data Connections",
          url: `${baseUrl}/connections`,
          icon: Plug,
          activeMatch: "prefix",
        },
        { id: "project-files", title: "Documents", url: `${baseUrl}/files`, icon: FileText, activeMatch: "prefix" },
      ],
    },
  ];
}

export function getProjectFooterItems(projectId: string, role: ProjectRole | null): NavMainLinkItem[] {
  const baseUrl = projectUrl(projectRefOf(projectId));

  return [
    ...(role === ProjectRole.ProjectManager
      ? [{ id: "project-settings", title: "Settings", url: `${baseUrl}/settings`, icon: Settings }]
      : [{ id: "project-members", title: "Members", url: `${baseUrl}/members`, icon: Users }]),
    // A Project Manager reads the log in Settings; a Researcher has it as a page of its own.
    ...(role === ProjectRole.Researcher
      ? [{ id: "project-activity", title: "Activity", url: `${baseUrl}/activity`, icon: History }]
      : []),
  ];
}
