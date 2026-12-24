import type { ReactNode } from "react";

/** A part of a step under the hypothesis it belongs to; with no tag there is nothing to tell apart. */
export function HypothesisGroup({ tag, title, children }: { tag: string | null; title: string; children: ReactNode }) {
  if (!tag) return children;
  return (
    <section aria-label={`${tag}: ${title}`} className="flex min-w-0 flex-col gap-3">
      <h3 className="flex min-w-0 items-baseline gap-2 text-sm">
        <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 font-semibold text-xs">{tag}</span>
        <span className="line-clamp-2 min-w-0 break-words text-muted-foreground" title={title}>
          {title}
        </span>
      </h3>
      {children}
    </section>
  );
}
