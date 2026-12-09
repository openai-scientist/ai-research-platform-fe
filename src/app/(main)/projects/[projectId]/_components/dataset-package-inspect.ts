import {
  inferFormatFromPath,
  isTabularFormat,
  type PackageResourceRole,
} from "@/lib/api/services/dataset-package-schemas";

import { previewRows } from "./csv-preview";

const CSV_INSPECT_BYTES = 512 * 1024;
const XLSX_MAX_INSPECT_BYTES = 8 * 1024 * 1024;

export interface InspectedPackageFile {
  id: string;
  file: File;
  name: string;
  filename: string;
  format: string;
  bytes: number;
  row_count: number | null;
  column_names: string[];
  sample_rows: string[][];
  isTabular: boolean;
  approximate: boolean;
  role: PackageResourceRole;
  key: string | null;
}

export function isZipFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return lower.endsWith(".zip") || file.type === "application/zip" || file.type === "application/x-zip-compressed";
}

/** Converts a filename into a Frictionless-compatible resource slug (lowercase letters, digits, hyphens). */
export function resourceSlugFor(filename: string, taken: Set<string>): string {
  const withoutExt = filename.replace(/\.[^.]+$/, "");
  const base =
    withoutExt
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "resource";
  let candidate = base;
  let suffix = 2;
  while (taken.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  taken.add(candidate);
  return candidate;
}

/** Derives a default package name from a set of dropped files or a zip archive. */
export function packageNameFor(files: readonly File[]): string {
  if (files.length === 0) return "Data package";
  if (files.length === 1) {
    const clean = files[0].name
      .replace(/\.zip$/i, "")
      .replace(/\.[^.]+$/, "")
      .trim();
    return (clean.length >= 2 ? clean : `Package ${clean}`.trim()).slice(0, 160);
  }
  // Find a meaningful shared prefix if the files belong to one series (e.g. orders_2024.csv, orders_2025.csv).
  const stems = files.map((file) => file.name.replace(/\.[^.]+$/, "").trim());
  const first = stems[0] ?? "";
  let prefix = "";
  for (let i = 0; i < first.length; i++) {
    const char = first[i];
    if (stems.every((stem) => stem[i]?.toLowerCase() === char.toLowerCase())) prefix += char;
    else break;
  }
  const trimmedPrefix = prefix
    .replace(/[\s_-]+\d*$/, "")
    .replace(/[\s_-]+$/, "")
    .trim();
  if (trimmedPrefix.length >= 3) return trimmedPrefix.slice(0, 160);
  return `${stems[0] || "Dataset"} package`.slice(0, 160);
}

function countNonEmptyLines(text: string): number {
  let count = 0;
  for (const line of text.split(/\r\n|\n|\r/)) {
    if (line.trim().length > 0) count += 1;
  }
  return count;
}

async function inspectCsvFile(file: File, delimiter: string) {
  const complete = file.size <= CSV_INSPECT_BYTES;
  const slice = complete ? file : file.slice(0, CSV_INSPECT_BYTES);
  const text = await slice.text();
  const parsed = previewRows(text, delimiter, complete);
  const headers = (parsed[0] ?? []).map((cell) => cell.trim()).filter(Boolean);
  const sampleRows = parsed.slice(1);
  let rowCount = sampleRows.length;
  let approximate = false;
  if (complete) {
    const lineCount = countNonEmptyLines(text);
    rowCount = Math.max(sampleRows.length, Math.max(0, lineCount - 1));
  } else {
    // Estimate total rows from sample bytes-per-row for files larger than the inspection slice.
    const linesInSlice = Math.max(1, countNonEmptyLines(text) - 1);
    const bytesPerRow = Math.max(1, slice.size / linesInSlice);
    rowCount = Math.max(sampleRows.length, Math.round(file.size / bytesPerRow));
    approximate = true;
  }
  return { headers, sampleRows, rowCount, approximate };
}

async function inspectExcelFile(file: File) {
  if (file.size > XLSX_MAX_INSPECT_BYTES) {
    return {
      headers: [] as string[],
      sampleRows: [] as string[][],
      rowCount: null as number | null,
      approximate: true,
    };
  }
  const XLSX = await import("xlsx");
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array", sheetRows: 105 });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return { headers: [] as string[], sampleRows: [] as string[][], rowCount: 0, approximate: false };
  }
  const sheet = workbook.Sheets[firstSheetName];
  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "" });
  const headers = (grid[0] ?? []).map((cell) => String(cell ?? "").trim()).filter(Boolean);
  const sampleRows = grid.slice(1, 101).map((row) => (Array.isArray(row) ? row.map((cell) => String(cell ?? "")) : []));
  const ref = sheet["!ref"];
  let rowCount = sampleRows.length;
  let approximate = false;
  if (ref) {
    const range = XLSX.utils.decode_range(ref);
    const decodedRows = Math.max(0, range.e.r - range.s.r);
    if (decodedRows >= 104) {
      rowCount = decodedRows;
      approximate = true;
    } else {
      rowCount = decodedRows;
    }
  }
  return { headers, sampleRows, rowCount, approximate };
}

/**
 * Inspects a batch of dropped files in the browser so the Package Builder can immediately show
 * formats, row counts, columns, shared lookup keys, and a local combine preview.
 */
export async function inspectPackageFiles(files: readonly File[]): Promise<InspectedPackageFile[]> {
  const takenNames = new Set<string>();
  const inspected = await Promise.all(
    files.map(async (file): Promise<InspectedPackageFile> => {
      const format = inferFormatFromPath(file.name);
      const tabular = isTabularFormat(format);
      const name = resourceSlugFor(file.name, takenNames);
      let columnNames: string[] = [];
      let sampleRows: string[][] = [];
      let rowCount: number | null = null;
      let approximate = false;

      if (format === "csv" || format === "tsv") {
        try {
          const result = await inspectCsvFile(file, format === "tsv" ? "\t" : ",");
          columnNames = result.headers;
          sampleRows = result.sampleRows;
          rowCount = result.rowCount;
          approximate = result.approximate;
        } catch {
          // Leave columns/rows null so backend inspection fills them after upload.
        }
      } else if (format === "xlsx" || format === "xls") {
        try {
          const result = await inspectExcelFile(file);
          columnNames = result.headers;
          sampleRows = result.sampleRows;
          rowCount = result.rowCount;
          approximate = result.approximate;
        } catch {
          // Leave columns/rows null so backend inspection fills them after upload.
        }
      }

      return {
        id: `${name}:${file.size}:${file.lastModified}`,
        file,
        name,
        filename: file.name,
        format,
        bytes: file.size,
        row_count: rowCount,
        column_names: columnNames,
        sample_rows: sampleRows,
        isTabular: tabular,
        approximate,
        role: "aside",
        key: null,
      };
    }),
  );

  // Match backend inference: the largest tabular file defaults to `primary`, all others `aside`.
  let bestIndex = -1;
  let bestScore = -1;
  for (let i = 0; i < inspected.length; i++) {
    const item = inspected[i];
    if (!item.isTabular) continue;
    const score = item.row_count ?? item.bytes;
    if (score > bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }
  if (bestIndex >= 0) {
    inspected[bestIndex] = { ...inspected[bestIndex], role: "primary" };
  }

  return inspected;
}
