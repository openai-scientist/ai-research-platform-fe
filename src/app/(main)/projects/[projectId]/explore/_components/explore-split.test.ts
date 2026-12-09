import { describe, expect, it } from "vitest";

import {
  clampExploreSplitRatio,
  computeExploreLeftWidthPx,
  EXPLORE_LEFT_MAX_RATIO,
  EXPLORE_LEFT_MIN_PX,
  EXPLORE_LEFT_MIN_RATIO,
  EXPLORE_RIGHT_MIN_PX,
  EXPLORE_SPLIT_DEFAULT_RATIO,
  EXPLORE_SPLIT_STORAGE_KEY,
  readStoredSplitRatio,
  toExploreSplitCssWidth,
  writeStoredSplitRatio,
} from "./explore-split";

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe("Explore split-size clamping and persistence", () => {
  it("defaults to 45% and clamps out-of-range, zero, negative, and NaN ratios", () => {
    expect(EXPLORE_SPLIT_DEFAULT_RATIO).toBe(0.45);
    expect(clampExploreSplitRatio(undefined)).toBe(0.45);
    expect(clampExploreSplitRatio(null)).toBe(0.45);
    expect(clampExploreSplitRatio(Number.NaN)).toBe(0.45);
    expect(clampExploreSplitRatio(0)).toBe(EXPLORE_LEFT_MIN_RATIO);
    expect(clampExploreSplitRatio(0.05)).toBe(EXPLORE_LEFT_MIN_RATIO);
    expect(clampExploreSplitRatio(-2)).toBe(EXPLORE_LEFT_MIN_RATIO);
    expect(clampExploreSplitRatio(0.95)).toBe(EXPLORE_LEFT_MAX_RATIO);
  });

  it("keeps the left pane at least 360px and right viewer at least 360px across 1280, 1440, and 1920 viewports", () => {
    const containers = [
      1280 - 272, // 1280 with sidebar open
      1280 - 48, // 1280 with sidebar collapsed
      1440 - 272, // 1440 with sidebar open
      1440 - 48, // 1440 with sidebar collapsed
      1920 - 272, // 1920 with sidebar open
      1920 - 48, // 1920 with sidebar collapsed
    ];

    for (const width of containers) {
      const defPx = computeExploreLeftWidthPx(EXPLORE_SPLIT_DEFAULT_RATIO, width);
      expect(defPx).toBeGreaterThanOrEqual(EXPLORE_LEFT_MIN_PX);
      expect(width - defPx).toBeGreaterThanOrEqual(EXPLORE_RIGHT_MIN_PX);

      // Even a persisted ~0 ratio is clamped to at least 360px
      const minPx = computeExploreLeftWidthPx(0.01, width);
      expect(minPx).toBeGreaterThanOrEqual(EXPLORE_LEFT_MIN_PX);

      // Dragging all the way right still leaves >= 360px for the viewer
      const maxPx = computeExploreLeftWidthPx(0.99, width);
      expect(width - maxPx).toBeGreaterThanOrEqual(EXPLORE_RIGHT_MIN_PX);
    }

    // Tight desktop width (1024px with 272px sidebar = 752px): default 45% (338px) clamps up to 360px
    expect(computeExploreLeftWidthPx(0.45, 752)).toBe(360);
    expect(752 - computeExploreLeftWidthPx(0.99, 752)).toBeGreaterThanOrEqual(360);
  });

  it("clamps corrupted or ~0 persisted split sizes from localStorage and writes clamped values", () => {
    expect(readStoredSplitRatio(memoryStorage())).toBe(0.45);
    expect(readStoredSplitRatio(memoryStorage({ [EXPLORE_SPLIT_STORAGE_KEY]: "0" }))).toBe(EXPLORE_LEFT_MIN_RATIO);
    expect(readStoredSplitRatio(memoryStorage({ [EXPLORE_SPLIT_STORAGE_KEY]: "0.02" }))).toBe(EXPLORE_LEFT_MIN_RATIO);
    expect(readStoredSplitRatio(memoryStorage({ [EXPLORE_SPLIT_STORAGE_KEY]: "garbage" }))).toBe(0.45);
    expect(readStoredSplitRatio(memoryStorage({ [EXPLORE_SPLIT_STORAGE_KEY]: "50" }))).toBe(0.5);
    expect(readStoredSplitRatio(memoryStorage({ [EXPLORE_SPLIT_STORAGE_KEY]: "99" }))).toBe(EXPLORE_LEFT_MAX_RATIO);

    const store = memoryStorage();
    expect(writeStoredSplitRatio(0.01, store)).toBe(EXPLORE_LEFT_MIN_RATIO);
    expect(readStoredSplitRatio(store)).toBe(EXPLORE_LEFT_MIN_RATIO);
  });

  it("builds a CSS clamp() width with 360px minimum floor for both panes", () => {
    expect(toExploreSplitCssWidth(0.45)).toBe("clamp(360px, 45.00%, max(360px, calc(100% - 360px)))");
    expect(toExploreSplitCssWidth(0)).toBe("clamp(360px, 28.00%, max(360px, calc(100% - 360px)))");
  });
});
