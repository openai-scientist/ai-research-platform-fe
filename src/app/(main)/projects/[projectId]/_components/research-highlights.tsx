import type { ReactNode } from "react";

import Link from "next/link";

import { cn } from "cn";
import { ArrowRight, ChevronRight, CircleAlert, CircleCheck, Info, OctagonAlert } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import { SectionCard } from "../../../admin/_components/admin-primitives";
import type { ProjectDashboard, WarningSeverity } from "./project-dashboard-data";

const MAX_ITEMS = 3;

const stateClassNames: Record<string, string> = {
  Completed: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  Validated: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  Running: "bg-blue-500/10 text-blue-700 dark:text-blue-400",
  Validating: "bg-blue-500/10 text-blue-700 dark:text-blue-400",
  "Needs Review": "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  Failed: "bg-destructive/10 text-destructive",
  Rejected: "bg-destructive/10 text-destructive",
};

const severityOrder: WarningSeverity[] = ["Blocking", "Warning", "Info"];

const severityStyles: Record<WarningSeverity, { className: string; icon: typeof Info }> = {
  Blocking: { className: "bg-destructive/10 text-destructive", icon: OctagonAlert },
  Warning: { className: "bg-amber-500/10 text-amber-700 dark:text-amber-400", icon: CircleAlert },
  Info: { className: "bg-blue-500/10 text-blue-700 dark:text-blue-400", icon: Info },
};

function StateBadge({ label }: { readonly label: string }) {
  return (
    <Badge
      variant="outline"
      className={cn("shrink-0 border-transparent bg-muted text-muted-foreground", stateClassNames[label])}
    >
      {label}
    </Badge>
  );
}

function ViewAllLink({ href }: { readonly href: string }) {
  return (
    <Button asChild variant="ghost" size="sm">
      <Link prefetch={false} href={href}>
        View all
        <ArrowRight data-icon="inline-end" />
      </Link>
    </Button>
  );
}

function HighlightRow({
  badge,
  href,
  meta,
  title,
}: {
  readonly badge: ReactNode;
  readonly href?: string;
  readonly meta: string;
  readonly title: string;
}) {
  const content = (
    <>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium text-sm" title={title}>
          {title}
        </p>
        <p className="text-muted-foreground text-xs">{meta}</p>
      </div>
      {badge}
    </>
  );
  return (
    <li className="py-1 first:pt-0 last:pb-0">
      {href ? (
        <Link
          prefetch={false}
          href={href}
          className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {content}
        </Link>
      ) : (
        <div className="flex items-center gap-3 py-2">{content}</div>
      )}
    </li>
  );
}

export function RecentExperimentsCard({
  baseUrl,
  experiments,
}: {
  readonly baseUrl: string;
  readonly experiments: ProjectDashboard["recentExperiments"];
}) {
  return (
    <SectionCard title="Recent experiments" action={<ViewAllLink href={`${baseUrl}/experiments`} />} className="h-full">
      {experiments.length === 0 && <p className="text-muted-foreground text-sm">No runs yet.</p>}
      <ul className="divide-y">
        {experiments.slice(0, MAX_ITEMS).map((experiment) => (
          <HighlightRow
            key={experiment.id}
            title={experiment.title}
            href={experiment.href}
            meta={`${experiment.id.length > 12 ? `Run ${experiment.id.slice(0, 8)}` : experiment.id} · ${experiment.updatedAt}`}
            badge={<StateBadge label={experiment.state} />}
          />
        ))}
      </ul>
    </SectionCard>
  );
}

export function WarningsCard({
  baseUrl,
  warnings,
}: {
  readonly baseUrl: string;
  readonly warnings: ProjectDashboard["warnings"];
}) {
  const allWarnings = [...warnings].sort(
    (a, b) => severityOrder.indexOf(a.severity) - severityOrder.indexOf(b.severity),
  );
  // Few rows keep the column beside "Current research" level with it; the rest are one click away.
  const sortedWarnings = allWarnings.slice(0, MAX_ITEMS);
  const hidden = allWarnings.length - sortedWarnings.length;

  return (
    <SectionCard
      title="Needs attention"
      description={warnings.length === 0 ? undefined : `${warnings.length} to look at`}
      action={hidden > 0 ? <ViewAllLink href={`${baseUrl}/experiments`} /> : undefined}
      contentClassName="flex flex-1 flex-col"
    >
      {sortedWarnings.length === 0 ? (
        <div className="flex items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <CircleCheck className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="font-medium text-sm">All runs are on track</p>
            <p className="text-muted-foreground text-xs">None is paused, waiting for a review or failing.</p>
          </div>
        </div>
      ) : (
        <ul className="-mx-2 flex flex-col gap-1">
          {sortedWarnings.map((warning) => {
            const { className, icon: Icon } = severityStyles[warning.severity];

            return (
              <li key={`${warning.source}-${warning.title}`}>
                <Link
                  prefetch={false}
                  href={warning.href ?? `${baseUrl}/${warning.section}`}
                  className="group flex items-center gap-3 rounded-lg p-2 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", className)}>
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-sm">
                      <span className="sr-only">{warning.severity}: </span>
                      {warning.title}
                    </span>
                    <span className="block truncate text-muted-foreground text-xs">
                      {warning.source} · {warning.detail}
                    </span>
                  </span>
                  <ChevronRight
                    className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </SectionCard>
  );
}
