import { cn } from "cn";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PROJECT_STATUS_LABELS } from "@/lib/projects/project-status";
import { ProjectStatus } from "@/types/enums";

export const PROJECT_STATUS_DOT_CLASSES: Record<ProjectStatus, string> = {
  [ProjectStatus.NeedsReview]: "bg-amber-500",
  [ProjectStatus.Researching]: "bg-violet-500",
  [ProjectStatus.DataReady]: "bg-sky-500",
  [ProjectStatus.Completed]: "bg-emerald-500",
  [ProjectStatus.Draft]: "bg-muted-foreground/60",
  [ProjectStatus.Archived]: "bg-slate-400 dark:bg-slate-500",
};

const RING_STYLE: Record<ProjectStatus, { colorClass: string; progress: number }> = {
  [ProjectStatus.Draft]: { colorClass: "text-muted-foreground/60", progress: 15 },
  [ProjectStatus.DataReady]: { colorClass: "text-sky-500", progress: 40 },
  [ProjectStatus.Researching]: { colorClass: "text-violet-500", progress: 65 },
  [ProjectStatus.NeedsReview]: { colorClass: "text-amber-500", progress: 80 },
  [ProjectStatus.Completed]: { colorClass: "text-emerald-500", progress: 100 },
  [ProjectStatus.Archived]: { colorClass: "text-slate-400 dark:text-slate-500", progress: 100 },
};

const RADIUS = 9;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

function StatusGlyph({ status }: { readonly status: ProjectStatus }) {
  switch (status) {
    case ProjectStatus.Completed:
      return (
        <path
          d="M8.5 12.2l2.2 2.2 4.8-4.8"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    case ProjectStatus.NeedsReview:
      return (
        <path d="M12 8.4v4.1M12 15.5h.01" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      );
    case ProjectStatus.Archived:
      return <path d="M9 12h6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />;
    default:
      return <circle cx="12" cy="12" r="2.2" fill="currentColor" />;
  }
}

export function ProjectStatusRing({
  status,
  className,
}: {
  readonly status: ProjectStatus;
  readonly className?: string;
}) {
  const { colorClass, progress } = RING_STYLE[status];
  const label = PROJECT_STATUS_LABELS[status];
  const dashOffset = CIRCUMFERENCE * (1 - progress / 100);

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          role="img"
          aria-label={`Status: ${label}`}
          className={cn("inline-flex size-6 shrink-0 items-center justify-center", colorClass, className)}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
            <circle
              cx="12"
              cy="12"
              r={RADIUS}
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.18"
              strokeWidth="1.75"
            />
            <circle
              cx="12"
              cy="12"
              r={RADIUS}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeDasharray={CIRCUMFERENCE}
              strokeDashoffset={dashOffset}
              strokeLinecap="round"
              transform="rotate(-90 12 12)"
            />
            <StatusGlyph status={status} />
          </svg>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" className="text-xs">
        {label}
      </TooltipContent>
    </Tooltip>
  );
}
