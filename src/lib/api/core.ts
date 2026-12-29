import axios, { type AxiosInstance, type AxiosRequestConfig, type AxiosResponse } from "axios";
import { toast } from "sonner";

import { PUBLIC_AUTH_PATHS, SESSION_INVALID_CODES } from "@/lib/auth/auth-config";
import { addressScopeAt } from "@/lib/projects/address-registry";
import { holdPage } from "@/lib/uploads/leave-guard";
import { ApiError, type ApiFailure, type ApiResult, type RequestParams } from "@/types/api";

import { getApiBaseUrl } from "./config";

export type { RequestParams } from "@/types/api";

type RequestOptions = Omit<AxiosRequestConfig, "url" | "method" | "data" | "params">;

function parseRetryAfter(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  const retrySeconds = Number(raw);
  if (Number.isFinite(retrySeconds)) {
    return Math.max(0, Math.ceil(retrySeconds));
  }
  const retryDate = Date.parse(String(raw));
  if (Number.isFinite(retryDate)) {
    return Math.max(0, Math.ceil((retryDate - Date.now()) / 1000));
  }
  return null;
}

function formatUploadMegabytes(bytes: number): string {
  const mib = bytes / (1024 * 1024);
  if (mib >= 10) return `${Math.round(mib)} MiB`;
  if (mib >= 1) return `${mib.toFixed(1)} MiB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KiB`;
}

/** Measures total bytes of `Blob` / `File` entries attached to a `FormData` upload payload. */
export function measureFormDataFileBytes(data: unknown): number {
  if (typeof FormData === "undefined" || !(data instanceof FormData)) return 0;
  let total = 0;
  for (const value of data.values()) {
    if (typeof Blob !== "undefined" && value instanceof Blob) {
      total += value.size;
    }
  }
  return total;
}

/**
 * Maps an axios error with no HTTP response (`!error.response`) into an accurate `ApiError`.
 * Large multipart uploads rejected early with HTTP 413 or dropped by a proxy often surface in browsers
 * as a TCP connection reset (`ERR_NETWORK`) with no readable response; report actionable size/upload guidance
 * rather than claiming the server is unreachable.
 */
export function createNoResponseApiError(options: {
  axiosCode?: string | null;
  isMultipartUpload: boolean;
  uploadBytes?: number;
}): ApiError {
  if (options.axiosCode === "ECONNABORTED" || options.axiosCode === "ETIMEDOUT") {
    return new ApiError(0, "TIMEOUT", "The request timed out before the server responded. Please try again.");
  }
  if (options.isMultipartUpload) {
    const sizeNote =
      typeof options.uploadBytes === "number" && options.uploadBytes > 0
        ? ` (${formatUploadMegabytes(options.uploadBytes)})`
        : "";
    return new ApiError(
      0,
      "UPLOAD_INTERRUPTED",
      `The upload${sizeNote} was rejected or interrupted before the server finished responding. This commonly happens when the files exceed the server's upload size limit. Try fewer or smaller files and try again.`,
    );
  }
  return new ApiError(0, "NETWORK_ERROR", "Unable to connect to the server. Please try again.");
}

/** Names the first field a form got wrong. The API's own summary, "Request validation failed", says nothing of it. */
export function validationMessage(details: ApiFailure["error"]["details"]): string | null {
  const detail = details.find(({ field }) => /^(body|query|path)\b/.test(field));
  if (!detail) return null;
  // The last part that is a name: a list item is addressed by its number.
  const words = (detail.field.split(".").findLast((part) => !/^\d+$/.test(part)) ?? "").replaceAll("_", " ");
  const sentence = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1).replace(/\.$/, "")}.`;
  if (detail.message === "Field required") return sentence(`${words} is required`);
  const message = detail.message.replace(/^Value error, /, "").replace(/^(String|Input|Value|List) should /, "should ");
  if (message.toLowerCase().startsWith(words.toLowerCase())) return sentence(message);
  return sentence(message.startsWith("should ") ? `${words} ${message}` : `${words}: ${message}`);
}

function extractResponseErrorFields(
  status: number,
  rawBody: unknown,
): {
  code: string;
  message: string;
  details: ApiFailure["error"]["details"];
  requestId: string | null;
  reason: string | null;
} {
  const body = rawBody && typeof rawBody === "object" ? (rawBody as Partial<ApiFailure> & { detail?: unknown }) : null;
  const detailText = typeof body?.detail === "string" && body.detail.trim() ? body.detail.trim() : null;
  const bodyMessage = typeof body?.message === "string" && body.message.trim() ? body.message.trim() : null;

  const isPayloadTooLarge = status === 413;
  const fallbackCode = isPayloadTooLarge ? "REQUEST_BODY_TOO_LARGE" : "HTTP_ERROR";
  const fallbackMessage = isPayloadTooLarge
    ? "The uploaded files exceed the server's size limit. Remove or compress large files and try again."
    : "The server encountered an error. Please try again.";

  return {
    code: body?.error?.code ?? fallbackCode,
    message:
      (body?.error?.code === "VALIDATION_ERROR" ? validationMessage(body.error.details ?? []) : null) ??
      bodyMessage ??
      detailText ??
      fallbackMessage,
    details: body?.error?.details ?? [],
    requestId: body?.meta?.request_id ?? null,
    reason: body?.error?.reason ?? null,
  };
}

/** A read that a proxy answered with its own error page: the connection to the API broke, the API refused nothing. */
function isDroppedRead(method: string | undefined, response: AxiosResponse<unknown> | undefined): boolean {
  if (!response || response.status < 500 || (method ?? "get").toUpperCase() !== "GET") return false;
  const body = response.data as Partial<ApiFailure> | null | undefined;
  return !response.headers["x-request-id"] && !(body && typeof body === "object" && body.error);
}

const WORKSPACE_WIDE_SEGMENTS = new Set(["runs", "inputs", "skills", "exposures", "events", "configuration"]);

/** Which workspace calls the page in the address bar binds to its `?runId=`, or null. */
function studioRunPath(pathname: string): { projectId: string; workspaceId: string | null } | null {
  const workspace = /^\/projects\/([^/]+)\/workspaces\/([^/]+)$/.exec(pathname);
  if (workspace) return { projectId: workspace[1], workspaceId: workspace[2] };
  // one design: its page names the run, not the workspace
  const design = /^\/projects\/([^/]+)\/design\/[^/]+$/.exec(pathname);
  return design ? { projectId: design[1], workspaceId: null } : null;
}

/**
 * When viewing a live studio run or a design (the ids its page registered, else read from
 * `/projects/{pid}/workspaces/{wid}?runId={rid}` or `/projects/{pid}/design/{designId}?runId={rid}`), automatically attaches `run_id` to the
 * workspace-scoped API calls of that page unless the caller already specified `run_id` or hits a
 * workspace-wide route. A design page binds only the design and session routes. `runId=none`
 * (made outside any run) is sent with reads only.
 */
function injectStudioRunScope(config: AxiosRequestConfig): void {
  if (typeof window === "undefined" || !window.location) return;
  const page = addressScopeAt(window.location.pathname) ?? studioRunPath(window.location.pathname);
  if (!page) return;
  const runId = ("runId" in page && page.runId) || new URLSearchParams(window.location.search).get("runId");
  if (!runId) return;

  const rawUrl = config.url ?? "";
  const [pathnameOnly, queryPart] = rawUrl.split("?");
  const call = /^\/projects\/([^/]+)\/workspaces\/([^/]+)\/(.+)$/.exec(pathnameOnly);
  if (!call || call[1] !== page.projectId) return;
  if (page.workspaceId !== null && call[2] !== page.workspaceId) return;

  const rest = call[3].split("/").filter(Boolean);
  if (rest.length === 0 || WORKSPACE_WIDE_SEGMENTS.has(rest[0])) return;
  if (page.workspaceId === null && rest[0] !== "design" && rest[0] !== "sessions") return;
  const method = (config.method ?? "get").toUpperCase();
  if (method === "GET" && rest.length === 2 && rest[0] === "data" && rest[1] === "schema") return;
  if (runId === "none" && method !== "GET") return;

  const existingQuery = queryPart ? new URLSearchParams(queryPart) : null;
  const existingParams =
    config.params && typeof config.params === "object" && !Array.isArray(config.params)
      ? (config.params as Record<string, unknown>)
      : null;
  if (existingQuery?.has("run_id") || (existingParams && existingParams.run_id !== undefined)) return;

  config.params = { ...(existingParams ?? {}), run_id: runId };
}

const CLOSING_RUN_RETRY_MS = 800;
const DROPPED_READ_RETRY_MS = 600;

/** Fired on the window when the project's monthly token limit refused an action. */
export const TOKEN_LIMIT_EVENT = "project-token-limit";

export class ApiService {
  private readonly baseURL: string;
  private readonly client: AxiosInstance;
  private csrfToken: string | null = null;
  private csrfRequest: Promise<string> | null = null;
  private csrfVersion = 0;
  private authRetryAt = 0;
  private authRateLimit: ApiError | null = null;
  private reauthHandler: (() => Promise<boolean>) | null = null;
  /** Reads refused because their run had just closed: retried once before anyone is told. */
  private readonly closingRunReads = new WeakSet<ApiError>();
  /** Reads the way to the server broke off: the answer is not one of the API's own. Read once more too. */
  private readonly droppedReads = new WeakSet<ApiError>();

  constructor(baseURL: string, timeout = 30000) {
    this.baseURL = baseURL.replace(/\/+$/, "");
    this.client = axios.create({ baseURL, timeout, withCredentials: true });
    this.setupInterceptors();
  }

  private setupInterceptors(): void {
    this.client.interceptors.request.use(async (config) => {
      const path = config.url ?? "";
      const method = (config.method ?? "get").toUpperCase();
      if (PUBLIC_AUTH_PATHS.includes(path) && Date.now() < this.authRetryAt) {
        throw new ApiError(
          429,
          "RATE_LIMITED",
          this.authRateLimit?.message ?? "Please wait before trying again.",
          this.authRateLimit?.details,
          this.authRateLimit?.requestId,
          Math.ceil((this.authRetryAt - Date.now()) / 1000),
        );
      }
      if (["POST", "PUT", "PATCH", "DELETE"].includes(method) && !PUBLIC_AUTH_PATHS.includes(path)) {
        config.headers.set("X-CSRF-Token", await this.getCsrfToken());
      }
      if (typeof FormData !== "undefined" && config.data instanceof FormData) {
        config.headers.delete("Content-Type");
      }
      injectStudioRunScope(config);
      return config;
    });
    this.client.interceptors.response.use(
      (response) => {
        if (response.data?.success === false) {
          const error = this.responseError(response);
          this.handleApiError(error, response.config.url, response.config.params);
          throw error;
        }
        return response;
      },
      async (error: unknown) => {
        if (error instanceof ApiError) return Promise.reject(error);
        if (axios.isCancel(error)) return Promise.reject(error);
        if (!axios.isAxiosError(error)) return Promise.reject(error);
        if (error.response && typeof Blob !== "undefined" && error.response.data instanceof Blob) {
          try {
            error.response.data = JSON.parse(await error.response.data.text());
          } catch {
            error.response.data = null;
          }
        }
        const isMultipartUpload = typeof FormData !== "undefined" && error.config?.data instanceof FormData;
        const apiError = error.response
          ? this.responseError(error.response)
          : createNoResponseApiError({
              axiosCode: error.code,
              isMultipartUpload,
              uploadBytes: isMultipartUpload ? measureFormDataFileBytes(error.config?.data) : 0,
            });
        if (isDroppedRead(error.config?.method, error.response)) this.droppedReads.add(apiError);
        this.handleApiError(apiError, error.config?.url, error.config?.params, error.config?.method);
        return Promise.reject(apiError);
      },
    );
  }

  private handleApiError(error: ApiError, path?: string, params?: unknown, method?: string): void {
    const normalizedMethod = (method ?? "get").toUpperCase();
    const isWriteRequest = normalizedMethod !== "GET" && normalizedMethod !== "HEAD";
    const hasRunParam =
      Boolean(path?.includes("run_id=")) ||
      (Boolean(params) &&
        typeof params === "object" &&
        !Array.isArray(params) &&
        Boolean((params as Record<string, unknown>).run_id));
    if (
      error.code === "RUN_MISMATCH" &&
      hasRunParam &&
      path?.includes("/workspaces/") &&
      typeof window !== "undefined"
    ) {
      if (method?.toUpperCase() === "GET") this.closingRunReads.add(error);
      else this.reportRunMismatch(error);
    }
    if (
      error.code === "RUN_ID_REQUIRED" &&
      isWriteRequest &&
      path?.includes("/workspaces/") &&
      typeof window !== "undefined"
    ) {
      toast.error(error.message || "Select an active run to continue.", {
        id: "workspace-run-required",
        description: "Multiple runs are active in this workspace. Choose one run explicitly.",
      });
      window.dispatchEvent(new Event("workspace-run-required"));
    }
    if (error.code === "RATE_LIMITED" && error.retryAfter !== null) {
      if (PUBLIC_AUTH_PATHS.includes(path ?? "")) {
        this.authRetryAt = Date.now() + error.retryAfter * 1000;
        this.authRateLimit = error;
      }
    }
    if (error.code === "PROJECT_BUDGET_EXCEEDED" && isWriteRequest && typeof window !== "undefined") {
      window.dispatchEvent(new Event(TOKEN_LIMIT_EVENT));
    }
    if (error.code === "CSRF_INVALID") this.setCsrfToken(null);
    if (SESSION_INVALID_CODES.includes(error.code)) {
      this.setCsrfToken(null);
      if (typeof window !== "undefined") window.dispatchEvent(new Event("auth:expired"));
    }
  }

  private reportRunMismatch(error: ApiError): void {
    toast.error(error.message || "The selected run is no longer active.", {
      id: "workspace-run-mismatch",
      description: "Select an active run from the stage before trying again.",
    });
    window.dispatchEvent(new Event("data-run-mismatch"));
  }

  private responseError(response: AxiosResponse<unknown>): ApiError {
    const fields = extractResponseErrorFields(response.status, response.data);
    const retryHeader = response.headers["retry-after"];
    const retryAfter = parseRetryAfter(retryHeader == null ? null : String(retryHeader));
    return new ApiError(
      response.status,
      fields.code,
      fields.message,
      fields.details,
      fields.requestId ?? response.headers["x-request-id"] ?? null,
      retryAfter,
      fields.reason,
    );
  }

  private async fetchResponseError(response: Response): Promise<ApiError> {
    let body: unknown = null;
    try {
      const text = await response.text();
      if (text.trim()) {
        body = JSON.parse(text) as unknown;
      }
    } catch {
      body = null;
    }
    const fields = extractResponseErrorFields(response.status, body);
    return new ApiError(
      response.status,
      fields.code,
      fields.message,
      fields.details,
      fields.requestId ?? response.headers.get("x-request-id") ?? null,
      parseRetryAfter(response.headers.get("retry-after")),
      fields.reason,
    );
  }

  setCsrfToken(token: string | null): void {
    this.csrfVersion += 1;
    this.csrfToken = token;
    this.csrfRequest = null;
  }

  private async getCsrfToken(): Promise<string> {
    if (this.csrfToken) return this.csrfToken;
    if (this.csrfRequest !== null) return this.csrfRequest;
    const version = this.csrfVersion;
    const request = this.get<ApiResult<{ csrf_token: string }>>("/auth/csrf-token")
      .then(({ data }) => {
        // A login/logout or tab sync may have replaced the session while this GET was pending.
        if (version !== this.csrfVersion) return this.getCsrfToken();
        this.csrfToken = data.data.csrf_token;
        return this.csrfToken;
      })
      .finally(() => {
        if (this.csrfRequest === request) this.csrfRequest = null;
      });
    this.csrfRequest = request;
    return request;
  }

  /**
   * Who asks the person to confirm it is them when a sensitive action needs a recent sign-in: resolves `true` once
   * they have, `false` when they cancel. Set by the confirmation dialog the app mounts; none means the error stands.
   */
  setReauthHandler(handler: (() => Promise<boolean>) | null): void {
    this.reauthHandler = handler;
  }

  async request<T>(config: AxiosRequestConfig): Promise<AxiosResponse<T>> {
    try {
      return await this.send<T>(config);
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== "REAUTH_REQUIRED" || config.signal?.aborted) throw error;
      if (!this.reauthHandler) throw error;
      // The server refuses a sensitive action before doing any of it, so it is sent again once the person has
      // confirmed it is them; a cancelled confirmation leaves the action unsent.
      if (!(await this.reauthHandler()))
        throw new ApiError(error.status, error.code, "Not sent: confirm it is you to continue.", [], error.requestId);
      return this.send<T>(config);
    }
  }

  private async send<T>(config: AxiosRequestConfig): Promise<AxiosResponse<T>> {
    try {
      return await this.client.request<T>(config);
    } catch (error) {
      if (error instanceof ApiError && this.closingRunReads.has(error)) return this.readAgain<T>(config, error);
      if (error instanceof ApiError && this.droppedReads.has(error)) {
        await new Promise((resolve) => setTimeout(resolve, DROPPED_READ_RETRY_MS));
        if (config.signal?.aborted) throw error;
        return this.client.request<T>(config);
      }
      if (!(error instanceof ApiError) || error.code !== "CSRF_INVALID" || config.signal?.aborted) throw error;
      // Only retry an explicitly rejected CSRF request, once. Never replay other mutations.
      return this.client.request<T>(config);
    }
  }

  /**
   * A read under way while its run closes is refused, although a closed run can be read. It is read once more
   * after the close; a refusal that stays means the run is really not there, and is said.
   */
  private async readAgain<T>(config: AxiosRequestConfig, refused: ApiError): Promise<AxiosResponse<T>> {
    await new Promise((resolve) => setTimeout(resolve, CLOSING_RUN_RETRY_MS));
    if (config.signal?.aborted) throw refused;
    try {
      return await this.client.request<T>(config);
    } catch (error) {
      if (error instanceof ApiError && this.closingRunReads.has(error)) this.reportRunMismatch(error);
      throw error;
    }
  }

  get<T>(url: string, params?: RequestParams, options?: RequestOptions): Promise<AxiosResponse<T>> {
    return this.request<T>({ ...options, method: "GET", url, params });
  }
  post<T, D = unknown>(url: string, data?: D, options?: RequestOptions): Promise<AxiosResponse<T>> {
    return this.request<T>({ ...options, method: "POST", url, data });
  }
  put<T, D = unknown>(url: string, data?: D, options?: RequestOptions): Promise<AxiosResponse<T>> {
    return this.request<T>({ ...options, method: "PUT", url, data });
  }
  patch<T, D = unknown>(url: string, data?: D, options?: RequestOptions): Promise<AxiosResponse<T>> {
    return this.request<T>({ ...options, method: "PATCH", url, data });
  }
  delete<T>(url: string, options?: RequestOptions): Promise<AxiosResponse<T>> {
    return this.request<T>({ ...options, method: "DELETE", url });
  }
  /**
   * Opens a streaming `fetch` request against the same API origin with credentials, CSRF token
   * (and one automatic CSRF refresh retry), and standard `ApiError` / auth-expiry handling.
   */
  async fetchStream(
    url: string,
    options: {
      method?: "GET" | "POST";
      data?: unknown;
      signal?: AbortSignal;
      headers?: Record<string, string>;
    } = {},
  ): Promise<Response> {
    const method = (options.method ?? "POST").toUpperCase();
    const targetUrl = `${this.baseURL}${url.startsWith("/") ? url : `/${url}`}`;

    const execute = async (): Promise<Response> => {
      const headers = new Headers(options.headers);
      if (!headers.has("Accept")) {
        headers.set("Accept", "text/event-stream");
      }
      if (options.data !== undefined && !headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
      }
      if (["POST", "PUT", "PATCH", "DELETE"].includes(method) && !PUBLIC_AUTH_PATHS.includes(url)) {
        headers.set("X-CSRF-Token", await this.getCsrfToken());
      }

      let response: Response;
      try {
        response = await fetch(targetUrl, {
          method,
          credentials: "include",
          cache: "no-store",
          headers,
          body: options.data !== undefined ? JSON.stringify(options.data) : undefined,
          signal: options.signal,
        });
      } catch (error) {
        if (options.signal?.aborted || (error instanceof Error && error.name === "AbortError")) {
          throw error;
        }
        const netErr = new ApiError(0, "NETWORK_ERROR", "Unable to connect to the server. Please try again.");
        this.handleApiError(netErr, url);
        throw netErr;
      }

      if (!response.ok) {
        const apiError = await this.fetchResponseError(response);
        this.handleApiError(apiError, url);
        throw apiError;
      }

      return response;
    };

    try {
      return await execute();
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== "CSRF_INVALID" || options.signal?.aborted) {
        throw error;
      }
      return execute();
    }
  }

  upload<T>(
    url: string,
    data: FormData,
    onProgress?: (progress: number) => void,
    options?: RequestOptions,
  ): Promise<AxiosResponse<T>> {
    const release = holdPage();
    return this.request<T>({
      ...options,
      method: "POST",
      url,
      data,
      onUploadProgress: ({ loaded, total, progress }) => {
        if (total && total > 0) {
          onProgress?.(Math.min(100, Math.round((loaded * 100) / total)));
        } else if (typeof progress === "number" && Number.isFinite(progress)) {
          onProgress?.(Math.min(100, Math.round(progress * 100)));
        }
      },
    }).finally(release);
  }
}
const apiService = new ApiService(getApiBaseUrl());
export default apiService;
