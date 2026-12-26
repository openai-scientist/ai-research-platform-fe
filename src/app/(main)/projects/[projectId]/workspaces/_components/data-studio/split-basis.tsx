import { formatCount } from "./workspace-model";

/** The split is drawn on the rows as they came in; said where it stands beside a cleaned table with other rows. */
export function SplitBasis({
  split,
  rows,
}: {
  split: { exploration: number; confirmation: number } | null | undefined;
  /** The rows of the table shown beside it. */
  rows: number | null | undefined;
}) {
  if (!split || !rows) return null;
  const counted = split.exploration + split.confirmation;
  if (counted <= rows) return null;
  const removed = counted - rows;
  return (
    <span className="block font-sans text-muted-foreground text-xs">
      Counted on the {formatCount(counted)} rows before cleaning, which then removed {formatCount(removed)}.
    </span>
  );
}
