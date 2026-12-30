import { projectRefOf } from "@/lib/projects/project-ref";
import { projectUrl } from "@/lib/projects/project-url";
import { ApiError } from "@/types/api";

export type StudioErrorPhase = "schema" | "checks" | "seal" | "ask" | "agent";

export type StudioErrorAction =
  | { kind: "upload_dataset"; label: string; href: string }
  | { kind: "choose_data"; label: string }
  | { kind: "open_seal"; label: string }
  | { kind: "clear_parent"; label: string }
  | { kind: "retry"; label: string };

export interface StudioInlineError {
  code: string | null;
  title: string;
  message: string;
  actions: StudioErrorAction[];
}

export interface StudioErrorContext {
  phase: StudioErrorPhase;
  projectId: string;
  datasetId?: string | null;
  checked?: boolean;
  sealed?: boolean;
}

export const datasetsListHref = (projectId: string) => projectUrl(projectRefOf(projectId), "/datasets");
export const datasetDetailHref = (projectId: string, datasetId: string) =>
  `${datasetsListHref(projectId)}/${encodeURIComponent(datasetId)}`;

function extractErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  if (typeof error === "string" && error.trim()) return error;
  return "Unable to complete the request. Please try again.";
}

/**
 * Turns a backend `ApiError` or job failure into an inline alert with the backend's own message
 * and a concrete next step, branching strictly on `error.code`.
 */
export function describeStudioError(error: unknown, context: StudioErrorContext): StudioInlineError {
  const code = error instanceof ApiError ? error.code : null;
  const message = extractErrorMessage(error);
  const datasetHref = context.datasetId
    ? datasetDetailHref(context.projectId, context.datasetId)
    : datasetsListHref(context.projectId);

  switch (code) {
    case "NOT_FOUND":
      return {
        code,
        title: "Dataset version not found",
        message,
        actions: [{ kind: "choose_data", label: "Choose another dataset" }],
      };

    case "DATASET_FILE_MISSING":
      return {
        code,
        title: "Dataset file missing",
        message,
        actions: [
          {
            kind: "upload_dataset",
            label: context.phase === "schema" ? "Upload it again" : "Upload again",
            href: datasetHref,
          },
          ...(context.phase === "checks" || context.phase === "schema"
            ? ([{ kind: "choose_data", label: "Choose another version" }] as const)
            : []),
        ],
      };

    case "PLATFORM_STORAGE_REQUIRED":
      return {
        code,
        title: "Platform storage required",
        message,
        actions: [
          { kind: "upload_dataset", label: "Upload to platform", href: datasetHref },
          ...(context.phase === "checks" || context.phase === "schema"
            ? ([{ kind: "choose_data", label: "Choose another version" }] as const)
            : []),
        ],
      };

    case "PARENT_UNREADABLE":
      return {
        code,
        title: "Source version unreadable",
        message,
        actions: [
          { kind: "choose_data", label: "Choose another version" },
          { kind: "upload_dataset", label: "Open dataset", href: datasetHref },
        ],
      };

    case "OUTCOME_REQUIRED":
      return {
        code,
        title: "Outcome column required",
        message,
        actions: context.phase === "seal" ? [] : [{ kind: "open_seal", label: "Choose outcome" }],
      };

    case "NOT_SEALED":
      return {
        code,
        title: "Seal decision required",
        message,
        actions: [{ kind: "open_seal", label: "Decide seal" }],
      };

    case "DATA_REFUSED": {
      if (context.phase === "ask") {
        const actions: StudioErrorAction[] =
          context.checked && !context.sealed
            ? [
                { kind: "open_seal", label: "Decide seal" },
                { kind: "choose_data", label: "Re-run checks" },
              ]
            : [{ kind: "choose_data", label: "Run checks" }];
        return { code, title: "Workspace not ready", message, actions };
      }
      if (context.phase === "seal") {
        return {
          code,
          title: "Seal not applied",
          message,
          actions: [{ kind: "choose_data", label: "Choose data" }],
        };
      }
      return {
        code,
        title: "Checks refused",
        message,
        actions: [{ kind: "choose_data", label: "Change selection" }],
      };
    }

    case "SEALED_IN_SEVERAL":
      return {
        code,
        title: "Sealed in several workspaces",
        message,
        actions: [{ kind: "choose_data", label: "Choose another version" }],
      };

    case "TOO_MANY_TABLES":
      return {
        code,
        title: "Too many tables in session",
        message:
          error instanceof Error && error.message.trim()
            ? message
            : "A session can hold at most 10 tables. Remove a dataset or package before adding another.",
        actions: [{ kind: "choose_data", label: "Manage sources" }],
      };

    case "PACKAGE_SEALED_UNSUPPORTED":
      return {
        code,
        title: "Sealed package not supported",
        message:
          error instanceof Error && error.message.trim()
            ? message
            : "Sealed Data Packages cannot be explored yet. Choose an unsealed version or a single-table dataset.",
        actions: [{ kind: "choose_data", label: "Choose another version" }],
      };

    case "PACKAGE_NOT_SUPPORTED":
      return {
        code,
        title: "Data packages not supported yet",
        message:
          error instanceof Error && error.message.trim()
            ? message
            : "Opening a Data Workspace from a Data Package is not supported yet. Choose a single-file version instead.",
        actions: [{ kind: "choose_data", label: "Choose another version" }],
      };

    case "PACKAGE_RESOURCE_REQUIRED":
      return {
        code,
        title: "Choose a table from the collection",
        message:
          error instanceof Error && error.message.trim()
            ? message
            : "This dataset collection is not combined yet. Select one table from it in Sources before asking.",
        actions: [{ kind: "choose_data", label: "Choose table" }],
      };

    case "PACKAGE_MULTI_TABLE_UNSUPPORTED":
      return {
        code,
        title: "One table per collection supported",
        message:
          error instanceof Error && error.message.trim()
            ? message
            : "Explore currently supports selecting one table per uncombined collection. Select a single table in Sources, or configure relationships on the dataset page.",
        actions: [{ kind: "choose_data", label: "Adjust selection" }],
      };

    case "PARENT_NOT_ANSWERED":
      return {
        code,
        title: "Cannot follow up on that step",
        message,
        actions: [{ kind: "clear_parent", label: "Ask about whole tables" }],
      };

    case "SESSION_HAS_NO_DATA":
      return {
        code,
        title: "No datasets loaded in this session",
        message,
        actions: [{ kind: "choose_data", label: "Choose data" }],
      };

    case "FORMULATOR_OFF":
      return {
        code,
        title: "Data Formulator unavailable",
        message,
        actions: [{ kind: "retry", label: "Check again" }],
      };

    case "PAPERS_OFF":
      return {
        code,
        title: "Papers search unavailable",
        message,
        actions: [{ kind: "retry", label: "Dismiss" }],
      };

    case "NO_READY_PAPERS":
      return {
        code,
        title: "No ready papers selected",
        message:
          error instanceof Error && error.message.trim()
            ? message
            : "Select at least one indexed paper with Ready status before asking about papers.",
        actions: [{ kind: "choose_data", label: "Choose papers" }],
      };

    case "AGENT_UNAVAILABLE":
      return {
        code,
        title: "No agent model configured",
        message,
        actions: [{ kind: "retry", label: "Check again" }],
      };

    case "SESSION_BUSY":
      return {
        code,
        title: "Agent is already working",
        message,
        actions: [{ kind: "retry", label: "Dismiss" }],
      };

    case "REPORT_RUNNING":
      return {
        code,
        title: "A report is already running",
        message:
          error instanceof Error && error.message.trim()
            ? message
            : "This session already has a report in progress. Wait for it to finish or stop it first.",
        actions: [{ kind: "retry", label: "Dismiss" }],
      };

    case "EXPLORER_BUSY":
      return {
        code,
        title: "Explorer is busy",
        message:
          error instanceof Error && error.message.trim()
            ? message
            : "The explorer is running another task right now. Please try again in a moment.",
        actions: [{ kind: "retry", label: "Try again" }],
      };

    case "NOTHING_WAITING":
      return {
        code,
        title: "No pending decision",
        message,
        actions: [{ kind: "retry", label: "Dismiss" }],
      };

    case "NOT_RUNNING":
      return {
        code,
        title: "No active turn",
        message,
        actions: [{ kind: "retry", label: "Dismiss" }],
      };

    case "PREDICTION_REQUIRED":
      return {
        code,
        title: "Prediction required",
        message,
        actions: [{ kind: "retry", label: "Dismiss" }],
      };

    case "NOT_A_QUESTION":
    case "ANSWER_NOT_OFFERED":
      return {
        code,
        title: "Response not accepted",
        message,
        actions: [{ kind: "retry", label: "Dismiss" }],
      };

    case "BUDGET_EXCEEDED":
    case "PROJECT_BUDGET_EXCEEDED":
    case "BUDGET_FROZEN":
      return {
        code,
        title: "Project model budget reached",
        message,
        actions: [{ kind: "retry", label: "Dismiss" }],
      };

    default: {
      if (context.phase === "checks") {
        return {
          code,
          title: "Checks did not finish",
          message,
          actions: [
            { kind: "retry", label: "Try again" },
            { kind: "choose_data", label: "Choose another version" },
          ],
        };
      }
      if (context.phase === "seal") {
        return {
          code,
          title: "Could not apply seal",
          message,
          actions: [{ kind: "retry", label: "Try again" }],
        };
      }
      if (context.phase === "agent") {
        return {
          code,
          title: "Agent request did not complete",
          message,
          actions: [{ kind: "retry", label: "Dismiss" }],
        };
      }
      return {
        code,
        title: "Could not run question",
        message,
        actions: [{ kind: "retry", label: "Dismiss" }],
      };
    }
  }
}
