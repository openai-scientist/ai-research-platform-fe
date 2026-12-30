import type { DatasetVersionItem } from "@/lib/api/services/fetch-datasets";

const number = new Intl.NumberFormat("en-US");

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/**
 * What the upload changed in order to read the file, in plain sentences: columns that were given a name, rows
 * with missing cells and an unusual text encoding. The file itself is kept as it was sent.
 */
export function fileReadingNotes(version: Pick<DatasetVersionItem, "exceptions" | "column_names">): string[] {
  const found = record(version.exceptions);
  const notes: string[] = [];
  for (const [name, given] of Object.entries(record(found.renamed_columns))) {
    const place = version.column_names.indexOf(name) + 1;
    const column = place > 0 ? `Column ${place}` : "A column";
    notes.push(
      typeof given === "string" && given
        ? `${column} is called “${given}” in the file, a name another column already has. It is shown as “${name}”.`
        : `${column} has no name in the file. It is shown as “${name}”.`,
    );
  }
  const short = record(found.short_rows).rows;
  if (typeof short === "number" && short > 0) {
    notes.push(
      short === 1
        ? "1 row has fewer cells than the others. Its last cells are read as empty."
        : `${number.format(short)} rows have fewer cells than the others. Their last cells are read as empty.`,
    );
  }
  if (typeof found.encoding === "string") {
    notes.push(`The text is stored as ${found.encoding}, not UTF-8. Check that accented letters look right.`);
  }
  return notes;
}
