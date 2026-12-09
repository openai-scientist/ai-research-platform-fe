import { describe, expect, it } from "vitest";

import {
  clampExplorePanelWidth,
  closeExplorePanel,
  EXPLORE_CHAT_MIN_PX,
  EXPLORE_PANEL_DEFAULT_PX,
  EXPLORE_PANEL_MIN_PX,
  EXPLORE_PANEL_WIDTH_STORAGE_KEY,
  INITIAL_EXPLORE_PANEL_STATE,
  openDataPanel,
  openResultPanel,
  openSourcesPanel,
  readStoredPanelWidth,
  setPanelTab,
  writeStoredPanelWidth,
} from "./explore-panel";

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe("explore-panel tab state and width persistence", () => {
  it("transitions cleanly between closed, Result, Data, and Sources tabs while preserving selected step/data", () => {
    expect(INITIAL_EXPLORE_PANEL_STATE).toEqual({
      open: false,
      tab: "result",
      stepId: null,
      dataVersionId: null,
    });

    const openedResult = openResultPanel(INITIAL_EXPLORE_PANEL_STATE, "step-42");
    expect(openedResult).toEqual({
      open: true,
      tab: "result",
      stepId: "step-42",
      dataVersionId: null,
    });

    const switchedToData = openDataPanel(openedResult, "ver-9");
    expect(switchedToData).toEqual({
      open: true,
      tab: "data",
      stepId: "step-42",
      dataVersionId: "ver-9",
    });

    const switchedToSources = openSourcesPanel(switchedToData);
    expect(switchedToSources).toEqual({
      open: true,
      tab: "sources",
      stepId: "step-42",
      dataVersionId: "ver-9",
    });

    const backToResult = setPanelTab(switchedToSources, "result");
    expect(backToResult.open).toBe(true);
    expect(backToResult.tab).toBe("result");
    expect(backToResult.stepId).toBe("step-42");

    const closed = closeExplorePanel(backToResult);
    expect(closed.open).toBe(false);
    expect(closed.stepId).toBe("step-42");
  });

  it("enforces min 360px right panel width and leaves room for chat across viewports", () => {
    expect(clampExplorePanelWidth(undefined)).toBe(EXPLORE_PANEL_DEFAULT_PX);
    expect(clampExplorePanelWidth(120)).toBe(EXPLORE_PANEL_MIN_PX);
    expect(clampExplorePanelWidth(Number.NaN)).toBe(EXPLORE_PANEL_DEFAULT_PX);

    for (const containerWidth of [1000, 1280, 1440, 1920]) {
      const minClamped = clampExplorePanelWidth(100, containerWidth);
      expect(minClamped).toBeGreaterThanOrEqual(EXPLORE_PANEL_MIN_PX);

      const maxClamped = clampExplorePanelWidth(containerWidth, containerWidth);
      expect(containerWidth - maxClamped).toBeGreaterThanOrEqual(EXPLORE_CHAT_MIN_PX);
    }
  });

  it("persists width in localStorage and survives throwing or corrupt storage safely", () => {
    const store = memoryStorage();
    expect(readStoredPanelWidth(store)).toBe(EXPLORE_PANEL_DEFAULT_PX);

    expect(writeStoredPanelWidth(620, store, 1400)).toBe(620);
    expect(store.getItem(EXPLORE_PANEL_WIDTH_STORAGE_KEY)).toBe("620");
    expect(readStoredPanelWidth(store, 1400)).toBe(620);

    // Corrupt or too-small stored values clamp safely
    expect(readStoredPanelWidth(memoryStorage({ [EXPLORE_PANEL_WIDTH_STORAGE_KEY]: "0" }), 1400)).toBe(
      EXPLORE_PANEL_DEFAULT_PX,
    );
    expect(readStoredPanelWidth(memoryStorage({ [EXPLORE_PANEL_WIDTH_STORAGE_KEY]: "120" }), 1400)).toBe(
      EXPLORE_PANEL_MIN_PX,
    );
    expect(readStoredPanelWidth(memoryStorage({ [EXPLORE_PANEL_WIDTH_STORAGE_KEY]: "bad" }), 1400)).toBe(
      EXPLORE_PANEL_DEFAULT_PX,
    );

    // Throwing localStorage (e.g. private browsing) never throws
    const throwingStorage = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(readStoredPanelWidth(throwingStorage, 1400)).toBe(EXPLORE_PANEL_DEFAULT_PX);
    expect(writeStoredPanelWidth(580, throwingStorage, 1400)).toBe(580);
  });
});
