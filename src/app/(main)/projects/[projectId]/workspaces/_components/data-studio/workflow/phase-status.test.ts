import { describe, expect, it } from "vitest";

import type { DataProgressResponse, ProgressPhaseItem } from "@/lib/api/services/dsw";

import {
  defaultWorkflowPhase,
  deriveAllPhaseStatuses,
  derivePhaseStatus,
  parseWorkflowPhase,
  TOTAL_WORKFLOW_PHASES,
} from "./phase-status";

function makeProgress(
  overrides: Partial<DataProgressResponse> = {},
  phaseOverrides: Partial<Record<ProgressPhaseItem["key"], Partial<ProgressPhaseItem>>> = {},
): DataProgressResponse {
  const basePhases: ProgressPhaseItem[] = [
    {
      phase: 0,
      key: "choose",
      name: "Chọn dữ liệu",
      goal: "Choose the dataset version this Workspace studies.",
      state: "done",
      current: false,
      exit: [{ key: "data_version", text: "a data version is chosen", met: true }],
      data_version: "datasetversion-1",
    },
    {
      phase: 1,
      key: "intake",
      name: "Tiếp nhận",
      goal: "Take the data in as it is and decide what to seal for confirmation.",
      state: "in_progress",
      current: true,
      exit: [{ key: "seal_decided", text: "the seal is decided (rows sealed, or no seal by choice)", met: false }],
      sealed: false,
    },
    {
      phase: 2,
      key: "understand",
      name: "Hiểu",
      goal: "Know what each column means, where the data came from and what the outcome is.",
      state: "in_progress",
      current: false,
      exit: [
        { key: "columns_read", text: "the columns of the data version are read", met: true },
        { key: "outcome_named", text: "the outcome is named", met: false },
      ],
      columns: 8,
      outcome: null,
    },
    {
      phase: 3,
      key: "survey",
      name: "Khảo sát",
      goal: "Run the checks over the whole table and see what they find.",
      state: "done",
      current: false,
      exit: [{ key: "findings", text: "the checks ran and gave findings", met: true }],
      findings: 19,
    },
    {
      phase: 4,
      key: "diagnose",
      name: "Chẩn đoán",
      goal: "Classify every problem the checks found: an error, a signal or unknown.",
      state: "in_progress",
      current: false,
      exit: [{ key: "classified", text: "every problem finding is classified, none left unknown", met: false }],
      problems: 4,
      unclassified: 3,
      coverage_card: true,
    },
    {
      phase: 5,
      key: "treat",
      name: "Xử lý",
      goal: "Decide the cleaning steps, each with its reason and approval.",
      state: "not_started",
      current: false,
      exit: [
        { key: "steps", text: "the cleaning steps are proposed", met: false },
        { key: "none_pending", text: "no step waits for a decision", met: true },
      ],
      steps: 0,
      pending: 0,
      clean_versions: 1,
    },
    {
      phase: 6,
      key: "explore",
      name: "Khám phá",
      goal: "Look at the outcome only after stating what you expect to see.",
      state: "not_started",
      current: false,
      exit: [{ key: "outcome_looked", text: "the outcome was looked at after a prediction", met: false }],
      predictions: 0,
      outcome_looks: 0,
    },
    {
      phase: 7,
      key: "verify",
      name: "Kiểm chứng",
      goal: "Rebuild the clean version, verify it and have it critiqued independently.",
      state: "not_started",
      current: false,
      exit: [
        { key: "verified_clean", text: "a clean version passed the verification", met: false },
        { key: "critique", text: "the independent critique is done, or no independent model is set", met: false },
      ],
      verifications: 0,
      critique: null,
    },
    {
      phase: 8,
      key: "handoff",
      name: "Bàn giao",
      goal: "Hand the clean version, its constraints and its limits to the next stage.",
      state: "not_started",
      current: false,
      exit: [{ key: "published", text: "a version made from this recipe is published", met: false }],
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

/** The same progress with the run standing at `key`: only the step the run is at can ask for the person. */
function progressAt(
  key: ProgressPhaseItem["key"],
  overrides: Partial<DataProgressResponse> = {},
  phaseOverrides: Partial<Record<ProgressPhaseItem["key"], Partial<ProgressPhaseItem>>> = {},
) {
  const progress = makeProgress(overrides, phaseOverrides);
  return { ...progress, phases: progress.phases.map((item) => ({ ...item, current: item.key === key })) };
}

describe("derivePhaseStatus (9 backend phases)", () => {
  it("maps choose as phase 01 done once a dataset version is chosen and exposes unmet exit conditions", () => {
    const progress = makeProgress();
    const choose = derivePhaseStatus(progress, "choose");
    const intake = derivePhaseStatus(progress, "intake");
    const understand = derivePhaseStatus(progressAt("understand"), "understand");
    const explore = derivePhaseStatus(progressAt("explore"), "explore");

    expect(choose).toMatchObject({
      phase: 1,
      key: "choose",
      title: "Choose",
      status: "done",
      unmetExits: [],
    });

    expect(intake).toMatchObject({
      phase: 2,
      key: "intake",
      status: "needs_you",
      needsYou: true,
      summary: "Seal decision needed",
      unmetExits: ["the seal is decided (rows sealed, or no seal by choice)"],
    });

    expect(understand).toMatchObject({
      phase: 3,
      key: "understand",
      status: "needs_you",
      unmetExits: ["the outcome is named"],
    });

    expect(explore).toMatchObject({
      phase: 7,
      key: "explore",
      status: "blocked_by_seal",
      needsYou: false,
      summary: "Blocked by seal",
    });
  });

  it("asks the person only at the step the run is at", () => {
    const progress = progressAt("intake");
    expect(derivePhaseStatus(progress, "intake").needsYou).toBe(true);
    expect(derivePhaseStatus(progress, "understand")).toMatchObject({ status: "not_started", needsYou: false });
  });

  it("distinguishes sealed confirmation rows from exploratory-only no-seal decisions", () => {
    const sealedProgress = makeProgress(
      {},
      {
        intake: {
          current: false,
          state: "done",
          sealed: true,
          exit: [{ key: "seal_decided", text: "the seal is decided", met: true }],
        },
      },
    );
    expect(derivePhaseStatus(sealedProgress, "intake")).toMatchObject({
      status: "done",
      needsYou: false,
      summary: "Confirmation rows sealed",
      progressPercent: 100,
      unmetExits: [],
    });
    expect(derivePhaseStatus(sealedProgress, "explore").status).toBe("not_started");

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
          current: false,
          state: "done",
          sealed: true,
          exit: [{ key: "seal_decided", text: "the seal is decided", met: true }],
        },
      },
    );
    expect(derivePhaseStatus(exploratoryProgress, "intake").summary).toBe("Exploratory · no seal");
  });

  it("flags understand, diagnose, treat, verify (stale critique), and handoff (open timing questions) as needs_you", () => {
    const at = (key: ProgressPhaseItem["key"]) =>
      derivePhaseStatus(progressAt(key, { critique: "stale" }, phases), key);
    const phases: Partial<Record<ProgressPhaseItem["key"], Partial<ProgressPhaseItem>>> = {
      treat: { state: "in_progress", steps: 3, pending: 2, clean_versions: 1 },
      verify: { state: "in_progress", verifications: 1, critique: "stale" },
      handoff: { state: "in_progress", open: 4, answers: 1, views: 0, published: false },
    };

    expect(at("understand")).toMatchObject({ status: "needs_you", needsYou: true });
    expect(at("diagnose")).toMatchObject({
      status: "needs_you",
      needsYou: true,
      summary: "3 of 4 unclassified",
    });
    expect(at("treat")).toMatchObject({
      status: "needs_you",
      needsYou: true,
      summary: "2 steps awaiting review",
    });
    expect(at("verify")).toMatchObject({
      status: "needs_you",
      needsYou: true,
      summary: "Critique stale · re-verify",
    });
    expect(at("handoff")).toMatchObject({
      status: "needs_you",
      needsYou: true,
      summary: "4 timing questions open",
    });
  });

  it("marks verify as in_progress while independent critique is running and done once verified", () => {
    const running = progressAt(
      "verify",
      { critique: "running" },
      { verify: { state: "in_progress", verifications: 1, critique: "running" } },
    );
    expect(derivePhaseStatus(running, "verify")).toMatchObject({
      status: "in_progress",
      needsYou: false,
      summary: "Independent critique running",
    });

    const done = makeProgress(
      { critique: "done" },
      {
        intake: { current: false },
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
    expect(derivePhaseStatus(done, "verify")).toMatchObject({
      status: "done",
      summary: "Verified clean",
      progressPercent: 100,
    });
  });

  it("handles unloaded workspaces cleanly and returns all 9 phases in backend order", () => {
    const empty = makeProgress(
      { clean_version: null },
      {
        choose: {
          state: "in_progress",
          current: true,
          data_version: undefined,
          exit: [{ key: "data_version", text: "a data version is chosen", met: false }],
        },
        intake: { state: "not_started", current: false },
      },
    );
    const all = deriveAllPhaseStatuses(empty);
    expect(all).toHaveLength(TOTAL_WORKFLOW_PHASES);
    expect(all.map((s) => s.key)).toEqual([
      "choose",
      "intake",
      "understand",
      "survey",
      "diagnose",
      "treat",
      "explore",
      "verify",
      "handoff",
    ]);
    expect(all[0]).toMatchObject({
      phase: 1,
      key: "choose",
      status: "needs_you",
      unmetExits: ["a data version is chosen"],
    });
    expect(all[1]).toMatchObject({ phase: 2, key: "intake", status: "not_started" });
  });

  it("picks the backend current phase across all 9 keys and parses ?phase= values", () => {
    const atUnderstand = makeProgress({}, { intake: { current: false }, understand: { current: true } });
    expect(defaultWorkflowPhase(atUnderstand)).toBe("understand");

    const atChoose = makeProgress({ clean_version: null }, { choose: { current: true }, intake: { current: false } });
    expect(defaultWorkflowPhase(atChoose)).toBe("choose");
    expect(defaultWorkflowPhase(undefined)).toBe("choose");

    expect(parseWorkflowPhase("choose")).toBe("choose");
    expect(parseWorkflowPhase("1")).toBe("choose");
    expect(parseWorkflowPhase("2")).toBe("intake");
    expect(parseWorkflowPhase("9")).toBe("handoff");
    expect(parseWorkflowPhase("verify")).toBe("verify");
    expect(parseWorkflowPhase("invalid")).toBeNull();
  });
});
