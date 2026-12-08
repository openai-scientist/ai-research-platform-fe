import {
  Database,
  FileText,
  History,
  LayoutDashboard,
  MessageSquareText,
  Plug,
  Settings,
  Users,
  Workflow,
} from "lucide-react";

import { ProjectRole } from "@/types/enums";

import type { NavGroup } from "./sidebar-items";

export function getProjectSidebarItems(projectId: string, role: ProjectRole | null): NavGroup[] {
  const baseUrl = `/projects/${projectId}`;

  return [
    {
      id: 1,
      items: [{ id: "project-overview", title: "Overview", url: baseUrl, icon: LayoutDashboard }],
    },
    {
      id: 2,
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
          id: "project-ask-data",
          title: "Ask your data",
          url: `${baseUrl}/ask-data`,
          icon: MessageSquareText,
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
    {
      id: 4,
      label: "PROJECT",
      items: [
        ...(role === ProjectRole.ProjectManager
          ? [{ id: "project-settings", title: "Settings", url: `${baseUrl}/settings`, icon: Settings }]
          : [{ id: "project-members", title: "Members", url: `${baseUrl}/members`, icon: Users }]),
        // A Project Manager reads the log in Settings; a Researcher has it as a page of its own.
        ...(role === ProjectRole.Researcher
          ? [{ id: "project-activity", title: "Activity", url: `${baseUrl}/activity`, icon: History }]
          : []),
      ],
    },
  ];
}
