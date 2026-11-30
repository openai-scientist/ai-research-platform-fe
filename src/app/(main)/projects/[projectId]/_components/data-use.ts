import type { UseGrantStatus } from "@/lib/api/services/fetch-datasets";

export type StandingTone = "neutral" | "waiting" | "granted" | "refused";

/** How the signed-in member stands for using a dataset, in words for the Data use panel. */
export function describeStanding(grant: UseGrantStatus): { label: string; hint: string; tone: StandingTone } {
  const steward = grant.steward?.display_name ?? "a Project Manager";
  const asked = grant.is_steward ? "a Project Manager" : steward;
  switch (grant.status) {
    case "requested":
      return { label: "Waiting for approval", hint: `${asked} has your request.`, tone: "waiting" };
    case "approved":
      return { label: "You may use this dataset", hint: "Your request was approved.", tone: "granted" };
    case "rejected":
      return {
        label: "Request rejected",
        hint: grant.request?.decision_note ?? "You can ask again with more detail.",
        tone: "refused",
      };
    default:
      return grant.is_steward
        ? { label: "You are the steward", hint: "You decide who may use this dataset.", tone: "neutral" }
        : { label: "No request yet", hint: `${steward} is the steward and answers requests.`, tone: "neutral" };
  }
}
