import type { ReactNode } from "react";

/** A part of a step under the hypothesis it belongs to; with no tag there is nothing to tell apart. */
export function HypothesisGroup({ tag, title, children }: { tag: string | null; title: string; children: ReactNode }) {
  if (!tag) return children;
  return (
    <section aria-label={`${tag}: ${title}`} className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 items-start gap-2.5 border-teal-600/65 border-l-2 pl-3 dark:border-teal-400/65">
        <span className="mt-0.5 shrink-0 rounded-md bg-foreground px-1.5 py-0.5 font-mono font-semibold text-[11px] text-background">
          {tag}
        </span>
        <h3 className="line-clamp-2 min-w-0 break-words font-medium text-foreground text-sm leading-snug" title={title}>
          {title}
        </h3>
      </div>
      {children}
    </section>
  );
}
