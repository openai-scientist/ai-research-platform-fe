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

const CHECK_LABELS: Record<string, string> = {
  metric: "Metric",
  operation: "Operation",
  output: "Numeric result",
  source_usage: "Sources used",
};

const SUMMARY: Record<ExploreVerification["status"], string> = {
  pass: "Checked against the data",
  unverified: "Not independently checked",
  blocked: "Check failed",
};

/** One quiet line under an answer; the checks and sources open on demand. */
export function VerificationDetails({
  verification,
  provenance,
}: {
  verification?: ExploreVerification | null;
  provenance?: ExploreStep["provenance"];
}) {
  if (!verification && !provenance) return null;
  const checks = verification?.checks ?? [];
  // Each reason is repeated by its check; show the reasons only when no check carries them.
  const reasons = checks.length > 0 ? [] : (verification?.reasons ?? []);
  return (
    <details className="group min-w-0 text-muted-foreground text-xs">
      <summary className="w-fit cursor-pointer list-none select-none hover:text-foreground">
        {verification ? SUMMARY[verification.status] : "Sources"}
        <span className="ml-1 group-open:hidden">· details</span>
      </summary>
      <ul className="mt-1.5 flex flex-col gap-1 border-l pl-3">
        {checks.map((check) => (
          <li key={JSON.stringify(check)} className="break-words">
            <span className="font-medium">{CHECK_LABELS[check.code] ?? check.code}</span>: {check.status}
            {check.reason ? ` — ${check.reason}` : ""}
          </li>
        ))}
        {reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
        {provenance && (
          <li>
            Sources: {provenance.selected_sources.length} selected, {provenance.loaded_sources.length} loaded
            {provenance.used_sources === null
              ? "; which were used could not be confirmed."
              : `; used ${provenance.used_sources.join(", ") || "none"}.`}
          </li>
        )}
      </ul>
    </details>
  );
}
