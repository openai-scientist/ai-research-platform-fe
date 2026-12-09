import type { SealStatus } from "@/lib/api/services/fetch-data-ask";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";
import { ApiError } from "@/types/api";

export type StudioPhase = "empty" | "checking" | "ready";

export interface ComposerReason {
  text: string;
  tone: "muted" | "working" | "error";
}

export interface SealControlState {
  label: string;
  tooltip: string;
  clickable: boolean;
  tone: "sealed" | "exploratory" | "idle";
}

export const FULL_SCREEN_STORAGE_KEY = "openai-scientist.data-studio.full-screen";

/** Reads the saved full-screen preference safely; returns false when unavailable or unset. */
export function readFullScreenPreference(storage?: Pick<Storage, "getItem"> | null): boolean {
  try {
    const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    return target?.getItem(FULL_SCREEN_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

/** Persists the full-screen preference safely without throwing in restricted storage environments. */
export function writeFullScreenPreference(value: boolean, storage?: Pick<Storage, "setItem"> | null): void {
  try {
    const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    target?.setItem(FULL_SCREEN_STORAGE_KEY, value ? "1" : "0");
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
}

/** Derives the header Seal button label, tone, interactivity, and tooltip. */
export function deriveSealControl(input: {
  phase: StudioPhase;
  broken: boolean;
  canWrite: boolean;
  sealStatus: SealStatus;
}): SealControlState {
  if (input.sealStatus === "sealed") {
    return {
      label: "Sealed",
      tooltip: "Confirmation rows are set aside. Answers read the exploration part only.",
      clickable: false,
      tone: "sealed",
    };
  }
  if (input.sealStatus === "exploratory") {
    return {
      label: "Exploratory",
      tooltip: "Exploratory only — no confirmation rows were set aside.",
      clickable: false,
      tone: "exploratory",
    };
  }
  if (input.phase === "empty") {
    return {
      label: "Not sealed",
      tooltip: "Load data first to seal confirmation rows.",
      clickable: false,
      tone: "idle",
    };
  }
  if (input.phase === "checking") {
    return {
      label: "Not sealed",
      tooltip: "Wait for checks to finish before sealing.",
      clickable: false,
      tone: "idle",
    };
  }
  if (input.broken) {
    return {
      label: "Not sealed",
      tooltip: "Upload the dataset file again before sealing.",
      clickable: false,
      tone: "idle",
    };
  }
  if (!input.canWrite) {
    return {
      label: "Not sealed",
      tooltip: "You have read-only access and cannot seal this workspace.",
      clickable: false,
      tone: "idle",
    };
  }
  return {
    label: "Not sealed",
    tooltip: "Seal… Optional. Set confirmation rows aside so later tests stay honest.",
    clickable: true,
    tone: "idle",
  };
}

const KIND_PREFIX: Record<string, string> = {
  data: "DATA",
  question: "QUESTION",
  design: "DESIGN",
  execution: "EXECUTION",
};

/** Mono prefix for a workspace kind (e.g. `data` -> `DATA`). */
export function workspaceKindPrefix(kind: string): string {
  const normalized = kind.trim().toLowerCase();
  return KIND_PREFIX[normalized] ?? (normalized.toUpperCase() || "WS");
}

/**
 * Computes `<KIND>-<n>` where `n` is the 1-based position of `workspace` among workspaces of the
 * same kind in the exact order returned by the list API.
 */
export function workspaceLabel(
  workspaces: readonly Pick<ProjectWorkspace, "id" | "kind">[],
  workspace: Pick<ProjectWorkspace, "id" | "kind">,
): string {
  const prefix = workspaceKindPrefix(workspace.kind);
  const sameKind = workspaces.filter((item) => item.kind === workspace.kind);
  const index = sameKind.findIndex((item) => item.id === workspace.id);
  const number = index >= 0 ? index + 1 : 1;
  return `${prefix}-${number}`;
}

/** True when any studio query or error state indicates 409 `DATASET_FILE_MISSING`. */
export function isStudioBroken(input: {
  progressError?: unknown;
  handoffError?: unknown;
  schemaError?: unknown;
  checksErrorCode?: string | null;
  checking?: boolean;
}): boolean {
  if (input.checking) return false;
  const errors = [input.progressError, input.handoffError, input.schemaError];
  if (errors.some((error) => error instanceof ApiError && error.code === "DATASET_FILE_MISSING")) {
    return true;
  }
  return input.checksErrorCode === "DATASET_FILE_MISSING";
}

/** Derives the coarse studio phase from workspace progress, active checks job, and broken file state. */
export function deriveStudioPhase(input: { checked: boolean; checking: boolean; broken?: boolean }): StudioPhase {
  if (input.checking) return "checking";
  return input.checked || input.broken ? "ready" : "empty";
}

/** True for integer and decimal schema types. */
export function isNumericType(type: string | null | undefined): boolean {
  const mark = formatColumnTypeMark(type);
  return mark === "#" || mark === "1.2";
}

/**
 * Maps backend schema types (`integer | number | boolean | datetime | text`) or dictionary dtypes
 * to short monospace labels shown in the schema preview and aside COLUMNS list.
 */
export function formatColumnTypeMark(type: string | null | undefined): string {
  if (!type) return "col";
  const lower = type.trim().toLowerCase();
  if (lower === "integer" || /^u?int\d*$|bigint|smallint/.test(lower)) return "#";
  if (lower === "number" || /float|double|decimal|num|real/.test(lower)) return "1.2";
  if (lower === "boolean" || /bool/.test(lower)) return "T/F";
  if (lower === "datetime" || /date|time|timestamp/.test(lower)) return "date";
  if (lower === "text" || /str|char|text|cat|obj|enum|utf/.test(lower)) return "Abc";
  return type.slice(0, 4);
}
