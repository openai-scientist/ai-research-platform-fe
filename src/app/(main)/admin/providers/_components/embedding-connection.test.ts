import { describe, expect, it, vi } from "vitest";

import apiService from "@/lib/api/core";
import { type EmbeddingSettings, fetchAdmin } from "@/lib/api/services/fetch-admin";

import { embeddingAvailable } from "./embedding-connection";

vi.mock("@/lib/api/core", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

const settings: EmbeddingSettings = {
  provider: "local",
  models: { local: "bge-small-en-v1.5", gemini: "gemini-embedding-001" },
  dimensions: 384,
  version: 7,
  gemini_configured: false,
};

describe("Document embeddings", () => {
  it("keeps local available and gates remote processing on the service key", () => {
    expect(embeddingAvailable(settings, "local")).toBe(true);
    expect(embeddingAvailable(settings, "gemini")).toBe(false);
    expect(embeddingAvailable({ ...settings, gemini_configured: true }, "gemini")).toBe(true);
  });
  it("reads settings, tests without saving and publishes against the loaded revision", async () => {
    const response = { data: { data: settings } };
    vi.mocked(apiService.get).mockResolvedValue(response as Awaited<ReturnType<typeof apiService.get>>);
    vi.mocked(apiService.post).mockResolvedValue({ data: { data: { latency_ms: 42 } } } as Awaited<
      ReturnType<typeof apiService.post>
    >);
    vi.mocked(apiService.put).mockResolvedValue(response as Awaited<ReturnType<typeof apiService.put>>);
    const loaded = await fetchAdmin.getEmbedding();
    expect(loaded).toEqual(settings);
    expect(await fetchAdmin.testEmbedding("local")).toEqual({ latency_ms: 42 });
    expect(apiService.post).toHaveBeenCalledWith("/admin/embedding/test", { provider: "local" }, expect.anything());
    expect(apiService.put).not.toHaveBeenCalled();
    await fetchAdmin.saveEmbedding("gemini", loaded.version);
    expect(apiService.put).toHaveBeenCalledWith(
      "/admin/embedding",
      { provider: "gemini", version: 7 },
      expect.anything(),
    );
  });
  it("tests and saves the Gemini key, and removes it", async () => {
    vi.mocked(apiService.put).mockResolvedValue({ data: { data: { configured: true } } } as Awaited<
      ReturnType<typeof apiService.put>
    >);
    vi.mocked(apiService.delete).mockResolvedValue({ data: { data: { configured: false } } } as Awaited<
      ReturnType<typeof apiService.delete>
    >);
    await fetchAdmin.saveGeminiKey("key-value");
    expect(apiService.put).toHaveBeenCalledWith(
      "/admin/embedding/gemini-key",
      { api_key: "key-value" },
      expect.anything(),
    );
    expect(await fetchAdmin.deleteGeminiKey()).toEqual({ configured: false });
    expect(apiService.delete).toHaveBeenCalledWith("/admin/embedding/gemini-key");
  });
});
