import { describe, expect, it } from "vitest";

import type { ExecutionDesign, ExecutionFigure, PaperComparison } from "@/lib/api/services/fetch-execution";

import { balanceRows, curves, figureOfFile, groupSpreads, partsOf } from "./curves-model";
import { limitGroups, limitText, papersReading } from "./evidence";
import { fitPanels, flowSteps } from "./figures-model";
import { parseCsv } from "./package-files";

const design = {
  design: "D",
  metric: "auc",
  configs: [
    { id: "C1", model: "logistic_regression", role: "baseline", arm_label: null },
    { id: "C2", model: "random_forest", role: "compared", arm_label: null },
  ],
} as unknown as ExecutionDesign;
const figure = (key: string, rows: Record<string, unknown>[] = [], references?: ExecutionFigure["references"]) =>
  ({ design: "D", id: "F1", key, title: "", shows: "", state: "delivered", rows, references }) as ExecutionFigure;

describe("a figure file of the package", () => {
  it("is drawn from its own numbers, with a count held back left empty", () => {
    const csv =
      "part,order,step,rows,dropped\ndevelopment,0,version,320,0\ndevelopment,1,other_part,256,64\nsealed,0,version,320,\n";
    const f = figureOfFile(figure("flow"), parseCsv(csv));
    expect(flowSteps(f, "development").map((s) => s.rows)).toEqual([320, 256]);
    expect(f.rows?.[2].dropped).toBeNull();
    expect(partsOf(f)).toEqual(["development", "sealed"]);
  });

  it("draws the part asked for", () => {
    const csv =
      "part,config,predicted,observed,n,low,high\ndevelopment,C1,1.5,2,26,,\nsealed,C1,3e0,4.5,12,1,6\nsealed,C2,3,4,12,1,6\n";
    const f = figureOfFile(figure("residuals"), parseCsv(csv));
    expect(fitPanels(f, design, "development").panels).toHaveLength(1);
    expect(fitPanels(f, design).panels.map((p) => p.points[0].predicted)).toEqual([3, 3]);
  });
});

describe("a limit chosen by the assistant", () => {
  const text = (stop: string) =>
    `${stop}: decided by the assistant, not by the researcher: '1 ms of error', because A working margin.`;

  it("says which size the signed plan uses", () => {
    const planned = { ...design, rule: { smallest_difference: 1 } } as ExecutionDesign;
    expect(limitText({ source: "question", text: text("sesoi (question-1)") }, [planned])).toBe(
      "The smallest difference that matters was first proposed by the assistant, in the Hypothesis stage: 1 ms of error. The plan signed in Design uses 1. Why: A working margin.",
    );
  });

  it("names any other choice in words", () => {
    expect(limitText({ source: "question", text: text("search_scope") }, [])).toBe(
      "Chosen by the assistant in the Hypothesis stage (search scope): 1 ms of error. Why: A working margin.",
    );
  });
});

describe("the chance a test has", () => {
  const says = (power_at_the_margin: number | null, kind?: string) =>
    limitText({ source: "diagnosis", kind, power_at_the_margin }, []);

  it("is a limit only when it is low", () => {
    expect(says(1, "chance_at_the_margin")).toBeNull();
    expect(says(0.5, "chance_at_the_margin")).toContain("50 times in 100");
    expect(says(null, "chance_at_the_margin")).toBeNull();
    expect(says(null)).toContain("too weak");
  });
});

describe("curves", () => {
  it("puts the configurations on shared points and keeps a hidden value empty", () => {
    const made = curves(
      figure(
        "pr_curve",
        [
          { part: "development", config: "C1", x: 0.5, y: 0.6 },
          { part: "development", config: "C2", x: 0.5, y: 0.8 },
          { part: "development", config: "C2", x: 0.1, y: null },
        ],
        [{ kind: "share_of_cases", part: "development", value: 0.3 }],
      ),
      design,
      "development",
    );
    expect(made?.points).toEqual([
      { x: 0.1, C2: null },
      { x: 0.5, C1: 0.6, C2: 0.8 },
    ]);
    expect(made?.chance).toBe(0.3);
    expect(made?.series[0].baseline).toBe(true);
  });

  it("keeps acting on everyone from stretching the axis of a decision curve", () => {
    const made = curves(
      figure("decision_curve", [
        { part: "sealed", config: "C1", threshold: 0.1, net_benefit: 0.2, act_on_all: 0.18 },
        { part: "sealed", config: "C1", threshold: 0.95, net_benefit: 0, act_on_all: -12 },
      ]),
      design,
      "sealed",
    );
    expect(made?.y.from).toBe(0);
    expect(made?.points[1].reference).toBe(-12);
  });

  it("reads groups with bins or a share, and orders the balance by size", () => {
    const groups = groupSpreads(
      figure("groups", [
        { part: "development", group: "a", n: 40, from: 0, to: 1, share: 0.5 },
        { part: "development", group: "a", n: 40, from: 1, to: 2, share: null },
        { part: "development", group: "b", n: 30, share: 0.2 },
      ]),
      "development",
    );
    expect(groups.map((g) => [g.name, g.bins.length, g.share])).toEqual([
      ["a", 2, null],
      ["b", 0, 0.2],
    ]);
    const balance = balanceRows(
      figure(
        "balance",
        [
          { part: "development", column: "age", standardized_difference: 0.05 },
          { part: "development", column: "sex", standardized_difference: -0.4 },
        ],
        [{ kind: "balance_line", value: -0.1 }],
      ),
      "development",
    );
    expect(balance.rows[0].column).toBe("sex");
    expect(balance.line).toBe(0.1);
  });
});

describe("the limits of a result", () => {
  it("says each once, in words, and leaves out what is no limit", () => {
    const groups = limitGroups(
      [
        { source: "plan", text: "No copies. 4 rows look the same." },
        { source: "dry_run", text: "No copies.", detail: "4 rows look the same." },
        { source: "diagnosis", text: null, power_at_the_margin: 0.5062 },
        { source: "sample_size", required: 237, rows: 64 },
        { source: "level", text: "A lead." },
        { source: "question", text: "data stage found clear on age" },
        { source: "question", text: "data stage found outcome_profile on age" },
        { source: "question", text: "data stage found exact_duplicates on age, sleep" },
        { source: "question", text: "data stage found columns on very different scales on the table (age, sleep)" },
        { source: "question", text: "24 leads opened no question:, #age=(1, 2], #age=(3, 4]" },
        { source: "question", text: "Synthesis: every study is appraised (fail: some studies are not appraised)" },
        { source: "review", text: "A point." },
        { source: "request", text: "A request." },
      ],
      [],
      ["A lead."],
    );
    expect(groups.map((g) => [g.key, g.items])).toEqual([
      [
        "strength",
        [
          "The test is weak: it would find the smallest difference that matters only about 51 times in 100.",
          "Too few rows: the plan needs 237 and has 64.",
        ],
      ],
      [
        "data",
        [
          "4 rows look the same.",
          "Found in the data: exact duplicates (age, sleep).",
          "Found in the data: columns on very different scales (age, sleep).",
        ],
      ],
      ["question", ["24 leads opened no question.", "Some studies are not appraised"]],
    ]);
  });
});

describe("the papers beside a result", () => {
  const paper = (relation: PaperComparison["relation"]) => ({ member: "m", paper: "p", why: "", relation });
  it("counts what agrees and differs, and says when nothing can be compared", () => {
    expect(papersReading([paper("agrees"), paper("agrees"), paper("differs"), paper("not_comparable")])).toBe(
      "Of 4 papers read, 2 agree, 1 differs.",
    );
    expect(papersReading([paper("not_comparable"), paper("not_comparable")])).toContain("None of the 2 papers");
    expect(papersReading([paper("not_comparable")])).toContain("does not test the same thing");
  });
});
