import { ApiError } from "@/types/api";

import {
  datasetDetailHref,
  datasetsListHref,
  describeStudioError,
  type StudioInlineError,
} from "../data-studio-errors";

export type DswErrorArea =
  | "checks"
  | "seal"
  | "outcome"
  | "open"
  | "phase"
  | "params"
  | "dictionary"
  | "context"
  | "documents";

export interface DswErrorContext {
  area: DswErrorArea;
  projectId: string;
  datasetId?: string | null;
}

function extractMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  if (typeof error === "string" && error.trim()) return error.trim();
  return "The request did not complete. Review the inputs and try again.";
}

/**
 * Turns any DSW backend `ApiError` or job failure into a `StudioInlineError` with the backend's
 * exact code and message plus a concrete next step — never a generic toast.
 */
export function describeDswError(error: unknown, context: DswErrorContext): StudioInlineError {
  if (context.area === "checks" || context.area === "seal") {
    return describeStudioError(error, {
      phase: context.area,
      projectId: context.projectId,
      datasetId: context.datasetId,
    });
  }

  const code = error instanceof ApiError ? error.code : null;
  const message = extractMessage(error);
  const datasetHref = context.datasetId
    ? datasetDetailHref(context.projectId, context.datasetId)
    : datasetsListHref(context.projectId);

  switch (code) {
    case "DATASET_FILE_MISSING":
      return {
        code,
        title: "Dataset file missing",
        message,
        actions: [
          { kind: "upload_dataset", label: "Upload dataset again", href: datasetHref },
          { kind: "choose_data", label: "Switch dataset version" },
        ],
      };

    case "VERSION_NOT_OPENABLE":
      return {
        code,
        title: "Raw file cannot be opened directly",
        message,
        actions: [{ kind: "choose_data", label: "Choose an intake or published version" }],
      };

    case "WORKSPACE_ALREADY_OPENED":
      return {
        code,
        title: "Workspace already opened",
        message,
        actions: [],
      };

    case "FILE_TOO_LARGE":
      return {
        code,
        title: "Document exceeds size limit",
        message,
        actions: [],
      };

    case "FORBIDDEN":
    case "PROJECT_NOT_WRITABLE":
      return {
        code,
        title: "Write access required",
        message,
        actions: [],
      };

    case "VALIDATION_ERROR":
      return {
        code,
        title: "Check the form inputs",
        message,
        actions: [],
      };

    case "DATA_REFUSED": {
      const titles: Record<Exclude<DswErrorArea, "checks" | "seal">, string> = {
        outcome: "Outcome could not be declared",
        open: "Could not open workspace",
        phase: "Phase transition refused",
        params: "Threshold change refused",
        dictionary: "Column role change refused",
        context: "Context correction refused",
        documents: "Document could not be attached",
      };
      return {
        code,
        title: titles[context.area],
        message,
        actions: [],
      };
    }

    default: {
      const fallbackTitles: Record<Exclude<DswErrorArea, "checks" | "seal">, string> = {
        outcome: "Could not declare outcome",
        open: "Could not open workspace",
        phase: "Could not change phase",
        params: "Could not update threshold",
        dictionary: "Could not confirm column role",
        context: "Could not update context",
        documents: "Could not upload document",
      };
      return {
        code,
        title: fallbackTitles[context.area],
        message,
        actions: [{ kind: "retry", label: "Try again" }],
      };
    }
  }
}
