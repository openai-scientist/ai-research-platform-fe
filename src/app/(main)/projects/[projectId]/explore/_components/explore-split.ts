export const EXPLORE_SPLIT_STORAGE_KEY = "explore:left-pane-ratio";
export const EXPLORE_SPLIT_DEFAULT_RATIO = 0.45;
export const EXPLORE_LEFT_MIN_PX = 360;
export const EXPLORE_RIGHT_MIN_PX = 360;
export const EXPLORE_LEFT_MIN_RATIO = 0.28;
export const EXPLORE_LEFT_MAX_RATIO = 0.65;

/**
 * Clamps the left-pane width ratio so the left pane never collapses below `EXPLORE_LEFT_MIN_PX` (~360px)
 * and the right viewer pane keeps at least `EXPLORE_RIGHT_MIN_PX` (~360px) on desktop widths.
 * Invalid, NaN, zero, negative, or out-of-range values fall back safely into the valid range.
 */
export function clampExploreSplitRatio(ratio: number | null | undefined, containerWidth?: number): number {
  const numeric = typeof ratio === "number" && Number.isFinite(ratio) ? ratio : EXPLORE_SPLIT_DEFAULT_RATIO;

  if (typeof containerWidth === "number" && Number.isFinite(containerWidth) && containerWidth > 0) {
    const minPxRatio = EXPLORE_LEFT_MIN_PX / containerWidth;
    const maxPxRatio = 1 - EXPLORE_RIGHT_MIN_PX / containerWidth;

    if (minPxRatio >= maxPxRatio) {
      // Container is narrower than minLeft + minRight: keep the left pane at least 360px when possible.
      return Math.min(1, Math.max(0.5, minPxRatio));
    }

    const lower = Math.min(maxPxRatio, Math.max(EXPLORE_LEFT_MIN_RATIO, minPxRatio));
    const upper = Math.max(lower, Math.min(EXPLORE_LEFT_MAX_RATIO, maxPxRatio));
    return Math.min(upper, Math.max(lower, numeric));
  }

  return Math.min(EXPLORE_LEFT_MAX_RATIO, Math.max(EXPLORE_LEFT_MIN_RATIO, numeric));
}

/** Computes the exact pixel width of the left pane for a given container width, always respecting minimums. */
export function computeExploreLeftWidthPx(ratio: number | null | undefined, containerWidth: number): number {
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) return EXPLORE_LEFT_MIN_PX;
  const clamped = clampExploreSplitRatio(ratio, containerWidth);
  return Math.round(clamped * containerWidth);
}

/**
 * CSS `clamp(...)` expression used on `--explore-left-width` so the left pane keeps a 360px floor
 * and leaves room for the viewer even before JS resize observers run or while the sidebar animates.
 */
export function toExploreSplitCssWidth(ratio: number | null | undefined): string {
  const safe = clampExploreSplitRatio(ratio);
  const pct = (safe * 100).toFixed(2);
  return `clamp(${EXPLORE_LEFT_MIN_PX}px, ${pct}%, max(${EXPLORE_LEFT_MIN_PX}px, calc(100% - ${EXPLORE_RIGHT_MIN_PX}px)))`;
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

/** Reads a persisted split ratio from storage and clamps it so a stored ~0 or corrupt value can never collapse the pane. */
export function readStoredSplitRatio(storage?: StorageLike | null): number {
  const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!target) return EXPLORE_SPLIT_DEFAULT_RATIO;
  try {
    const raw = target.getItem(EXPLORE_SPLIT_STORAGE_KEY);
    if (raw === null || raw.trim() === "") return EXPLORE_SPLIT_DEFAULT_RATIO;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return EXPLORE_SPLIT_DEFAULT_RATIO;
    // Support legacy percentage values (e.g. "45" instead of "0.45") and clamp cleanly.
    const normalized = parsed > 1 ? parsed / 100 : parsed;
    return clampExploreSplitRatio(normalized);
  } catch {
    return EXPLORE_SPLIT_DEFAULT_RATIO;
  }
}

/** Persists a clamped split ratio safely (ignoring storage quota/privacy errors). */
export function writeStoredSplitRatio(ratio: number, storage?: StorageLike | null): number {
  const clamped = clampExploreSplitRatio(ratio);
  const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!target) return clamped;
  try {
    target.setItem(EXPLORE_SPLIT_STORAGE_KEY, clamped.toFixed(4));
  } catch {
    // Ignore storage errors in restricted browsing contexts.
  }
  return clamped;
}
