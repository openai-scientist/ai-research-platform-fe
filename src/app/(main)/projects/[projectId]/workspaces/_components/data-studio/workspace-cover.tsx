import { cn } from "cn";
import { Database } from "lucide-react";

import type { ColumnProfile } from "@/lib/api/services/fetch-data-ask";

const MAX_BARS = 24;

/**
 * Cover drawn from the workspace's own data profile: one bar per column, as tall as the column's share of missing
 * values. Only real values are drawn; without a profile the cover is a neutral placeholder.
 */
export function WorkspaceCover({
  profile,
  className,
  compact = false,
}: {
  profile: readonly ColumnProfile[] | null;
  className?: string;
  compact?: boolean;
}) {
  const columns = (profile ?? []).filter((column) => column.missing !== null).slice(0, MAX_BARS);
  if (columns.length === 0) {
    return (
      <div
        aria-hidden
        className={cn("grid place-items-center bg-muted/60 text-muted-foreground", className)}
        data-cover="placeholder"
      >
        <Database className={compact ? "size-4" : "size-8"} />
      </div>
    );
  }
  const peak = Math.max(...columns.map((column) => column.missing ?? 0), 0.01);
  const gap = compact ? 1 : 3;
  const width = columns.length * (compact ? 4 : 10) + (columns.length - 1) * gap;
  const unit = compact ? 4 : 10;
  const height = compact ? 20 : 56;
  return (
    <div
      role="img"
      aria-label={`Missing values by column for ${columns.length} columns`}
      className={cn("grid place-items-center bg-muted/60 text-muted-foreground", className)}
      data-cover="profile"
    >
      <svg viewBox={`0 0 ${width} ${height}`} className="h-3/5 w-4/5" preserveAspectRatio="none" aria-hidden>
        {columns.map((column, index) => {
          const share = column.missing ?? 0;
          const bar = Math.max(2, (share / peak) * (height - 2));
          return (
            <rect
              key={column.name}
              x={index * (unit + gap)}
              y={height - bar}
              width={unit}
              height={bar}
              rx={compact ? 0.5 : 1.5}
              className={share === peak ? "fill-foreground" : "fill-current opacity-45"}
            />
          );
        })}
      </svg>
    </div>
  );
}
