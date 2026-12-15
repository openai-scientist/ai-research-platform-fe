import type {
  HandedConstraint,
  PurposeViewCreateRequest,
  RowFilter,
  RowFilterOperator,
  TimingQuestionItem,
} from "@/lib/api/services/dsw";
import { ApiError } from "@/types/api";

import { datasetDetailHref, datasetsListHref, type StudioInlineError } from "../../data-studio-errors";

export const ROW_FILTER_OPERATORS: readonly { value: RowFilterOperator; label: string; needsValue: boolean }[] = [
  { value: "==", label: "equals (==)", needsValue: true },
  { value: "!=", label: "not equals (!=)", needsValue: true },
  { value: "<", label: "less than (<)", needsValue: true },
  { value: "<=", label: "at most (<=)", needsValue: true },
  { value: ">", label: "greater than (>)", needsValue: true },
  { value: ">=", label: "at least (>=)", needsValue: true },
  { value: "in", label: "in list (comma-separated)", needsValue: true },
  { value: "not_in", label: "not in list (comma-separated)", needsValue: true },
  { value: "not_missing", label: "is not missing", needsValue: false },
];

export type TimingFilterMode = "all" | "open" | "answered" | "forbidden";

export interface TimingSummary {
  total: number;
  withheldCount: number;
  isWithheld: boolean;
  answeredCount: number;
  openCount: number;
  forbiddenCount: number;
}

export function summarizeTimingQuestions(questions: readonly TimingQuestionItem[]): TimingSummary {
  const total = questions.length;
  const withheldCount = questions.filter((q) => q.withheld).length;
  const isWithheld = total > 0 && withheldCount === total;
  const answeredCount = questions.filter((q) => !q.withheld && q.answer !== null).length;
  const openCount = questions.filter((q) => !q.withheld && q.answer === null).length;
  const forbiddenCount = questions.filter((q) => !q.withheld && q.answer?.known_before === false).length;

  return {
    total,
    withheldCount,
    isWithheld,
    answeredCount,
    openCount,
    forbiddenCount,
  };
}

export function filterTimingQuestions(
  questions: readonly TimingQuestionItem[],
  mode: TimingFilterMode,
  search: string,
): TimingQuestionItem[] {
  const query = search.trim().toLowerCase();
  return questions.filter((q) => {
    if (q.withheld) return false;
    if (mode === "open" && q.answer !== null) return false;
    if (mode === "answered" && q.answer === null) return false;
    if (mode === "forbidden" && q.answer?.known_before !== false) return false;
    if (query) {
      const hay = `${q.column ?? ""} ${q.question ?? ""} ${q.why}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });
}

export function partitionConstraints(constraints: readonly HandedConstraint[]): {
  binding: HandedConstraint[];
  informational: HandedConstraint[];
  forbiddenColumns: string[];
} {
  const binding: HandedConstraint[] = [];
  const informational: HandedConstraint[] = [];
  const forbiddenSet = new Set<string>();

  for (const c of constraints) {
    if (c.binding) binding.push(c);
    else informational.push(c);
    if (c.kind === "forbidden_column") {
      for (const col of c.columns) forbiddenSet.add(col);
    }
  }

  return {
    binding,
    informational,
    forbiddenColumns: [...forbiddenSet],
  };
}

export interface RowFilterDraft {
  id: string;
  column: string;
  op: RowFilterOperator;
  rawValue: string;
  reason: string;
}

function coerceScalar(raw: string, columnType?: string | null): unknown {
  const trimmed = raw.trim();
  if (columnType === "integer" || columnType === "number") {
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (columnType === "boolean") {
    if (trimmed.toLowerCase() === "true") return true;
    if (trimmed.toLowerCase() === "false") return false;
  }
  return trimmed;
}

export function parseRowFilterValue(
  op: RowFilterOperator,
  rawValue: string,
  columnType?: string | null,
): { ok: true; value: unknown } | { ok: false; error: string } {
  if (op === "not_missing") {
    return { ok: true, value: undefined };
  }

  const trimmed = rawValue.trim();
  if (!trimmed) {
    return { ok: false, error: `Operator "${op}" requires a value.` };
  }

  if (op === "in" || op === "not_in") {
    const items = trimmed
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => coerceScalar(part, columnType));
    if (items.length === 0) {
      return { ok: false, error: `Operator "${op}" requires at least one comma-separated value.` };
    }
    return { ok: true, value: items };
  }

  if (op === "<" || op === "<=" || op === ">" || op === ">=") {
    const numeric = Number(trimmed);
    if (!Number.isFinite(numeric)) {
      return { ok: false, error: `Operator "${op}" requires a numeric value.` };
    }
    return { ok: true, value: numeric };
  }

  return { ok: true, value: coerceScalar(trimmed, columnType) };
}

export interface PurposeViewValidationResult {
  ok: boolean;
  errors: string[];
  payload: PurposeViewCreateRequest | null;
}

export function buildPurposeViewPayload(input: {
  name: string;
  purpose: string;
  reason: string;
  columns: readonly string[];
  filters: readonly RowFilterDraft[];
  outcome: string | null;
  forbiddenColumns: readonly string[];
  columnTypes?: ReadonlyMap<string, string | null>;
}): PurposeViewValidationResult {
  const errors: string[] = [];
  const name = input.name.trim();
  const purpose = input.purpose.trim();
  const reason = input.reason.trim();

  if (!name) errors.push("View name is required.");
  if (!purpose) errors.push("View purpose is required.");
  if (!reason) errors.push("A reason for creating this view is required.");
  if (input.columns.length === 0) errors.push("Select at least one column.");

  if (input.outcome && input.columns.includes(input.outcome)) {
    const banned = input.columns.filter((c) => input.forbiddenColumns.includes(c));
    if (banned.length > 0) {
      errors.push(
        `Cannot include forbidden post-outcome column${banned.length === 1 ? "" : "s"} (${banned.join(", ")}) in a view that holds the outcome (${input.outcome}).`,
      );
    }
  }

  const parsedFilters: RowFilter[] = [];
  for (const draft of input.filters) {
    if (!draft.column) {
      errors.push("Each row filter must choose a column.");
      continue;
    }
    if (input.outcome && draft.column === input.outcome) {
      errors.push(`Rows cannot be filtered by the outcome column (${input.outcome}).`);
      continue;
    }
    const filterReason = draft.reason.trim();
    if (!filterReason) {
      errors.push(`Row filter on "${draft.column}" requires a reason.`);
      continue;
    }
    const parsed = parseRowFilterValue(draft.op, draft.rawValue, input.columnTypes?.get(draft.column));
    if (!parsed.ok) {
      errors.push(`Row filter on "${draft.column}": ${parsed.error}`);
      continue;
    }
    parsedFilters.push({
      column: draft.column,
      op: draft.op,
      ...(parsed.value !== undefined ? { value: parsed.value } : {}),
      reason: filterReason,
    });
  }

  if (errors.length > 0) {
    return { ok: false, errors, payload: null };
  }

  return {
    ok: true,
    errors: [],
    payload: {
      name,
      purpose,
      columns: [...input.columns],
      filters: parsedFilters,
      reason,
    },
  };
}

export interface SchemaPropertySummary {
  name: string;
  required: boolean;
  typeLabel: string;
  description: string | null;
}

export function extractSchemaSummary(schema: Record<string, unknown> | null | undefined): {
  id: string | null;
  title: string | null;
  properties: SchemaPropertySummary[];
} {
  if (!schema || typeof schema !== "object") {
    return { id: null, title: null, properties: [] };
  }
  const id = typeof schema.$id === "string" ? schema.$id : null;
  const title = typeof schema.title === "string" ? schema.title : null;
  const requiredSet = new Set(
    Array.isArray(schema.required) ? schema.required.filter((r): r is string => typeof r === "string") : [],
  );
  const rawProps =
    schema.properties && typeof schema.properties === "object" && !Array.isArray(schema.properties)
      ? (schema.properties as Record<string, unknown>)
      : {};

  const properties: SchemaPropertySummary[] = Object.entries(rawProps).map(([name, raw]) => {
    const def = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
    let typeLabel = "object";
    if (typeof def.type === "string") {
      typeLabel = def.type;
    } else if (typeof def.const === "string") {
      typeLabel = `"${def.const}"`;
    } else if (typeof def.$ref === "string") {
      typeLabel = def.$ref.split("/").pop() ?? "ref";
    } else if (Array.isArray(def.anyOf)) {
      const kinds = def.anyOf
        .map((branch) => {
          if (!branch || typeof branch !== "object") return null;
          const rec = branch as Record<string, unknown>;
          if (typeof rec.type === "string") return rec.type;
          if (typeof rec.$ref === "string") return rec.$ref.split("/").pop() ?? "ref";
          return null;
        })
        .filter((k): k is string => Boolean(k));
      if (kinds.length > 0) typeLabel = kinds.join(" | ");
    }
    const description = typeof def.description === "string" ? def.description : null;
    return {
      name,
      required: requiredSet.has(name),
      typeLabel,
      description,
    };
  });

  return { id, title, properties };
}

export function formatConstraintValue(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map((item) => String(item)).join(", ");
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== null && v !== undefined && v !== "")
      .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : String(v)}`);
    return entries.length > 0 ? entries.join(" · ") : null;
  }
  return null;
}

export type HandoffErrorArea = "handoff" | "questions" | "answer" | "view" | "schema" | "publish";

export function describeHandoffError(
  error: unknown,
  context: { area: HandoffErrorArea; projectId: string; datasetId?: string | null },
): StudioInlineError {
  const code = error instanceof ApiError ? error.code : null;
  let message =
    error instanceof Error && error.message.trim()
      ? error.message.trim()
      : typeof error === "string" && error.trim()
        ? error.trim()
        : "The handoff request did not complete.";

  if (error instanceof ApiError && Array.isArray(error.details) && error.details.length > 0) {
    const detailLines = error.details.map((d) => (d.field ? `${d.field}: ${d.message}` : d.message)).filter(Boolean);
    if (detailLines.length > 0) {
      message = `${message} (${detailLines.join("; ")})`;
    }
  }

  const datasetHref = context.datasetId
    ? datasetDetailHref(context.projectId, context.datasetId)
    : datasetsListHref(context.projectId);

  switch (code) {
    case "PUBLISH_BLOCKED":
      return {
        code,
        title: "Publication blocked by integrity checks",
        message,
        actions: [],
      };

    case "RESTATEMENT_REQUIRED":
      return {
        code,
        title: "Guided mode restatement required",
        message,
        actions: [],
      };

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
      const titles: Record<HandoffErrorArea, string> = {
        handoff: "Handoff document unavailable",
        questions: "Timing questions unavailable",
        answer: "Timing answer refused",
        view: "Purpose view refused",
        schema: "Handoff schema unavailable",
        publish: "Publish refused",
      };
      return {
        code,
        title: titles[context.area],
        message,
        actions: [],
      };
    }

    default: {
      const fallbackTitles: Record<HandoffErrorArea, string> = {
        handoff: "Could not load handoff document",
        questions: "Could not load timing questions",
        answer: "Could not record timing answer",
        view: "Could not create purpose view",
        schema: "Could not load handoff schema",
        publish: "Could not publish revision",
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
