/** The file types the Platform reads: spreadsheets, and the statistics packages' own files. */
export const DATASET_FILE_TYPES = ["CSV", "Excel", "SPSS", "Stata"] as const;
export type DatasetFileType = (typeof DATASET_FILE_TYPES)[number];

const EXTENSIONS: Record<DatasetFileType, readonly string[]> = {
  CSV: [".csv"],
  Excel: [".xlsx"],
  SPSS: [".sav", ".zsav"],
  Stata: [".dta"],
};

/** A type as a person reads it: the format with the extension its files carry. */
export const DATASET_FILE_TYPE_LABELS: Record<DatasetFileType, string> = {
  CSV: "CSV (.csv)",
  Excel: "Excel (.xlsx)",
  SPSS: "SPSS file (.sav)",
  Stata: "Stata file (.dta)",
};

/** `.csv, .xlsx or .sav`: the extensions a project accepts, for a hint under an upload. */
export function describeDatasetFileTypes(types: readonly DatasetFileType[]) {
  const extensions = types.map((type) => EXTENSIONS[type][0]);
  if (extensions.length < 2) return extensions.join("");
  return `${extensions.slice(0, -1).join(", ")} or ${extensions.at(-1)}`;
}

const MEDIA_TYPES: Partial<Record<DatasetFileType, string>> = {
  CSV: "text/csv",
  Excel: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

export function datasetFileAccept(types: readonly DatasetFileType[]) {
  return types.flatMap((type) => [...EXTENSIONS[type], ...(MEDIA_TYPES[type] ? [MEDIA_TYPES[type]] : [])]).join(",");
}

export function datasetFileRejection(file: File | null, types: readonly DatasetFileType[] = DATASET_FILE_TYPES) {
  if (!file) return "Choose a dataset file.";
  const name = file.name.toLowerCase();
  const type = DATASET_FILE_TYPES.find((candidate) =>
    EXTENSIONS[candidate].some((extension) => name.endsWith(extension)),
  );
  if (!type) return "Choose a CSV, Excel (.xlsx), SPSS (.sav) or Stata (.dta) file.";
  if (!types.includes(type)) return `${type} uploads are not allowed by this project's settings.`;
  if (!file.size) return "The file is empty.";
  if (file.size > 50 * 1024 * 1024) return "The file must be no larger than 50 MiB.";
  return null;
}
