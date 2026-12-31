import type { PersonalColumn } from "@/lib/api/services/fetch-datasets";

/** The columns whose answer differs from what is stored, ready to send. */
export function pendingChanges(columns: readonly PersonalColumn[], edits: Readonly<Record<string, boolean>>) {
  return columns
    .filter((column) => column.column in edits && edits[column.column] !== column.personal)
    .map((column) => ({ column: column.column, personal: edits[column.column] }));
}

/** The columns no person has decided on: read by the assistant only, or by nobody yet. */
export function unconfirmedCount(columns: readonly PersonalColumn[]): number {
  return columns.filter((column) => column.source !== "confirmed").length;
}

/** What saving the list sends: what was changed, and every column still waiting for a person, as it is shown. */
export function columnsToSave(columns: readonly PersonalColumn[], edits: Readonly<Record<string, boolean>>) {
  return columns
    .map((column) => ({ ...column, shown: edits[column.column] ?? column.personal }))
    .filter((column) => column.source !== "confirmed" || column.shown !== column.personal)
    .map((column) => ({ column: column.column, personal: column.shown }));
}
