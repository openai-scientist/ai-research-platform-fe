import { cn } from "cn";
import { Clock, Crown } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { PROJECT_ROLE_LABELS } from "@/lib/auth/project-access";
import { ProjectRole } from "@/types/enums";

/** One colour per role, shared by the badge and by the role picker so a role looks the same everywhere. */
export const ROLE_CLASSNAMES: Record<ProjectRole, string> = {
  [ProjectRole.ProjectManager]: "bg-violet-500/10 text-violet-700 dark:text-violet-400",
  [ProjectRole.Researcher]: "bg-sky-500/10 text-sky-700 dark:text-sky-400",
  [ProjectRole.Reviewer]: "bg-teal-500/10 text-teal-700 dark:text-teal-400",
};

export function RoleBadge({ role, className }: { role: ProjectRole; className?: string }) {
  return (
    <Badge variant="outline" className={cn("h-6 border-transparent px-2.5", ROLE_CLASSNAMES[role], className)}>
      {PROJECT_ROLE_LABELS[role]}
    </Badge>
  );
}

export function YouBadge() {
  return (
    <Badge
      variant="outline"
      className="shrink-0 border-transparent bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
    >
      You
    </Badge>
  );
}

export function OwnerBadge() {
  return (
    <Badge
      variant="outline"
      className="shrink-0 gap-1 border-transparent bg-amber-500/10 text-amber-800 dark:text-amber-300"
    >
      <Crown aria-hidden="true" />
      Owner
    </Badge>
  );
}

/** An invitation that has not been answered yet; an expired one is red instead. */
export function PendingBadge({ children }: { children: React.ReactNode }) {
  return (
    <Badge variant="outline" className="gap-1 border-transparent bg-amber-500/10 text-amber-800 dark:text-amber-300">
      <Clock aria-hidden="true" />
      {children}
    </Badge>
  );
}
