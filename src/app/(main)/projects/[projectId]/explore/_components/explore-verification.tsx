import type { ExploreStep, ExploreVerification } from "@/lib/api/services/fetch-explore";

export function matchesClarificationSources(
  step: ExploreStep,
  versions: readonly string[],
  resources: Record<string, string[]>,
): boolean {
  const selected = step.provenance?.selected_sources;
  if (!selected?.length || !versions.length) return false;
  const snapshotVersions = new Set<string>();
  const snapshotResources = new Map<string, string[]>();
  for (const source of selected) {
    if (typeof source.dataset_version_id !== "string") return false;
    const id = source.dataset_version_id;
    snapshotVersions.add(id);
    if (typeof source.resource_name === "string")
      snapshotResources.set(id, [...(snapshotResources.get(id) ?? []), source.resource_name]);
  }
  if (snapshotVersions.size !== versions.length || versions.some((id) => !snapshotVersions.has(id))) return false;
  return versions.every((id) => {
    const chosen = resources[id];
    const saved = snapshotResources.get(id) ?? [];
    if (!chosen?.length) return saved.length === 0;
    return chosen.length === saved.length && chosen.every((name) => saved.includes(name));
  });
}

/** Only offer the authorized columns returned for the exact loaded source. */
export function isAuthorizedMetricSelection(step: ExploreStep, sourceId: string, column: string): boolean {
  return (step.provenance?.loaded_sources ?? []).some(
    (source) => source.source_id === sourceId && Array.isArray(source.columns) && source.columns.includes(column),
  );
}

export function VerificationDetails({ verification }: { verification: ExploreVerification }) {
  const labels: Record<string, string> = { output: "Numeric output", source_usage: "Source usage" };
  return (
    <div className="flex min-w-0 flex-col gap-1 text-muted-foreground text-xs">
      <p>Overall verification: {verification.status}</p>
      {verification.reasons.map((reason) => (
        <p key={reason}>{reason}</p>
      ))}
      {verification.checks.map((check) => (
        <p key={JSON.stringify(check)} className="break-words">
          {labels[check.code] ?? check.code}: {check.status}
          {check.reason ? ` — ${check.reason}` : ""}
        </p>
      ))}
    </div>
  );
}
