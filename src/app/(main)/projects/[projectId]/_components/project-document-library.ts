import type { PaperIndexItem } from "@/lib/api/services/fetch-papers";
import type { ProjectFileItem } from "@/lib/api/services/fetch-project-files";
import { displayFilename } from "@/lib/display-filename";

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
