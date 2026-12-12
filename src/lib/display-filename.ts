/** Formats an uploaded filename for display only; callers must retain the original for all operations. */
export function displayFilename(filename: string): string {
  const match = /^(.*?)(\.[^./\\]+)?$/.exec(filename);
  if (!match) return filename;
  const stem = match[1].replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  if (!stem) return filename;
  return stem.charAt(0).toLocaleUpperCase() + stem.slice(1) + (match[2] ?? "");
}

/** User-entered dataset names stay intact unless they are the uploaded filename's unchanged stem. */
export function displayDatasetName(name: string, originalFilename?: string | null): string {
  if (!originalFilename) return name;
  const stem = originalFilename.replace(/\.[^.]+$/, "");
  return name === stem ? displayFilename(name) : name;
}
