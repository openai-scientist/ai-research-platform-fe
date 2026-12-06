export type DatasetTone = "normal" | "good" | "warn" | "bad" | "info";

/** Exact Fitness enum from the Dataset handoff contract; unknown values remain conservative. */
export function fitnessVerdictTone(value: unknown): DatasetTone {
  if (typeof value !== "string") return "warn";

  switch (
    value
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, "_")
  ) {
    case "fit":
      return "good";
    case "fit_with_limits":
      return "warn";
    case "not_fit":
      return "bad";
    default:
      return "warn";
  }
}
