import type { ActivePaperCitationTarget } from "./explore-papers";

export type ExplorePanelTab = "result" | "report" | "paper" | "data" | "sources" | "history";

export interface ExplorePanelState {
  open: boolean;
  tab: ExplorePanelTab;
  stepId: string | null;
  reportStepId: string | null;
  reportChartId: string | null;
  dataVersionId: string | null;
  paperTarget: ActivePaperCitationTarget | null;
}

export const INITIAL_EXPLORE_PANEL_STATE: ExplorePanelState = {
  open: false,
  tab: "result",
  stepId: null,
  reportStepId: null,
  reportChartId: null,
  dataVersionId: null,
  paperTarget: null,
};

export function openResultPanel(state: ExplorePanelState, stepId: string): ExplorePanelState {
  return {
    ...state,
    open: true,
    tab: "result",
    stepId,
    reportChartId: null,
  };
}

export function openReportPanel(state: ExplorePanelState, reportStepId: string): ExplorePanelState {
  return {
    ...state,
    open: true,
    tab: "report",
    reportStepId,
  };
}

/** Opens a chart inside a report in the Result tab (encoding shelf, rows, code) while preserving `reportStepId`. */
export function openReportChartResultPanel(
  state: ExplorePanelState,
  reportStepId: string,
  chartId: string,
): ExplorePanelState {
  return {
    ...state,
    open: true,
    tab: "result",
    stepId: reportStepId,
    reportStepId,
    reportChartId: chartId,
  };
}

export function openPaperPanel(state: ExplorePanelState, paperTarget: ActivePaperCitationTarget): ExplorePanelState {
  return {
    ...state,
    open: true,
    tab: "paper",
    paperTarget,
  };
}

export function openDataPanel(state: ExplorePanelState, dataVersionId?: string | null): ExplorePanelState {
  return {
    ...state,
    open: true,
    tab: "data",
    dataVersionId: dataVersionId ?? state.dataVersionId,
  };
}

export function openSourcesPanel(state: ExplorePanelState): ExplorePanelState {
  return {
    ...state,
    open: true,
    tab: "sources",
  };
}

export function openHistoryPanel(state: ExplorePanelState): ExplorePanelState {
  return {
    ...state,
    open: true,
    tab: "history",
  };
}

export function toggleHistoryPanel(state: ExplorePanelState): ExplorePanelState {
  if (state.open && state.tab === "history") {
    return closeExplorePanel(state);
  }
  return openHistoryPanel(state);
}

export function setPanelTab(state: ExplorePanelState, tab: ExplorePanelTab): ExplorePanelState {
  return {
    ...state,
    open: true,
    tab,
  };
}

export function closeExplorePanel(state: ExplorePanelState): ExplorePanelState {
  return {
    ...state,
    open: false,
  };
}

export const EXPLORE_PANEL_WIDTH_STORAGE_KEY = "explore:right-panel-width";
export const EXPLORE_PANEL_MIN_PX = 360;
export const EXPLORE_PANEL_DEFAULT_PX = 540;
export const EXPLORE_CHAT_MIN_PX = 340;
export const EXPLORE_PANEL_MAX_RATIO = 0.7;

/**
 * Clamps the right panel width (in px) so it is always at least `EXPLORE_PANEL_MIN_PX` (360px)
 * and leaves room for the chat column on the left.
 */
export function clampExplorePanelWidth(widthPx: number | null | undefined, containerWidth?: number): number {
  const numeric = typeof widthPx === "number" && Number.isFinite(widthPx) ? widthPx : EXPLORE_PANEL_DEFAULT_PX;

  if (typeof containerWidth === "number" && Number.isFinite(containerWidth) && containerWidth > 0) {
    const maxByChat = containerWidth - EXPLORE_CHAT_MIN_PX;
    const maxByRatio = Math.floor(containerWidth * EXPLORE_PANEL_MAX_RATIO);
    const upper = Math.max(EXPLORE_PANEL_MIN_PX, Math.min(maxByChat, maxByRatio));
    return Math.round(Math.min(upper, Math.max(EXPLORE_PANEL_MIN_PX, numeric)));
  }

  return Math.round(Math.max(EXPLORE_PANEL_MIN_PX, Math.min(1200, numeric)));
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

/** Reads the persisted right panel width from localStorage safely (try/catch + clamping). */
export function readStoredPanelWidth(storage?: StorageLike | null, containerWidth?: number): number {
  const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!target) return clampExplorePanelWidth(EXPLORE_PANEL_DEFAULT_PX, containerWidth);
  try {
    const raw = target.getItem(EXPLORE_PANEL_WIDTH_STORAGE_KEY);
    if (raw === null || raw.trim() === "") {
      return clampExplorePanelWidth(EXPLORE_PANEL_DEFAULT_PX, containerWidth);
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return clampExplorePanelWidth(EXPLORE_PANEL_DEFAULT_PX, containerWidth);
    }
    return clampExplorePanelWidth(parsed, containerWidth);
  } catch {
    return clampExplorePanelWidth(EXPLORE_PANEL_DEFAULT_PX, containerWidth);
  }
}

/** Persists a clamped right panel width safely (ignoring localStorage errors). */
export function writeStoredPanelWidth(widthPx: number, storage?: StorageLike | null, containerWidth?: number): number {
  const clamped = clampExplorePanelWidth(widthPx, containerWidth);
  const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!target) return clamped;
  try {
    target.setItem(EXPLORE_PANEL_WIDTH_STORAGE_KEY, String(clamped));
  } catch {
    // Ignore storage quota or restricted-context errors.
  }
  return clamped;
}
