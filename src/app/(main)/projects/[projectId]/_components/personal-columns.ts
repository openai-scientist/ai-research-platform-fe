import type { PersonalColumn } from "@/lib/api/services/fetch-datasets";

/** The columns whose answer differs from what is stored, ready to send. */
export function pendingChanges(columns: readonly PersonalColumn[], edits: Readonly<Record<string, boolean>>) {
  return columns
    .filter((column) => column.column in edits && edits[column.column] !== column.personal)
    .map((column) => ({ column: column.column, personal: edits[column.column] }));
}

/** A column a person has not looked at yet is still the guess from its header. */
export function unconfirmedCount(columns: readonly PersonalColumn[]): number {
  return columns.filter((column) => column.source === "detected").length;
}
