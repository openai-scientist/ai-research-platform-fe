import { ApiError, type ApiResult } from "@/types/api";

import { connectionRequest } from "../connection-runtime";
import apiService from "../core";
import { downloadUrl, projectPath, requestDownload } from "../request";
import type { FileDownload, ListParams } from "../types";
import {
  type CombineReport,
  type PackageDescriptor,
  type PackageExportFormat,
  type PackageLayout,
  type PackageRelationSuggestion,
  type PackageResource,
  type PackageVersionDetail,
  type PatchPackageRequest,
  parsePackageRelationSuggestion,
  parsePackageVersionDetail,
  parseResourcePreviewData,
  type ResourcePreviewData,
} from "./dataset-package-schemas";
import type { ConnectionProviderId, ConnectionSource } from "./fetch-data-connections";

export type CollectionFilePhase =
  | "waiting"
  | "inspecting"
  | "inspected"
  | "saving"
  | "stored_pending_commit"
  | "committed"
  | "failed"
  | "rolled_back"
  | "not_processed"
  | "cancelled"
  | "unknown";
export interface CollectionProgress {
  status: string;
  files: { name: string; status: CollectionFilePhase }[];
  dataset_id: string | null;
  version_id: string | null;
}

async function trackCollectionUpload<T>(
  projectId: string,
  files: File[],
  onState: ((state: CollectionProgress | null) => void) | undefined,
  upload: (id?: string) => Promise<T>,
): Promise<T> {
  if (!onState) return upload();
  onState(null);
  let id: string;
  try {
    const response = await apiService.post<ApiResult<{ id: string }>>(`${datasetsPath(projectId)}/package/progress`, {
      files: files.map((file) => file.name),
    });
    id = response.data.data.id;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 405)) {
      onState(null);
      return upload();
    }
    throw error;
  }
  let active = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const poll = async () => {
    let delay = 1000;
    try {
      const response = await apiService.get<ApiResult<CollectionProgress>>(
        `${datasetsPath(projectId)}/package/progress/${encodeURIComponent(id)}`,
      );
      if (active) onState(response.data.data);
    } catch (error) {
      if (active) onState(null);
      if (error instanceof ApiError && error.status === 404) return;
      if (error instanceof ApiError && error.status === 429) delay = Math.max(1000, (error.retryAfter ?? 5) * 1000);
    }
    if (active) timer = setTimeout(poll, delay);
  };
  void poll();
  try {
    return await upload(id);
  } catch (error) {
    active = false;
    if (timer) clearTimeout(timer);
    try {
      const response = await apiService.get<ApiResult<CollectionProgress>>(
        `${datasetsPath(projectId)}/package/progress/${encodeURIComponent(id)}`,
      );
      onState(response.data.data);
    } catch {
      onState(null);
    }
    throw error;
  } finally {
    active = false;
    if (timer) clearTimeout(timer);
  }
}

/** What a version read from a data connection keeps about that connection, as it was then. */
export interface ConnectionOrigin {
  connection_id: string;
  connection_name: string;
  connection_kind: ConnectionProviderId;
  source: ConnectionSource;
  fetched_at: string;
}

/** What a version imported from a public repository keeps about the record it came from. */
export interface PublicOrigin {
  /** The repository that published it, such as `zenodo` or `dataverse`. */
  source: string;
  record_id: string;
  doi: string | null;
  source_url: string | null;
  license: string | null;
  citation: string | null;
  file_url: string | null;
  imported_at: string;
}

interface DatasetVersionFields {
  id: string;
  dataset_id: string;
  version_number: number;
  kind?: "original" | "intake" | "published";
  parent_version_id?: string | null;
  original_filename: string;
  name_suggestion?: { status: string; name?: string | null } | null;
  size_bytes: number;
  sha256: string;
  row_count: number;
  storage?: "platform" | "local";
  column_names: string[];
  /** A file's size, or a package's resource files summed (`size_bytes` of a package is its descriptor's). */
  data_bytes?: number;
  /** A file's columns, or a package's combined table when it combines. */
  table_columns?: number;
  created_by_user_id: string;
  created_at: string;
  /** `"file"` (default) for single-file versions, `"package"` for Frictionless Data Package versions. */
  layout?: PackageLayout | null;
  /** Canonical SHA-256 of the package descriptor including all resource hashes. */
  package_sha256?: string | null;
  /** Storage key of the current write-once descriptor JSON. */
  descriptor_key?: string | null;
  /** Number of files inside a package version, when returned on list summaries. */
  resource_count?: number | null;
  descriptor?: PackageDescriptor | null;
  resources?: PackageResource[] | null;
  combine?: CombineReport | null;
  relations?: PackageRelationSuggestion | null;
}

/**
 * A version and where it came from. The three origins are a union so that reading a connection's
 * fields off a version requires narrowing on `source_type` first: a public import carries a record
 * of its repository, not a connection.
 */
export type DatasetVersionItem = DatasetVersionFields &
  (
    | { source_type: "upload"; source: null }
    | { source_type: "connection"; source: ConnectionOrigin }
    | { source_type: "public"; source: PublicOrigin }
  );

/** The connection a version was read from, or null when it was uploaded or imported openly. */
export function connectionOrigin(version: DatasetVersionItem | null | undefined): ConnectionOrigin | null {
  return version?.source_type === "connection" ? version.source : null;
}

export interface BulkDeleteResult {
  deleted: { id: string; name: string }[];
  /** `code` is NOT_FOUND, DATASET_OWNER_ONLY or DATASET_IN_USE, as for a single delete. */
  failed: { id: string; name: string | null; code: string; message: string }[];
}

export interface DatasetItem {
  id: string;
  project_id: string;
  name: string;
  display_name?: string | null;
  name_edited?: boolean;
  description: string | null;
  created_by_user_id: string;
  created_at: string;
  updated_at: string;
  latest_version: DatasetVersionItem | null;
  /** Absent on a backend that predates approvals: read it with {@link datasetApproval}. */
  approval?: DatasetApproval;
}

export type DatasetApprovalStatus = "pending" | "approved" | "rejected";

/** A Project Manager's answer on a dataset a member uploaded: it can be used in a run once approved. */
export interface DatasetApproval {
  status: DatasetApprovalStatus;
  decided_by: { user_id: string; display_name: string } | null;
  decided_at: string | null;
  note: string | null;
}

const APPROVED: DatasetApproval = { status: "approved", decided_by: null, decided_at: null, note: null };

/** The approval of a dataset; one from a backend without approvals counts as approved. */
export function datasetApproval(dataset: Pick<DatasetItem, "approval">): DatasetApproval {
  return dataset.approval ?? APPROVED;
}

/** `q` matches the name; `approval_status` keeps the datasets in that state. */
export interface DatasetListParams extends ListParams {
  q?: string;
  approval_status?: DatasetApprovalStatus;
}

export interface CreateDatasetRequest {
  name: string;
  name_edited?: boolean;
  description?: string;
  file: File;
}

export interface CreateDatasetPackageRequest {
  name: string;
  name_edited?: boolean;
  description?: string;
  files: File[];
}

export type PackageVersionDetailResponse = ApiResult<PackageVersionDetail>;
export type PackageRelationSuggestionResponse = ApiResult<PackageRelationSuggestion>;
export type ResourcePreviewResponse = ApiResult<ResourcePreviewData>;

export interface UpdateDatasetRequest {
  name?: string;
  description?: string | null;
}

export interface ImportConnectionSource {
  connection_id: string;
  source: ConnectionSource;
}
export interface ImportConnectionDatasetRequest extends ImportConnectionSource {
  name: string;
  description?: string;
}

export type DatasetListResponse = ApiResult<DatasetItem[]>;
export type DatasetDetailResponse = ApiResult<DatasetItem>;
export type DatasetUploadOutcome = "created_dataset" | "created_version" | "created_copy";
export type DatasetUploadResponse = DatasetDetailResponse & {
  meta: DatasetDetailResponse["meta"] & {
    upload: { outcome: DatasetUploadOutcome; dataset_id: string; version_id: string };
  };
};
export interface DatasetPreviewData {
  dataset_id: string;
  version_id: string;
  /** Resource name when the ordinary preview endpoint returned a package's primary resource, or `null`. */
  resource?: string | null;
  columns: string[];
  rows: string[][];
  truncated: boolean;
  masking_applied: boolean;
  masked_cells: number;
  /** True when the project masks personal data; absent from older servers, which cannot reveal it. */
  masking_available?: boolean;
  detection_status: "ready" | "off";
  /** True when a person's decisions on the columns were used for the columns they cover. */
  classification_stored?: boolean;
}
/** One column and whether it holds personal data; `confirmed` means a person decided, `detected` is the guess. */
export interface PersonalColumn {
  column: string;
  personal: boolean;
  source: "detected" | "confirmed";
  decided_by_user_id: string | null;
  decided_at: string | null;
}
export interface PersonalColumns {
  columns: PersonalColumn[];
  can_edit: boolean;
}
export type PersonalColumnsResponse = ApiResult<PersonalColumns>;
export type DatasetVersionListResponse = ApiResult<DatasetVersionItem[]>;

/** A research run that used a dataset version as its analysis or validation data. */
export interface DatasetVersionRun {
  id: string;
  status: string;
  label: string | null;
  role: "analysis" | "validation";
  created_at: string;
}

/** How many runs used one version, and the most recent of them. */
export interface DatasetVersionUsage {
  version_id: string;
  run_count: number;
  runs: DatasetVersionRun[];
}
export type DatasetVersionUsageResponse = ApiResult<DatasetVersionUsage[]>;
export type DatasetVersionDetailResponse = ApiResult<DatasetVersionItem>;

export type ProfileCheckStatus = "queued" | "running" | "done" | "failed";

export interface ProfileBin {
  from: number | string;
  to: number | string;
  count: number;
}

/** One column of the upload profile. A personal column the project masks keeps counts only. */
export interface ProfileColumn {
  name: string;
  type: string;
  valid: number;
  mismatched: number;
  missing: number;
  coded: number;
  codes?: string[];
  unique: number;
  top?: { value: string; count: number }[];
  other?: number;
  numeric?: {
    min: number;
    max: number;
    mean: number;
    std: number;
    q25: number;
    q50: number;
    q75: number;
    zeros: number;
  };
  datetime?: { min: string; max: string };
  histogram?: ProfileBin[];
  personal: boolean;
  masked?: boolean;
}

export interface ProfileFinding {
  check: string;
  kind: string;
  columns?: string[];
  counts?: Record<string, unknown>;
  statistics?: Record<string, unknown>;
  status?: string;
  reason?: string | null;
}

export interface ProfileTable {
  version_id: string;
  sheet: string | null;
  rows: number;
  column_count: number;
  table_sha256: string;
  status: "queued" | "profiling" | "ready" | "partial";
  progress: { done: number; failed: number; total: number };
  checks: { check: string; status: ProfileCheckStatus; error_kind: string | null; computed_at: string | null }[];
  stats: { rows: number; columns: ProfileColumn[]; exact_duplicate_rows: number } | null;
  personal_columns: string[];
  findings: ProfileFinding[] | null;
}

export interface DatasetProfile {
  status: "unavailable" | "profiling" | "ready" | "partial";
  masking: boolean;
  tables: ProfileTable[];
}

const PACKAGE_LONG_REQUEST_TIMEOUT_MS = 240_000;

const datasetsPath = (projectId: string) => `${projectPath(projectId)}/datasets`;
const datasetPath = (projectId: string, datasetId: string) =>
  `${datasetsPath(projectId)}/${encodeURIComponent(datasetId)}`;
const versionDownloadPath = (projectId: string, datasetId: string, versionId: string) =>
  `${datasetPath(projectId, datasetId)}/versions/${encodeURIComponent(versionId)}/download`;
const versionPath = (projectId: string, datasetId: string, versionId: string) =>
  `${datasetPath(projectId, datasetId)}/versions/${encodeURIComponent(versionId)}`;
const versionExportPath = (
  projectId: string,
  datasetId: string,
  versionId: string,
  format: PackageExportFormat = "datapackage",
) => `${versionPath(projectId, datasetId, versionId)}/export?format=${encodeURIComponent(format)}`;

export const fetchDatasets = {
  importConnection: (projectId: string, input: ImportConnectionDatasetRequest): Promise<DatasetUploadResponse> =>
    connectionRequest(
      projectId,
      async () =>
        (
          await apiService.post<DatasetUploadResponse>(`${datasetsPath(projectId)}/from-connection`, input, {
            timeout: 330_000,
          })
        ).data,
      undefined,
      input.connection_id,
    ),
  importConnectionVersion: (
    projectId: string,
    datasetId: string,
    input: ImportConnectionSource,
  ): Promise<DatasetVersionDetailResponse> =>
    connectionRequest(
      projectId,
      async () =>
        (
          await apiService.post<DatasetVersionDetailResponse>(
            `${datasetPath(projectId, datasetId)}/versions/from-connection`,
            input,
            { timeout: 330_000 },
          )
        ).data,
      undefined,
      input.connection_id,
    ),
  getList: async (
    projectId: string,
    params?: DatasetListParams,
    signal?: AbortSignal,
  ): Promise<DatasetListResponse> => {
    const response = await apiService.get<DatasetListResponse>(datasetsPath(projectId), params, { signal });
    return response.data;
  },
  getById: async (projectId: string, datasetId: string, signal?: AbortSignal): Promise<DatasetDetailResponse> => {
    const response = await apiService.get<DatasetDetailResponse>(datasetPath(projectId, datasetId), undefined, {
      signal,
    });
    return response.data;
  },
  create: async (
    projectId: string,
    data: CreateDatasetRequest,
    onProgress?: (progress: number) => void,
    signal?: AbortSignal,
  ): Promise<DatasetUploadResponse> => {
    const form = new FormData();
    form.append("name", data.name);
    if (data.name_edited) form.append("name_edited", "true");
    if (data.description !== undefined) form.append("description", data.description);
    form.append("file", data.file);
    // Reading and checking a large file takes longer than the default 30 s; a timeout here would
    // report a failure for an upload the server finishes, and a retry would add a second version.
    const response = await apiService.upload<DatasetUploadResponse>(datasetsPath(projectId), form, onProgress, {
      signal,
      timeout: 300_000,
    });
    return response.data;
  },
  /** Atomically creates a new dataset collection/package (multiple files or one .zip) without a placeholder raw version. */
  createPackage: async (
    projectId: string,
    data: CreateDatasetPackageRequest,
    onProgress?: (progress: number) => void,
    signal?: AbortSignal,
    onState?: (state: CollectionProgress | null) => void,
  ): Promise<DatasetUploadResponse> => {
    return trackCollectionUpload(projectId, data.files, onState, async (id) => {
      const form = new FormData();
      form.append("name", data.name);
      if (data.name_edited) form.append("name_edited", "true");
      if (data.description !== undefined) form.append("description", data.description);
      for (const file of data.files) form.append("files", file);
      if (id) form.append("progress_id", id);
      const response = await apiService.upload<DatasetUploadResponse>(
        `${datasetsPath(projectId)}/package`,
        form,
        onProgress,
        { timeout: PACKAGE_LONG_REQUEST_TIMEOUT_MS, signal },
      );
      return response.data;
    });
  },
  update: async (projectId: string, datasetId: string, data: UpdateDatasetRequest): Promise<DatasetDetailResponse> => {
    const response = await apiService.patch<DatasetDetailResponse>(datasetPath(projectId, datasetId), data);
    return response.data;
  },
  getVersions: async (
    projectId: string,
    datasetId: string,
    params?: ListParams & { kind?: "original" | "intake" | "published" | "all" },
    signal?: AbortSignal,
  ): Promise<DatasetVersionListResponse> => {
    const response = await apiService.get<DatasetVersionListResponse>(
      `${datasetPath(projectId, datasetId)}/versions`,
      params,
      { signal },
    );
    return response.data;
  },
  getPersonalColumns: async (projectId: string, datasetId: string, signal?: AbortSignal) => {
    const response = await apiService.get<PersonalColumnsResponse>(
      `${datasetPath(projectId, datasetId)}/personal-columns`,
      undefined,
      { signal },
    );
    return response.data;
  },
  savePersonalColumns: async (
    projectId: string,
    datasetId: string,
    columns: { column: string; personal: boolean }[],
  ) => {
    const response = await apiService.put<PersonalColumnsResponse>(
      `${datasetPath(projectId, datasetId)}/personal-columns`,
      { columns },
    );
    return response.data;
  },
  decide: async (projectId: string, datasetId: string, decision: "approve" | "reject", note?: string) => {
    const response = await apiService.post<DatasetDetailResponse>(`${datasetPath(projectId, datasetId)}/approval`, {
      decision,
      ...(note ? { note } : {}),
    });
    return response.data;
  },
  getVersionUsage: async (
    projectId: string,
    datasetId: string,
    signal?: AbortSignal,
  ): Promise<DatasetVersionUsageResponse> => {
    const response = await apiService.get<DatasetVersionUsageResponse>(
      `${datasetPath(projectId, datasetId)}/versions/usage`,
      undefined,
      { signal },
    );
    return response.data;
  },
  createVersion: async (
    projectId: string,
    datasetId: string,
    file: File,
    onProgress?: (progress: number) => void,
  ): Promise<DatasetVersionDetailResponse> => {
    const form = new FormData();
    form.append("file", file);
    const response = await apiService.upload<DatasetVersionDetailResponse>(
      `${datasetPath(projectId, datasetId)}/versions`,
      form,
      onProgress,
    );
    return response.data;
  },
  downloadVersion: (
    projectId: string,
    datasetId: string,
    versionId: string,
    signal?: AbortSignal,
  ): Promise<FileDownload> => requestDownload(versionDownloadPath(projectId, datasetId, versionId), signal),
  /** Up to 50 datasets in one zip, the latest version of each. */
  bulkDownload: (projectId: string, datasetIds: string[], signal?: AbortSignal): Promise<FileDownload> =>
    requestDownload(`${projectPath(projectId)}/datasets/bulk-download`, signal, { dataset_ids: datasetIds }),
  /** Deletes what it may and lists what it may not: one dataset's refusal does not stop the others. */
  bulkRemove: async (projectId: string, datasetIds: string[]): Promise<ApiResult<BulkDeleteResult>> => {
    const response = await apiService.post<ApiResult<BulkDeleteResult>>(
      `${projectPath(projectId)}/datasets/bulk-delete`,
      { dataset_ids: datasetIds },
    );
    return response.data;
  },
  /** Refused with `DATASET_IN_USE` (409) once a research run has used the dataset. */
  remove: async (projectId: string, datasetId: string): Promise<ApiResult<null>> => {
    const response = await apiService.delete<ApiResult<null>>(datasetPath(projectId, datasetId));
    return response.data;
  },
  getVersionDownloadUrl: (projectId: string, datasetId: string, versionId: string): string =>
    downloadUrl(versionDownloadPath(projectId, datasetId, versionId)),
  /**
   * `reveal` shows the original values where the project would mask them; the server records it.
   * `combined` asks a package for the one table its files make rather than for its main file.
   */
  preview: async (
    projectId: string,
    datasetId: string,
    versionId: string,
    signal?: AbortSignal,
    reveal = false,
    combined = false,
  ) => {
    const response = await apiService.get<ApiResult<DatasetPreviewData>>(
      `${datasetPath(projectId, datasetId)}/versions/${encodeURIComponent(versionId)}/preview`,
      { limit: 100, ...(reveal ? { reveal: true } : {}), ...(combined ? { combined: true } : {}) },
      { signal },
    );
    return response.data;
  },
  /** The upload profile of a version's tables; checks run in the background after upload. */
  profile: async (projectId: string, datasetId: string, versionId: string, signal?: AbortSignal) => {
    const response = await apiService.get<ApiResult<DatasetProfile>>(
      `${datasetPath(projectId, datasetId)}/versions/${encodeURIComponent(versionId)}/profile`,
      undefined,
      { signal },
    );
    return response.data;
  },
  /** Records the columns whose distribution the reader saw, so a later seal on one says so. */
  recordProfileViews: async (projectId: string, datasetId: string, versionId: string, columns: string[]) => {
    const response = await apiService.post<ApiResult<{ recorded: number }>>(
      `${datasetPath(projectId, datasetId)}/versions/${encodeURIComponent(versionId)}/profile/views`,
      { columns },
    );
    return response.data;
  },
  /** Runs the failed profile checks of a version again. */
  retryProfile: async (projectId: string, datasetId: string, versionId: string) => {
    const response = await apiService.post<ApiResult<{ queued: number }>>(
      `${datasetPath(projectId, datasetId)}/versions/${encodeURIComponent(versionId)}/profile/retry`,
      {},
    );
    return response.data;
  },
  /** Adds a new Data Package version (multiple files or one zip) to an existing dataset. */
  createPackageVersion: async (
    projectId: string,
    datasetId: string,
    files: File[],
    onProgress?: (progress: number) => void,
    signal?: AbortSignal,
    onState?: (state: CollectionProgress | null) => void,
  ): Promise<PackageVersionDetailResponse> => {
    return trackCollectionUpload(projectId, files, onState, async (id) => {
      const form = new FormData();
      for (const file of files) form.append("files", file);
      if (id) form.append("progress_id", id);
      const response = await apiService.upload<ApiResult<unknown>>(
        `${datasetPath(projectId, datasetId)}/versions/package`,
        form,
        onProgress,
        { timeout: PACKAGE_LONG_REQUEST_TIMEOUT_MS, signal },
      );
      const parsed = parsePackageVersionDetail(response.data.data);
      if (!parsed) throw new Error("Unexpected Data Package version response from server.");
      return { ...response.data, data: parsed };
    });
  },
  /** Updates resource roles, lookup keys, and Data Package metadata on an unused package version. */
  patchPackage: async (
    projectId: string,
    datasetId: string,
    versionId: string,
    body: PatchPackageRequest,
  ): Promise<PackageVersionDetailResponse> => {
    const response = await apiService.patch<ApiResult<unknown>>(
      `${versionPath(projectId, datasetId, versionId)}/package`,
      body,
      { timeout: PACKAGE_LONG_REQUEST_TIMEOUT_MS },
    );
    const parsed = parsePackageVersionDetail(response.data.data);
    if (!parsed) throw new Error("Unexpected Data Package version response from server.");
    return { ...response.data, data: parsed };
  },
  /** Loads a version with its Data Package descriptor, resources list, and combine report. */
  getVersionDetail: async (
    projectId: string,
    datasetId: string,
    versionId: string,
    signal?: AbortSignal,
  ): Promise<PackageVersionDetailResponse> => {
    const response = await apiService.get<ApiResult<unknown>>(versionPath(projectId, datasetId, versionId), undefined, {
      signal,
      timeout: PACKAGE_LONG_REQUEST_TIMEOUT_MS,
    });
    const parsed = parsePackageVersionDetail(response.data.data);
    if (!parsed) throw new Error("Unexpected Data Package version response from server.");
    return { ...response.data, data: parsed };
  },
  /** Loads auto-detected relation suggestions (primary, lookups, chains, stacks, aside reasons) for a package version. */
  suggestRelations: async (
    projectId: string,
    datasetId: string,
    versionId: string,
    signal?: AbortSignal,
  ): Promise<PackageRelationSuggestionResponse> => {
    const response = await apiService.get<ApiResult<unknown>>(
      `${versionPath(projectId, datasetId, versionId)}/relations/suggest`,
      undefined,
      { signal, timeout: PACKAGE_LONG_REQUEST_TIMEOUT_MS },
    );
    const parsed = parsePackageRelationSuggestion(response.data.data);
    if (!parsed) throw new Error("Unexpected relation suggestion response from server.");
    return { ...response.data, data: parsed };
  },
  /** Loads a masked preview grid for one resource inside a package version (`limit` 1–500). */
  previewResource: async (
    projectId: string,
    datasetId: string,
    versionId: string,
    resourceName: string,
    signal?: AbortSignal,
    reveal = false,
    limit = 100,
  ): Promise<ResourcePreviewResponse> => {
    const response = await apiService.get<ApiResult<unknown>>(
      `${versionPath(projectId, datasetId, versionId)}/resources/${encodeURIComponent(resourceName)}/preview`,
      { limit, reveal },
      { signal },
    );
    const parsed = parseResourcePreviewData(response.data.data);
    if (!parsed) throw new Error("Unexpected resource preview response from server.");
    return { ...response.data, data: parsed };
  },
  /** Exports a package version in a supported standard format (`datapackage` zip in BE-1). */
  exportVersion: (
    projectId: string,
    datasetId: string,
    versionId: string,
    format: PackageExportFormat = "datapackage",
    signal?: AbortSignal,
  ): Promise<FileDownload> => requestDownload(versionExportPath(projectId, datasetId, versionId, format), signal),
  getVersionExportUrl: (
    projectId: string,
    datasetId: string,
    versionId: string,
    format: PackageExportFormat = "datapackage",
  ): string => downloadUrl(versionExportPath(projectId, datasetId, versionId, format)),
};
