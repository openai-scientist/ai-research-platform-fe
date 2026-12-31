import { describe, expect, it } from "vitest";

import { activityRows, plainActivity } from "./activity-rows";
import type { TimelineItem, ToolCardItem } from "./timeline-reducer";

let n = 0;
const base = () => ({ id: String(++n), seq: n, createdAt: "2026-12-25T00:00:00Z" });
const tool = (name: string, title: string, subtitle: string, actor: "agent" | "critic" = "agent") =>
  ({
    ...base(),
    kind: "tool_card",
    actor,
    callId: "c",
    tool: name,
    title,
    subtitle,
    status: "ran",
    clickable: false,
  }) as TimelineItem;
const note = (title: string, detail?: string) =>
  ({ ...base(), kind: "decision_note", actor: "agent", tone: "muted", title, detail }) as TimelineItem;
const said = (text: string) =>
  ({ ...base(), kind: "user_message", actor: "you", text, tag: "to the agent" }) as TimelineItem;

const rows = (items: TimelineItem[]) => activityRows(items, (t: ToolCardItem) => t.title);
const lines = (items: TimelineItem[]) => rows(items).map((r) => `${r.role}: ${r.text}`);

describe("activityRows", () => {
  it("does not call a question put off or handed back answered", () => {
    const asked = (responseKind: string, answerText: string | null = null) =>
      ({
        ...base(),
        kind: "ask_question",
        state: "answered",
        question: "Which unit?",
        responseKind,
        answerText,
      }) as TimelineItem;
    expect(
      lines([asked("defer"), asked("delegate"), asked("clarify", "What is a unit?"), asked("answer", "Hours")]),
    ).toEqual([
      "you: Put off for later: Which unit?",
      "you: Left to the assistant: Which unit?",
      "you: Asked back: What is a unit?",
      "you: Answered: Hours",
    ]);
  });

  it("never gives the researcher words the platform wrote for the agent", () => {
    expect(
      lines([
        said('Run #001 "Scores" starts. Work from the current phase up to the phase "handoff".'),
        said("Work through the question stage using the saved problem, scope, decisions and questions."),
        said("Please look at the ages again"),
      ]),
    ).toEqual(["you: Please look at the ages again"]);
  });

  it("gathers repeated steps, also when the critic works beside the agent", () => {
    const got = rows([
      tool("data_findings", "Findings", "Read all findings. · 202 ms"),
      tool("critic_columns", "Column profiles", "Inspect types. · 1.9 s", "critic"),
      tool("data_coverage", "Coverage card", "Confirm coverage. · 1 s"),
    ]);
    expect(got.map((r) => r.text)).toEqual([
      "Looked up what is recorded, 2 times",
      "Looked something up: Inspect types.",
    ]);
    expect(got[0].steps).toEqual(["Read all findings.", "Confirm coverage."]);
    expect(got[1].steps).toEqual([]);
    expect(got.map((r) => r.seq)).toEqual([1, 2]);
  });

  it("keeps apart what something else was done between", () => {
    expect(
      lines([
        tool("exec_command", "Run code", "First look."),
        tool("data_add_finding", "Finding added", "Record it."),
        tool("exec_command", "Run code", "Second look."),
      ]),
    ).toEqual([
      "agent: Ran an analysis: First look.",
      "agent: Finding added: Record it.",
      "agent: Ran an analysis: Second look.",
    ]);
  });

  it("says once that a step is finished, with its name", () => {
    expect(
      lines([
        tool("propose_phase_change", "Move to 05 Diagnose", "The table is profiled. · 661 ms"),
        note("Summary of 04 Survey", "The table is profiled."),
        note("Entered step 05 Diagnose"),
        tool("propose_phase_change", "Phase transition", "The review is done. · 430 ms"),
        note("Entered phase synthesis from literature (agent:assistant)."),
      ]),
    ).toEqual(["agent: Finished Survey: The table is profiled.", "agent: Finished Literature: The review is done."]);
  });

  it("says a check of an answer as the critic's", () => {
    expect(
      lines([
        note("The critic is checking your answer: Which help?"),
        note(
          "The critic found nothing that settles your answer: Which help?. The answer stands as yours. Missing: No study says so.",
        ),
      ]),
    ).toEqual([
      "critic: Checking your answer to: Which help?",
      "critic: Your answer stands: nothing recorded settles it. No study says so.",
    ]);
  });

  it("writes no ids, timings or code lists", () => {
    expect(plainActivity("Assess pattern pattern-eabf44b0c8559236: relevant · 264 ms")).toBe(
      "Assess pattern: relevant",
    );
    expect(plainActivity("Find subgroups by outcome on ['study_hours', 'group']: Screen them. · 4.1 s")).toBe(
      "Find subgroups by outcome on study_hours, group: Screen them.",
    );
  });
});

describe("what the agent judged", () => {
  it("says it without the code of the check", () => {
    expect(plainActivity("The agent settled: end_code is error; you may change it.")).toBe(
      "The agent settled: a number that may be a code, not an amount: an error in the data; you may change it.",
    );
  });
});
