import { createElement } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { pairedValues } from "./data-studio/sheet/eda-visuals";
import { readSealCounts, rememberSeal } from "./data-studio/workspace-adapter";
import { HswHypothesesTab } from "./question-studio/hsw-hypotheses-tab";
import { HswLiteratureTab } from "./question-studio/hsw-literature-tab";
import { HswSynthesis } from "./question-studio/hsw-synthesis-tab";

describe("Workspace evidence", () => {
  it("preserves a group split that differs from its target fraction", () => {
    expect(readSealCounts({ rows: 1520, fraction: 0.2, exploration_rows: 1215, confirmation_rows: 305 })).toEqual({
      exploration: 1215,
      confirmation: 305,
    });
    expect(readSealCounts({ rows: 1520, fraction: 0.2 })).toBeNull();
    expect(readSealCounts({ rows: 1520, exploration_rows: 1215, confirmation_rows: 304 })).toBeNull();
    expect(readSealCounts({ exploration_rows: 24, confirmation_rows: 0 })).toEqual({
      exploration: 24,
      confirmation: 0,
    });
  });

  it("uses the platform version for the seal cache and stores only row counts", () => {
    const setItem = vi.fn();
    vi.stubGlobal("localStorage", { setItem });
    vi.stubGlobal("window", { dispatchEvent: vi.fn() });
    try {
      rememberSeal("project", "run", "platform-version", {
        dataset_version: "core-version",
        seal: { exploration_rows: 1215, confirmation_rows: 305, rows: 1520, method: "by_group" },
      });
      expect(setItem).toHaveBeenCalledWith(
        "dsw-seal-counts:project:run:platform-version",
        JSON.stringify({ exploration: 1215, confirmation: 305 }),
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("excludes missing pairs but keeps real zeros and rejects constant columns", () => {
    const result = pairedValues(
      [
        [null, 99],
        [0, 0],
        [1, 2],
        ["", 48],
        [2, 4],
        ["[REDACTED]", 1],
      ],
      0,
      1,
    );
    expect(result.xs).toEqual([0, 1, 2]);
    expect(result.r).toBe(1);
    expect(
      pairedValues(
        [
          [1, 1],
          [1, 2],
          [1, 3],
        ],
        0,
        1,
      ).r,
    ).toBeNull();
  });

  it("keeps pending studies and unclassified stances separate from verified excerpts", () => {
    const html = renderToStaticMarkup(
      createElement(HswLiteratureTab, {
        running: false,
        literature: { reports: [{ title: "A" }, { title: "B", included: true, stance: "support" }] },
        evidence: { entries: [{ verification: "verified" }, { verification: "verified" }] },
      }),
    );
    const text = html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
    expect(text).toContain("|1 pending review|");
    expect(text).toContain("|A|Pending|Unchecked|");
    expect(text).toContain("|B|Included|support|Unchecked|");
    expect(text).toContain("|0/1 lit|");
    expect(html).not.toContain("Keep zone");
  });

  it("does not count outdated evidence as a verified source in Synthesis", () => {
    const html = renderToStaticMarkup(
      createElement(HswSynthesis, {
        evidence: {
          entries: [
            { id: "a", type: "literature", verification: "verified", limitation: "Short follow-up" },
            { id: "b", type: "literature", verification: "verified", stale: true },
          ],
        },
      }),
    );
    expect(html.match(/Covered · Verified source/g)).toHaveLength(1);
    expect(html.match(/Partially addressed · Verified source/g)).toHaveLength(1);
    expect(html.match(/Covered · Limits noted/g)).toHaveLength(1);
    expect(renderToStaticMarkup(createElement(HswSynthesis, { evidence: undefined }))).toContain(
      "No evidence to synthesize yet",
    );
  });

  it("shows the recorded refutation rule without inventing a zero threshold", () => {
    const html = renderToStaticMarkup(
      createElement(HswHypothesesTab, {
        projectId: "p",
        workspaceId: "w",
        canWrite: false,
        progress: {
          questions: [],
          hypotheses: [
            { id: "h", question_id: "q", form: "performance", statement: "Performance", refuted_if: "AUC below 0.8" },
          ],
        },
      }),
    );
    expect(html.replace(/<[^>]+>/g, "")).toContain("AUC below 0.8");
    expect(html).not.toContain("must not touch");
    expect(html).not.toContain("95%");
  });
});
