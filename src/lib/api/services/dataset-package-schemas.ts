import { z } from "zod";

import { ApiError } from "@/types/api";

export const PACKAGE_RESOURCE_ROLES = ["primary", "stack", "lookup", "aside"] as const;
export type PackageResourceRole = (typeof PACKAGE_RESOURCE_ROLES)[number];

export const PACKAGE_LAYOUTS = ["file", "package"] as const;
export type PackageLayout = (typeof PACKAGE_LAYOUTS)[number];

export const PACKAGE_EXPORT_FORMATS = ["datapackage", "croissant", "datacite", "dcat-us"] as const;
export type PackageExportFormat = (typeof PACKAGE_EXPORT_FORMATS)[number];

/** BE-1 limit: at most 19 resources so `datapackage.json` fits within the 20-member ZIP limit. */
export const MAX_PACKAGE_RESOURCES = 19;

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
    role: packageResourceRoleSchema.optional(),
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
    role: packageResourceRoleSchema.optional(),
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
    status: z.enum(["ok", "ready", "refused", "pending"]).optional(),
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

    let normalizedStatus: "ok" | "refused" | "pending" = "ok";
    if (raw.status === "refused" || raw.ok === false || refusals.length > 0) normalizedStatus = "refused";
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

export const packageVersionDetailSchema = z
  .object({
    id: z.string(),
    dataset_id: z.string(),
    version_number: z.number().int().nonnegative(),
    original_filename: z.string().nullable().optional(),
    size_bytes: z.number().nonnegative().nullable().optional(),
    sha256: z.string().nullable().optional(),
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
      } else if (primaryCols.length > 0 && (item.column_names?.length ?? 0) > 0) {
        const lookupCols = item.column_names ?? [];
        if (!primaryCols.includes(key) || !lookupCols.includes(key)) {
          issues.push({
            code: "LOOKUP_KEY_MISSING",
            resource: item.name,
            message: `${key} is not present in both ${primary?.name ?? "the primary table"} and ${item.name}.`,
          });
        }
      }
    }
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

  if (hasStacks && combinedColumns.has("_source")) {
    refusals.push({
      reason: "source_column_taken",
      resource: primary.filename,
      column: "_source",
      columns: ["_source"],
      message: null,
      details: null,
    });
  }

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
      const key = item.key?.trim() ?? "";
      const primaryKeyIdx = key ? primary.column_names.indexOf(key) : -1;
      const lookupKeyIdx = key ? item.column_names.indexOf(key) : -1;

      if (
        !key ||
        (primary.column_names.length > 0 && primaryKeyIdx === -1) ||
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
        if (primaryKeyIdx >= 0 && primary.sample_rows) {
          matchedRows = 0;
          missedRows = 0;
          for (const row of primary.sample_rows) {
            const val = (row[primaryKeyIdx] ?? "").trim();
            if (val && lookupKeys.has(val)) matchedRows += 1;
            else missedRows += 1;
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
