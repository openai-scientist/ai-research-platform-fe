import type { ApiResult } from "@/types/api";

import { connectionRequest } from "../connection-runtime";
import apiService from "../core";
import { downloadUrl, projectPath, requestDownload } from "../request";
import type { FileDownload, ListParams } from "../types";
import type { ConnectionProviderId, ConnectionSource } from "./fetch-data-connections";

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
  original_filename: string;
  size_bytes: number;
  sha256: string;
  row_count: number;
  column_names: string[];
  created_by_user_id: string;
  created_at: string;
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
  description: string | null;
  created_by_user_id: string;
  created_at: string;
  updated_at: string;
  latest_version: DatasetVersionItem | null;
}

export interface CreateDatasetRequest {
  name: string;
  description?: string;
  file: File;
}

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
export type UseRequestStatus = "requested" | "approved" | "rejected" | "cancelled";
export interface DataUsePerson {
  user_id: string;
  display_name: string;
}
/** A member's request to use a dataset, with its answer. */
export interface UseRequestItem {
  id: string;
  project_id: string;
  dataset_id: string;
  requester: DataUsePerson;
  purpose: string;
  status: UseRequestStatus;
  steward: DataUsePerson | null;
  decided_by: DataUsePerson | null;
  decision_note: string | null;
  created_at: string;
  decided_at: string | null;
  can_decide: boolean;
  can_cancel: boolean;
}
/** The caller's own standing for using a dataset. */
export interface UseGrantStatus {
  steward: DataUsePerson | null;
  is_steward: boolean;
  status: "none" | "requested" | "approved" | "rejected";
  request: UseRequestItem | null;
  pending_for_you: number;
}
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

const datasetsPath = (projectId: string) => `${projectPath(projectId)}/datasets`;
const datasetPath = (projectId: string, datasetId: string) =>
  `${datasetsPath(projectId)}/${encodeURIComponent(datasetId)}`;
const versionDownloadPath = (projectId: string, datasetId: string, versionId: string) =>
  `${datasetPath(projectId, datasetId)}/versions/${encodeURIComponent(versionId)}/download`;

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
  getList: async (projectId: string, params?: ListParams, signal?: AbortSignal): Promise<DatasetListResponse> => {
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
  ): Promise<DatasetUploadResponse> => {
    const form = new FormData();
    form.append("name", data.name);
    if (data.description !== undefined) form.append("description", data.description);
    form.append("file", data.file);
    const response = await apiService.upload<DatasetUploadResponse>(datasetsPath(projectId), form, onProgress);
    return response.data;
  },
  update: async (projectId: string, datasetId: string, data: UpdateDatasetRequest): Promise<DatasetDetailResponse> => {
    const response = await apiService.patch<DatasetDetailResponse>(datasetPath(projectId, datasetId), data);
    return response.data;
  },
  getVersions: async (
    projectId: string,
    datasetId: string,
    params?: ListParams,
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
  getUseGrant: async (projectId: string, datasetId: string, signal?: AbortSignal) => {
    const response = await apiService.get<ApiResult<UseGrantStatus>>(
      `${datasetPath(projectId, datasetId)}/use-grant`,
      undefined,
      { signal },
    );
    return response.data;
  },
  getUseRequests: async (projectId: string, datasetId: string, signal?: AbortSignal) => {
    const response = await apiService.get<ApiResult<UseRequestItem[]>>(
      `${datasetPath(projectId, datasetId)}/use-requests`,
      undefined,
      { signal },
    );
    return response.data;
  },
  requestUse: async (projectId: string, datasetId: string, purpose: string) => {
    const response = await apiService.post<ApiResult<UseRequestItem>>(
      `${datasetPath(projectId, datasetId)}/use-requests`,
      { purpose },
    );
    return response.data;
  },
  answerUseRequest: async (
    projectId: string,
    datasetId: string,
    requestId: string,
    answer: "approve" | "reject" | "cancel",
    note?: string,
  ) => {
    const response = await apiService.post<ApiResult<UseRequestItem>>(
      `${datasetPath(projectId, datasetId)}/use-requests/${encodeURIComponent(requestId)}/${answer}`,
      note ? { note } : {},
    );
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
  /** `reveal` shows the original values where the project would mask them; the server records it. */
  preview: async (projectId: string, datasetId: string, versionId: string, signal?: AbortSignal, reveal = false) => {
    const response = await apiService.get<ApiResult<DatasetPreviewData>>(
      `${datasetPath(projectId, datasetId)}/versions/${encodeURIComponent(versionId)}/preview`,
      { limit: 100, ...(reveal ? { reveal: true } : {}) },
      { signal },
    );
    return response.data;
  },
};
