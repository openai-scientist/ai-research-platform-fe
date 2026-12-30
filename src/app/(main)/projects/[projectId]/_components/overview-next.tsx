import Link from "next/link";

import { cn } from "cn";
import { ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { NEXT_STEP, type NextStep } from "./manager-dashboard-data";

/** More than these are one click away, in Needs you. */
const ROWS = 3;

/** What to do now, with the button that does it; under it what else waits, the reader's own first. */
export function OverviewNext({
  lead,
  others,
  checking,
  allHref,
}: {
  readonly lead: NextStep;
  readonly others: readonly NextStep[];
  /** Whether something waits for an answer is still being read. */
  readonly checking: boolean;
  readonly allHref: string;
}) {
  if (checking) return <Skeleton className="h-32 w-full rounded-xl" />;
  const shown = others.slice(0, ROWS);
  return (
    <section
      aria-label="What to do next"
      className={cn(
        "overflow-hidden rounded-xl bg-card ring-1",
        lead.tone === "amber" && "ring-amber-500/40",
        lead.tone === "rose" && "ring-rose-500/40",
        lead.tone === "muted" && "ring-foreground/10",
      )}
    >
      <div
        className={cn(
          "flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:gap-8",
          lead.tone === "amber" && "bg-amber-500/8",
          lead.tone === "rose" && "bg-rose-500/8",
        )}
      >
        <div className="flex min-w-0 flex-col gap-1.5">
          <p
            className={cn(
              "font-medium text-xs",
              lead.tone === "amber" && "text-amber-800 dark:text-amber-300",
              lead.tone === "rose" && "text-rose-700 dark:text-rose-300",
              lead.tone === "muted" && "text-muted-foreground",
            )}
          >
            {lead.state} <span className="font-normal text-muted-foreground">· {lead.source}</span>
          </p>
          <p
            className="font-(family-name:--font-lora) line-clamp-2 text-xl leading-snug [overflow-wrap:anywhere]"
            title={lead.about}
          >
            {lead.about}
          </p>
        </div>
        <Button
          asChild
          // what waits for someone else is only looked at
          variant={lead.tone === "muted" && lead.state !== NEXT_STEP ? "outline" : "default"}
          className="shrink-0 self-end sm:self-auto"
        >
          <Link prefetch={false} href={lead.href}>
            {lead.action}
            <ArrowRight data-icon="inline-end" />
          </Link>
        </Button>
      </div>
      {shown.length > 0 && (
        <ul className="divide-y border-t">
          {shown.map((step) => (
            <li key={step.id}>
              <Link
                prefetch={false}
                href={step.href}
                className="group flex min-w-0 items-center gap-3 px-5 py-3 text-sm outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/50"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-2 shrink-0 rounded-full",
                    step.tone === "amber" && "bg-amber-500",
                    step.tone === "rose" && "bg-rose-500",
                    step.tone === "muted" && "bg-muted-foreground/40",
                  )}
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{step.about}</span>
                  <span className="truncate text-muted-foreground text-xs">
                    {step.state} · {step.source}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-muted-foreground text-xs group-hover:text-foreground">
                  <span className="max-sm:sr-only">{step.action}</span>
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </span>
              </Link>
            </li>
          ))}
          {others.length > shown.length && (
            <li>
              <Link
                prefetch={false}
                href={allHref}
                className="block px-5 py-2.5 text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:bg-muted/50"
              >
                {others.length - shown.length} more in Needs you
              </Link>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
