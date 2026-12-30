import type { deriveSealHoverPreview } from "./data-studio/sheet/sheet-model";
import { formatCount } from "./data-studio/workspace-model";

export function RowSplitPreview({ split, note }: { split: ReturnType<typeof deriveSealHoverPreview>; note: string }) {
  const { fraction } = split;
  return (
    <div className="flex flex-col gap-2 rounded-xl border bg-muted/35 p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-foreground text-sm">Row split preview</span>
        <span className="text-muted-foreground">{note}</span>
      </div>
      <div className="flex items-center justify-between gap-2 text-muted-foreground">
        <span>
          Explore{" "}
          <strong className="font-mono text-foreground tabular-nums">{Math.round((1 - fraction) * 100)}%</strong>
          {split.explorationRows !== null ? ` (~${formatCount(split.explorationRows)} rows)` : ""}
        </span>
        <span>
          Sealed holdout{" "}
          <strong className="font-mono text-foreground tabular-nums">{Math.round(fraction * 100)}%</strong>
          {split.confirmationRows !== null ? ` (~${formatCount(split.confirmationRows)} rows)` : ""}
        </span>
      </div>
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
        <div className="h-full bg-teal-500 transition-all" style={{ width: `${Math.round((1 - fraction) * 100)}%` }} />
        <div className="h-full bg-amber-500 transition-all" style={{ width: `${Math.round(fraction * 100)}%` }} />
      </div>
    </div>
  );
}
