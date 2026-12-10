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
  openHistoryPanel,
  openPaperPanel,
  openReportChartResultPanel,
  openReportPanel,
  openResultPanel,
  openSourcesPanel,
  readStoredPanelWidth,
  setPanelTab,
  toggleHistoryPanel,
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
  it("transitions cleanly between closed, Result, Report, Data, and Sources tabs while preserving selected step/report/data", () => {
    expect(INITIAL_EXPLORE_PANEL_STATE).toEqual({
      open: false,
      tab: "result",
      stepId: null,
      reportStepId: null,
      reportChartId: null,
      dataVersionId: null,
      paperTarget: null,
    });

    const openedResult = openResultPanel(INITIAL_EXPLORE_PANEL_STATE, "step-42");
    expect(openedResult).toEqual({
      open: true,
      tab: "result",
      stepId: "step-42",
      reportStepId: null,
      reportChartId: null,
      dataVersionId: null,
      paperTarget: null,
    });

    const openedReport = openReportPanel(openedResult, "rep-7");
    expect(openedReport).toEqual({
      open: true,
      tab: "report",
      stepId: "step-42",
      reportStepId: "rep-7",
      reportChartId: null,
      dataVersionId: null,
      paperTarget: null,
    });

    const inspectedReportChart = openReportChartResultPanel(openedReport, "rep-7", "chart-2");
    expect(inspectedReportChart).toEqual({
      open: true,
      tab: "result",
      stepId: "rep-7",
      reportStepId: "rep-7",
      reportChartId: "chart-2",
      dataVersionId: null,
      paperTarget: null,
    });

    const switchedToData = openDataPanel(inspectedReportChart, "ver-9");
    expect(switchedToData).toEqual({
      open: true,
      tab: "data",
      stepId: "rep-7",
      reportStepId: "rep-7",
      reportChartId: "chart-2",
      dataVersionId: "ver-9",
      paperTarget: null,
    });

    const switchedToSources = openSourcesPanel(switchedToData);
    expect(switchedToSources).toEqual({
      open: true,
      tab: "sources",
      stepId: "rep-7",
      reportStepId: "rep-7",
      reportChartId: "chart-2",
      dataVersionId: "ver-9",
      paperTarget: null,
    });

    const paperTarget = {
      stepId: "step-paper-1",
      n: 2,
      projectFileId: "file-arxiv-1",
      title: "Attention Is All You Need",
      page: 3,
      bbox: [72, 140, 540, 210] as [number, number, number, number],
      quote: "The Transformer relies entirely on self-attention.",
      confirmed: false,
    };
    const openedPaper = openPaperPanel(switchedToSources, paperTarget);
    expect(openedPaper.open).toBe(true);
    expect(openedPaper.tab).toBe("paper");
    expect(openedPaper.paperTarget).toEqual(paperTarget);

    const backToReport = setPanelTab(switchedToSources, "report");
    expect(backToReport.open).toBe(true);
    expect(backToReport.tab).toBe("report");
    expect(backToReport.reportStepId).toBe("rep-7");

    const backToResult = setPanelTab(backToReport, "result");
    expect(backToResult.open).toBe(true);
    expect(backToResult.tab).toBe("result");
    expect(backToResult.stepId).toBe("rep-7");
    expect(backToResult.reportChartId).toBe("chart-2");

    const closed = closeExplorePanel(backToResult);
    expect(closed.open).toBe(false);
    expect(closed.stepId).toBe("rep-7");
    expect(closed.reportStepId).toBe("rep-7");

    const openedHistory = openHistoryPanel(closed);
    expect(openedHistory.open).toBe(true);
    expect(openedHistory.tab).toBe("history");
    expect(openedHistory.stepId).toBe("rep-7");
    expect(openedHistory.reportStepId).toBe("rep-7");

    const toggledClosed = toggleHistoryPanel(openedHistory);
    expect(toggledClosed.open).toBe(false);

    const toggledOpenFromData = toggleHistoryPanel(switchedToData);
    expect(toggledOpenFromData.open).toBe(true);
    expect(toggledOpenFromData.tab).toBe("history");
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
