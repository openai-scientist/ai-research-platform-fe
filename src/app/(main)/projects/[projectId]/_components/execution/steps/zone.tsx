import type { ReactNode } from "react";

import { cn } from "cn";
import type { LucideIcon } from "lucide-react";

const TONES = {
  teal: "bg-teal-500/12 text-teal-700 dark:text-teal-300",
  sky: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
  violet: "bg-violet-500/12 text-violet-700 dark:text-violet-300",
  amber: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  muted: "bg-muted text-muted-foreground",
} as const;

/** One part of a long page, under its own heading and colour. */
export function Zone({
  icon: Icon,
  tone,
  title,
  note,
  children,
}: {
  icon: LucideIcon;
  tone: keyof typeof TONES;
  title: string;
  note: string;
  children: ReactNode;
}) {
  return (
    // with nothing inside there is nothing to head
    <section aria-label={title} className="flex min-w-0 flex-col gap-3 not-has-[[data-zone-body]>*]:hidden">
      <header className="flex items-center gap-3">
        <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg", TONES[tone])}>
          <Icon className="size-4.5" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="font-heading font-semibold text-base text-foreground leading-tight">{title}</h2>
          <p className="mt-0.5 text-muted-foreground text-xs leading-snug">{note}</p>
        </div>
      </header>
      <div data-zone-body className="flex min-w-0 flex-col gap-4">
        {children}
      </div>
    </section>
  );
}
