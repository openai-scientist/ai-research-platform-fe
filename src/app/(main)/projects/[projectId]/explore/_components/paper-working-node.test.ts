import { createElement } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { parseExploreAskStreamFrame } from "@/lib/api/services/explore-ask-stream";

import { PaperWorkingNode, paperWorkingPhase } from "./paper-working-node";

describe("paper working state", () => {
  it("uses only the latest real stage and falls back for unknown or missing events", () => {
    expect(paperWorkingPhase().phase).toBe("waiting");
    expect(paperWorkingPhase("route").phase).toBe("waiting");
    expect(paperWorkingPhase("retrieve").phase).toBe("retrieve");
    expect(paperWorkingPhase("verify").phase).toBe("verify");
    expect(paperWorkingPhase("synthesize").phase).toBe("synthesize");
    expect(paperWorkingPhase("future-stage").phase).toBe("waiting");
  });
  it("accepts verification events from the stream", () => {
    expect(
      parseExploreAskStreamFrame({
        event: "progress",
        data: JSON.stringify({ type: "verify", label: "Checking citations" }),
      }),
    ).toMatchObject({ event: "progress", data: { type: "verify" } });
  });
  it("renders the actual count, generic fallback and stopping state", () => {
    const render = (paperCount?: number, stopping = false) =>
      renderToStaticMarkup(
        createElement(PaperWorkingNode, { startedAtMs: Date.now(), progress: [], paperCount, stopping }),
      );
    expect(render(1)).toContain("Working with 1 document");
    expect(render(2)).toContain("Working with 2 documents");
    expect(render()).toContain("Working with documents");
    expect(render()).toContain('data-paper-phase="waiting"');
    expect(render(undefined, true)).toContain('data-paper-phase="stopping"');
    expect(render(undefined, true)).toContain("Stopping");
  });
});
