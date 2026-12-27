import type { ReactNode } from "react";

/** What happens now, in one sentence, over the picture of it. */
export function Scene({ now, aside, children }: { now: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <p
          className="min-w-0 text-balance font-heading font-semibold text-[15px] text-foreground leading-snug"
          aria-live="polite"
        >
          {now}
        </p>
        {aside}
      </div>
      {children}
    </div>
  );
}
