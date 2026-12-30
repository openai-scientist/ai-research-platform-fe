import type { ReactNode } from "react";

/** Column names returned by the existing, permission-checked preview endpoint. */
export function DatasetPreviewColumns({ columns, note }: { columns: readonly string[]; note?: ReactNode }) {
  return (
    <section aria-label="Preview columns" className="flex flex-col gap-3">
      {note ?? (
        <p className="text-muted-foreground text-xs">
          Column names from the bounded dataset preview. Numeric, category and distinct summaries are unavailable.
        </p>
      )}
      <ul className="divide-y rounded-lg border">
        {columns.slice(0, 50).map((column, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: column positions identify duplicate or unnamed columns.
          <li key={index} className="break-all px-3 py-2 text-sm">
            {column || `Column ${index + 1}`}
          </li>
        ))}
      </ul>
    </section>
  );
}
