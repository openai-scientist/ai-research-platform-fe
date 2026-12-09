import { PHASE_NUMBER_BY_KEY } from "./phase-status";
import type { StudioMode, WorkflowPhaseKey, WorkflowPhaseNumber } from "./types";

const MODE_STORAGE_PREFIX = "dsw:studio-mode:";

export function parseStudioMode(raw: string | null | undefined): StudioMode | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "workflow" || normalized === "explore") {
    return normalized;
  }
  return null;
}

export function parseWorkflowPhase(raw: string | null | undefined): WorkflowPhaseNumber | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  if (/^[1-8]$/.test(normalized)) {
    return Number(normalized) as WorkflowPhaseNumber;
  }
  if (normalized in PHASE_NUMBER_BY_KEY) {
    return PHASE_NUMBER_BY_KEY[normalized as WorkflowPhaseKey];
  }
  return null;
}

/**
 * Resolves the active studio mode.
 * Priority: explicit URL `?mode=` > per-workspace stored preference > `"workflow"` default.
 */
export function resolveStudioMode({
  urlMode,
  storedMode,
}: {
  urlMode: StudioMode | null;
  storedMode: StudioMode | null;
}): StudioMode {
  return urlMode ?? storedMode ?? "workflow";
}

/**
 * Builds the next query string preserving unrelated search parameters.
 * In `workflow` mode, keeps `?mode=workflow&phase=n`; in `explore` mode, sets `?mode=explore` and drops `phase`.
 */
export function buildStudioSearchParams(
  currentSearch: string | URLSearchParams,
  next: { mode: StudioMode; phase?: WorkflowPhaseNumber | null },
): string {
  const params = new URLSearchParams(typeof currentSearch === "string" ? currentSearch : currentSearch.toString());
  params.set("mode", next.mode);
  if (next.mode === "workflow") {
    if (next.phase) {
      params.set("phase", String(next.phase));
    }
  } else {
    params.delete("phase");
  }
  return params.toString();
}

export function readWorkspaceModePreference(workspaceId: string): StudioMode | null {
  if (typeof window === "undefined" || !workspaceId) return null;
  try {
    return parseStudioMode(window.localStorage.getItem(`${MODE_STORAGE_PREFIX}${workspaceId}`));
  } catch {
    return null;
  }
}

export function writeWorkspaceModePreference(workspaceId: string, mode: StudioMode): void {
  if (typeof window === "undefined" || !workspaceId) return;
  try {
    window.localStorage.setItem(`${MODE_STORAGE_PREFIX}${workspaceId}`, mode);
  } catch {
    // Ignore storage quota or private-mode access errors.
  }
}
