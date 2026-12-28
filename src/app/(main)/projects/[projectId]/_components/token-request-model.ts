import type { TokenRequest } from "@/lib/api/services/fetch-workspace-settings";

/** The highest monthly limit a project can have. */
export const MAX_TOKEN_LIMIT = 1_000_000_000;
/** A request that was not granted is asked again after this long at the least. */
const ASK_AGAIN_AFTER = 8 * 60 * 60 * 1000;

/** Rounded up to three digits, so a suggested limit is a number people can read. */
function readable(value: number) {
  const step = 10 ** Math.max(0, Math.floor(Math.log10(value)) - 2);
  return Math.min(MAX_TOKEN_LIMIT, Math.ceil(value / step) * step);
}

/** The higher limits offered beside the field, the smallest first. */
export function higherLimits(limit: number) {
  const steps = [
    { label: "+25%", value: readable(limit * 1.25) },
    { label: "+50%", value: readable(limit * 1.5) },
    { label: "Double", value: readable(limit * 2) },
  ];
  return steps.filter((step, i) => step.value > limit && steps.findIndex((s) => s.value === step.value) === i);
}

/** When the member may ask again after `last`; null when they may ask now. */
export function askAgainAt(last: TokenRequest | undefined, now = Date.now()) {
  if (!last || last.status === "approved") return null;
  const at = new Date(last.asked_at).getTime() + ASK_AGAIN_AFTER;
  return at > now ? new Date(at) : null;
}
