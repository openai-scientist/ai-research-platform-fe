/** What a dataset version holds, as the API counts it for a package too. */
type SizedVersion = {
  size_bytes: number;
  column_names?: readonly string[] | null;
  /** A file's size, or a package's resource files summed (`size_bytes` of a package is its descriptor's). */
  data_bytes?: number | null;
  /** A file's columns, or a package's combined table when it combines. */
  table_columns?: number | null;
};

/** Bytes of the data a version holds. */
export function versionDataBytes(version: SizedVersion): number {
  // An older API sends no field, or 0 when it could not tell.
  return version.data_bytes != null && version.data_bytes > 0 ? version.data_bytes : version.size_bytes;
}

/** Columns of the table studies read from a version. */
export function versionColumnCount(version: SizedVersion): number {
  if (version.table_columns != null && version.table_columns > 0) return version.table_columns;
  return version.column_names?.length ?? 0;
}

type ShapedVersion = SizedVersion & { row_count: number; layout?: string | null; resource_count?: number | null };

const counted = (n: number, one: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : `${one}s`}`;

/** Whether a dataset holds several tables that are not joined: no row or column count speaks for it. */
export function hasSeparateTables(version: ShapedVersion): boolean {
  return version.layout === "package" && version.row_count === 0 && versionColumnCount(version) === 0;
}

/** "2 tables", for a dataset of tables that are not joined. */
export function tablesText(version: ShapedVersion): string {
  return version.resource_count ? counted(version.resource_count, "table") : "Several tables";
}

/** "423 rows · 7 columns", or how many tables when they are not joined yet. */
export function versionShape(version: ShapedVersion): string {
  if (hasSeparateTables(version)) return tablesText(version);
  return `${counted(version.row_count, "row")} · ${counted(versionColumnCount(version), "column")}`;
}
