export function withRunScope(path: string, runId?: string | null): string {
  return runId ? `${path}?${new URLSearchParams({ run_id: runId })}` : path;
}
