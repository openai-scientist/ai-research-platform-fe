/** Do not distinguish missing files from inaccessible files in the viewer. */
export function pdfLoadFailure(error: unknown): "unavailable" | "failed" {
  if (typeof error === "object" && error !== null && "status" in error) {
    const status = error.status;
    if (status === 401 || status === 403 || status === 404 || status === 410) return "unavailable";
  }
  return "failed";
}
