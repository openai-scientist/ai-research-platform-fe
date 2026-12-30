import { z } from "zod";

import { ApiError } from "@/types/api";

export const PACKAGE_RESOURCE_ROLES = ["primary", "stack", "lookup", "aside"] as const;
export type PackageResourceRole = (typeof PACKAGE_RESOURCE_ROLES)[number];

export const PACKAGE_RELATION_CONFIDENCES = ["high", "check", "none"] as const;
export type PackageRelationConfidence = (typeof PACKAGE_RELATION_CONFIDENCES)[number];

export const PACKAGE_LAYOUTS = ["file", "package"] as const;
export type PackageLayout = (typeof PACKAGE_LAYOUTS)[number];

export const PACKAGE_EXPORT_FORMATS = ["datapackage", "croissant", "datacite", "dcat-us"] as const;
export type PackageExportFormat = (typeof PACKAGE_EXPORT_FORMATS)[number];

/** BE-1 limit: at most 19 resources so `datapackage.json` fits within the 20-member ZIP limit. */
export const MAX_PACKAGE_RESOURCES = 19;

/** Reserved column added by `logos_dataset.combine` (`SOURCE_COLUMN`) when stacking tables. */
export const STACK_SOURCE_COLUMN = "source_file";

export const TABULAR_FORMATS = new Set(["csv", "tsv", "xlsx", "xls", "sav", "zsav", "dta", "parquet"]);

export const PACKAGE_ERROR_CODES = [
  "PACKAGE_NO_TABLE",
  "PACKAGE_NO_PRIMARY",
  "PACKAGE_TWO_PRIMARY",
  "PACKAGE_TOO_MANY_RESOURCES",
  "RESOURCE_NAME_TAKEN",
  "PACKAGE_IN_USE",
  "PACKAGE_INTEGRITY_ERROR",
  "USE_PACKAGE_EXPORT",
  "PACKAGE_NOT_SUPPORTED",
  "DATASET_FILE_MISSING",
] as const;
export type PackageErrorCode = (typeof PACKAGE_ERROR_CODES)[number];

/** Plain-English messages keyed by backend `error.code` for BE-1 Data Package errors. */
export const PACKAGE_ERROR_MESSAGES: Record<PackageErrorCode, string> = {
  PACKAGE_NO_TABLE: "A package needs at least one tabular file (such as CSV, Excel, SPSS, or Stata).",
  PACKAGE_NO_PRIMARY: "Choose exactly one resource as the primary table.",
  PACKAGE_TWO_PRIMARY:
    "Only one resource can be the primary table. Change the other primary tables to Stack, Lookup, or Aside.",
  PACKAGE_TOO_MANY_RESOURCES: `A package can contain at most ${MAX_PACKAGE_RESOURCES} files.`,
  RESOURCE_NAME_TAKEN: "Two files in this package have the same resource name. Rename one before uploading.",
  PACKAGE_IN_USE: "This package version is already in use and cannot be edited. Upload a new version instead.",
  PACKAGE_INTEGRITY_ERROR: "Export stopped because a stored file does not match the package's recorded integrity hash.",
  USE_PACKAGE_EXPORT: "This version is a Data Package. Use Export to download the package (.zip).",
  PACKAGE_NOT_SUPPORTED:
    "Opening a Data Workspace from a Data Package is not supported yet. Choose a single-file version instead.",
  DATASET_FILE_MISSING: "This package file is missing from storage. Upload the package again.",
};

export const packageResourceRoleSchema = z.enum(PACKAGE_RESOURCE_ROLES);
export const packageLayoutSchema = z.enum(PACKAGE_LAYOUTS);

export const packageTableFieldSchema = z
  .object({
    name: z.string(),
    type: z.string().optional(),
    format: z.string().optional(),
    title: z.string().optional(),
    description: z.string().optional(),
  })
  .passthrough();

export const packageForeignKeySchema = z
  .object({
    fields: z.union([z.string(), z.array(z.string())]),
    reference: z
      .object({
        resource: z.string().optional(),
        fields: z.union([z.string(), z.array(z.string())]),
      })
      .passthrough(),
  })
  .passthrough();

export const packageTableSchema = z
  .object({
    fields: z.array(packageTableFieldSchema).optional().default([]),
    primaryKey: z.union([z.string(), z.array(z.string())]).optional(),
    foreignKeys: z.array(packageForeignKeySchema).optional(),
  })
  .passthrough();

export type PackageTableSchema = z.infer<typeof packageTableSchema>;

/**
 * Resource schema matching BE-1 `GET /versions/{version_id}`:
 * `{name, path, format, mediatype, bytes, sha256, md5, row_count, column_names, schema, role, key, position}`.
 * `row_count`, `column_names`, and `schema` may be null for non-table files.
 */
const rawPackageResourceSchema = z
  .object({
    id: z.string().optional(),
    version_id: z.string().optional(),
    name: z.string().min(1),
    path: z.string().optional(),
    original_filename: z.string().nullable().optional(),
    format: z.string().nullable().optional(),
    mediatype: z.string().nullable().optional(),
    bytes: z.number().nonnegative().optional(),
    size_bytes: z.number().nonnegative().optional(),
    sha256: z.string().nullable().optional(),
    md5: z.string().nullable().optional(),
    row_count: z.number().int().nonnegative().nullable().optional(),
    column_names: z.array(z.string()).nullable().optional(),
    schema: packageTableSchema.nullable().optional(),
    role: z
      .string()
      .nullable()
      .optional()
      .transform((value): PackageResourceRole => {
        if (value === "primary" || value === "stack" || value === "lookup" || value === "aside") {
          return value;
        }
        return "aside";
      }),
    key: z.string().nullable().optional(),
    position: z.number().int().nonnegative().optional(),
  })
  .passthrough();

export const packageResourceSchema = rawPackageResourceSchema.transform((raw) => {
  const columns =
    raw.column_names ??
    raw.schema?.fields.map((field) => field.name).filter((name): name is string => Boolean(name)) ??
    [];
  const format = (raw.format ?? inferFormatFromPath(raw.path ?? raw.original_filename ?? raw.name)).toLowerCase();
  return {
    id: raw.id ?? raw.name,
    name: raw.name,
    path: raw.path ?? raw.original_filename ?? raw.name,
    original_filename: raw.original_filename ?? null,
    format,
    mediatype: raw.mediatype ?? null,
    bytes: raw.bytes ?? raw.size_bytes ?? 0,
    sha256: raw.sha256 ?? "",
    md5: raw.md5 ?? null,
    row_count: raw.row_count ?? null,
    column_names: columns,
    schema: raw.schema ?? null,
    role: raw.role ?? ("aside" as PackageResourceRole),
    key: raw.key?.trim() ? raw.key.trim() : null,
    position: raw.position ?? 0,
  };
});

export type PackageResource = z.output<typeof packageResourceSchema>;

const packageLicenseItemSchema = z.union([
  z.string().transform((name) => ({ name, title: name, path: null as string | null })),
  z
    .object({
      name: z.string().optional(),
      title: z.string().optional(),
      path: z.string().nullable().optional(),
    })
    .passthrough()
    .transform((item) => ({
      name: item.name ?? item.title ?? "",
      title: item.title ?? item.name ?? "",
      path: item.path ?? null,
    })),
]);

const packageContributorItemSchema = z.union([
  z.string().transform((title) => ({
    title,
    email: null as string | null,
    roles: ["author"] as string[],
  })),
  z
    .object({
      title: z.string().optional(),
      name: z.string().optional(),
      givenName: z.string().optional(),
      familyName: z.string().optional(),
      email: z.string().nullable().optional(),
      roles: z.array(z.string()).optional(),
    })
    .passthrough()
    .transform((item) => {
      const fullName = [item.givenName, item.familyName].filter(Boolean).join(" ").trim();
      return {
        title: (item.title ?? item.name ?? fullName) || (item.email ?? "Contributor"),
        email: item.email ?? null,
        roles: item.roles ?? ["author"],
      };
    }),
]);

const packageSourceItemSchema = z
  .object({
    title: z.string().optional(),
    path: z.string().nullable().optional(),
  })
  .passthrough()
  .transform((item) => ({
    title: item.title ?? item.path ?? "",
    path: item.path ?? null,
  }));

/** Frictionless Data Package v2 descriptor stored on `dataset_versions.descriptor`. */
export const packageDescriptorSchema = z
  .object({
    name: z.string().nullable().optional(),
    title: z.string().nullable().optional(),
    description: z.string().nullable().optional(),
    version: z.string().nullable().optional(),
    license: z.string().nullable().optional(),
    licenses: z.array(packageLicenseItemSchema).nullable().optional(),
    contributors: z.array(packageContributorItemSchema).nullable().optional(),
    creators: z.array(packageContributorItemSchema).nullable().optional(),
    keywords: z.array(z.string()).nullable().optional(),
    sources: z.array(packageSourceItemSchema).nullable().optional(),
    homepage: z.string().nullable().optional(),
    doi: z.string().nullable().optional(),
    resources: z.array(z.unknown()).nullable().optional(),
    "logos:combination_confirmed": z.boolean().nullable().optional(),
  })
  .passthrough()
  .transform((raw) => {
    let licenses: { name: string; title: string; path: string | null }[] = [];
    if (raw.licenses && raw.licenses.length > 0) {
      licenses = raw.licenses.filter((item) => Boolean(item.name || item.title));
    } else if (raw.license?.trim()) {
      licenses = [{ name: raw.license.trim(), title: raw.license.trim(), path: null }];
    }
    const contributors = (raw.contributors ?? raw.creators ?? []).filter((item) => Boolean(item.title));
    return {
      name: raw.name ?? null,
      title: raw.title ?? null,
      description: raw.description ?? null,
      version: raw.version ?? null,
      licenses,
      contributors,
      keywords: (raw.keywords ?? []).map((kw) => kw.trim()).filter(Boolean),
      sources: (raw.sources ?? []).filter((src) => Boolean(src.title || src.path)),
      homepage: raw.homepage ?? null,
      doi: raw.doi ?? null,
      resource_count: raw.resources?.length ?? null,
      ...(typeof raw["logos:combination_confirmed"] === "boolean"
        ? { combination_confirmed: raw["logos:combination_confirmed"] }
        : {}),
    };
  });

export type PackageDescriptor = z.output<typeof packageDescriptorSchema>;

function stringFromDetails(
  details: Record<string, unknown> | null | undefined,
  keys: readonly string[],
): string | null {
  if (!details) return null;
  for (const key of keys) {
    const val = details[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return null;
}

function stringListFromDetails(details: Record<string, unknown> | null | undefined, keys: readonly string[]): string[] {
  if (!details) return [];
  for (const key of keys) {
    const val = details[key];
    if (Array.isArray(val)) {
      const items = val.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
      if (items.length > 0) return items;
    }
  }
  return [];
}

export const combineRefusalSchema = z
  .object({
    reason: z.string().optional(),
    code: z.string().optional(),
    resource: z.string().nullable().optional(),
    label: z.string().nullable().optional(),
    file: z.string().nullable().optional(),
    column: z.string().nullable().optional(),
    key: z.string().nullable().optional(),
    columns: z.array(z.string()).nullable().optional(),
    message: z.string().nullable().optional(),
    details: z.record(z.string(), z.unknown()).nullable().optional(),
  })
  .passthrough()
  .transform((raw) => {
    const details = raw.details ?? null;
    const resource =
      raw.resource ??
      raw.label ??
      raw.file ??
      stringFromDetails(details, ["label", "resource", "file", "table", "lookup", "stack"]);
    const columnsFromDetails = stringListFromDetails(details, [
      "columns",
      "clashing_columns",
      "missing_columns",
      "extra_columns",
      "diff_columns",
      "mismatched_columns",
    ]);
    const columns = raw.columns && raw.columns.length > 0 ? raw.columns : columnsFromDetails;
    const column: string | null =
      raw.column ??
      raw.key ??
      stringFromDetails(details, ["key", "column", "field", "source_column"]) ??
      columns.at(0) ??
      null;
    return {
      reason: raw.reason ?? raw.code ?? "combine_refused",
      resource: resource ?? null,
      column,
      columns,
      message: raw.message ?? null,
      details,
    };
  });

export type CombineRefusal = z.output<typeof combineRefusalSchema>;

export const combineContributionSchema = z
  .object({
    resource: z.string().optional(),
    label: z.string().optional(),
    name: z.string().optional(),
    role: z
      .string()
      .nullable()
      .optional()
      .transform((value): PackageResourceRole => {
        if (value === "primary" || value === "stack" || value === "lookup" || value === "aside") {
          return value;
        }
        return "aside";
      }),
    rows_added: z.number().int().nonnegative().nullable().optional(),
    row_count: z.number().int().nonnegative().nullable().optional(),
    rows: z.number().int().nonnegative().nullable().optional(),
    key: z.string().nullable().optional(),
    matched_rows: z.number().int().nonnegative().nullable().optional(),
    matches: z.number().int().nonnegative().nullable().optional(),
    unmatched_rows: z.number().int().nonnegative().nullable().optional(),
    missed_rows: z.number().int().nonnegative().nullable().optional(),
    misses: z.number().int().nonnegative().nullable().optional(),
    lookup_misses: z.number().int().nonnegative().nullable().optional(),
    columns_added: z
      .union([z.array(z.string()), z.number().int().nonnegative()])
      .nullable()
      .optional(),
  })
  .passthrough()
  .transform((raw) => {
    let columnsAdded: number | null = null;
    let columnsAddedNames: string[] = [];
    if (Array.isArray(raw.columns_added)) {
      columnsAddedNames = raw.columns_added;
      columnsAdded = raw.columns_added.length;
    } else if (typeof raw.columns_added === "number") {
      columnsAdded = raw.columns_added;
    }
    return {
      resource: raw.label ?? raw.resource ?? raw.name ?? "resource",
      role: raw.role ?? ("aside" as PackageResourceRole),
      rows_added: raw.rows_added ?? raw.rows ?? raw.row_count ?? 0,
      key: raw.key ?? null,
      matched_rows: raw.matched_rows ?? raw.matches ?? null,
      missed_rows: raw.unmatched_rows ?? raw.missed_rows ?? raw.misses ?? raw.lookup_misses ?? null,
      columns_added: columnsAdded,
      columns_added_names: columnsAddedNames,
    };
  });

export type CombineContribution = z.output<typeof combineContributionSchema>;

const combinePrimarySchema = z
  .object({
    label: z.string(),
    rows: z.number().int().nonnegative(),
  })
  .passthrough();

/**
 * Matches BE-1 `GET /versions/{version_id}` `combine` payload:
 * - OK: `{status: "ok", primary: {label, rows}, parts, rows, columns}`
 *   (stack parts: `{role, label, rows}`; lookup parts also have `{key, matched_rows, unmatched_rows, columns_added}`)
 * - Refused: `{status: "refused", reason, message, details}`
 */
export const combineReportSchema = z
  .object({
    status: z.enum(["ok", "ready", "refused", "pending", "unconfigured"]).optional(),
    ok: z.boolean().optional(),
    primary: combinePrimarySchema.nullable().optional(),
    parts: z.array(combineContributionSchema).nullable().optional(),
    rows: z.number().int().nonnegative().nullable().optional(),
    columns: z
      .union([z.array(z.string()), z.number().int().nonnegative()])
      .nullable()
      .optional(),
    reason: z.string().nullable().optional(),
    message: z.string().nullable().optional(),
    details: z.record(z.string(), z.unknown()).nullable().optional(),
    // Defensive aliases for alternate/local preview shapes.
    total_rows: z.number().int().nonnegative().nullable().optional(),
    combined_rows: z.number().int().nonnegative().nullable().optional(),
    row_count: z.number().int().nonnegative().nullable().optional(),
    total_columns: z.number().int().nonnegative().nullable().optional(),
    combined_columns: z.number().int().nonnegative().nullable().optional(),
    column_count: z.number().int().nonnegative().nullable().optional(),
    primary_resource: z.string().nullable().optional(),
    contributions: z.array(combineContributionSchema).nullable().optional(),
    files: z.array(combineContributionSchema).nullable().optional(),
    resources: z.array(combineContributionSchema).nullable().optional(),
    refusals: z.array(combineRefusalSchema).nullable().optional(),
    errors: z.array(combineRefusalSchema).nullable().optional(),
    approximate: z.boolean().optional(),
  })
  .passthrough()
  .transform((raw) => {
    const listRefusals = raw.refusals ?? raw.errors ?? [];
    let refusals = listRefusals;
    if (refusals.length === 0 && (raw.status === "refused" || raw.ok === false || raw.reason)) {
      const topRefusal = combineRefusalSchema.parse({
        reason: raw.reason ?? "combine_refused",
        message: raw.message ?? null,
        details: raw.details ?? null,
      });
      refusals = [topRefusal];
    }

    let contributions: CombineContribution[] = [];
    if (raw.primary || raw.parts) {
      if (raw.primary) {
        contributions.push({
          resource: raw.primary.label,
          role: "primary",
          rows_added: raw.primary.rows,
          key: null,
          matched_rows: null,
          missed_rows: null,
          columns_added: null,
          columns_added_names: [],
        });
      }
      if (raw.parts) {
        contributions = [...contributions, ...raw.parts];
      }
    } else {
      contributions = raw.contributions ?? raw.files ?? raw.resources ?? [];
    }

    let totalColumns: number | null = raw.total_columns ?? raw.combined_columns ?? raw.column_count ?? null;
    if (totalColumns === null) {
      if (Array.isArray(raw.columns)) totalColumns = raw.columns.length;
      else if (typeof raw.columns === "number") totalColumns = raw.columns;
    }

    let normalizedStatus: "ok" | "refused" | "pending" | "unconfigured" = "ok";
    if (raw.status === "unconfigured") normalizedStatus = "unconfigured";
    else if (raw.status === "refused" || raw.ok === false || refusals.length > 0) normalizedStatus = "refused";
    else if (raw.status === "pending") normalizedStatus = "pending";

    return {
      status: normalizedStatus,
      total_rows: raw.rows ?? raw.total_rows ?? raw.combined_rows ?? raw.row_count ?? null,
      total_columns: totalColumns,
      primary_resource: raw.primary?.label ?? raw.primary_resource ?? null,
      contributions,
      refusals,
      approximate: Boolean(raw.approximate),
    };
  });

export type CombineReport = z.output<typeof combineReportSchema>;

export const suggestedRelationResourceSchema = z
  .object({
    name: z.string().min(1),
    role: packageResourceRoleSchema.nullable().optional(),
    key: z.string().nullable().optional(),
    via: z.string().nullable().optional(),
    cardinality: z.string().nullable().optional(),
    coverage: z.number().nullable().optional(),
    unique_on_lookup: z.boolean().nullable().optional(),
    confidence: z.string().nullable().optional(),
    reason: z.string().nullable().optional(),
  })
  .passthrough()
  .transform((raw) => {
    const normalizedConfidence = raw.confidence?.trim().toLowerCase();
    let confidence: PackageRelationConfidence = "none";
    if (normalizedConfidence === "high" || normalizedConfidence === "check") {
      confidence = normalizedConfidence;
    }
    return {
      name: raw.name,
      role: raw.role ?? ("aside" as PackageResourceRole),
      key: raw.key?.trim() ? raw.key.trim() : null,
      via: raw.via?.trim() ? raw.via.trim() : null,
      cardinality: raw.cardinality?.trim() ? raw.cardinality.trim() : null,
      coverage: typeof raw.coverage === "number" && Number.isFinite(raw.coverage) ? raw.coverage : null,
      unique_on_lookup: typeof raw.unique_on_lookup === "boolean" ? raw.unique_on_lookup : null,
      confidence,
      reason: raw.reason?.trim() ? raw.reason.trim() : null,
    };
  });

export type SuggestedRelationResource = z.output<typeof suggestedRelationResourceSchema>;

/**
 * Matches backend `stacks` entries:
 * `{"head": "sales-january", "resources": ["sales-january", "sales-february"]}`.
 * `head` is the group's main file (even when not the selected primary).
 */
export const suggestedStackGroupSchema = z
  .object({
    head: z.string().min(1),
    resources: z.array(z.string().min(1)).nullable().optional(),
  })
  .passthrough()
  .transform((group) => {
    const head = group.head.trim();
    const members = (group.resources ?? []).map((item) => item.trim()).filter(Boolean);
    if (head && !members.includes(head)) members.unshift(head);
    return { head, resources: members };
  });

export type SuggestedStackGroup = z.output<typeof suggestedStackGroupSchema>;

/**
 * Matches `GET /versions/{version_id}/relations/suggest` and `POST /versions/package` `data.relations`:
 * `{primary, resources: [{name, role, key, via, cardinality, coverage, unique_on_lookup, confidence, reason}], stacks: [{head, resources}], sampled}`.
 */
export const packageRelationSuggestionSchema = z
  .object({
    primary: z.string().nullable().optional(),
    resources: z.array(suggestedRelationResourceSchema).nullable().optional(),
    stacks: z.array(suggestedStackGroupSchema).nullable().optional(),
    sampled: z.boolean().nullable().optional(),
  })
  .passthrough()
  .transform((raw) => ({
    primary: raw.primary?.trim() ? raw.primary.trim() : null,
    resources: raw.resources ?? [],
    stacks: (raw.stacks ?? []).filter((group) => Boolean(group.head)),
    sampled: Boolean(raw.sampled),
  }));

export type PackageRelationSuggestion = z.output<typeof packageRelationSuggestionSchema>;

/** True when a parsed relation suggestion actually contains per-resource metadata (roles, keys, aside reasons). */
export function hasRelationSuggestionResources(
  suggestion: PackageRelationSuggestion | null | undefined,
): suggestion is PackageRelationSuggestion {
  return Boolean(suggestion && suggestion.resources.length > 0);
}

export const packageVersionDetailSchema = z
  .object({
    id: z.string(),
    dataset_id: z.string(),
    version_number: z.number().int().nonnegative(),
    original_filename: z.string().nullable().optional(),
    size_bytes: z.number().nonnegative().nullable().optional(),
    sha256: z.string().nullable().optional(),
    name_suggestion: z.object({ status: z.string(), name: z.string().nullish() }).nullish(),
    package_sha256: z.string().nullable().optional(),
    descriptor_key: z.string().nullable().optional(),
    row_count: z.number().int().nonnegative().nullable().optional(),
    column_names: z.array(z.string()).nullable().optional(),
    created_by_user_id: z.string().nullable().optional(),
    created_at: z.string().nullable().optional(),
    layout: packageLayoutSchema.nullable().optional(),
    resource_count: z.number().int().nonnegative().nullable().optional(),
    descriptor: packageDescriptorSchema.nullable().optional(),
    resources: z.array(packageResourceSchema).nullable().optional(),
    combine: combineReportSchema.nullable().optional(),
    relations: packageRelationSuggestionSchema.nullable().optional(),
  })
  .passthrough()
  .transform((raw) => {
    const resources = raw.resources ?? [];
    const inferredLayout: PackageLayout =
      raw.layout ??
      (raw.package_sha256 ||
      raw.descriptor_key ||
      raw.descriptor ||
      raw.combine ||
      raw.relations ||
      resources.length > 0 ||
      (typeof raw.resource_count === "number" && raw.resource_count > 1)
        ? "package"
        : "file");
    const sha256 = raw.sha256 ?? "";
    return {
      id: raw.id,
      dataset_id: raw.dataset_id,
      version_number: raw.version_number,
      original_filename: raw.original_filename ?? "datapackage.zip",
      size_bytes: raw.size_bytes ?? 0,
      sha256,
      ...(raw.name_suggestion && { name_suggestion: raw.name_suggestion }),
      package_sha256: raw.package_sha256 ?? (inferredLayout === "package" && sha256 ? sha256 : null),
      descriptor_key: raw.descriptor_key ?? null,
      row_count: raw.row_count ?? 0,
      column_names: raw.column_names ?? [],
      created_by_user_id: raw.created_by_user_id ?? "",
      created_at: raw.created_at ?? "",
      layout: inferredLayout,
      resource_count:
        inferredLayout === "package"
          ? (raw.resource_count ?? (resources.length || raw.descriptor?.resource_count || null))
          : null,
      descriptor: raw.descriptor ?? null,
      resources,
      combine: raw.combine ?? null,
      relations: raw.relations ?? null,
    };
  });

export type PackageVersionDetail = z.output<typeof packageVersionDetailSchema>;

const previewCellSchema = z
  .union([z.string(), z.number(), z.boolean(), z.null(), z.undefined()])
  .transform((cell) => (cell === null || cell === undefined ? "" : String(cell)));

/**
 * Matches backend `DatasetPreview` used by both ordinary version preview and
 * `GET /versions/{vid}/resources/{name}/preview` (where `resource` is `null` or the resource name).
 */
export const datasetPreviewDataSchema = z
  .object({
    dataset_id: z.string().nullable().optional(),
    version_id: z.string().nullable().optional(),
    resource: z.string().nullable().optional(),
    columns: z.array(z.string()),
    rows: z.array(z.array(previewCellSchema)),
    truncated: z.boolean().nullable().optional(),
    masking_applied: z.boolean().nullable().optional(),
    masked_cells: z.number().int().nonnegative().nullable().optional(),
    masking_available: z.boolean().nullable().optional(),
    detection_status: z.enum(["ready", "off"]).nullable().optional(),
    classification_stored: z.boolean().nullable().optional(),
  })
  .passthrough()
  .transform((raw) => ({
    dataset_id: raw.dataset_id ?? "",
    version_id: raw.version_id ?? "",
    resource: raw.resource ?? null,
    columns: raw.columns,
    rows: raw.rows,
    truncated: raw.truncated ?? false,
    masking_applied: raw.masking_applied ?? false,
    masked_cells: raw.masked_cells ?? 0,
    masking_available: raw.masking_available ?? false,
    detection_status: raw.detection_status ?? ("off" as const),
    classification_stored: raw.classification_stored ?? false,
  }));

export const resourcePreviewDataSchema = datasetPreviewDataSchema;

export type ResourcePreviewData = z.output<typeof resourcePreviewDataSchema>;

/** Request payload for `PATCH /versions/{version_id}/package`. */
export interface PatchPackageResourceInput {
  name: string;
  role: PackageResourceRole;
  key?: string | null;
  position?: number;
}

export interface PackageMetadataFormState {
  title: string;
  description: string;
  license: string;
  creators: string;
  keywords: string;
  doi: string;
}

export interface PatchPackageMetadataInput {
  name?: string | null;
  title?: string | null;
  description?: string | null;
  version?: string | null;
  licenses?: { name: string; title?: string; path?: string | null }[];
  contributors?: { title: string; roles?: string[]; email?: string | null }[];
  keywords?: string[];
  sources?: { title?: string; path?: string | null }[];
  homepage?: string | null;
  doi?: string | null;
  "logos:relations"?: unknown;
}

export interface PatchPackageRequest {
  resources?: PatchPackageResourceInput[];
  metadata?: PatchPackageMetadataInput;
}

export const EMPTY_PACKAGE_METADATA: PackageMetadataFormState = {
  title: "",
  description: "",
  license: "",
  creators: "",
  keywords: "",
  doi: "",
};

/**
 * Converts a filename, path, or resource name into a lowercase hyphenated slug matching the backend's
 * package resource naming rule (e.g. `"sales_2024.csv"` -> `"sales-2024"`).
 */
export function slugifyResourceName(input: string): string {
  const leaf = input.split(/[\\/]/).pop() ?? input;
  const withoutExt = leaf.replace(/\.[^.]+$/, "");
  return (
    withoutExt
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "resource"
  );
}

/** Infers a lowercase file format token from a filename or path. */
export function inferFormatFromPath(path: string): string {
  const clean = path.split(/[\\/]/).pop() ?? path;
  const dot = clean.lastIndexOf(".");
  if (dot <= 0 || dot === clean.length - 1) return "file";
  return clean.slice(dot + 1).toLowerCase();
}

export function isTabularFormat(format: string): boolean {
  return TABULAR_FORMATS.has(format.toLowerCase());
}

export interface VersionPackageLike {
  layout?: string | null;
  resource_count?: number | null;
  resources?: readonly unknown[] | null;
  descriptor?: { resource_count?: number | null; resources?: readonly unknown[] | null } | null;
  package_sha256?: string | null;
  descriptor_key?: string | null;
}

/** True when the version item explicitly declares its layout (`"file"` or `"package"`). */
export function hasExplicitVersionLayout(version: { layout?: string | null } | null | undefined): boolean {
  return version?.layout === "file" || version?.layout === "package";
}

/**
 * True when a version record represents a Data Package rather than a single file.
 * Trusts an explicit `layout` (`"package"` vs `"file"`), and falls back to package-only
 * metadata fields when `layout` is absent.
 */
export function isPackageVersion(version: VersionPackageLike | null | undefined): boolean {
  if (!version) return false;
  if (version.layout === "package") return true;
  if (version.layout === "file") return false;
  return (
    Boolean(version.package_sha256) ||
    Boolean(version.descriptor_key) ||
    (Array.isArray(version.resources) && version.resources.length > 0) ||
    (typeof version.resource_count === "number" && version.resource_count > 1)
  );
}

/** Splits datasets with a latest version into single-file datasets (bulk-downloadable) and Data Packages (skipped by bulk download). */
export function partitionBulkDownloadItems<T extends { latest_version: VersionPackageLike | null }>(
  items: readonly T[],
): { files: T[]; packages: T[] } {
  const files: T[] = [];
  const packages: T[] = [];
  for (const item of items) {
    if (!item.latest_version) continue;
    if (isPackageVersion(item.latest_version)) packages.push(item);
    else files.push(item);
  }
  return { files, packages };
}

/**
 * True when a version item lacks an explicit `layout` and has no package-only fields,
 * so the caller should fetch `GET /versions/{id}` before choosing file vs package UI/preview.
 */
export function needsVersionLayoutFallback(version: VersionPackageLike | null | undefined): boolean {
  if (!version) return false;
  if (hasExplicitVersionLayout(version)) return false;
  return !isPackageVersion(version);
}

/** Returns the number of files in a package version when known, else null. */
export function getPackageFileCount(version: VersionPackageLike | null | undefined): number | null {
  if (!isPackageVersion(version)) return null;
  if (typeof version?.resource_count === "number" && version.resource_count > 0) return version.resource_count;
  if (Array.isArray(version?.resources) && version.resources.length > 0) return version.resources.length;
  if (typeof version?.descriptor?.resource_count === "number" && version.descriptor.resource_count > 0) {
    return version.descriptor.resource_count;
  }
  if (Array.isArray(version?.descriptor?.resources) && version.descriptor.resources.length > 0) {
    return version.descriptor.resources.length;
  }
  return null;
}

/**
 * True when a multi-file dataset version has explicit relationships or a combined output configured.
 * Respects `descriptor.combination_confirmed` (`logos:combination_confirmed`) and `combine.status === "unconfigured"`
 * from the collection backend contract, while preserving legacy packages with lookup/stack roles or refusals.
 */
export function hasExplicitPackageCombination(
  detail:
    | {
        descriptor?: { combination_confirmed?: boolean | null } | null;
        resources?: ReadonlyArray<Pick<PackageResource, "role">> | null;
        combine?: Pick<CombineReport, "status" | "contributions" | "refusals"> | null;
      }
    | null
    | undefined,
): boolean {
  if (!detail) return false;
  if (detail.descriptor?.combination_confirmed === false || detail.combine?.status === "unconfigured") {
    return false;
  }
  if (detail.descriptor?.combination_confirmed === true) {
    return true;
  }
  const resources = detail.resources ?? [];
  if (resources.some((resource) => resource.role === "lookup" || resource.role === "stack")) {
    return true;
  }
  const combine = detail.combine;
  if (!combine) return false;
  if (combine.status === "refused" && combine.refusals.length > 0) return true;
  if (combine.contributions.some((step) => step.role === "lookup" || step.role === "stack")) return true;
  return false;
}

/** Formats `"Data package · N files"` (singular `"1 file"`) or `"Data package"` when file count is unknown. */
export function formatPackageVersionLabel(count: number | null): string {
  if (count !== null && count > 0) {
    return `Data package · ${count.toLocaleString("en-US")} ${count === 1 ? "file" : "files"}`;
  }
  return "Data package";
}

export interface VersionSourceLabelInput extends VersionPackageLike {
  source_type?: "upload" | "connection" | "public" | string | null;
  source?: object | null;
}

/**
 * Formats the short source label for a dataset version:
 * - Package versions: `"Data package · N files"` (or `"Data package"` when count is absent)
 * - Connection versions: provider label resolved by `connectionLabel`, or `"Connection"`
 * - Single-file uploads: `"CSV upload"`
 * - Public repository imports: `"Public data"`
 */
export function formatVersionSourceLabel(
  version: VersionSourceLabelInput,
  connectionLabel?: (kind: string) => string | undefined,
): string {
  if (isPackageVersion(version)) {
    return formatPackageVersionLabel(getPackageFileCount(version));
  }
  if (version.source_type === "connection") {
    const kind =
      version.source && "connection_kind" in version.source && typeof version.source.connection_kind === "string"
        ? version.source.connection_kind
        : "";
    return (kind && connectionLabel?.(kind)) || "Connection";
  }
  return version.source_type === "upload" ? "CSV upload" : "Public data";
}

export type VersionPreviewFlow = "empty" | "resolving" | "package" | "file";

export interface ResolveVersionFlowInput {
  version: VersionPackageLike | null | undefined;
  detail?: PackageVersionDetail | null;
  detailPending?: boolean;
  detailFailed?: boolean;
  packageFeatureAvailable?: boolean;
}

/**
 * Decides which preview flow the dataset detail page should run for a version:
 * - `"empty"` when there is no version yet
 * - `"package"` when the version (or its fetched detail) is a Data Package — never calls ordinary CSV preview
 * - `"resolving"` when `layout` is absent and the fallback `GET /versions/{id}` check is still in flight
 * - `"file"` when `layout === "file"` or when the fallback finished/unavailable without indicating a package
 */
export function resolveVersionPreviewFlow({
  version,
  detail,
  detailPending = false,
  detailFailed = false,
  packageFeatureAvailable = true,
}: ResolveVersionFlowInput): VersionPreviewFlow {
  if (!version) return "empty";
  if (isPackageVersion(version) || (detail != null && isPackageVersion(detail))) {
    return "package";
  }
  if (needsVersionLayoutFallback(version) && packageFeatureAvailable && !detail && !detailFailed && detailPending) {
    return "resolving";
  }
  return "file";
}

/**
 * Merges `GET /versions/{id}` detail fields (or a resolved version record) into a summary version item
 * so labels, badges, and package views see the resolved `layout`, `resource_count`, and resources.
 */
export function mergeVersionDetail<
  T extends VersionPackageLike & {
    id: string;
    combine?: CombineReport | null;
  },
>(
  version: T | null | undefined,
  detail:
    | (VersionPackageLike & {
        id: string;
        combine?: CombineReport | null;
      })
    | null
    | undefined,
): T | null {
  if (!version) return null;
  if (!detail || detail.id !== version.id) return version;
  const layout = detail.layout ?? version.layout;
  const resources =
    Array.isArray(detail.resources) && detail.resources.length > 0 ? detail.resources : (version.resources ?? null);
  const resourceCount = detail.resource_count ?? version.resource_count ?? (resources?.length || null);
  return {
    ...version,
    ...(layout ? { layout } : {}),
    resource_count: layout === "file" ? null : resourceCount,
    package_sha256: detail.package_sha256 ?? version.package_sha256 ?? null,
    descriptor_key: detail.descriptor_key ?? version.descriptor_key ?? null,
    descriptor: detail.descriptor ?? version.descriptor ?? null,
    resources,
    combine: detail.combine ?? version.combine ?? null,
  };
}

/** Defensive 404/405 check: older backends without BE-1 package routes report 404 or 405. */
export function isPackageRouteUnavailable(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.status === 405);
}

/**
 * Formats an API error from any BE-1 package route into plain English.
 * Branches on `error.code` (and `error.reason` for combine refusals) rather than message text.
 */
export function formatPackageError(error: unknown, fallback = "Something went wrong. Please try again."): string {
  if (error instanceof ApiError) {
    if (isPackageRouteUnavailable(error)) {
      return "Data Packages are not available on this server yet.";
    }
    if (error.code in PACKAGE_ERROR_MESSAGES) {
      return PACKAGE_ERROR_MESSAGES[error.code as PackageErrorCode];
    }
    if (
      error.status === 413 ||
      error.code === "REQUEST_BODY_TOO_LARGE" ||
      error.code === "DATASET_TOO_LARGE" ||
      error.code === "FILE_TOO_LARGE" ||
      error.code === "PAYLOAD_TOO_LARGE"
    ) {
      const serverMessage = error.message?.trim();
      if (serverMessage && serverMessage !== "The server encountered an error. Please try again.") {
        if (serverMessage === "Request body exceeds the allowed size" || serverMessage === "The package is too large") {
          return `${serverMessage}. Remove large files or split the package into smaller uploads and try again.`;
        }
        return serverMessage;
      }
      return "The package exceeds the server's upload size limit. Remove large files or split the package and try again.";
    }
    if (error.code === "UPLOAD_INTERRUPTED") {
      return error.message;
    }
    if (error.reason) {
      return formatCombineRefusal({
        reason: error.reason,
        resource: null,
        column: null,
        columns: [],
        message: error.message || null,
        details: null,
      });
    }
    if (error.message?.trim()) return error.message;
  }
  if (error instanceof Error && error.message.trim()) return error.message;
  return fallback;
}

/** Parses a `GET .../versions/{vid}` payload defensively with Zod; returns null if malformed. */
export function parsePackageVersionDetail(raw: unknown): PackageVersionDetail | null {
  const parsed = packageVersionDetailSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Parses a `GET .../versions/{vid}/resources/{name}/preview` payload defensively with Zod. */
export function parseResourcePreviewData(raw: unknown): ResourcePreviewData | null {
  const parsed = resourcePreviewDataSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Parses a `GET .../versions/{vid}/relations/suggest` payload defensively with Zod. */
export function parsePackageRelationSuggestion(raw: unknown): PackageRelationSuggestion | null {
  const parsed = packageRelationSuggestionSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Converts a Frictionless descriptor into editable metadata form fields. */
export function metadataFormFromDescriptor(descriptor: PackageDescriptor | null | undefined): PackageMetadataFormState {
  if (!descriptor) return { ...EMPTY_PACKAGE_METADATA };
  return {
    title: descriptor.title ?? "",
    description: descriptor.description ?? "",
    license: descriptor.licenses[0]?.name ?? descriptor.licenses[0]?.title ?? "",
    creators: descriptor.contributors.map((item) => item.title).join(", "),
    keywords: descriptor.keywords.join(", "),
    doi: descriptor.doi ?? "",
  };
}

/** Builds a clean Data Package v2 metadata object from the form fields. */
export function metadataPayloadFromForm(form: PackageMetadataFormState): PatchPackageMetadataInput {
  const title = form.title.trim();
  const description = form.description.trim();
  const license = form.license.trim();
  const doi = form.doi.trim();
  const creators = form.creators
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
  const keywords = form.keywords
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter(Boolean);

  return {
    title: title || null,
    description: description || null,
    licenses: license ? [{ name: license }] : [],
    contributors: creators.map((name) => ({ title: name, roles: ["author"] })),
    keywords,
    doi: doi || null,
  };
}

/** Columns shared by both the primary table and a lookup table, preserving primary order. */
export function sharedColumnsForLookup(primaryColumns: readonly string[], lookupColumns: readonly string[]): string[] {
  const lookupSet = new Set(lookupColumns);
  return primaryColumns.filter((column) => lookupSet.has(column));
}

export interface RoleValidationResource {
  name: string;
  role: PackageResourceRole;
  key?: string | null;
  format?: string;
  column_names?: readonly string[];
}

export interface RoleValidationIssue {
  code:
    | "PACKAGE_NO_TABLE"
    | "PACKAGE_NO_PRIMARY"
    | "PACKAGE_TWO_PRIMARY"
    | "PACKAGE_TOO_MANY_RESOURCES"
    | "LOOKUP_KEY_REQUIRED"
    | "LOOKUP_KEY_MISSING"
    | "NON_TABULAR_COMBINED";
  resource?: string;
  message: string;
}

export interface RoleValidationResult {
  valid: boolean;
  issues: RoleValidationIssue[];
}

/**
 * Validates Data Package resource roles before sending to the backend:
 * - At most 19 resources (so the exported ZIP fits the 20-member limit with `datapackage.json`)
 * - At least one resource must be tabular
 * - Exactly one resource must have role `primary`
 * - Every `lookup` resource must specify a join `key` present in both tables (when columns are known)
 * - Non-tabular files (e.g., PDFs, codebooks) must stay `aside`
 */
export function validatePackageRoles(resources: readonly RoleValidationResource[]): RoleValidationResult {
  const issues: RoleValidationIssue[] = [];
  if (resources.length === 0) {
    issues.push({
      code: "PACKAGE_NO_TABLE",
      message: "Add at least one tabular file to create a package.",
    });
    return { valid: false, issues };
  }

  if (resources.length > MAX_PACKAGE_RESOURCES) {
    issues.push({
      code: "PACKAGE_TOO_MANY_RESOURCES",
      message: PACKAGE_ERROR_MESSAGES.PACKAGE_TOO_MANY_RESOURCES,
    });
  }

  const hasTabular = resources.some((item) => !item.format || isTabularFormat(item.format));
  if (!hasTabular) {
    issues.push({
      code: "PACKAGE_NO_TABLE",
      message: PACKAGE_ERROR_MESSAGES.PACKAGE_NO_TABLE,
    });
  }

  const primaries = resources.filter((item) => item.role === "primary");
  if (primaries.length === 0) {
    issues.push({
      code: "PACKAGE_NO_PRIMARY",
      message: PACKAGE_ERROR_MESSAGES.PACKAGE_NO_PRIMARY,
    });
  } else if (primaries.length > 1) {
    issues.push({
      code: "PACKAGE_TWO_PRIMARY",
      message: `Only one resource can be primary (${primaries.map((item) => item.name).join(", ")} are all marked primary).`,
    });
  }

  const primary = primaries.length === 1 ? primaries[0] : null;
  const primaryCols = primary?.column_names ?? [];
  const availableCols = new Set<string>(primaryCols);
  const lookupsToValidate: RoleValidationResource[] = [];

  for (const item of resources) {
    if (item.role !== "aside" && item.format && !isTabularFormat(item.format)) {
      issues.push({
        code: "NON_TABULAR_COMBINED",
        resource: item.name,
        message: `${item.name} is not a table, so its role must be Aside.`,
      });
      continue;
    }

    if (item.role === "lookup") {
      const key = item.key?.trim() ?? "";
      if (!key) {
        issues.push({
          code: "LOOKUP_KEY_REQUIRED",
          resource: item.name,
          message: `Select a join key for lookup table ${item.name}.`,
        });
      } else {
        lookupsToValidate.push(item);
      }
    }
  }

  // Resolve lookups iteratively so chained lookups (key provided by an earlier lookup) are accepted.
  const pendingLookups = [...lookupsToValidate];
  let progressed = true;
  while (progressed && pendingLookups.length > 0) {
    progressed = false;
    for (let i = pendingLookups.length - 1; i >= 0; i--) {
      const item = pendingLookups[i];
      const key = item.key?.trim() ?? "";
      const lookupCols = item.column_names ?? [];
      if (primaryCols.length === 0 || lookupCols.length === 0) {
        pendingLookups.splice(i, 1);
        progressed = true;
        continue;
      }
      if (availableCols.has(key) && lookupCols.includes(key)) {
        for (const col of lookupCols) availableCols.add(col);
        pendingLookups.splice(i, 1);
        progressed = true;
      }
    }
  }

  for (const item of pendingLookups) {
    const key = item.key?.trim() ?? "";
    issues.push({
      code: "LOOKUP_KEY_MISSING",
      resource: item.name,
      message: `${key} is not present in both ${primary?.name ?? "the primary table"} and ${item.name}.`,
    });
  }

  return { valid: issues.length === 0, issues };
}

/**
 * Turns a `logos_dataset.combine` refusal into plain English for researchers.
 * Example: `lookup_key_not_unique` -> "store_id repeats in stores.csv, so the join would copy rows."
 */
export function formatCombineRefusal(refusal: CombineRefusal): string {
  const reason = refusal.reason.toLowerCase();
  const resource = refusal.resource?.trim() || "this file";
  const column = refusal.column?.trim() || refusal.columns[0]?.trim() || "";
  const columnsList = refusal.columns.length > 0 ? refusal.columns.join(", ") : column;

  switch (reason) {
    case "lookup_key_not_unique":
      return column
        ? `${column} repeats in ${resource}, so the join would copy rows.`
        : `The join key repeats in ${resource}, so the join would copy rows.`;

    case "lookup_key_missing":
      return column
        ? `${column} is missing from ${resource} or the primary table, so the lookup cannot be joined.`
        : `${resource} does not share the selected join key with the primary table.`;

    case "stack_columns_differ":
      return columnsList
        ? `${resource} has different columns from the primary table (${columnsList}), so its rows cannot be stacked.`
        : `${resource} does not have the same columns as the primary table, so its rows cannot be stacked.`;

    case "stack_types_differ":
      return column
        ? `${column} in ${resource} has a different data type than in the primary table, so it cannot be stacked.`
        : `${resource} has column types that differ from the primary table, so it cannot be stacked.`;

    case "source_column_taken":
      return column
        ? `A table already has a "${column}" column, which clashes with the source column added when stacking.`
        : "A table already uses the reserved source column name needed when stacking files.";

    case "column_clash":
      return columnsList
        ? `${columnsList} ${refusal.columns.length > 1 ? "appear" : "appears"} in both ${resource} and another combined table, so the join would overwrite values.`
        : `${resource} shares non-key columns with another combined table, so the join would overwrite values.`;

    case "package_no_table":
    case "no_primary":
    case "package_no_primary":
      return PACKAGE_ERROR_MESSAGES.PACKAGE_NO_PRIMARY;

    case "package_two_primary":
    case "two_primary":
      return PACKAGE_ERROR_MESSAGES.PACKAGE_TWO_PRIMARY;

    case "package_in_use":
      return PACKAGE_ERROR_MESSAGES.PACKAGE_IN_USE;

    case "package_integrity_error":
      return PACKAGE_ERROR_MESSAGES.PACKAGE_INTEGRITY_ERROR;

    default:
      if (refusal.message?.trim()) return refusal.message.trim();
      return `Could not combine ${resource} (${refusal.reason.replaceAll("_", " ")}).`;
  }
}

export interface DraftCombineResource {
  name: string;
  filename: string;
  format: string;
  role: PackageResourceRole;
  key: string | null;
  row_count: number | null;
  column_names: readonly string[];
  /** Optional sample rows (excluding header) inspected in the browser for pre-upload preview. */
  sample_rows?: readonly (readonly string[])[];
  approximate?: boolean;
}

/**
 * Estimates a CombineReport locally in the browser for multi-file drafts before uploading.
 * Mirrors the refusal checks of `logos_dataset.combine` on available headers and sample rows.
 */
export function buildLocalCombinePreview(resources: readonly DraftCombineResource[]): CombineReport {
  const refusals: CombineRefusal[] = [];
  const contributions: CombineContribution[] = [];

  const primaries = resources.filter((item) => item.role === "primary");
  if (primaries.length === 0) {
    refusals.push({
      reason: "package_no_primary",
      resource: null,
      column: null,
      columns: [],
      message: null,
      details: null,
    });
    return {
      status: "refused",
      total_rows: null,
      total_columns: null,
      primary_resource: null,
      contributions,
      refusals,
      approximate: resources.some((item) => item.approximate),
    };
  }

  if (primaries.length > 1) {
    refusals.push({
      reason: "package_two_primary",
      resource: primaries.map((item) => item.filename).join(", "),
      column: null,
      columns: [],
      message: null,
      details: null,
    });
    return {
      status: "refused",
      total_rows: null,
      total_columns: null,
      primary_resource: primaries[0].name,
      contributions,
      refusals,
      approximate: resources.some((item) => item.approximate),
    };
  }

  const primary = primaries[0];
  const primaryRows = primary.row_count ?? 0;
  let totalRows = primaryRows;
  const combinedColumns = new Set<string>(primary.column_names);
  const hasStacks = resources.some((item) => item.role === "stack");

  contributions.push({
    resource: primary.name,
    role: "primary",
    rows_added: primaryRows,
    key: null,
    matched_rows: null,
    missed_rows: null,
    columns_added: primary.column_names.length,
    columns_added_names: [...primary.column_names],
  });

  if (hasStacks && combinedColumns.has(STACK_SOURCE_COLUMN)) {
    refusals.push({
      reason: "source_column_taken",
      resource: primary.filename,
      column: STACK_SOURCE_COLUMN,
      columns: [STACK_SOURCE_COLUMN],
      message: null,
      details: null,
    });
  }

  // Process stacks and asides first, then resolve lookups in topological dependency order (supporting chains).
  const lookupItems: DraftCombineResource[] = [];

  for (const item of resources) {
    if (item.name === primary.name) continue;

    if (item.role === "aside") {
      contributions.push({
        resource: item.name,
        role: "aside",
        rows_added: 0,
        key: null,
        matched_rows: null,
        missed_rows: null,
        columns_added: 0,
        columns_added_names: [],
      });
      continue;
    }

    if (item.role === "stack") {
      if (primary.column_names.length > 0 && item.column_names.length > 0) {
        const primarySet = new Set(primary.column_names);
        const itemSet = new Set(item.column_names);
        const diff = [
          ...primary.column_names.filter((col) => !itemSet.has(col)),
          ...item.column_names.filter((col) => !primarySet.has(col)),
        ];
        if (diff.length > 0) {
          refusals.push({
            reason: "stack_columns_differ",
            resource: item.filename,
            column: diff[0],
            columns: diff.slice(0, 5),
            message: null,
            details: null,
          });
        }
      }
      const added = item.row_count ?? 0;
      totalRows += added;
      contributions.push({
        resource: item.name,
        role: "stack",
        rows_added: added,
        key: null,
        matched_rows: null,
        missed_rows: null,
        columns_added: 0,
        columns_added_names: [],
      });
      continue;
    }

    if (item.role === "lookup") {
      lookupItems.push(item);
    }
  }

  // Order lookups so providers whose columns satisfy a downstream lookup's key run first.
  const orderedLookups: DraftCombineResource[] = [];
  const remainingLookups = [...lookupItems];
  const simulatedColumns = new Set<string>(primary.column_names);
  let orderedProgress = true;
  while (orderedProgress && remainingLookups.length > 0) {
    orderedProgress = false;
    for (let i = 0; i < remainingLookups.length; i++) {
      const candidate = remainingLookups[i];
      const key = candidate.key?.trim() ?? "";
      if (key && simulatedColumns.has(key) && candidate.column_names.includes(key)) {
        orderedLookups.push(candidate);
        for (const col of candidate.column_names) simulatedColumns.add(col);
        remainingLookups.splice(i, 1);
        orderedProgress = true;
        break;
      }
    }
  }
  for (const leftover of remainingLookups) orderedLookups.push(leftover);

  // Track provider sample values per column so direct and chained lookups can estimate match coverage.
  const columnProviderRows = new Map<string, { values: string[] }>();
  if (primary.sample_rows) {
    for (let colIdx = 0; colIdx < primary.column_names.length; colIdx++) {
      const colName = primary.column_names[colIdx];
      columnProviderRows.set(colName, {
        values: primary.sample_rows.map((row) => (row[colIdx] ?? "").trim()),
      });
    }
  }

  for (const item of orderedLookups) {
    const key = item.key?.trim() ?? "";
    const keyAvailableInCombined = Boolean(key && combinedColumns.has(key));
    const lookupKeyIdx = key ? item.column_names.indexOf(key) : -1;

    if (
      !key ||
      (primary.column_names.length > 0 && !keyAvailableInCombined) ||
      (item.column_names.length > 0 && lookupKeyIdx === -1)
    ) {
      refusals.push({
        reason: "lookup_key_missing",
        resource: item.filename,
        column: key || null,
        columns: key ? [key] : [],
        message: null,
        details: null,
      });
    }

    if (item.column_names.length > 0 && combinedColumns.size > 0) {
      const clashes = item.column_names.filter((col) => col !== key && combinedColumns.has(col));
      if (clashes.length > 0) {
        refusals.push({
          reason: "column_clash",
          resource: item.filename,
          column: clashes[0],
          columns: clashes.slice(0, 5),
          message: null,
          details: null,
        });
      }
    }

    let matchedRows: number | null = null;
    let missedRows: number | null = null;
    if (key && lookupKeyIdx >= 0 && item.sample_rows) {
      const lookupKeys = new Set<string>();
      let duplicateFound = false;
      for (const row of item.sample_rows) {
        const val = (row[lookupKeyIdx] ?? "").trim();
        if (!val) continue;
        if (lookupKeys.has(val)) {
          duplicateFound = true;
          break;
        }
        lookupKeys.add(val);
      }
      if (duplicateFound) {
        refusals.push({
          reason: "lookup_key_not_unique",
          resource: item.filename,
          column: key,
          columns: [key],
          message: null,
          details: null,
        });
      }
      const providerValues = columnProviderRows.get(key)?.values;
      if (providerValues) {
        matchedRows = 0;
        missedRows = 0;
        for (const val of providerValues) {
          if (val && lookupKeys.has(val)) matchedRows += 1;
          else missedRows += 1;
        }
      }
      for (let colIdx = 0; colIdx < item.column_names.length; colIdx++) {
        const colName = item.column_names[colIdx];
        if (colName !== key && !columnProviderRows.has(colName)) {
          columnProviderRows.set(colName, {
            values: item.sample_rows.map((row) => (row[colIdx] ?? "").trim()),
          });
        }
      }
    }

    const addedCols = item.column_names.filter((col) => col !== key && !combinedColumns.has(col));
    for (const col of addedCols) combinedColumns.add(col);

    contributions.push({
      resource: item.name,
      role: "lookup",
      rows_added: 0,
      key: key || null,
      matched_rows: matchedRows,
      missed_rows: missedRows,
      columns_added: addedCols.length,
      columns_added_names: addedCols,
    });
  }

  return {
    status: refusals.length > 0 ? "refused" : "ok",
    total_rows: totalRows,
    total_columns: combinedColumns.size || null,
    primary_resource: primary.name,
    contributions,
    refusals,
    approximate: resources.some((item) => item.approximate),
  };
}

/** Normalizes a coverage ratio (0..1) or percentage (0..100) into an integer percentage 0..100. */
export function normalizeCoveragePercent(coverage: number | null | undefined): number | null {
  if (typeof coverage !== "number" || !Number.isFinite(coverage) || coverage < 0) return null;
  const pct = coverage <= 1 ? coverage * 100 : coverage;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

/** Formats backend cardinality strings into a concise arrow notation (e.g. `"many → 1"`, `"1 → 1"`). */
export function formatRelationCardinality(
  cardinality: string | null | undefined,
  uniqueOnLookup?: boolean | null,
): string | null {
  const raw = cardinality?.trim().toLowerCase();
  if (raw) {
    const compact = raw.replaceAll(/\s+/g, "").replaceAll("-", "_");
    if (
      compact === "many_to_one" ||
      compact === "m:1" ||
      compact === "*:1" ||
      compact === "n:1" ||
      compact === "many->1" ||
      compact === "many→1"
    ) {
      return "many → 1";
    }
    if (compact === "one_to_one" || compact === "1:1" || compact === "1->1" || compact === "1→1") {
      return "1 → 1";
    }
    if (
      compact === "one_to_many" ||
      compact === "1:m" ||
      compact === "1:*" ||
      compact === "1:n" ||
      compact === "1->many" ||
      compact === "1→many"
    ) {
      return "1 → many";
    }
    if (
      compact === "many_to_many" ||
      compact === "m:m" ||
      compact === "*:*" ||
      compact === "n:n" ||
      compact === "many->many" ||
      compact === "many→many"
    ) {
      return "many → many";
    }
    return cardinality ? cardinality.trim().replaceAll("->", "→") : null;
  }
  if (uniqueOnLookup === true) return "many → 1";
  return null;
}

/** Formats a compact cardinality token for canvas edge chips (e.g. `"N→1"`, `"1→1"`, `"1→N"`, `"N→N"`). */
export function formatCompactCardinality(
  cardinality: string | null | undefined,
  uniqueOnLookup?: boolean | null,
): string | null {
  const full = formatRelationCardinality(cardinality, uniqueOnLookup);
  if (full === "many → 1") return "N→1";
  if (full === "1 → 1") return "1→1";
  if (full === "1 → many") return "1→N";
  if (full === "many → many") return "N→N";
  return full;
}

/** Formats a compact edge label for the React Flow canvas like `"order_id · N→1"`. */
export function formatCompactRelationEdgeLabel(input: {
  key: string | null | undefined;
  cardinality?: string | null;
  unique_on_lookup?: boolean | null;
}): string {
  const key = input.key?.trim();
  if (!key) return "key not selected";
  const card = formatCompactCardinality(input.cardinality, input.unique_on_lookup);
  return card ? `${key} · ${card}` : key;
}

/** Formats a relation edge label like `"order_id · many → 1 · 100% match"`. */
export function formatRelationEdgeLabel(input: {
  key: string | null | undefined;
  cardinality?: string | null;
  coverage?: number | null;
  unique_on_lookup?: boolean | null;
}): string {
  const key = input.key?.trim();
  if (!key) return "key not selected";
  const parts: string[] = [key];
  const card = formatRelationCardinality(input.cardinality, input.unique_on_lookup);
  if (card) parts.push(card);
  const pct = normalizeCoveragePercent(input.coverage);
  if (pct !== null) parts.push(`${pct}% match`);
  return parts.join(" · ");
}

function humanizeColumnName(column: string): string {
  return column.trim().replaceAll(/[_-]+/g, " ").replaceAll(/\s+/g, " ").trim();
}

function entityFromKeyColumn(key: string): string | null {
  const lower = key.trim().toLowerCase();
  if (!lower.endsWith("_id") || lower.length <= 3) return null;
  const stem = lower.slice(0, -3).replaceAll(/[_-]+/g, " ").trim();
  return stem || null;
}

function tableNounFromResourceName(name: string, entity?: string | null): string {
  let clean = name
    .trim()
    .toLowerCase()
    .replace(/\.[^.]+$/, "")
    .replace(/^(?:olist|data|tbl|table)_+/, "")
    .replace(/_+(?:dataset|table|data|file)$/, "");
  if (entity) {
    const entityPrefix = `${entity.replaceAll(/\s+/g, "_")}_`;
    if (clean.startsWith(entityPrefix) && clean.length > entityPrefix.length) {
      clean = clean.slice(entityPrefix.length);
    }
  }
  return clean.replaceAll(/[_-]+/g, " ").trim() || name;
}

export interface AsideReasonContext {
  resourceName: string;
  filename?: string;
  format?: string;
  column_names?: readonly string[];
  key?: string | null;
  cardinality?: string | null;
  coverage?: number | null;
  unique_on_lookup?: boolean | null;
}

export interface DocumentationHint {
  isDoc: boolean;
  kind: "non_tabular" | "dictionary" | "notes" | null;
  reason: string | null;
}

const DOC_DICTIONARY_NAME_RE =
  /(?:^|[_\-\s.])(data[_\-\s]?dict(?:ionary)?|dict(?:ionary)?|codebook|code[_\-\s]?book|glossary|lexicon|schema|variable[_\-\s]?(?:list|guide|desc(?:ription)?|meta(?:data)?|info)|column[_\-\s]?(?:dict(?:ionary)?|desc(?:ription)?|guide|meta(?:data)?)|field[_\-\s]?(?:dict(?:ionary)?|desc(?:ription)?|guide))(?:$|[_\-\s.])/;

const DOC_NOTES_NAME_RE =
  /(?:^|[_\-\s.])(readme|read[_\-\s]?me|notes?|documentation|docs|assumptions?|protocol|methodology|methods|manifest|changelog|metadata|guide|manual|appendix|license|citation|references?)(?:$|[_\-\s.])/;

const DOC_META_KEY_COLS = new Set([
  "column",
  "columns",
  "column_name",
  "col",
  "variable",
  "variables",
  "variable_name",
  "var",
  "field",
  "fields",
  "field_name",
  "feature",
  "attribute",
]);

const DOC_META_DESC_COLS = new Set([
  "description",
  "definition",
  "meaning",
  "notes",
  "label",
  "details",
  "explanation",
  "type",
  "data_type",
  "dtype",
  "unit",
  "units",
  "format",
  "values",
]);

/**
 * Recognizes documentation-like files (data dictionaries, codebooks, notes, non-tabular docs)
 * so the UI can suggest "Reference only" with a helpful reason instead of a technical "no shared key" message.
 */
export function isDocumentationLikeResource(input: {
  name: string;
  filename?: string;
  format?: string;
  column_names?: readonly string[];
}): DocumentationHint {
  if (input.format && !isTabularFormat(input.format)) {
    return {
      isDoc: true,
      kind: "non_tabular",
      reason: "Not a data table — kept as a reference file.",
    };
  }

  const candidates = [input.filename, input.name]
    .filter((value): value is string => Boolean(value?.trim()))
    .map((value) => (value.split(/[\\/]/).pop() ?? value).replace(/\.[^.]+$/, "").toLowerCase());

  for (const stem of candidates) {
    if (DOC_DICTIONARY_NAME_RE.test(stem)) {
      return {
        isDoc: true,
        kind: "dictionary",
        reason: "Looks like a data dictionary — usually kept as reference, not part of the table.",
      };
    }
    if (DOC_NOTES_NAME_RE.test(stem)) {
      return {
        isDoc: true,
        kind: "notes",
        reason: "Looks like documentation or notes — usually kept as reference, not part of the table.",
      };
    }
  }

  const cols = (input.column_names ?? []).map((col) => col.trim().toLowerCase());
  if (cols.length >= 2 && cols.length <= 8) {
    const hasMetaKey = cols.some((col) => DOC_META_KEY_COLS.has(col));
    const hasMetaDesc = cols.some((col) => DOC_META_DESC_COLS.has(col));
    if (hasMetaKey && hasMetaDesc) {
      return {
        isDoc: true,
        kind: "dictionary",
        reason: "Describes columns rather than data rows — usually kept as reference.",
      };
    }
  }

  return { isDoc: false, kind: null, reason: null };
}

const KNOWN_ROW_ENTITIES: Record<string, { singular: string; plural: string }> = {
  patient: { singular: "patient", plural: "patients" },
  participant: { singular: "participant", plural: "participants" },
  subject: { singular: "subject", plural: "subjects" },
  sample: { singular: "sample", plural: "samples" },
  specimen: { singular: "specimen", plural: "specimens" },
  visit: { singular: "visit", plural: "visits" },
  encounter: { singular: "encounter", plural: "encounters" },
  admission: { singular: "admission", plural: "admissions" },
  case: { singular: "case", plural: "cases" },
  trial: { singular: "trial", plural: "trials" },
  study: { singular: "study", plural: "studies" },
  person: { singular: "person", plural: "people" },
  individual: { singular: "individual", plural: "individuals" },
  respondent: { singular: "respondent", plural: "respondents" },
  student: { singular: "student", plural: "students" },
  household: { singular: "household", plural: "households" },
  clinic: { singular: "clinic", plural: "clinics" },
  hospital: { singular: "hospital", plural: "hospitals" },
  site: { singular: "site", plural: "sites" },
  order: { singular: "order", plural: "orders" },
  customer: { singular: "customer", plural: "customers" },
  user: { singular: "user", plural: "users" },
  product: { singular: "product", plural: "products" },
  store: { singular: "store", plural: "stores" },
  sale: { singular: "sale", plural: "sales" },
  transaction: { singular: "transaction", plural: "transactions" },
  cell: { singular: "cell", plural: "cells" },
  gene: { singular: "gene", plural: "genes" },
  animal: { singular: "animal", plural: "animals" },
  mouse: { singular: "mouse", plural: "mice" },
  record: { singular: "record", plural: "records" },
};

/**
 * Infers a human-friendly unit for "one row per what?" from a table's primary ID column
 * (e.g. `patient_id` -> `{ singular: "patient", plural: "patients", idColumn: "patient_id" }`).
 */
export function inferRowEntity(
  columnNames: readonly string[],
): { singular: string; plural: string; idColumn: string } | null {
  const candidates = columnNames.slice(0, 6);
  for (const col of candidates) {
    const trimmed = col.trim();
    const lower = trimmed.toLowerCase();
    if (!lower.endsWith("_id") || lower.length <= 3) continue;
    const stem = lower.slice(0, -3);
    if (stem in KNOWN_ROW_ENTITIES) {
      const entity = KNOWN_ROW_ENTITIES[stem];
      return { ...entity, idColumn: trimmed };
    }
  }
  return null;
}

/** Strips directory paths and file extensions so filenames read cleanly in sentences. */
export function cleanResourceStem(nameOrFilename: string): string {
  const leaf = nameOrFilename.split(/[\\/]/).pop() ?? nameOrFilename;
  return leaf.replace(/\.[^.]+$/, "") || leaf;
}

const GENERIC_NO_SHARED_KEY_RE = /no\s+sufficiently\s+matching\s+shared\s+key/i;

/**
 * Converts a suggestion reason (plain words or snake_case code) into concise plain English
 * for reference-only files (e.g. `"one order has many payments"`, `"Looks like a data dictionary…"`).
 */
export function formatAsideReason(reason: string | null | undefined, context: AsideReasonContext): string {
  const trimmed = reason?.trim() ?? "";
  const code = trimmed.toLowerCase();
  const isGenericNoKey =
    !trimmed ||
    GENERIC_NO_SHARED_KEY_RE.test(trimmed) ||
    code === "no_shared_key" ||
    code === "no_shared_columns" ||
    code === "no_key_match" ||
    code === "no_match";

  const docHint = isDocumentationLikeResource({
    name: context.resourceName,
    filename: context.filename,
    format: context.format,
    column_names: context.column_names,
  });

  if (isGenericNoKey && docHint.isDoc && docHint.reason) {
    return docHint.reason;
  }

  if (GENERIC_NO_SHARED_KEY_RE.test(trimmed)) {
    return "No matching column shared with the main table";
  }

  // Preserve backend plain-English wording directly when it already contains spaces.
  if (trimmed && /\s/.test(trimmed)) {
    return trimmed;
  }

  const key = context.key?.trim() || null;
  const entity = key ? entityFromKeyColumn(key) : null;
  const noun = tableNounFromResourceName(context.resourceName, entity);
  const card = formatRelationCardinality(context.cardinality, context.unique_on_lookup);
  const pct = normalizeCoveragePercent(context.coverage);

  if (code === "one_to_many" || (code === "lookup_key_not_unique" && card === "1 → many")) {
    if (entity) return `one ${entity} has many ${noun}`;
    return key ? `${humanizeColumnName(key)} repeats` : "multiple rows match each main row";
  }

  if (
    code === "lookup_key_not_unique" ||
    code === "key_not_unique" ||
    code === "duplicate_key" ||
    code === "non_unique_key" ||
    code === "many_to_many"
  ) {
    if (entity && card === "1 → many") return `one ${entity} has many ${noun}`;
    if (key) return `${humanizeColumnName(key)} repeats`;
    return "matching ID repeats in this file";
  }

  if (code === "no_shared_key" || code === "no_shared_columns" || code === "no_key_match" || code === "no_match") {
    return "no shared key column";
  }

  if (code === "low_coverage" || code === "low_overlap" || code === "few_matches") {
    return pct !== null ? `only ${pct}% of rows match` : "too few matching rows";
  }

  if (code === "column_clash") {
    return "shares non-key columns with another table";
  }

  if (code === "not_tabular" || code === "non_tabular" || (context.format && !isTabularFormat(context.format))) {
    return "Not a data table — kept as a reference file.";
  }

  if (code === "stack_columns_differ") {
    return "columns differ from main table";
  }

  if (code === "stack_types_differ") {
    return "column types differ from main table";
  }

  if (code === "empty_table" || code === "no_rows") {
    return "table has no rows";
  }

  if (code) {
    return code.replaceAll("_", " ");
  }

  if (context.unique_on_lookup === false) {
    if (entity && card === "1 → many") return `one ${entity} has many ${noun}`;
    if (key) return `${humanizeColumnName(key)} repeats`;
    return "matching ID repeats in this file";
  }

  return "kept as reference";
}

export interface JoinKeyOption {
  key: string;
  via: string;
  chained: boolean;
}

/**
 * Lists candidate join key columns for a target resource:
 * columns shared with Primary first, followed by columns shared with other active lookups (for chains).
 */
export function availableJoinKeysForResource(
  resources: readonly { name: string; role: PackageResourceRole; column_names: readonly string[] }[],
  targetName: string,
): JoinKeyOption[] {
  const target = resources.find((item) => item.name === targetName);
  if (!target || target.column_names.length === 0) return [];
  const targetCols = new Set(target.column_names);
  const seen = new Set<string>();
  const options: JoinKeyOption[] = [];

  const primary = resources.find((item) => item.role === "primary" && item.name !== targetName);
  if (primary) {
    for (const col of primary.column_names) {
      if (targetCols.has(col) && !seen.has(col)) {
        seen.add(col);
        options.push({ key: col, via: primary.name, chained: false });
      }
    }
  }

  for (const item of resources) {
    if (item.name === targetName || item.role !== "lookup") continue;
    for (const col of item.column_names) {
      if (targetCols.has(col) && !seen.has(col)) {
        seen.add(col);
        options.push({ key: col, via: item.name, chained: true });
      }
    }
  }

  return options;
}

export interface EditableRoleResource {
  id: string;
  name: string;
  role: PackageResourceRole;
  key: string | null;
  column_names: readonly string[];
}

/**
 * Updates one resource's role while enforcing the single-primary invariant:
 * choosing `primary` on a second file automatically turns the previous primary into `aside`,
 * and moves any `stack` members whose columns no longer match the new primary to `aside`.
 */
export function applySinglePrimaryRole<T extends EditableRoleResource>(
  rows: readonly T[],
  targetId: string,
  nextRole: PackageResourceRole,
  preferredKey?: string | null,
): T[] {
  const target = rows.find((item) => item.id === targetId);
  if (!target) return [...rows];

  if (nextRole === "primary") {
    const stackStillApplies = (item: T): boolean => {
      if (target.column_names.length > 0 && item.column_names.length > 0) {
        return sameColumnSet(target.column_names, item.column_names);
      }
      return target.role === "stack";
    };

    const nextRows = rows.map((item) => {
      if (item.id === targetId) {
        return { ...item, role: "primary" as const, key: null };
      }
      if (item.role === "primary") {
        return { ...item, role: "aside" as const, key: null };
      }
      if (item.role === "stack" && !stackStillApplies(item)) {
        return { ...item, role: "aside" as const, key: null };
      }
      return item;
    });
    // Re-check lookup keys against the new primary/lookup set so valid keys stay and stale keys re-pick if possible.
    return nextRows.map((item) => {
      if (item.role !== "lookup") return item;
      const options = availableJoinKeysForResource(nextRows, item.name);
      if (item.key && options.some((opt) => opt.key === item.key)) return item;
      return { ...item, key: options[0]?.key ?? item.key };
    });
  }

  if (nextRole !== "lookup") {
    return rows.map((item) => (item.id === targetId ? { ...item, role: nextRole, key: null } : item));
  }

  const options = availableJoinKeysForResource(rows, target.name);
  const chosenKey =
    (preferredKey?.trim() || null) ??
    (target.key && options.some((opt) => opt.key === target.key) ? target.key : (options[0]?.key ?? null));

  return rows.map((item) => (item.id === targetId ? { ...item, role: "lookup" as const, key: chosenKey } : item));
}

/**
 * Returns the plain-English reason why "Create package" / "Save package" must be disabled,
 * or `null` when the package can be submitted.
 */
export function getPackageSubmitBlockReason(
  combineReport: CombineReport | null | undefined,
  roleValidation: RoleValidationResult,
): string | null {
  if (combineReport && (combineReport.status === "refused" || combineReport.refusals.length > 0)) {
    const firstRefusal = combineReport.refusals[0];
    return firstRefusal
      ? formatCombineRefusal(firstRefusal)
      : "These files cannot be combined with the current roles or join keys.";
  }
  if (!roleValidation.valid) {
    return roleValidation.issues[0]?.message ?? "Fix the resource roles before continuing.";
  }
  return null;
}

export interface RelationDiagramResourceInput {
  id?: string;
  name: string;
  filename?: string;
  format: string;
  role: PackageResourceRole;
  key: string | null;
  row_count: number | null;
  column_names: readonly string[];
  position?: number;
  approximate?: boolean;
}

export interface RelationDiagramNode {
  id: string;
  name: string;
  filename: string;
  format: string;
  role: PackageResourceRole;
  key: string | null;
  row_count: number | null;
  column_names: readonly string[];
  approximate: boolean;
  isTabular: boolean;
}

export interface RelationLookupBranch {
  node: RelationDiagramNode;
  via: string;
  key: string | null;
  cardinality: string | null;
  coverage: number | null;
  unique_on_lookup: boolean | null;
  edgeLabel: string;
  confidence: PackageRelationConfidence;
  /** True when the resource is currently Aside, but backend/local suggest recommends joining with `confidence: "check"`. */
  suggested: boolean;
  reason: string | null;
  children: RelationLookupBranch[];
}

export interface RelationStackItem {
  node: RelationDiagramNode;
  head: string | null;
  confidence: PackageRelationConfidence;
  suggested: boolean;
  reason: string | null;
}

export interface RelationSecondaryStackGroup {
  head: RelationDiagramNode;
  members: RelationDiagramNode[];
}

export interface RelationAsideItem {
  node: RelationDiagramNode;
  reason: string;
  suggestedKey: string | null;
}

export interface RelationDiagramModel {
  primary: RelationDiagramNode | null;
  stacks: RelationStackItem[];
  /** Candidate stack groups whose `head` is not the selected primary (each group's `head` is its main file). */
  secondaryStackGroups: RelationSecondaryStackGroup[];
  branches: RelationLookupBranch[];
  asides: RelationAsideItem[];
  relationshipCount: number;
  checkSuggestionCount: number;
  sampled: boolean;
  /** Topological order of active lookup names (providers before chained dependents) for PATCH `position`. */
  lookupOrder: string[];
}

function toDiagramNode(item: RelationDiagramResourceInput): RelationDiagramNode {
  return {
    id: item.id ?? item.name,
    name: item.name,
    filename: item.filename ?? item.name,
    format: item.format,
    role: item.role,
    key: item.key,
    row_count: item.row_count,
    column_names: item.column_names,
    approximate: Boolean(item.approximate),
    isTabular: isTabularFormat(item.format),
  };
}

function coverageFromContribution(contribution: CombineContribution | undefined): number | null {
  if (!contribution || contribution.matched_rows === null || contribution.missed_rows === null) return null;
  const total = contribution.matched_rows + contribution.missed_rows;
  if (total <= 0) return null;
  return normalizeCoveragePercent(contribution.matched_rows / total);
}

/**
 * Builds the diagram model from current package resources, an optional `/relations/suggest` payload,
 * and an optional combine report. Resolves chained lookups onto the card providing their key,
 * stacks beneath primary, check-level dashed suggestions, and plain-English aside reasons.
 */
export function buildRelationDiagramModel(
  resources: readonly RelationDiagramResourceInput[],
  suggestion?: PackageRelationSuggestion | null,
  combineReport?: CombineReport | null,
): RelationDiagramModel {
  const nodes = resources.map(toDiagramNode);
  const nodeByName = new Map(nodes.map((node) => [node.name, node]));
  const suggestionByName = new Map<string, SuggestedRelationResource>();
  if (suggestion) {
    for (const item of suggestion.resources) {
      suggestionByName.set(item.name, item);
    }
  }
  const stackGroups = suggestion?.stacks ?? [];
  const contributionByName = new Map<string, CombineContribution>();
  if (combineReport) {
    for (const item of combineReport.contributions) {
      contributionByName.set(item.resource, item);
    }
  }

  const primary = nodes.find((item) => item.role === "primary") ?? null;
  const primaryMatchesSuggestion = Boolean(primary && (!suggestion?.primary || suggestion.primary === primary.name));

  // Stack group anchored at the selected primary (`group.head === primary.name`).
  const primaryStackGroup = primary ? (stackGroups.find((group) => group.head === primary.name) ?? null) : null;
  const primaryStackMembers = new Set(
    (primaryStackGroup?.resources ?? []).filter((name) => Boolean(primary && name !== primary.name)),
  );

  // Stacks: active `stack` resources + check-level/sampled stack suggestions under the selected primary.
  const stacks: RelationStackItem[] = [];
  const checkStackNames = new Set<string>();
  for (const node of nodes) {
    if (node.role === "stack") {
      const sug = suggestionByName.get(node.name);
      stacks.push({
        node,
        head: primary?.name ?? null,
        confidence: sug?.confidence ?? "high",
        suggested: false,
        reason: sug?.reason ?? null,
      });
    } else if (node.role === "aside" && primary) {
      const sug = suggestionByName.get(node.name);
      const isCheckStack =
        (primaryMatchesSuggestion && sug?.role === "stack" && sug.confidence === "check") ||
        (primaryStackMembers.has(node.name) &&
          (!primaryMatchesSuggestion ||
            !sug ||
            sug.confidence === "check" ||
            sug.role === "stack" ||
            Boolean(suggestion?.sampled)));
      if (isCheckStack) {
        checkStackNames.add(node.name);
        stacks.push({
          node,
          head: primary.name,
          confidence: "check",
          suggested: true,
          reason: sug?.reason ?? null,
        });
      }
    }
  }

  // Secondary candidate stack groups whose `head` is NOT the selected primary.
  const secondaryStackGroups: RelationSecondaryStackGroup[] = [];
  const secondaryStackHeadByMember = new Map<string, string>();
  for (const group of stackGroups) {
    if (primary && group.head === primary.name) continue;
    const headNode = nodeByName.get(group.head);
    if (!headNode) continue;
    const memberNodes = group.resources
      .filter((name) => name !== group.head)
      .map((name) => nodeByName.get(name))
      .filter((member): member is RelationDiagramNode => Boolean(member));
    if (memberNodes.length === 0) continue;
    secondaryStackGroups.push({ head: headNode, members: memberNodes });
    for (const member of memberNodes) {
      secondaryStackHeadByMember.set(member.name, headNode.name);
    }
  }

  // Collect active lookups and check-level lookup suggestions.
  interface RawBranch {
    node: RelationDiagramNode;
    key: string | null;
    via: string;
    cardinality: string | null;
    coverage: number | null;
    unique_on_lookup: boolean | null;
    edgeLabel: string;
    confidence: PackageRelationConfidence;
    suggested: boolean;
    reason: string | null;
    orderHint: number;
  }

  const rawBranches: RawBranch[] = [];
  const checkLookupNames = new Set<string>();
  const activeLookupNodes = nodes.filter((node) => node.role === "lookup");

  for (let idx = 0; idx < nodes.length; idx++) {
    const node = nodes[idx];
    const sug = suggestionByName.get(node.name);
    const contrib = contributionByName.get(node.name);

    if (node.role === "lookup") {
      const key = node.key?.trim() || null;
      const sameKeyAsSuggestion = Boolean(sug?.key && key && sug.key === key && primaryMatchesSuggestion);
      const coverage = sameKeyAsSuggestion
        ? (normalizeCoveragePercent(sug?.coverage) ?? coverageFromContribution(contrib))
        : coverageFromContribution(contrib);
      const cardinality = formatRelationCardinality(
        sameKeyAsSuggestion ? sug?.cardinality : null,
        sameKeyAsSuggestion ? sug?.unique_on_lookup : true,
      );
      const via = (sameKeyAsSuggestion ? sug?.via : null) ?? "";
      rawBranches.push({
        node,
        key,
        via,
        cardinality,
        coverage,
        unique_on_lookup: sameKeyAsSuggestion ? (sug?.unique_on_lookup ?? null) : null,
        edgeLabel: formatRelationEdgeLabel({
          key,
          cardinality,
          coverage,
          unique_on_lookup: sameKeyAsSuggestion ? sug?.unique_on_lookup : true,
        }),
        confidence: sameKeyAsSuggestion ? (sug?.confidence ?? "high") : "high",
        suggested: false,
        reason: sameKeyAsSuggestion ? (sug?.reason ?? null) : null,
        orderHint: resources[idx]?.position ?? idx,
      });
    } else if (
      node.role === "aside" &&
      !checkStackNames.has(node.name) &&
      primaryMatchesSuggestion &&
      sug?.confidence === "check" &&
      (sug.role === "lookup" || (sug.role === "aside" && Boolean(sug.key)))
    ) {
      checkLookupNames.add(node.name);
      const coverage = normalizeCoveragePercent(sug.coverage);
      const cardinality = formatRelationCardinality(sug.cardinality, sug.unique_on_lookup);
      rawBranches.push({
        node,
        key: sug.key,
        via: sug.via ?? "",
        cardinality,
        coverage,
        unique_on_lookup: sug.unique_on_lookup,
        edgeLabel: formatRelationEdgeLabel({
          key: sug.key,
          cardinality,
          coverage,
          unique_on_lookup: sug.unique_on_lookup,
        }),
        confidence: "check",
        suggested: true,
        reason: sug.reason
          ? formatAsideReason(sug.reason, {
              resourceName: node.name,
              format: node.format,
              key: sug.key,
              cardinality: sug.cardinality,
              coverage: sug.coverage,
              unique_on_lookup: sug.unique_on_lookup,
            })
          : null,
        orderHint: 10_000 + idx,
      });
    }
  }

  // Resolve `via` (parent card providing each lookup's key) when not already specified by suggestion.
  const branchNameSet = new Set(rawBranches.map((item) => item.node.name));
  const primaryName = primary?.name ?? "";

  for (const branch of rawBranches) {
    const validExplicitVia =
      branch.via && branch.via !== branch.node.name && (branch.via === primaryName || branchNameSet.has(branch.via));
    if (validExplicitVia) continue;

    if (!primary) {
      branch.via = "";
      continue;
    }

    if (branch.key && primary.column_names.includes(branch.key)) {
      branch.via = primary.name;
      continue;
    }

    // Look for an active lookup that provides `branch.key` (chained lookup).
    const lookupKey = branch.key;
    const provider = lookupKey
      ? activeLookupNodes.find(
          (candidate) => candidate.name !== branch.node.name && candidate.column_names.includes(lookupKey),
        )
      : undefined;
    branch.via = provider?.name ?? primary.name;
  }

  // Build recursive tree anchored at `primary`, preventing cycles.
  rawBranches.sort((a, b) => a.orderHint - b.orderHint);
  const childrenByParent = new Map<string, RawBranch[]>();
  for (const branch of rawBranches) {
    const parentKey = branch.via || primaryName;
    const list = childrenByParent.get(parentKey) ?? [];
    list.push(branch);
    childrenByParent.set(parentKey, list);
  }

  const visited = new Set<string>(primary ? [primary.name] : []);
  const lookupOrder: string[] = [];

  function buildChildren(parentName: string): RelationLookupBranch[] {
    const direct = childrenByParent.get(parentName) ?? [];
    const result: RelationLookupBranch[] = [];
    for (const item of direct) {
      if (visited.has(item.node.name)) continue;
      visited.add(item.node.name);
      if (!item.suggested) lookupOrder.push(item.node.name);
      result.push({
        node: item.node,
        via: item.via || parentName,
        key: item.key,
        cardinality: item.cardinality,
        coverage: item.coverage,
        unique_on_lookup: item.unique_on_lookup,
        edgeLabel: item.edgeLabel,
        confidence: item.confidence,
        suggested: item.suggested,
        reason: item.reason,
        children: buildChildren(item.node.name),
      });
    }
    return result;
  }

  const branches = buildChildren(primaryName);

  // Any remaining unattached branches (e.g., from a cycle or missing primary) attach at the root so nothing disappears.
  for (const item of rawBranches) {
    if (visited.has(item.node.name)) continue;
    visited.add(item.node.name);
    if (!item.suggested) lookupOrder.push(item.node.name);
    branches.push({
      node: item.node,
      via: primaryName || item.via,
      key: item.key,
      cardinality: item.cardinality,
      coverage: item.coverage,
      unique_on_lookup: item.unique_on_lookup,
      edgeLabel: item.edgeLabel,
      confidence: item.confidence,
      suggested: item.suggested,
      reason: item.reason,
      children: buildChildren(item.node.name),
    });
  }

  // Quiet "Kept, not joined" aside list (excludes pending check-level suggestions already shown dashed on the diagram).
  const asides: RelationAsideItem[] = [];
  for (const node of nodes) {
    if (node.role !== "aside") continue;
    if (checkLookupNames.has(node.name) || checkStackNames.has(node.name)) continue;
    const sug = primaryMatchesSuggestion ? suggestionByName.get(node.name) : undefined;
    const secondaryHead = secondaryStackHeadByMember.get(node.name);
    const reason =
      !sug?.reason && secondaryHead
        ? `same columns as ${secondaryHead}`
        : formatAsideReason(sug?.reason, {
            resourceName: node.name,
            filename: node.filename,
            format: node.format,
            column_names: node.column_names,
            key: sug?.key ?? null,
            cardinality: sug?.cardinality ?? null,
            coverage: sug?.coverage ?? null,
            unique_on_lookup: sug?.unique_on_lookup ?? null,
          });
    asides.push({
      node,
      reason,
      suggestedKey: sug?.key ?? null,
    });
  }

  const activeStacks = stacks.filter((item) => !item.suggested).length;
  const checkSuggestions =
    stacks.filter((item) => item.suggested).length + rawBranches.filter((item) => item.suggested).length;

  return {
    primary,
    stacks,
    secondaryStackGroups,
    branches,
    asides,
    relationshipCount: lookupOrder.length + activeStacks,
    checkSuggestionCount: checkSuggestions,
    sampled: Boolean(suggestion?.sampled),
    lookupOrder,
  };
}

/**
 * Formats the one-line summary above the diagram:
 * `"Detected 5 relationships · combined table: 112,650 rows × 34 columns"`.
 */
export function formatRelationSummary(
  model: Pick<RelationDiagramModel, "relationshipCount"> & { checkSuggestionCount?: number },
  combineReport?: CombineReport | null,
  options?: { customized?: boolean },
): string {
  const count = model.relationshipCount;
  const checkCount = model.checkSuggestionCount ?? 0;
  let relPart: string;
  if (count === 0) {
    if (checkCount > 0) {
      const suggestionWord = checkCount === 1 ? "suggestion" : "suggestions";
      relPart = `No relationships applied · ${checkCount} ${suggestionWord} to review`;
    } else {
      relPart = options?.customized ? "No relationships configured" : "No relationships detected";
    }
  } else {
    const prefix = options?.customized ? "" : "Detected ";
    relPart = `${prefix}${count} ${count === 1 ? "relationship" : "relationships"}`;
  }

  if (combineReport && combineReport.status !== "refused" && combineReport.total_rows !== null) {
    const prefix = combineReport.approximate ? "~" : "";
    const rowWord = combineReport.total_rows === 1 ? "row" : "rows";
    const rowPart = `${prefix}${combineReport.total_rows.toLocaleString("en-US")} ${rowWord}`;
    const colPart =
      combineReport.total_columns !== null
        ? ` × ${combineReport.total_columns.toLocaleString("en-US")} ${combineReport.total_columns === 1 ? "column" : "columns"}`
        : "";
    return `${relPart} · combined table: ${rowPart}${colPart}`;
  }

  return relPart;
}

export interface CombinedTableSummaryResource {
  name: string;
  filename?: string;
  original_filename?: string | null;
  format: string;
  role: PackageResourceRole;
  key: string | null;
  row_count: number | null;
  column_names: readonly string[];
  approximate?: boolean;
}

/**
 * Produces a single plain-English line describing the combined analysis table for a researcher:
 * e.g. `"5,000 patients × 27 columns, from diabetes_clinic_cohort; data_dictionary kept as reference"`.
 */
export function formatCombinedTableSummary(
  resources: readonly CombinedTableSummaryResource[],
  combineReport?: CombineReport | null,
): string {
  const primary = resources.find((item) => item.role === "primary") ?? null;
  if (!primary) {
    return "Choose a main table to build your analysis table.";
  }

  const stacks = resources.filter((item) => item.role === "stack");
  const lookups = resources.filter((item) => item.role === "lookup");
  const asides = resources.filter((item) => item.role === "aside");

  const refused = Boolean(combineReport && (combineReport.status === "refused" || combineReport.refusals.length > 0));
  const approximate = Boolean(combineReport?.approximate || primary.approximate);
  const totalRows =
    !refused && combineReport?.total_rows != null ? combineReport.total_rows : (primary.row_count ?? null);
  let totalCols: number | null = primary.column_names.length > 0 ? primary.column_names.length : null;
  if (!refused && combineReport?.total_columns != null) {
    totalCols = combineReport.total_columns;
  }

  const entity = inferRowEntity(primary.column_names);
  const singularWord = entity ? entity.singular : "row";
  const pluralWord = entity ? entity.plural : "rows";
  const rowWord = totalRows === 1 ? singularWord : pluralWord;

  const shapeParts: string[] = [];
  if (totalRows !== null) {
    shapeParts.push(`${approximate ? "~" : ""}${totalRows.toLocaleString("en-US")} ${rowWord}`);
  }
  if (totalCols !== null) {
    shapeParts.push(`${totalCols.toLocaleString("en-US")} ${totalCols === 1 ? "column" : "columns"}`);
  }

  const primaryLabel = cleanResourceStem(primary.original_filename ?? primary.filename ?? primary.name);
  const sourceParts: string[] = [primaryLabel];
  if (stacks.length === 1) {
    sourceParts.push(`+ ${cleanResourceStem(stacks[0].original_filename ?? stacks[0].filename ?? stacks[0].name)}`);
  } else if (stacks.length > 1) {
    sourceParts.push(`+ ${stacks.length} stacked files`);
  }
  if (lookups.length === 1) {
    const lkLabel = cleanResourceStem(lookups[0].original_filename ?? lookups[0].filename ?? lookups[0].name);
    sourceParts.push(lookups[0].key ? `+ ${lkLabel} (by ${lookups[0].key})` : `+ ${lkLabel}`);
  } else if (lookups.length > 1) {
    sourceParts.push(`+ ${lookups.length} joined tables`);
  }

  const mainPhrase =
    shapeParts.length > 0
      ? `${shapeParts.join(" × ")}, from ${sourceParts.join(" ")}`
      : `Analysis table from ${sourceParts.join(" ")}`;

  if (asides.length === 1) {
    const asideLabel = cleanResourceStem(asides[0].original_filename ?? asides[0].filename ?? asides[0].name);
    return `${mainPhrase}; ${asideLabel} kept as reference`;
  }
  if (asides.length > 1) {
    return `${mainPhrase}; ${asides.length} files kept as reference`;
  }
  return mainPhrase;
}

export interface ResourceRoleOptionsAssessment {
  docHint: DocumentationHint;
  primaryName: string | null;
  primaryLabel: string;
  primaryRows: number | null;
  primaryCols: number | null;
  stack: {
    available: boolean;
    unavailableReason: string | null;
    effectSummary: string | null;
  };
  lookup: {
    available: boolean;
    unavailableReason: string | null;
    keyOptions: JoinKeyOption[];
    needsManualKey: boolean;
    selectedKey: string | null;
    selectedVia: string | null;
    columnsAdded: string[];
    columnClashes: string[];
    repeatWarning: string | null;
    matchSummary: string | null;
    effectSummary: string | null;
  };
  aside: {
    effectSummary: string;
  };
  suggestion: {
    role: PackageResourceRole;
    key: string | null;
    badgeLabel: string;
    reason: string;
    canApply: boolean;
  } | null;
}

/**
 * Evaluates all three non-primary choices (`stack`, `lookup`, `aside`) for a file in the package builder,
 * giving plain-English availability reasons, matching column pairs, coverage stats, and before -> after effects.
 */
export function assessResourceRoleOptions(
  resources: readonly (CombinedTableSummaryResource & { isTabular?: boolean })[],
  targetName: string,
  suggestion?: PackageRelationSuggestion | null,
  combineReport?: CombineReport | null,
): ResourceRoleOptionsAssessment {
  const target = resources.find((item) => item.name === targetName);
  const primary = resources.find((item) => item.role === "primary") ?? null;
  const primaryLabel = primary
    ? cleanResourceStem(primary.original_filename ?? primary.filename ?? primary.name)
    : "the main table";
  const primaryRows = primary?.row_count ?? null;
  const primaryCols = primary && primary.column_names.length > 0 ? primary.column_names.length : null;
  const isTabular = target ? (target.isTabular ?? isTabularFormat(target.format)) : false;

  const docHint = target
    ? isDocumentationLikeResource({
        name: target.name,
        filename: target.original_filename ?? target.filename,
        format: target.format,
        column_names: target.column_names,
      })
    : { isDoc: false, kind: null, reason: null };

  const sugEntry =
    primary && (!suggestion?.primary || suggestion.primary === primary.name)
      ? suggestion?.resources.find((item) => item.name === targetName)
      : undefined;
  const contrib = combineReport?.contributions.find((item) => item.resource === targetName);
  const targetRefusals = (combineReport?.refusals ?? []).filter(
    (refusal) =>
      refusal.resource === targetName ||
      refusal.resource === target?.filename ||
      refusal.resource === target?.original_filename,
  );

  // --- Stack assessment ---
  let stackAvailable = false;
  let stackUnavailableReason: string | null = null;
  let stackEffectSummary: string | null = null;

  if (!target || !primary) {
    stackUnavailableReason = "Choose a main table first.";
  } else if (!isTabular) {
    stackUnavailableReason = "Not a table file.";
  } else if (primary.column_names.includes(STACK_SOURCE_COLUMN)) {
    stackUnavailableReason = `Main table already has a "${STACK_SOURCE_COLUMN}" column.`;
  } else if (primary.column_names.length > 0 && target.column_names.length > 0) {
    if (sameColumnSet(primary.column_names, target.column_names)) {
      stackAvailable = true;
    } else {
      stackUnavailableReason = `Columns don't match ${primaryLabel} (${target.column_names.length} vs ${primary.column_names.length} columns).`;
    }
  } else {
    // Column headers unknown locally — allow selecting so server can validate.
    stackAvailable = true;
  }

  if (stackAvailable && target && primaryRows !== null) {
    const baseRows =
      combineReport &&
      combineReport.status !== "refused" &&
      combineReport.total_rows !== null &&
      target.role === "stack"
        ? Math.max(0, combineReport.total_rows - (target.row_count ?? 0))
        : primaryRows;
    const afterRows = baseRows + (target.row_count ?? 0);
    const colText = primaryCols !== null ? ` · same ${primaryCols} columns` : "";
    stackEffectSummary =
      target.row_count !== null
        ? `${baseRows.toLocaleString("en-US")} → ${afterRows.toLocaleString("en-US")} rows (+${target.row_count.toLocaleString("en-US")})${colText}`
        : `Appends rows below ${primaryLabel}${colText}`;
  }

  // --- Lookup assessment ---
  const keyOptions = target && isTabular && primary ? availableJoinKeysForResource(resources, target.name) : [];
  const primaryHasColumns = Boolean(primary && primary.column_names.length > 0);
  const targetHasColumns = Boolean(target && target.column_names.length > 0);
  const needsManualKey = Boolean(
    target && isTabular && keyOptions.length === 0 && (!targetHasColumns || !primaryHasColumns),
  );

  let lookupAvailable = false;
  let lookupUnavailableReason: string | null = null;
  if (!target || !primary) {
    lookupUnavailableReason = "Choose a main table first.";
  } else if (!isTabular) {
    lookupUnavailableReason = "Not a table file.";
  } else if (keyOptions.length > 0 || needsManualKey) {
    lookupAvailable = true;
  } else {
    lookupUnavailableReason = `No column name matches ${primaryLabel}.`;
  }

  const preferredKey =
    (target?.role === "lookup" ? target.key : null) ??
    (sugEntry?.key && keyOptions.some((opt) => opt.key === sugEntry.key) ? sugEntry.key : null) ??
    keyOptions[0]?.key ??
    null;
  const matchedOption = preferredKey ? keyOptions.find((opt) => opt.key === preferredKey) : undefined;
  const selectedVia =
    matchedOption?.via ?? (sugEntry?.via && sugEntry.key === preferredKey ? sugEntry.via : (primary?.name ?? null));

  // Combined columns already present from primary + other active lookups
  const existingCols = new Set<string>(primary?.column_names ?? []);
  for (const res of resources) {
    if (res.role === "lookup" && res.name !== targetName) {
      for (const col of res.column_names) existingCols.add(col);
    }
  }
  const columnsAdded =
    target && preferredKey ? target.column_names.filter((col) => col !== preferredKey && !existingCols.has(col)) : [];
  const columnClashes =
    target && preferredKey ? target.column_names.filter((col) => col !== preferredKey && existingCols.has(col)) : [];

  let repeatWarning: string | null = null;
  const nonUniqueRefusal = targetRefusals.find((r) => r.reason.toLowerCase() === "lookup_key_not_unique");
  if (nonUniqueRefusal) {
    repeatWarning = formatCombineRefusal(nonUniqueRefusal);
  } else if (sugEntry && sugEntry.key === preferredKey && sugEntry.unique_on_lookup === false) {
    const plain = formatAsideReason(sugEntry.reason ?? "lookup_key_not_unique", {
      resourceName: targetName,
      filename: target?.filename,
      format: target?.format,
      column_names: target?.column_names,
      key: sugEntry.key,
      cardinality: sugEntry.cardinality,
      coverage: sugEntry.coverage,
      unique_on_lookup: sugEntry.unique_on_lookup,
    });
    repeatWarning = `${plain} — joining on ${sugEntry.key} would duplicate rows.`;
  } else if (columnClashes.length > 0) {
    repeatWarning = `Shares non-key column${columnClashes.length > 1 ? "s" : ""} (${columnClashes.slice(0, 3).join(", ")}) with the combined table.`;
  }

  let matchSummary: string | null = null;
  if (contrib && contrib.matched_rows !== null && contrib.missed_rows !== null) {
    const total = contrib.matched_rows + contrib.missed_rows;
    const pct = total > 0 ? Math.round((contrib.matched_rows / total) * 100) : 0;
    matchSummary =
      contrib.missed_rows === 0
        ? `${pct}% match (${contrib.matched_rows.toLocaleString("en-US")} matched, 0 unmatched)`
        : `${pct}% match (${contrib.matched_rows.toLocaleString("en-US")} matched, ${contrib.missed_rows.toLocaleString("en-US")} unmatched)`;
  } else if (sugEntry && preferredKey && sugEntry.key === preferredKey) {
    const pct = normalizeCoveragePercent(sugEntry.coverage);
    const card = formatRelationCardinality(sugEntry.cardinality, sugEntry.unique_on_lookup);
    const parts: string[] = [];
    if (pct !== null) parts.push(`${pct}% of main rows match`);
    if (card) parts.push(card);
    if (parts.length > 0) matchSummary = parts.join(" · ");
  }

  let lookupEffectSummary: string | null = null;
  if (lookupAvailable && preferredKey && existingCols.size > 0) {
    const beforeCols = existingCols.size;
    const afterCols = beforeCols + columnsAdded.length;
    if (columnsAdded.length > 0) {
      const previewCols = columnsAdded.slice(0, 3).join(", ");
      const more = columnsAdded.length > 3 ? `, +${columnsAdded.length - 3} more` : "";
      lookupEffectSummary = `${beforeCols} → ${afterCols} columns (+${columnsAdded.length}: ${previewCols}${more})`;
    } else {
      lookupEffectSummary = `Stays ${beforeCols} columns (no new columns to add)`;
    }
  }

  // --- Aside assessment ---
  const beforeRowText = primaryRows !== null ? `${primaryRows.toLocaleString("en-US")} rows` : null;
  const beforeColText = existingCols.size > 0 ? `${existingCols.size} columns` : null;
  const tableShapeText = [beforeRowText, beforeColText].filter(Boolean).join(" × ");
  const asideEffectSummary = tableShapeText
    ? `Table stays ${tableShapeText} · file remains available to view and export.`
    : "Kept alongside the dataset to view and export without changing the analysis table.";

  // --- Helpful suggestion banner ---
  let suggestionBanner: ResourceRoleOptionsAssessment["suggestion"] = null;
  if (docHint.isDoc && docHint.reason) {
    suggestionBanner = {
      role: "aside",
      key: null,
      badgeLabel: "Suggested: Reference only",
      reason: docHint.reason,
      canApply: target?.role !== "aside",
    };
  } else if (target?.role === "aside" && sugEntry?.confidence === "check") {
    if (sugEntry.role === "stack" && stackAvailable) {
      suggestionBanner = {
        role: "stack",
        key: null,
        badgeLabel: "Suggested: More rows",
        reason: sugEntry.reason
          ? formatAsideReason(sugEntry.reason, { resourceName: targetName, format: target.format })
          : `Same columns as ${primaryLabel} — can append its rows below the main table.`,
        canApply: true,
      };
    } else if ((sugEntry.role === "lookup" || sugEntry.key) && sugEntry.key && lookupAvailable) {
      const details = formatRelationEdgeLabel({
        key: sugEntry.key,
        cardinality: sugEntry.cardinality,
        coverage: sugEntry.coverage,
        unique_on_lookup: sugEntry.unique_on_lookup,
      });
      suggestionBanner = {
        role: "lookup",
        key: sugEntry.key,
        badgeLabel: `Suggested: Extra details via ${sugEntry.key}`,
        reason: sugEntry.reason
          ? `${details} (${formatAsideReason(sugEntry.reason, {
              resourceName: targetName,
              format: target.format,
              key: sugEntry.key,
              cardinality: sugEntry.cardinality,
              coverage: sugEntry.coverage,
              unique_on_lookup: sugEntry.unique_on_lookup,
            })})`
          : details,
        canApply: true,
      };
    }
  } else if (target?.role === "aside" && sugEntry?.reason && !GENERIC_NO_SHARED_KEY_RE.test(sugEntry.reason)) {
    const plain = formatAsideReason(sugEntry.reason, {
      resourceName: targetName,
      filename: target.filename,
      format: target.format,
      column_names: target.column_names,
      key: sugEntry.key,
      cardinality: sugEntry.cardinality,
      coverage: sugEntry.coverage,
      unique_on_lookup: sugEntry.unique_on_lookup,
    });
    suggestionBanner = {
      role: "aside",
      key: null,
      badgeLabel: "Kept as reference",
      reason: plain,
      canApply: false,
    };
  }

  return {
    docHint,
    primaryName: primary?.name ?? null,
    primaryLabel,
    primaryRows,
    primaryCols,
    stack: {
      available: stackAvailable,
      unavailableReason: stackUnavailableReason,
      effectSummary: stackEffectSummary,
    },
    lookup: {
      available: lookupAvailable,
      unavailableReason: lookupUnavailableReason,
      keyOptions,
      needsManualKey,
      selectedKey: preferredKey,
      selectedVia,
      columnsAdded,
      columnClashes,
      repeatWarning,
      matchSummary,
      effectSummary: lookupEffectSummary,
    },
    aside: {
      effectSummary: asideEffectSummary,
    },
    suggestion: suggestionBanner,
  };
}

interface LocalColumnProfile {
  values: Set<string>;
  nonEmpty: number;
  isUnique: boolean;
}

function profileLocalColumns(
  columnNames: readonly string[],
  sampleRows?: readonly (readonly string[])[],
): Map<string, LocalColumnProfile> {
  const map = new Map<string, LocalColumnProfile>();
  if (!sampleRows || sampleRows.length === 0) return map;
  for (let colIdx = 0; colIdx < columnNames.length; colIdx++) {
    const col = columnNames[colIdx];
    const values = new Set<string>();
    let nonEmpty = 0;
    for (const row of sampleRows) {
      const val = (row[colIdx] ?? "").trim();
      if (!val) continue;
      nonEmpty += 1;
      values.add(val);
    }
    map.set(col, {
      values,
      nonEmpty,
      isUnique: nonEmpty > 0 && values.size === nonEmpty,
    });
  }
  return map;
}

function keyColumnPriority(col: string): number {
  const lower = col.toLowerCase();
  if (lower.endsWith("_id") || lower === "id") return 3;
  if (lower.endsWith("_code") || lower.endsWith("_key") || lower.endsWith("_name")) return 2;
  return 1;
}

function sameColumnSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length === 0 || a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((col) => setA.has(col));
}

export interface LocalSuggestResourceInput {
  name: string;
  format: string;
  bytes?: number;
  row_count: number | null;
  column_names: readonly string[];
  sample_rows?: readonly (readonly string[])[];
  approximate?: boolean;
}

interface EvaluatedPlan {
  primaryName: string;
  resources: SuggestedRelationResource[];
  stacks: string[];
  highCount: number;
  stackCount: number;
}

function evaluateLocalCandidatePlan(
  primary: LocalSuggestResourceInput,
  all: readonly LocalSuggestResourceInput[],
  profiles: Map<string, Map<string, LocalColumnProfile>>,
): EvaluatedPlan {
  const stacks: string[] = [];
  const assigned = new Map<string, SuggestedRelationResource>();
  assigned.set(primary.name, {
    name: primary.name,
    role: "primary",
    key: null,
    via: null,
    cardinality: null,
    coverage: null,
    unique_on_lookup: null,
    confidence: "high",
    reason: null,
  });

  const usedColumns = new Set<string>(primary.column_names);
  const availableProviders = new Map<string, { provider: string; profile: LocalColumnProfile | null }>();
  const primaryProfile = profiles.get(primary.name);
  for (const col of primary.column_names) {
    availableProviders.set(col, { provider: primary.name, profile: primaryProfile?.get(col) ?? null });
  }

  // 1. Identify exact-schema stacks first.
  const remainingTables: LocalSuggestResourceInput[] = [];
  for (const item of all) {
    if (item.name === primary.name) continue;
    if (!isTabularFormat(item.format)) {
      assigned.set(item.name, {
        name: item.name,
        role: "aside",
        key: null,
        via: null,
        cardinality: null,
        coverage: null,
        unique_on_lookup: null,
        confidence: "none",
        reason: "non_tabular",
      });
      continue;
    }
    if (sameColumnSet(primary.column_names, item.column_names)) {
      stacks.push(item.name);
      assigned.set(item.name, {
        name: item.name,
        role: "stack",
        key: null,
        via: primary.name,
        cardinality: null,
        coverage: 1,
        unique_on_lookup: null,
        confidence: "high",
        reason: null,
      });
      continue;
    }
    remainingTables.push(item);
  }

  interface CandidateMatch {
    item: LocalSuggestResourceInput;
    key: string;
    via: string;
    cardinality: string;
    coverage: number | null;
    unique_on_lookup: boolean;
    confidence: PackageRelationConfidence;
    reason: string | null;
    score: number;
  }

  function evaluateTable(item: LocalSuggestResourceInput): CandidateMatch | null {
    const itemProfile = profiles.get(item.name);
    let best: CandidateMatch | null = null;
    for (const col of item.column_names) {
      const providerEntry = availableProviders.get(col);
      if (!providerEntry) continue;
      const lookupCol = itemProfile?.get(col) ?? null;
      const providerCol = providerEntry.profile;

      const uniqueOnLookup = lookupCol ? lookupCol.isUnique : true;
      const providerUnique = providerCol ? providerCol.isUnique : false;

      let coverage: number | null = null;
      if (providerCol && providerCol.nonEmpty > 0 && lookupCol) {
        let matched = 0;
        for (const val of providerCol.values) {
          if (lookupCol.values.has(val)) matched += 1;
        }
        coverage = providerCol.values.size > 0 ? matched / providerCol.values.size : 0;
      }

      const clashes = item.column_names.filter((c) => c !== col && usedColumns.has(c));
      let cardinality = "many_to_one";
      if (uniqueOnLookup && providerUnique) cardinality = "one_to_one";
      else if (uniqueOnLookup && !providerUnique) cardinality = "many_to_one";
      else if (!uniqueOnLookup && providerUnique) cardinality = "one_to_many";
      else cardinality = "many_to_many";

      let confidence: PackageRelationConfidence = "none";
      let reason: string | null = null;

      if (!uniqueOnLookup) {
        confidence = "none";
        reason = cardinality === "one_to_many" ? "one_to_many" : "lookup_key_not_unique";
      } else if (clashes.length > 0) {
        confidence = "none";
        reason = "column_clash";
      } else if (coverage === null || coverage >= 0.8) {
        confidence = "high";
      } else if (coverage >= 0.2) {
        confidence = "check";
        reason = "low_coverage";
      } else {
        confidence = "none";
        reason = "low_coverage";
      }

      let confWeight = 10;
      if (confidence === "high") confWeight = 100;
      else if (confidence === "check") confWeight = 50;
      const score = confWeight + keyColumnPriority(col) * 10 + (coverage ?? 0.5) * 10;
      if (!best || score > best.score) {
        best = {
          item,
          key: col,
          via: providerEntry.provider,
          cardinality,
          coverage,
          unique_on_lookup: uniqueOnLookup,
          confidence,
          reason,
          score,
        };
      }
    }
    return best;
  }

  // 2. Wave-based BFS to attach high-confidence direct & chained lookups.
  let highCount = 0;
  const pool = [...remainingTables];
  let waveChanged = true;
  while (waveChanged && pool.length > 0) {
    waveChanged = false;
    const waveMatches: CandidateMatch[] = [];
    for (const item of pool) {
      const match = evaluateTable(item);
      if (match && match.confidence === "high") {
        waveMatches.push(match);
      }
    }
    waveMatches.sort((a, b) => b.score - a.score);
    for (const match of waveMatches) {
      // Re-check column clash against columns added earlier in the same wave.
      const clashes = match.item.column_names.filter((c) => c !== match.key && usedColumns.has(c));
      if (clashes.length > 0) continue;
      assigned.set(match.item.name, {
        name: match.item.name,
        role: "lookup",
        key: match.key,
        via: match.via,
        cardinality: match.cardinality,
        coverage: match.coverage,
        unique_on_lookup: match.unique_on_lookup,
        confidence: "high",
        reason: null,
      });
      highCount += 1;
      const itemProfile = profiles.get(match.item.name);
      for (const col of match.item.column_names) {
        usedColumns.add(col);
        if (!availableProviders.has(col)) {
          availableProviders.set(col, { provider: match.item.name, profile: itemProfile?.get(col) ?? null });
        }
      }
      const idx = pool.findIndex((t) => t.name === match.item.name);
      if (idx >= 0) pool.splice(idx, 1);
      waveChanged = true;
    }
  }

  // 3. Remaining tables become check-level suggestions or aside with diagnostic reasons.
  for (const item of pool) {
    const match = evaluateTable(item);
    if (match && match.confidence === "check") {
      assigned.set(item.name, {
        name: item.name,
        role: "lookup",
        key: match.key,
        via: match.via,
        cardinality: match.cardinality,
        coverage: match.coverage,
        unique_on_lookup: match.unique_on_lookup,
        confidence: "check",
        reason: match.reason,
      });
    } else if (match) {
      assigned.set(item.name, {
        name: item.name,
        role: "aside",
        key: match.key,
        via: match.via,
        cardinality: match.cardinality,
        coverage: match.coverage,
        unique_on_lookup: match.unique_on_lookup,
        confidence: "none",
        reason: match.reason ?? "no_shared_key",
      });
    } else {
      assigned.set(item.name, {
        name: item.name,
        role: "aside",
        key: null,
        via: null,
        cardinality: null,
        coverage: null,
        unique_on_lookup: null,
        confidence: "none",
        reason: "no_shared_key",
      });
    }
  }

  return {
    primaryName: primary.name,
    resources: all.map(
      (item) =>
        assigned.get(item.name) ?? {
          name: item.name,
          role: "aside" as const,
          key: null,
          via: null,
          cardinality: null,
          coverage: null,
          unique_on_lookup: null,
          confidence: "none" as const,
          reason: "no_shared_key",
        },
    ),
    stacks,
    highCount,
    stackCount: stacks.length,
  };
}

/**
 * Browser-side auto-detection for multi-file drafts prior to upload.
 * Produces the same `PackageRelationSuggestion` structure as `GET .../versions/{id}/relations/suggest`.
 */
export function suggestLocalRelations(
  resources: readonly LocalSuggestResourceInput[],
): PackageRelationSuggestion | null {
  const tabular = resources.filter((item) => isTabularFormat(item.format));
  if (tabular.length === 0) return null;

  const profiles = new Map<string, Map<string, LocalColumnProfile>>();
  for (const item of tabular) {
    profiles.set(item.name, profileLocalColumns(item.column_names, item.sample_rows));
  }

  let bestPlan: EvaluatedPlan | null = null;
  let bestScore = -1;

  for (const candidate of tabular) {
    const plan = evaluateLocalCandidatePlan(candidate, resources, profiles);
    const connectivityScore = plan.highCount * 10 + plan.stackCount * 5;
    const tieRows = candidate.row_count ?? 0;
    const tieBytes = candidate.bytes ?? 0;
    const currentBest = bestPlan ? resources.find((r) => r.name === bestPlan?.primaryName) : null;

    if (
      !bestPlan ||
      connectivityScore > bestScore ||
      (connectivityScore === bestScore &&
        (connectivityScore > 0
          ? tieRows > (currentBest?.row_count ?? 0) ||
            (tieRows === (currentBest?.row_count ?? 0) && tieBytes > (currentBest?.bytes ?? 0))
          : tieBytes > (currentBest?.bytes ?? 0)))
    ) {
      bestPlan = plan;
      bestScore = connectivityScore;
    }
  }

  if (!bestPlan) return null;
  const stackGroups: SuggestedStackGroup[] =
    bestPlan.stacks.length > 0
      ? [{ head: bestPlan.primaryName, resources: [bestPlan.primaryName, ...bestPlan.stacks] }]
      : [];
  return {
    primary: bestPlan.primaryName,
    resources: bestPlan.resources,
    stacks: stackGroups,
    sampled: resources.some((item) => Boolean(item.approximate)),
  };
}

/** Applies high-confidence suggestions from a `PackageRelationSuggestion` onto editable draft rows. */
export function applyHighConfidenceSuggestions<T extends EditableRoleResource>(
  rows: readonly T[],
  suggestion: PackageRelationSuggestion | null | undefined,
): T[] {
  if (!suggestion?.primary) return [...rows];
  const byName = new Map(suggestion.resources.map((item) => [item.name, item]));
  const primaryStackGroup = suggestion.stacks.find((group) => group.head === suggestion.primary);
  const stackSet = new Set(
    suggestion.sampled ? [] : (primaryStackGroup?.resources ?? []).filter((name) => name !== suggestion.primary),
  );

  const hasPrimary = rows.some((row) => row.name === suggestion.primary);
  if (!hasPrimary) return [...rows];

  return rows.map((row) => {
    if (row.name === suggestion.primary) {
      return { ...row, role: "primary" as const, key: null };
    }
    const sug = byName.get(row.name);
    if (sug?.confidence === "high" && (sug.role === "lookup" || sug.role === "stack")) {
      return {
        ...row,
        role: sug.role,
        key: sug.role === "lookup" ? (sug.key ?? null) : null,
      };
    }
    if (!sug && stackSet.has(row.name)) {
      return { ...row, role: "stack" as const, key: null };
    }
    return { ...row, role: "aside" as const, key: null };
  });
}

export const AMBIGUOUS_UPLOAD_WARNING_TITLE = "Upload status uncertain";
export const AMBIGUOUS_UPLOAD_WARNING_DESCRIPTION =
  "The connection dropped before the server replied, so the collection may already have been saved. Refreshing the dataset list — check it before uploading again to avoid duplicates.";
export const ABORTED_COLLECTION_UPLOAD_WARNING_TITLE = "Upload stopped in browser";
export const ABORTED_COLLECTION_UPLOAD_WARNING_DESCRIPTION =
  "Stopping in the browser does not roll back work the server already committed. Refreshing the dataset list — check it before uploading again.";

/**
 * True when an atomic dataset package upload failed without a definitive server refusal
 * (e.g. network drop, timeout, or 502/503/504 gateway error where the backend may already
 * have committed). Callers must refresh dataset lists and surface uncertainty without auto-retrying.
 */
export function isAmbiguousUploadResponseError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  if (error instanceof ApiError) {
    if (
      error.status === 0 ||
      error.status === 408 ||
      error.status === 502 ||
      error.status === 503 ||
      error.status === 504
    ) {
      return true;
    }
    if (error.code === "NETWORK_ERROR" || error.code === "TIMEOUT") {
      return true;
    }
    return false;
  }
  const maybeRecord = error as { code?: unknown; name?: unknown; response?: unknown };
  if (
    maybeRecord.name === "CanceledError" ||
    maybeRecord.name === "AbortError" ||
    maybeRecord.code === "ERR_CANCELED"
  ) {
    return false;
  }
  if (maybeRecord.code === "ECONNABORTED" || maybeRecord.code === "ERR_NETWORK" || maybeRecord.code === "ETIMEDOUT") {
    return true;
  }
  return false;
}
