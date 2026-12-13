import { describe, expect, it, vi } from "vitest";

import apiService from "@/lib/api/core";
import { type EmbeddingSettings, fetchAdmin } from "@/lib/api/services/fetch-admin";

import { canSaveEmbedding, currentModel, isModelId, modelOptions } from "./embedding-connection";

vi.mock("@/lib/api/core", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));

const settings: EmbeddingSettings = {
  provider: "huggingface",
  model: null,
  default_model: "BAAI/bge-small-en-v1.5",
  suggested_models: ["BAAI/bge-small-en-v1.5", "sentence-transformers/all-MiniLM-L6-v2"],
  dimensions: 384,
  version: 7,
  token_configured: false,
  token_updated_at: null,
};

describe("Document embeddings on Hugging Face", () => {
  it("accepts Hugging Face model ids only", () => {
    expect(isModelId("BAAI/bge-small-en-v1.5")).toBe(true);
    expect(isModelId(" intfloat/multilingual-e5-small ")).toBe(true);
    expect(isModelId("bge-small")).toBe(false);
    expect(isModelId("a/b/c")).toBe(false);
  });
  it("uses the default model until one is saved", () => {
    expect(currentModel(settings)).toBe("BAAI/bge-small-en-v1.5");
    expect(currentModel({ ...settings, model: "org/m" })).toBe("org/m");
    // An older server without the model fields must not leave the draft input undefined.
    expect(currentModel({ ...settings, default_model: undefined as unknown as string })).toBe("");
  });
  it("offers the suggested models, with a saved model that is not one of them first", () => {
    expect(modelOptions(settings)).toEqual(settings.suggested_models);
    expect(modelOptions({ ...settings, model: "org/custom" })).toEqual(["org/custom", ...settings.suggested_models]);
    expect(modelOptions({ ...settings, suggested_models: undefined as unknown as string[] })).toEqual([
      "BAAI/bge-small-en-v1.5",
    ]);
  });
  it("saves only with a key and a change", () => {
    expect(canSaveEmbedding(settings, "BAAI/bge-small-en-v1.5", "")).toBe(false);
    expect(canSaveEmbedding(settings, "BAAI/bge-small-en-v1.5", "hf_x")).toBe(true);
    const saved = { ...settings, model: "org/m", token_configured: true };
    expect(canSaveEmbedding(saved, "org/m", "")).toBe(false);
    expect(canSaveEmbedding(saved, "org/m", "hf_new")).toBe(true);
    expect(canSaveEmbedding(saved, "org/other", "")).toBe(true);
    expect(canSaveEmbedding(saved, "not-a-model", "")).toBe(false);
  });
  it("tests without saving and saves the model and key against the loaded revision", async () => {
    vi.mocked(apiService.get).mockResolvedValue({ data: { data: settings } } as Awaited<
      ReturnType<typeof apiService.get>
    >);
    vi.mocked(apiService.post).mockResolvedValue({ data: { data: { latency_ms: 42, model: "org/m" } } } as Awaited<
      ReturnType<typeof apiService.post>
    >);
    vi.mocked(apiService.put).mockResolvedValue({
      data: { data: { latency_ms: 5, version: 8, model: "org/m", reindexing: 3 } },
    } as Awaited<ReturnType<typeof apiService.put>>);
    const loaded = await fetchAdmin.getEmbedding();
    expect(loaded).toEqual(settings);
    expect(await fetchAdmin.testEmbedding("org/m")).toEqual({ latency_ms: 42, model: "org/m" });
    expect(apiService.post).toHaveBeenCalledWith("/admin/embedding/test", { model: "org/m" }, expect.anything());
    expect(apiService.put).not.toHaveBeenCalled();
    await fetchAdmin.testEmbedding("org/m", "hf_key");
    expect(apiService.post).toHaveBeenLastCalledWith(
      "/admin/embedding/test",
      { model: "org/m", api_key: "hf_key" },
      expect.anything(),
    );
    expect((await fetchAdmin.saveEmbedding("org/m", loaded.version, "hf_key")).reindexing).toBe(3);
    expect(apiService.put).toHaveBeenCalledWith(
      "/admin/embedding",
      { model: "org/m", version: 7, api_key: "hf_key" },
      expect.anything(),
    );
  });
});
