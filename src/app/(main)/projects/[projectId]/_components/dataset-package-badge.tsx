import { cn } from "cn";
import { Package } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type { PackageResourceRole } from "@/lib/api/services/dataset-package-schemas";

export const RESOURCE_ROLE_META: Record<
  PackageResourceRole,
  { label: string; description: string; badgeClassName: string }
> = {
  primary: {
    label: "Primary",
    description: "Main table that studies and analyses read.",
    badgeClassName: "border-sky-500/40 bg-sky-500/10 text-sky-900 dark:text-sky-200",
  },
  stack: {
    label: "Stack",
    description: "Same columns as primary; rows are appended underneath.",
    badgeClassName: "border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200",
  },
  lookup: {
    label: "Lookup",
    description: "Reference table joined onto primary by a shared key column.",
    badgeClassName: "border-violet-500/40 bg-violet-500/10 text-violet-900 dark:text-violet-200",
  },
  aside: {
    label: "Aside",
    description: "Kept and described in the package (codebooks, notes, extras), not combined.",
    badgeClassName: "border-border bg-muted/60 text-muted-foreground",
  },
};

/** Compact badge shown on dataset lists, version history, and detail headings for package versions. */
export function PackageBadge({ count, className }: { count: number | null; className?: string }) {
  const label = count !== null && count > 0 ? `Package · ${count} ${count === 1 ? "file" : "files"}` : "Package";
  return (
    <Badge
      variant="secondary"
      className={cn("shrink-0 gap-1 font-normal tabular-nums", className)}
      title="Frictionless Data Package"
    >
      <Package data-icon="inline-start" aria-hidden="true" />
      {label}
    </Badge>
  );
}

/** Semantic pill for a resource's role inside a Data Package. */
export function ResourceRoleBadge({ role, className }: { role: PackageResourceRole; className?: string }) {
  const meta = RESOURCE_ROLE_META[role];
  return (
    <Badge variant="outline" className={cn("shrink-0 font-normal", meta.badgeClassName, className)}>
      {meta.label}
    </Badge>
  );
}
