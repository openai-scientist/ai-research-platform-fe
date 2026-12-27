import type { TokenAllowance } from "@/lib/api/services/fetch-workspace-settings";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const full = new Intl.NumberFormat("en-US");
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

/** How the allowance reads, or null when there is no limit or the month is not fully counted. */
export function allowanceWords(allowance: TokenAllowance) {
  const { remaining, token_limit: limit, used_percent: used, resets_at, stops } = allowance;
  if (limit === null || remaining === null || used === null) return null;
  return {
    left: remaining > 0 ? `${compact.format(remaining)} left` : "None left",
    detail: `${full.format(remaining)} of ${full.format(limit)} tokens left. ${
      stops ? "The agents stop at the limit." : "The agents go on past the limit."
    }`,
    percent: Math.min(100, Math.max(0, Math.round(used))),
    resets: `Starts again ${day.format(new Date(resets_at))}`,
  };
}
