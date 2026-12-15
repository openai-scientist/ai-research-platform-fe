import { ApiError } from "@/types/api";

import type { StudioInlineError } from "../../data-studio-errors";
import { describeDswError } from "../workflow-errors";

export type TreatErrorArea = "preview" | "approve" | "reject" | "verify" | "compare" | "phase";

const AREA_TITLE: Record<TreatErrorArea, string> = {
  preview: "Impact preview failed",
  approve: "Step not approved",
  reject: "Step not rejected",
  verify: "Verification failed",
  compare: "Comparison failed",
  phase: "Phase transition refused",
};

function message(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  return "The request did not complete. Try again.";
}

/**
 * Inline error for a Treat or Verify write: the backend's own code and message, plus the next step
 * for the codes these routes refuse with. Branches on `error.code`, never on the message.
 */
export function describeTreatError(
  error: unknown,
  context: { area: TreatErrorArea; projectId: string; datasetId?: string | null },
): StudioInlineError {
  const code = error instanceof ApiError ? error.code : null;
  switch (code) {
    case "STEP_REFUSED":
      return {
        code,
        title: "Step refused by the data core",
        message: `${message(error)}${error instanceof ApiError && error.reason ? ` (rule: ${error.reason})` : ""}`,
        actions: [],
      };
    case "REVISION_NOT_LATEST":
      return {
        code,
        title: "The Working Revision moved on",
        message: message(error),
        actions: [{ kind: "retry", label: "Try again" }],
      };
    case "WORKSPACE_NOT_OPENED":
      return {
        code,
        title: "Workspace not opened yet",
        message: message(error),
        actions: [{ kind: "choose_data", label: "Open from an intake version" }],
      };
    case "NOT_FOUND":
      return {
        code,
        title: "Not found",
        message: message(error),
        actions: [{ kind: "retry", label: "Try again" }],
      };
    case "DATA_REFUSED":
    case "JOB_FAILED":
      return { code, title: AREA_TITLE[context.area], message: message(error), actions: [] };
    default:
      if (context.area === "phase") {
        return describeDswError(error, { area: "phase", projectId: context.projectId, datasetId: context.datasetId });
      }
      if (code === "FORBIDDEN" || code === "PROJECT_NOT_WRITABLE") {
        return { code, title: "Write access required", message: message(error), actions: [] };
      }
      return {
        code,
        title: AREA_TITLE[context.area],
        message: message(error),
        actions: [{ kind: "retry", label: "Try again" }],
      };
  }
}
