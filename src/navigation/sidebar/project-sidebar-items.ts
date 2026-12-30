import {
  BookOpenText,
  Database,
  FileText,
  FlaskConical,
  History,
  LayoutDashboard,
  Lightbulb,
  Play,
  Plug,
  Settings,
  Table2,
  Telescope,
  Users,
} from "lucide-react";

import { projectRefOf } from "@/lib/projects/project-ref";
import { projectUrl } from "@/lib/projects/project-url";
import { ProjectRole } from "@/types/enums";

import type { NavGroup } from "./sidebar-items";

/** From the top: where the project stands, what the research draws on, the research from first look to report, its settings. */
export function getProjectSidebarItems(projectId: string, role: ProjectRole | null): NavGroup[] {
  const baseUrl = projectUrl(projectRefOf(projectId));

  return [
    {
      id: 1,
      items: [{ id: "project-overview", title: "Overview", url: baseUrl, icon: LayoutDashboard }],
    },
    {
      id: 2,
      label: "SOURCES",
      items: [
        { id: "project-datasets", title: "Datasets", url: `${baseUrl}/datasets`, icon: Table2, activeMatch: "prefix" },
        { id: "project-files", title: "Documents", url: `${baseUrl}/files`, icon: FileText, activeMatch: "prefix" },
        {
          id: "project-connections",
          title: "Data connections",
          url: `${baseUrl}/connections`,
          icon: Plug,
          activeMatch: "prefix",
        },
      ],
    },
    {
      id: 3,
      label: "RESEARCH",
      items: [
        { id: "project-explore", title: "Explore", url: `${baseUrl}/explore`, icon: Telescope, activeMatch: "prefix" },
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
        { id: "project-design", title: "Design", url: `${baseUrl}/design`, icon: FlaskConical, activeMatch: "prefix" },
        { id: "project-execution", title: "Execution", url: `${baseUrl}/execution`, icon: Play, activeMatch: "prefix" },
        {
          id: "project-report",
          title: "Research report",
          url: `${baseUrl}/report`,
          icon: BookOpenText,
          activeMatch: "prefix",
        },
      ],
    },
    {
      id: 4,
      label: "PROJECT",
      items: [
        // A Project Manager has the members and the log in Settings; a Researcher has them as pages of their own.
        ...(role === ProjectRole.ProjectManager
          ? [{ id: "project-settings", title: "Settings", url: `${baseUrl}/settings`, icon: Settings }]
          : [{ id: "project-members", title: "Members", url: `${baseUrl}/members`, icon: Users }]),
        ...(role === ProjectRole.Researcher
          ? [{ id: "project-activity", title: "Activity", url: `${baseUrl}/activity`, icon: History }]
          : []),
      ],
    },
  ];
}
