"use client";

import { cn } from "cn";
import { ChartColumnBig } from "lucide-react";

/**
 * Consistent Data Formulator agent avatar used everywhere the assistant speaks
 * (entry empty state, chat replies, conversation rail nodes, and loading state).
 */
export function ExploreAgentAvatar({ size = "sm", className }: { size?: "xs" | "sm" | "lg"; className?: string }) {
  let boxClasses = "size-6 rounded-md";
  let iconClasses = "size-3.5";
  if (size === "xs") {
    boxClasses = "size-5 rounded-md";
    iconClasses = "size-3";
  } else if (size === "lg") {
    boxClasses = "size-11 rounded-xl";
    iconClasses = "size-5";
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 place-items-center bg-sky-500/12 text-sky-600 ring-1 ring-sky-500/25 dark:bg-sky-400/12 dark:text-sky-400 dark:ring-sky-400/25",
        boxClasses,
        className,
      )}
    >
      <ChartColumnBig className={iconClasses} />
    </span>
  );
}
