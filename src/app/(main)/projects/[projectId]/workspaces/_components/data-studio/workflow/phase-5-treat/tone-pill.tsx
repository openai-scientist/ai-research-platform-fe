import type { ReactNode } from "react";

import { cn } from "cn";

import { TONE_CLASS, type Tone } from "./treat-model";

/** Status pill in the Research-run language: emerald done, sky working, amber needs you, destructive error. */
export function TonePill({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 font-medium text-xs",
        TONE_CLASS[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
