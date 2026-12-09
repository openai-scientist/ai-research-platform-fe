import { describe, expect, it } from "vitest";

import type { DataProgressResponse, ProgressPhaseItem } from "@/lib/api/services/dsw";

import { defaultWorkflowPhase, deriveAllPhaseStatuses, derivePhaseStatus } from "./phase-status";

function makeProgress(
  overrides: Partial<DataProgressResponse> = {},
  phaseOverrides: Partial<Record<ProgressPhaseItem["key"], Partial<ProgressPhaseItem>>> = {},
): DataProgressResponse {
  const basePhases: ProgressPhaseItem[] = [
    {
      phase: 0,
      key: "choose",
      name: "Chọn dữ liệu",
      goal: "Choose the dataset version.",
      state: "done",
      current: false,
      exit: [{ key: "data_version", text: "a data version is chosen", met: true }],
      data_version: "datasetversion-1",
    },
    {
      phase: 1,
      key: "intake",
      name: "Tiếp nhận",
      goal: "Take the data in and decide seal.",
      state: "in_progress",
      current: true,
      exit: [{ key: "seal_decided", text: "the seal is decided", met: false }],
      sealed: false,
    },
    {
      phase: 2,
      key: "understand",
      name: "Hiểu",
      goal: "Know what each column means.",
      state: "in_progress",
      current: false,
      exit: [
        { key: "columns_read", text: "columns read", met: true },
        { key: "outcome_named", text: "outcome named", met: false },
      ],
      columns: 8,
      outcome: null,
    },
    {
      phase: 3,
      key: "survey",
      name: "Khảo sát",
      goal: "Run checks.",
      state: "done",
      current: false,
      exit: [{ key: "findings", text: "findings present", met: true }],
      findings: 19,
    },
    {
      phase: 4,
      key: "diagnose",
      name: "Chẩn đoán",
      goal: "Classify problems.",
      state: "in_progress",
      current: false,
      exit: [{ key: "classified", text: "all classified", met: false }],
      problems: 4,
      unclassified: 3,
      coverage_card: true,
    },
    {
      phase: 5,
      key: "treat",
      name: "Xử lý",
      goal: "Decide cleaning steps.",
      state: "not_started",
      current: false,
      exit: [
        { key: "steps", text: "steps proposed", met: false },
        { key: "none_pending", text: "no step waits", met: true },
      ],
      steps: 0,
      pending: 0,
      clean_versions: 1,
    },
    {
      phase: 6,
      key: "explore",
      name: "Khám phá",
      goal: "Explore with prediction.",
      state: "not_started",
      current: false,
      exit: [{ key: "outcome_looked", text: "outcome looked", met: false }],
      predictions: 0,
      outcome_looks: 0,
    },
    {
      phase: 7,
      key: "verify",
      name: "Kiểm chứng",
      goal: "Verify clean version.",
      state: "not_started",
      current: false,
      exit: [
        { key: "verified_clean", text: "verified clean", met: false },
        { key: "critique", text: "critique done", met: false },
      ],
      verifications: 0,
      critique: null,
    },
    {
      phase: 8,
      key: "handoff",
      name: "Bàn giao",
      goal: "Publish clean version.",
      state: "not_started",
      current: false,
      exit: [{ key: "published", text: "published", met: false }],
      views: 0,
      answers: 0,
      open: 0,
      published: false,
    },
  ];

  return {
    phases: basePhases.map((item) => ({ ...item, ...(phaseOverrides[item.key] ?? {}) })),
    critique: null,
    critique_limitations: [],
    constraints: [],
    readiness: null,
    verification: null,
    label: null,
    coverage: null,
    clean_version: "cleanversion-1",
    ...overrides,
  };
}

describe("derivePhaseStatus", () => {
  it("flags intake as needs_you and explore as blocked_by_seal when checked but unsealed", () => {
    const progress = makeProgress();
    const intake = derivePhaseStatus(progress, 1);
    const explore = derivePhaseStatus(progress, 6);

    expect(intake.status).toBe("needs_you");
    expect(intake.needsYou).toBe(true);
    expect(intake.summary).toBe("Seal decision needed");

    expect(explore.status).toBe("blocked_by_seal");
    expect(explore.needsYou).toBe(false);
    expect(explore.summary).toBe("Blocked by seal");
  });

  it("distinguishes sealed confirmation rows from exploratory-only no-seal decisions", () => {
    const sealedProgress = makeProgress(
      {},
      {
        intake: {
          state: "done",
          sealed: true,
          exit: [{ key: "seal_decided", text: "the seal is decided", met: true }],
        },
      },
    );
    expect(derivePhaseStatus(sealedProgress, 1)).toMatchObject({
      status: "done",
      needsYou: false,
      summary: "Confirmation rows sealed",
      progressPercent: 100,
    });
    expect(derivePhaseStatus(sealedProgress, 6).status).toBe("not_started");

    const exploratoryProgress = makeProgress(
      {
        constraints: [
          {
            kind: "exploratory_only",
            columns: [],
            value: null,
            binding: true,
            rule: "no rows are sealed",
            based_on: [],
          },
        ],
      },
      {
        intake: {
          state: "done",
          sealed: true,
          exit: [{ key: "seal_decided", text: "the seal is decided", met: true }],
        },
      },
    );
    expect(derivePhaseStatus(exploratoryProgress, 1).summary).toBe("Exploratory · no seal");
  });

  it("flags understand, diagnose, treat, verify (stale critique), and handoff (open timing questions) as needs_you", () => {
    const progress = makeProgress(
      { critique: "stale" },
      {
        treat: { state: "in_progress", steps: 3, pending: 2, clean_versions: 1 },
        verify: { state: "in_progress", verifications: 1, critique: "stale" },
        handoff: { state: "in_progress", open: 4, answers: 1, views: 0, published: false },
      },
    );

    expect(derivePhaseStatus(progress, 2)).toMatchObject({ status: "needs_you", needsYou: true });
    expect(derivePhaseStatus(progress, 4)).toMatchObject({
      status: "needs_you",
      needsYou: true,
      summary: "3 of 4 unclassified",
    });
    expect(derivePhaseStatus(progress, 5)).toMatchObject({
      status: "needs_you",
      needsYou: true,
      summary: "2 steps awaiting review",
    });
    expect(derivePhaseStatus(progress, 7)).toMatchObject({
      status: "needs_you",
      needsYou: true,
      summary: "Critique stale · re-verify",
    });
    expect(derivePhaseStatus(progress, 8)).toMatchObject({
      status: "needs_you",
      needsYou: true,
      summary: "4 timing questions open",
    });
  });

  it("marks verify as in_progress while independent critique is running and done once verified", () => {
    const running = makeProgress(
      { critique: "running" },
      { verify: { state: "in_progress", verifications: 1, critique: "running" } },
    );
    expect(derivePhaseStatus(running, 7)).toMatchObject({
      status: "in_progress",
      needsYou: false,
      summary: "Independent critique running",
    });

    const done = makeProgress(
      { critique: "done" },
      {
        verify: {
          state: "done",
          verifications: 1,
          critique: "done",
          exit: [
            { key: "verified_clean", text: "verified clean", met: true },
            { key: "critique", text: "critique done", met: true },
          ],
        },
      },
    );
    expect(derivePhaseStatus(done, 7)).toMatchObject({
      status: "done",
      summary: "Verified clean",
      progressPercent: 100,
    });
  });

  it("handles unloaded workspaces cleanly and returns all 8 phases in order", () => {
    const empty = makeProgress({ clean_version: null });
    const all = deriveAllPhaseStatuses(empty);
    expect(all).toHaveLength(8);
    expect(all[0]).toMatchObject({ phase: 1, status: "not_started", summary: "Load data to begin" });
    expect(all[1]).toMatchObject({ phase: 2, status: "not_started" });
  });

  it("picks the backend current phase for defaultWorkflowPhase, falling back to 1 when choose is current", () => {
    const atUnderstand = makeProgress({}, { intake: { current: false }, understand: { current: true } });
    expect(defaultWorkflowPhase(atUnderstand)).toBe(2);

    const atChoose = makeProgress({}, { choose: { current: true }, intake: { current: false } });
    expect(defaultWorkflowPhase(atChoose)).toBe(1);
    expect(defaultWorkflowPhase(undefined)).toBe(1);
  });
});
