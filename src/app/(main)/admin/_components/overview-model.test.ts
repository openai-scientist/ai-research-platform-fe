import { describe, expect, it, vi } from "vitest";

import type { AdminOverviewData, MonitoringService } from "@/lib/api/services/admin-monitoring-types";
import type { EmbeddingSettings, ModelProfile, ProviderMetrics } from "@/lib/api/services/fetch-admin";

import { attentionItems, changeText, stageCounts, tokenBars, tokenPurposes } from "./overview-model";

vi.mock("@/lib/api/core", () => ({ default: {} }));

const profile = { has_api_key: true } as ModelProfile;
const models = { stage: profile, review: profile, explore: null };
const metrics = (failure_rate: number | null) => ({ failure_rate, requests_today: 48 }) as ProviderMetrics;
const service = (status: MonitoringService["status"]) =>
  ({ id: status, name: "Papers", status, alerts: [] }) as unknown as MonitoringService;
const embedding = {
  provider: "jina",
  providers: [{ id: "jina", label: "Jina AI", needs_key: true, key_configured: false, key_unreadable: true }],
} as EmbeddingSettings;

function overview(values: number[], available = true) {
  return {
    series: [
      {
        key: "token_usage",
        available,
        points: values.map((value, day) => ({ timestamp: new Date(Date.UTC(2026, 0, 1 + day)).toISOString(), value })),
      },
    ],
  } as unknown as AdminOverviewData;
}

describe("attentionItems", () => {
  it("is empty when everything works, a few failed requests included", () => {
    expect(attentionItems({ models, metrics: metrics(0.02), services: [service("healthy")] })).toEqual([]);
  });

  it("puts what is broken before what is only degraded", () => {
    const items = attentionItems({ models, metrics: metrics(1), services: [service("warning")] });
    expect(items.map((item) => [item.id, item.tone])).toEqual([
      ["ai-requests", "critical"],
      ["service-warning", "warning"],
    ]);
  });

  it("lists saved keys that can no longer be read once, without also calling the key missing", () => {
    const items = attentionItems({
      models,
      embedding,
      integrations: [{ name: "openalex", configured: true, unreadable: true, updated_at: null }],
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      title: "2 saved keys can no longer be read",
      detail: "Save Jina AI and OpenAlex again.",
    });
  });

  it("names the model roles that are not ready", () => {
    expect(attentionItems({ models: { ...models, review: null } })[0].title).toBe("No Review model is ready");
  });
});

describe("tokenBars", () => {
  it("keeps days for a short range and sums weeks for a long one", () => {
    expect(tokenBars(overview([1, 2, 3]))).toMatchObject({ unit: "day", bars: [{ other: 1 }, {}, {}] });
    const weeks = tokenBars(overview(Array(120).fill(1)));
    expect(weeks?.unit).toBe("week");
    expect(weeks?.bars.map((bar) => bar.other)).toEqual([...Array(17).fill(7), 1]);
  });

  it("splits a bar by what the tokens were spent on; roles nobody knows are the rest", () => {
    const data = overview([10, 20]);
    const roles = { assistant: [4, 5], critic: [1, 2], review: [1, 3], tutor: [4, 10] };
    for (const [role, values] of Object.entries(roles))
      data.series.push({ ...overview(values).series[0], key: `token_usage:${role}` });
    expect(tokenBars(data)?.bars).toMatchObject([
      { assistant: 4, stage: 0, review: 2, other: 4 },
      { assistant: 5, stage: 0, review: 5, other: 10 },
    ]);
  });

  it("is null when the backend does not send the series", () => {
    expect(tokenBars({ series: [] } as unknown as AdminOverviewData)).toBeNull();
    expect(tokenBars(overview([1], false))).toBeNull();
  });
});

it("writes the change as a percentage, or a multiple when it is many times more", () => {
  expect(changeText(150, 100, "4 weeks")).toBe("+50% on the 4 weeks before");
  expect(changeText(1500, 100, "4 weeks")).toBe("15× the 4 weeks before");
  expect(changeText(100, 0, "4 weeks")).toBeNull();
});

const breakdown = (key: string, values: Record<string, number>) =>
  ({
    breakdowns: [
      { key, available: true, items: Object.entries(values).map(([id, value]) => ({ id, label: id, value })) },
    ],
  }) as unknown as AdminOverviewData;

it("groups the models by what they are used for, without the route in their name", () => {
  const data = breakdown("token_usage_by_model", {
    "critic:cx/luna": 5,
    "assistant:cx/terra": 30,
    "review:luna": 2,
    "review:cx/sol": 4,
    "lead:cx/luna": 1,
    "stage:cx/luna": 0,
  });
  expect(tokenPurposes(data).map(({ key, tokens, models }) => [key, tokens, models])).toEqual([
    ["assistant", 30, ["terra"]],
    ["review", 11, ["luna", "sol"]],
    ["other", 1, ["luna"]],
  ]);
});

it("counts the runs of every stage, and says when it cannot", () => {
  const stages = stageCounts(breakdown("runs_by_stage", { "data:completed": 3, "data:open": 1, "design:working": 2 }));
  expect(stages?.map((stage) => stage.kind)).toEqual(["data", "question", "design", "execution"]);
  expect(stages?.[0]).toMatchObject({ completed: 3, waiting: 1, working: 0, ended: 0 });
  expect(stages?.[2].working).toBe(2);
  expect(stageCounts(breakdown("other", {}))).toBeNull();
});
