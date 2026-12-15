import { describe, expect, it, vi } from "vitest";

import apiService from "@/lib/api/core";
import { type EmbeddingProvider, type EmbeddingSettings, fetchAdmin } from "@/lib/api/services/fetch-admin";

import {
  canSaveEmbedding,
  canTestEmbedding,
  choiceOf,
  currentModel,
  draftOf,
  isModelId,
  switchProvider,
} from "./embedding-connection";

vi.mock("@/lib/api/core", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));

function provider(id: EmbeddingProvider["id"], extra: Partial<EmbeddingProvider> = {}): EmbeddingProvider {
  return {
    id,
    label: id,
    models: [],
    needs_key: true,
    needs_base_url: false,
    key_link: null,
    shared_key: false,
    key_configured: false,
    key_updated_at: null,
    ...extra,
  };
}

const settings: EmbeddingSettings = {
  provider: "huggingface",
  model: null,
  base_url: null,
  default_provider: "huggingface",
  default_model: "BAAI/bge-small-en-v1.5",
  version: 7,
  dimensions: 384,
  providers: [
    provider("huggingface", { models: ["BAAI/bge-small-en-v1.5"], shared_key: true }),
    provider("openai", { models: ["text-embedding-3-small", "text-embedding-3-large"], key_configured: true }),
    provider("openai_compatible", { needs_key: false, needs_base_url: true }),
  ],
};

describe("Document embeddings on several providers", () => {
  it("accepts provider model ids", () => {
    expect(isModelId("BAAI/bge-small-en-v1.5")).toBe(true);
    expect(isModelId("text-embedding-3-small")).toBe(true);
    expect(isModelId("nomic-embed-text:latest")).toBe(true);
    expect(isModelId("has space")).toBe(false);
  });
  it("opens on the saved choice and the default model until one is saved", () => {
    expect(currentModel(settings)).toBe("BAAI/bge-small-en-v1.5");
    expect(draftOf(settings)).toEqual({
      provider: "huggingface",
      model: "BAAI/bge-small-en-v1.5",
      baseUrl: "",
      key: "",
    });
  });
  it("switches to another provider's first model, and back to the saved choice", () => {
    expect(switchProvider(settings, "openai")).toEqual({
      provider: "openai",
      model: "text-embedding-3-small",
      baseUrl: "",
      key: "",
    });
    expect(switchProvider(settings, "openai_compatible").model).toBe("");
    expect(switchProvider(settings, "huggingface")).toEqual(draftOf(settings));
  });
  it("tests and saves only with what the provider needs", () => {
    const hf = draftOf(settings);
    expect(canTestEmbedding(settings, hf)).toBe(false); // no Hugging Face key yet
    expect(canSaveEmbedding(settings, { ...hf, key: "hf_x" })).toBe(true);
    const openai = switchProvider(settings, "openai");
    expect(canSaveEmbedding(settings, openai)).toBe(true); // its key is saved
    const custom = { ...switchProvider(settings, "openai_compatible"), model: "nomic-embed-text" };
    expect(canTestEmbedding(settings, custom)).toBe(false); // no base URL
    expect(canSaveEmbedding(settings, { ...custom, baseUrl: "http://ollama:11434/v1" })).toBe(true);
    const saved = { ...settings, provider: "openai" as const, model: "text-embedding-3-small" };
    expect(canSaveEmbedding(saved, draftOf(saved))).toBe(false); // nothing changed
  });
  it("sends only the fields that are set", async () => {
    vi.mocked(apiService.post).mockResolvedValue({ data: { data: { latency_ms: 4, model: "m" } } } as Awaited<
      ReturnType<typeof apiService.post>
    >);
    vi.mocked(apiService.put).mockResolvedValue({
      data: { data: { latency_ms: 5, version: 8, provider: "openai", model: "m", reindexing: 3 } },
    } as Awaited<ReturnType<typeof apiService.put>>);
    await fetchAdmin.testEmbedding(choiceOf(switchProvider(settings, "openai")));
    expect(apiService.post).toHaveBeenCalledWith(
      "/admin/embedding/test",
      { provider: "openai", model: "text-embedding-3-small" },
      expect.anything(),
    );
    const custom = { provider: "openai_compatible" as const, model: " m ", baseUrl: "http://x/v1", key: " k " };
    expect((await fetchAdmin.saveEmbedding(choiceOf(custom), 7)).reindexing).toBe(3);
    expect(apiService.put).toHaveBeenCalledWith(
      "/admin/embedding",
      { provider: "openai_compatible", model: "m", base_url: "http://x/v1", api_key: "k", version: 7 },
      expect.anything(),
    );
  });
});
