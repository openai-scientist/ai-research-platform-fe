import Link from "next/link";

import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { projectUrl } from "@/lib/projects/project-url";
import { ProjectRole } from "@/types/enums";

/** Why a completed project offers no new run, and who can change that. */
export function CompletedProjectNote({ project }: { project: ProjectItem }) {
  return (
    <p className="rounded-xl border border-border/80 border-dashed px-4 py-3 text-muted-foreground text-sm">
      This project is completed. Runs that are still open can be finished, but a new one needs the project reopened.{" "}
      {project.my_role === ProjectRole.ProjectManager ? (
        <Link href={projectUrl(project, "/settings")} className="text-foreground underline underline-offset-4">
          Reopen it in Settings
        </Link>
      ) : (
        "Ask the Project Manager to reopen it."
      )}
    </p>
  );
}
