import type { PaperIndexItem } from "@/lib/api/services/fetch-papers";
import type { ProjectFileItem } from "@/lib/api/services/fetch-project-files";
import { displayFilename } from "@/lib/display-filename";

/** The file as the person who uploaded it knows it. */
export function uploadedName(file: Pick<ProjectFileItem, "filename" | "uploaded_filename">): string {
  return file.uploaded_filename?.trim() || file.filename;
}

export function documentDisplayName(file: ProjectFileItem, paper?: PaperIndexItem | null): string {
  const saved = paper?.display_name?.trim();
  const original = displayFilename(file.filename);
  if (saved && saved !== file.filename && saved !== original) return saved;
  return paper?.profile_preview?.title?.trim() || paper?.title?.trim() || saved || original;
}

/** Only claims matches among the files provided; the server may have more pages. */
export function duplicateFileIds(files: readonly ProjectFileItem[]): Set<string> {
  const hashes = new Map<string, string[]>();
  const duplicates = new Set<string>();
  for (const file of files) {
    if (file.duplicate === true) {
      duplicates.add(file.id);
    }
    const hash = file.sha256?.trim().toLowerCase();
    if (!hash) continue;
    hashes.set(hash, [...(hashes.get(hash) ?? []), file.id]);
  }
  for (const ids of hashes.values()) if (ids.length > 1) for (const id of ids) duplicates.add(id);
  return duplicates;
}

export type DocumentStatusFilter = "all" | "review" | "processing" | "ready" | "failed" | "other";

export function matchesDocumentStatus(
  file: ProjectFileItem,
  paper: PaperIndexItem | undefined,
  filter: DocumentStatusFilter,
): boolean {
  if (filter === "all") return true;
  const classification = file.classification;
  if (filter === "review") return !classification?.confirmed_type && ["pdf", "docx", "text"].includes(file.kind);
  if (filter === "other")
    return classification?.confirmed_type === "other" || !["pdf", "docx", "text"].includes(file.kind);
  if (classification?.confirmed_type !== "paper") return false;
  if (filter === "failed") return paper?.status === "failed" || Boolean(paper?.profile_error);
  if (filter === "ready") return paper?.status === "ready" && !paper.profile_error;
  return !paper || ["queued", "parsing", "embedding", "searchable", "profiling"].includes(paper.status);
}

/** Indexing accepts project documents; Dataset uploads do not use this path. */
export function documentIndexingAvailability(file: Pick<ProjectFileItem, "filename" | "size_bytes">): string | null {
  const extension = file.filename.toLowerCase().split(".").pop() ?? "";
  if (!["pdf", "docx", "txt", "md", "json", "yaml", "yml", "csv", "tsv", "xlsx"].includes(extension)) {
    return "This file type cannot be indexed. XLS files can be converted to XLSX or uploaded as a Dataset.";
  }
  if (["csv", "tsv", "xlsx"].includes(extension) && file.size_bytes > 5 * 1024 * 1024) {
    return "Table references must be 5 MiB or smaller. Use a Dataset for larger tables.";
  }
  return null;
}

export function isTableReference(filename: string | null | undefined): boolean {
  return /\.(csv|tsv|xlsx)$/i.test(filename ?? "");
}

/** Why a document could not be read, without the name the reader's own code has for it. */
export function documentReadError(error: string | null | undefined): string {
  const text = error?.trim() ?? "";
  if (!text || /^Document indexing failed \(\w+\)$/.test(text))
    return "We could not read this file. Check that it opens on your computer, then upload it again.";
  return text;
}

export const TABLE_INDEX_FAILURE_GUIDANCE =
  "Check that the table is valid and within the reference limits: 5 MiB, 10,000 rows, 100 columns and 10,000 characters per cell. XLSX files also require at most 1,000 archive entries and 50 MiB expanded. Correct the file or use a Dataset for larger tables.";
