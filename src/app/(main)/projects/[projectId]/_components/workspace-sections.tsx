import { Eye } from "lucide-react";

import { Badge } from "@/components/ui/badge";

/** The project pages reached by `/projects/[projectId]/[section]`, with the heading each one opens with. */
export const WORKSPACE_SECTIONS: Record<
  string,
  { title: string; description: string; readOnlyDescription?: string; managerOnly?: boolean }
> = {
  connections: {
    title: "Data Connections",
    description: "Connect the places your research data lives, then import the tables and sheets you need.",
    readOnlyDescription: "The data connections this project reads from.",
  },
  datasets: {
    title: "Datasets",
    description:
      "Upload files or import from your data connections. Each dataset keeps its versions for research runs.",
    readOnlyDescription:
      "Browse and download the project's datasets. Each dataset keeps its versions for research runs.",
  },
  files: {
    title: "Documents",
    description: "Share reference documents with this project: PDF, Word, text, Markdown, CSV or Excel.",
    readOnlyDescription: "Preview and download the reference documents shared with this project.",
  },
  activity: {
    title: "Activity",
    description: "Everything recorded in this project, newest first.",
  },
  design: {
    title: "Design",
    description:
      "Plan each experiment before it runs: what is tested, on which rows, and when you will call the result. " +
      "The Project Manager approves each plan before Execution runs it.",
    readOnlyDescription: "Read the project's experiment plans, their history and what each one commits to.",
  },
  experiments: {
    title: "Research flow",
    description:
      "One guided run takes a question from its scope to a set of hypotheses. To work on a single stage, open it in the menu, such as Data preparation or Hypothesis.",
    readOnlyDescription: "Follow the project's research runs and read their results.",
  },
  members: {
    title: "Members",
    description: "See who has access to this workspace and what role they play.",
  },
  settings: {
    title: "Settings",
    description: "Manage the project, how its research runs, what it spends, and what it tells you.",
    managerOnly: true,
  },
};

/** `readOnly` is for a person who cannot change the page: a Reviewer, or anyone in an archived project. */
export function SectionHeader({ section, readOnly = false }: { section: string; readOnly?: boolean }) {
  const config = WORKSPACE_SECTIONS[section];
  const description = readOnly ? (config.readOnlyDescription ?? config.description) : config.description;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className="font-heading text-3xl tracking-tight">{config.title}</h1>
        {readOnly && (
          <Badge variant="outline" className="gap-1">
            <Eye data-icon="inline-start" />
            Read-only
          </Badge>
        )}
      </div>
      <p className="max-w-3xl text-muted-foreground text-sm">{description}</p>
    </div>
  );
}
