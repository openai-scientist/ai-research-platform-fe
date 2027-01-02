import { createElement } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { DataHandoffDocument } from "@/lib/api/services/dsw";

import { buildDatasetResearchPackageModel } from "./dataset-research-package-model";
import { DatasetResearchPackagePreview } from "./dataset-research-package-preview";
import { currentHandoffForVersion } from "./readiness-model";
import type { DataSheetWorkspaceController } from "./sheet/use-data-sheet-workspace";
import type { TimelineItem } from "./timeline-reducer";

function makeSheet(overrides: Partial<DataSheetWorkspaceController> = {}): DataSheetWorkspaceController {
  const base = {
    projectId: "proj-1",
    workspaceId: "ws-1",
    canWrite: true,
    checked: true,
    sealed: true,
    exploratoryOnly: false,
    activePhase: "handoff",
    progress: {
      phases: [
        { phase: 0, key: "choose", name: "Choose", goal: "", state: "done", current: false, exit: [] },
        {
          phase: 8,
          key: "handoff",
          name: "Handoff",
          goal: "",
          state: "in_progress",
          current: true,
          exit: [],
          published: false,
        },
      ],
      critique: "done",
      critique_limitations: ["Critic could not verify external codebook"],
      constraints: [],
      readiness: null,
      verification: null,
      label: null,
      coverage: null,
      clean_version: "cv-live-2",
    },
    handoff: undefined,
    handoffLoading: false,
    datasetInfo: {
      datasetId: "ds-1",
      versionId: "ver-1",
      datasetName: "Bank Marketing",
      versionNumber: 1,
      filename: "bank.csv",
      sourceType: "csv",
      rows: 45211,
      columns: 17,
      positiveClass: null,
    },
    schema: {
      dataset_version_id: "ver-1",
      columns: [
        { name: "age", type: "integer" },
        { name: "duration", type: "integer" },
        { name: "y", type: "text" },
      ],
      rows: 45211,
      column_count: 17,
    },
    activeDatasetName: "Bank Marketing",
    columns: ["age", "duration", "y"],
    totalRows: 45211,
    recordedLooksCount: 2,
    outcomeUnlocked: true,
    outcomeView: null,
    edaStory: null,
    headVersion: {
      type: "CleanVersion",
      id: "cv-live-2",
      version: 2,
      based_on: [],
      dataset_version: "dv-1",
      tier1_sha256: "aaaa111122223333",
      recipe: [],
      recipe_sha256: "bbbb111122223333",
      suite_version: "1.4.0",
      tier2_sha256: "cccc111122223333",
      number: 2,
      branch: "main",
      outcome: "y",
      rows: 45200,
      columns: 17,
    },
    sortedSteps: [],
    allFindings: [],
    activeProblemFindings: [],
    unclassifiedFindings: [],
    constraints: [],
    forbiddenColumns: ["duration"],
    dictionary: undefined,
    declaredOutcome: "y",
    context: undefined,
    coverage: undefined,
  } as unknown as DataSheetWorkspaceController;

  return { ...base, ...overrides };
}

function makeHandoff(overrides: Partial<DataHandoffDocument> = {}): DataHandoffDocument {
  return {
    schema: "dsw.handoff",
    schema_version: "1.2",
    suite_version: "1.4.0",
    dataset_version: {
      id: "dv-1",
      raw_sha256: "11112222333344445555",
      tier1_sha256: "66667777888899990000",
      source: "bank.csv",
      rows: 45211,
      columns: 17,
    },
    clean_version: {
      id: "cv-snap-1",
      number: 1,
      branch: "main",
      tier2_sha256: "abcd1234efgh5678",
      recipe_sha256: "9999888877776666",
      rows: 45211,
      columns: 17,
      steps: 2,
    },
    outcome: "y",
    positive_class: "yes",
    constraints: [
      {
        kind: "forbidden_column",
        columns: ["duration"],
        value: null,
        binding: true,
        rule: "Measured after call outcome; exclude from prediction.",
        based_on: ["timing-1"],
      },
    ],
    views: [],
    readiness: {
      level: "analysis",
      levels: [
        { level: "exploration", reached: true, conditions: [{ name: "checked", holds: true, why: "Checks passed" }] },
        { level: "analysis", reached: true, conditions: [{ name: "clean", holds: true, why: "Verified clean" }] },
        {
          level: "confirmation",
          reached: false,
          conditions: [{ name: "blind_critique", holds: false, why: "Independent critique has open limitation" }],
        },
      ],
      scoped: [
        {
          columns: ["pdays"],
          views: [],
          level: "exploration",
          limitation: "sentinel_999",
          why: "Sentinel code 999 kept pending domain confirmation.",
        },
      ],
    },
    verification: {
      id: "verif-1",
      clean: true,
      label: "Clean v1",
      limitations: [{ kind: "limitation", id: "lim-1", limitation: "sentinel_code", text: "pdays retains 999" }],
    },
    open_questions: [{ id: "oq-1", column: "poutcome", question: "Is poutcome recorded before contact?" }],
    candidate_questions: [
      {
        text: "Does contact month interact with previous campaign outcome?",
        source: "pattern-42",
        run: "run-7",
        label: "Generated after looking",
        claim: "exploratory_uncorrected",
        runs: 3,
        looks: 2,
      },
    ],
    ...overrides,
  };
}

describe("DatasetResearchPackagePreview", () => {
  it("hides readiness when absent, separates missing handoff snapshot, and never fabricates RQs or HSW links", () => {
    const sheet = makeSheet({ handoff: undefined });
    const items: TimelineItem[] = [];
    const model = buildDatasetResearchPackageModel({ sheet, items, version: "Bank Marketing · v1" });

    expect(model.readiness).toBeNull();
    expect(model.snapshot.available).toBe(false);
    expect(model.opportunities).toEqual([]);
    expect(model.published).toBe(false);

    const html = renderToStaticMarkup(
      createElement(DatasetResearchPackagePreview, { sheet, items, version: "Bank Marketing · v1" }),
    );
    expect(html).toContain("Data Card · Dataset Research Package preview");
    expect(html).toContain("Draft preview · not published");
    expect(html).toContain("No handoff snapshot is recorded yet.");
    expect(html).toContain("Not assessed. Complete the data checks");
    expect(html).not.toContain("Readiness:");
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("question-studio");
  });

  it("only uses the matching handoff for current verification", () => {
    const snapshot = makeHandoff();
    expect(currentHandoffForVersion(snapshot, null)).toBeUndefined();
    expect(currentHandoffForVersion(snapshot, "new-revision")).toBeUndefined();
    expect(currentHandoffForVersion(snapshot, snapshot.clean_version.id)).toBe(snapshot);
  });
  it("renders candidate_questions provenance, readiness limitations, and flags session vs snapshot version drift", () => {
    const sheet = makeSheet({ handoff: makeHandoff() });
    const items: TimelineItem[] = [];
    const model = buildDatasetResearchPackageModel({ sheet, items, version: "Bank Marketing · v1" });

    expect(model.versionMismatch).toBe(true);
    expect(model.readiness?.level).toBe("analysis");
    expect(model.readiness?.unmet).toHaveLength(1);
    expect(model.opportunities[0]).toMatchObject({
      source: "pattern-42",
      run: "run-7",
      claim: "exploratory_uncorrected",
      looks: 2,
      runs: 3,
      version: "v1",
    });

    const html = renderToStaticMarkup(
      createElement(DatasetResearchPackagePreview, { sheet, items, version: "Bank Marketing · v1" }),
    );
    expect(html).toContain("Readiness: analysis");
    expect(html).toContain("differs from the handoff snapshot");
    expect(html).toContain("Does contact month interact with previous campaign outcome?");
    expect(html).toContain("Generated after looking");
    expect(html).toContain("Claim: exploratory_uncorrected");
    expect(html).toContain("2 looks");
    expect(html).toContain("Version: v1");
    expect(html).toContain("pdays held at exploration");
    expect(html).toContain("Timing open for poutcome");
    expect(html).not.toContain("<a ");
  });
});
