export function critiqueFeedback(critique: {
  state: string | null;
  recorded_state?: string | null;
  reason?: string | null;
}) {
  if (critique.state === "failed" || critique.recorded_state === "failed") {
    return {
      type: "error" as const,
      title: "Independent critique failed",
      description: critique.reason ?? "The backend recorded a failed review. Check Activity before retrying.",
    };
  }
  if (critique.state === "done") {
    return {
      type: "success" as const,
      title: "Independent critique completed.",
      description: critique.reason ?? undefined,
    };
  }
  return {
    type: "warning" as const,
    title: "Independent critique is not confirmed current",
    description: critique.reason ?? "Check the review status and Activity before retrying.",
  };
}
