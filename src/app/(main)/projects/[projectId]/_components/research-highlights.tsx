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
  Completed: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  Validated: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  Running: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
  Validating: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
  Failed: "bg-destructive/10 text-destructive",
  Rejected: "bg-destructive/10 text-destructive",
};

const severityOrder: WarningSeverity[] = ["Blocking", "Warning", "Info"];

const severityStyles: Record<WarningSeverity, { className: string; icon: typeof Info }> = {
  Blocking: { className: "bg-destructive/10 text-destructive", icon: OctagonAlert },
  Warning: { className: "bg-amber-500/15 text-amber-800 dark:text-amber-300", icon: CircleAlert },
  Info: { className: "bg-sky-500/12 text-sky-700 dark:text-sky-300", icon: Info },
};

function StateBadge({ label, waits }: { readonly label: string; readonly waits?: boolean }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "shrink-0 border-transparent bg-muted text-muted-foreground",
        waits ? "bg-amber-500/15 text-amber-800 dark:text-amber-300" : stateClassNames[label],
      )}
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
  allHref,
  experiments,
}: {
  readonly allHref: string;
  readonly experiments: ProjectDashboard["recentExperiments"];
}) {
  return (
    <SectionCard title="Recent runs" action={<ViewAllLink href={allHref} />} className="h-full">
      {experiments.length === 0 && <p className="text-muted-foreground text-sm">No runs yet.</p>}
      <ul className="divide-y">
        {experiments.slice(0, MAX_ITEMS).map((experiment) => (
          <HighlightRow
            key={experiment.id}
            title={experiment.title}
            href={experiment.href}
            meta={experiment.method ? `${experiment.method} · ${experiment.updatedAt}` : experiment.updatedAt}
            badge={<StateBadge label={experiment.state} waits={experiment.waits} />}
          />
        ))}
      </ul>
    </SectionCard>
  );
}

export function WarningsCard({
  allHref,
  baseUrl,
  checking,
  warnings,
}: {
  readonly allHref: string;
  readonly baseUrl: string;
  /** Whether a run waits for an answer is still being read, so nothing can be called on track yet. */
  readonly checking: boolean;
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
      action={hidden > 0 ? <ViewAllLink href={allHref} /> : undefined}
      contentClassName="flex flex-1 flex-col"
    >
      {sortedWarnings.length === 0 && checking ? (
        <p role="status" className="text-muted-foreground text-sm">
          Checking your runs…
        </p>
      ) : sortedWarnings.length === 0 ? (
        <div className="flex items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
            <CircleCheck className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="font-medium text-sm">All runs are on track</p>
            <p className="text-muted-foreground text-xs">
              No run or handoff waits for someone, and the latest run did not fail.
            </p>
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
