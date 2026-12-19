import type { HswStudioReview } from "@/lib/api/services/hsw";

export function handoffReadiness(readiness: HswStudioReview["readiness"] | null | undefined) {
  const handoff = readiness?.levels?.find((entry) => entry.level === "handoff");
  return {
    label:
      readiness?.level === "handoff" || handoff?.reached === true
        ? "Ready for Experiment Design"
        : "Not confirmed ready for Experiment Design",
    pending: handoff?.conditions.filter((condition) => !condition.holds) ?? [],
  };
}
