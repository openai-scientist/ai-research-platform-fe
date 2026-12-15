/** Preserve the original name when no content-based suggestion is available. */
export function displayFilename(filename: string): string {
  return filename;
}

/** Dataset names may have been edited by the user and must remain intact. */
export function displayDatasetName(name: string, _originalFilename?: string | null): string {
  return name;
}
