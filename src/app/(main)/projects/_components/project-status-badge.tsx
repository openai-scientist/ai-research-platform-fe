import { cn } from "cn";
import {
  Archive,
  CircleCheck,
  CircleDashed,
  ClipboardCheck,
  Database,
  FlaskConical,
  type LucideIcon,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { PROJECT_STATUS_LABELS } from "@/lib/projects/project-status";
import { ProjectStatus } from "@/types/enums";

const statusClassNames: Record<ProjectStatus, string> = {
  [ProjectStatus.Draft]: "bg-muted text-muted-foreground",
  [ProjectStatus.DataReady]: "bg-sky-500/10 text-sky-700 dark:text-sky-400",
  [ProjectStatus.Researching]: "bg-violet-500/10 text-violet-700 dark:text-violet-400",
  [ProjectStatus.NeedsReview]: "bg-amber-500/10 text-amber-800 dark:text-amber-300",
  [ProjectStatus.Completed]: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  [ProjectStatus.Archived]: "bg-slate-500/10 text-slate-600 dark:text-slate-400",
};

// An icon with each state, so the state does not rest on its colour alone.
const statusIcons: Record<ProjectStatus, LucideIcon> = {
  [ProjectStatus.Draft]: CircleDashed,
  [ProjectStatus.DataReady]: Database,
  [ProjectStatus.Researching]: FlaskConical,
  [ProjectStatus.NeedsReview]: ClipboardCheck,
  [ProjectStatus.Completed]: CircleCheck,
  [ProjectStatus.Archived]: Archive,
};

export function ProjectStatusBadge({ status }: { readonly status: ProjectStatus }) {
  const Icon = statusIcons[status];
  return (
    <Badge variant="outline" className={cn("gap-1 border-transparent", statusClassNames[status])}>
      <Icon aria-hidden="true" />
      {PROJECT_STATUS_LABELS[status]}
    </Badge>
  );
}
