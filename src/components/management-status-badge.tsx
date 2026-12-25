import { cn } from "cn";
import { CircleCheck, CircleDashed, CircleSlash, CircleX, Clock3, LoaderCircle, TriangleAlert } from "lucide-react";

import { Badge } from "@/components/ui/badge";

const tones = {
  success: { icon: CircleCheck, className: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300" },
  attention: { icon: Clock3, className: "bg-amber-500/15 text-amber-800 dark:text-amber-300" },
  active: { icon: LoaderCircle, className: "bg-sky-500/12 text-sky-700 dark:text-sky-300" },
  error: { icon: CircleX, className: "bg-destructive/10 text-destructive" },
  warning: { icon: TriangleAlert, className: "bg-amber-500/15 text-amber-800 dark:text-amber-300" },
  stopped: { icon: CircleSlash, className: "bg-muted text-muted-foreground" },
  neutral: { icon: CircleDashed, className: "bg-muted text-muted-foreground" },
};

const statusTones: Record<string, keyof typeof tones> = {
  active: "success",
  healthy: "success",
  completed: "success",
  validated: "success",
  supported: "success",
  running: "active",
  researching: "active",
  data_ready: "active",
  awaiting_review: "attention",
  needs_review: "attention",
  pending: "attention",
  queued: "attention",
  paused: "attention",
  invited: "attention",
  expired: "error",
  failed: "error",
  stopped: "stopped",
  cancelled: "stopped",
  canceled: "stopped",
  suspended: "error",
  unavailable: "error",
  budget_exceeded: "warning",
  inconclusive: "warning",
  degraded: "warning",
  warning: "warning",
};

export function ManagementStatusBadge({
  status,
  count,
  label,
}: {
  status: string;
  count?: number;
  /** Instead of the status's own name; the colour and icon stay the status's. */
  label?: string;
}) {
  const normalized = status.toLowerCase().replaceAll(" ", "_");
  const { icon: Icon, className } = tones[statusTones[normalized] ?? "neutral"];
  return (
    <Badge variant="outline" className={cn("gap-1 border-transparent", !label && "capitalize", className)}>
      <Icon />
      {label ?? (count === undefined ? status.replaceAll("_", " ") : `${status.replaceAll("_", " ")}: ${count}`)}
    </Badge>
  );
}
