import { describe, expect, it } from "vitest";

import type { Decisions } from "@/lib/api/services/fetch-design";

import { changedSections, PART_SECTION, type SectionKey, savedWithPlan, sectionOf } from "./decision-sections";

const saved: Decisions = { level: "exploration", outcome: "churn", features: [] };

describe("sections of the decisions panel", () => {
  it("finds the section that settles a waiting decision", () => {
    expect(sectionOf("primary_metric")).toBe("compared");
    expect(sectionOf("sesoi_basis")).toBe("matters");
    expect(sectionOf("missing_mechanism")).toBe("missing");
    expect(sectionOf("something_new")).toBeNull();
  });

  it("counts a section as changed only when a decision differs", () => {
    expect(changedSections(saved, { ...saved, population: "", features: undefined, sesoi_unknown: false })).toEqual([]);
    expect(changedSections(saved, { ...saved, primary_metric: "roc_auc", known_before: "Nothing else" })).toEqual([
      "compared",
      "known",
    ]);
  });

  it("notices a decision that was taken back", () => {
    expect(changedSections({ ...saved, sesoi: 0.02 }, { ...saved, sesoi: null })).toEqual(["matters"]);
  });

  it("gives every saved section but the subgroups a part of the plan", () => {
    const placed = new Set(Object.values(PART_SECTION));
    const all: SectionKey[] = ["compared", "matters", "columns", "known", "checks", "standard", "missing"];
    expect(all.filter((key) => !placed.has(key))).toEqual([]);
    expect(savedWithPlan("compared")).toBe(true);
    expect(savedWithPlan("standard")).toBe(false);
  });
});
