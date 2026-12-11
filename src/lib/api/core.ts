import axios, { type AxiosInstance, type AxiosRequestConfig, type AxiosResponse } from "axios";

import { PUBLIC_AUTH_PATHS, SESSION_INVALID_CODES } from "@/lib/auth/auth-config";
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

export class ApiService {
  private readonly baseURL: string;
  private readonly client: AxiosInstance;
  private csrfToken: string | null = null;
  private csrfRequest: Promise<string> | null = null;
  private csrfVersion = 0;
  private authRetryAt = 0;
  private authRateLimit: ApiError | null = null;
  private reauthHandler: (() => Promise<boolean>) | null = null;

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
      return config;
    });
    this.client.interceptors.response.use(
      (response) => {
        if (response.data?.success === false) {
          const error = this.responseError(response);
          this.handleApiError(error, response.config.url);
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
        const apiError = error.response
          ? this.responseError(error.response)
          : new ApiError(0, "NETWORK_ERROR", "Unable to connect to the server. Please try again.");
        this.handleApiError(apiError, error.config?.url);
        return Promise.reject(apiError);
      },
    );
  }

  private handleApiError(error: ApiError, path?: string): void {
    if (error.code === "RATE_LIMITED" && error.retryAfter !== null) {
      if (PUBLIC_AUTH_PATHS.includes(path ?? "")) {
        this.authRetryAt = Date.now() + error.retryAfter * 1000;
        this.authRateLimit = error;
      }
    }
    if (error.code === "CSRF_INVALID") this.setCsrfToken(null);
    if (SESSION_INVALID_CODES.includes(error.code)) {
      this.setCsrfToken(null);
      if (typeof window !== "undefined") window.dispatchEvent(new Event("auth:expired"));
    }
  }

  private responseError(response: AxiosResponse<unknown>): ApiError {
    const body = response.data as Partial<ApiFailure> | null | undefined;
    const retryHeader = response.headers["retry-after"];
    const retryAfter = parseRetryAfter(retryHeader == null ? null : String(retryHeader));
    return new ApiError(
      response.status,
      body?.error?.code ?? "HTTP_ERROR",
      body?.message ?? "The server encountered an error. Please try again.",
      body?.error?.details ?? [],
      body?.meta?.request_id ?? response.headers["x-request-id"] ?? null,
      retryAfter,
      body?.error?.reason ?? null,
    );
  }

  private async fetchResponseError(response: Response): Promise<ApiError> {
    let body: Partial<ApiFailure> | null = null;
    try {
      const text = await response.text();
      if (text.trim()) {
        body = JSON.parse(text) as Partial<ApiFailure>;
      }
    } catch {
      body = null;
    }
    return new ApiError(
      response.status,
      body?.error?.code ?? "HTTP_ERROR",
      body?.message ?? "The server encountered an error. Please try again.",
      body?.error?.details ?? [],
      body?.meta?.request_id ?? response.headers.get("x-request-id") ?? null,
      parseRetryAfter(response.headers.get("retry-after")),
      body?.error?.reason ?? null,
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
      if (!(error instanceof ApiError) || error.code !== "CSRF_INVALID" || config.signal?.aborted) throw error;
      // Only retry an explicitly rejected CSRF request, once. Never replay other mutations.
      return this.client.request<T>(config);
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
    });
  }
}
const apiService = new ApiService(getApiBaseUrl());
export default apiService;
