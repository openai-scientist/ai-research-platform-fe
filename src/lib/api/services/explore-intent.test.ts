import type { InternalAxiosRequestConfig } from "axios";
import { afterEach, describe, expect, it, vi } from "vitest";

import apiService from "../core";
import { respond, success } from "../test-utils";
import { fetchExplore } from "./fetch-explore";

describe("Explore intent", () => {
  afterEach(() => vi.restoreAllMocks());

  it("classifies at project scope without creating a session", async () => {
    const request = vi
      .spyOn(apiService, "request")
      .mockResolvedValue(
        respond({} as InternalAxiosRequestConfig, success({ intent: "clarify", reason: "possible_report_request" })),
      );
    await expect(fetchExplore.classifyIntent("project", "I would like a report", "data")).resolves.toEqual({
      intent: "clarify",
      reason: "possible_report_request",
    });
    expect(request).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "POST",
        url: "/projects/project/explore/intent",
        data: { question: "I would like a report", scope: "data" },
      }),
    );
  });

  it.each([
    ["answer", "ordinary_question", "papers"],
    ["report", "explicit_report_request", "data"],
    ["report_unavailable", "papers_report_unavailable", "papers"],
  ] as const)("accepts %s without changing the requested scope", async (intent, reason, scope) => {
    const request = vi
      .spyOn(apiService, "request")
      .mockResolvedValue(respond({} as InternalAxiosRequestConfig, success({ intent, reason })));
    await expect(fetchExplore.classifyIntent("project", "original question", scope)).resolves.toEqual({
      intent,
      reason,
    });
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({ method: "POST", data: { question: "original question", scope } }),
    );
  });

  it("rejects unknown intent instead of silently choosing an answer or report", async () => {
    vi.spyOn(apiService, "request").mockResolvedValue(
      respond({} as InternalAxiosRequestConfig, success({ intent: "unknown", reason: "unsupported" })),
    );
    await expect(fetchExplore.classifyIntent("project", "question", "data")).rejects.toThrow();
  });
});
