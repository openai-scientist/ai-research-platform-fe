import { describe, expect, it } from "vitest";

import type { StudyRecordItem } from "@/lib/api/services/fetch-design";

import { designActivity } from "./design-agents";

let seq = 0;
const record = (kind: string, payload: Record<string, unknown> = {}) => {
  seq += 1;
  return { seq, kind, payload, created_at: "2026-12-30T00:00:00Z" } as unknown as StudyRecordItem;
};
const call = (tool: string, call_id: string) => [
  record("tool.started", { tool, call_id }),
  record("tool.finished", { tool, call_id, status: "ran" }),
];
const said = (records: StudyRecordItem[]) => designActivity(records).map((row) => row.said.text);

describe("designActivity", () => {
  it("shows a tool call once, with a word only when it went wrong", () => {
    const rows = designActivity([
      ...call("design_read", "a"),
      record("tool.started", { tool: "design_suggest", call_id: "b" }),
      record("tool.finished", { tool: "design_dry_run", call_id: "c", status: "error" }),
    ]);
    expect(rows.map((row) => [row.said.text, row.said.status])).toEqual([
      ["Read the design", undefined],
      ["Proposed a value", undefined],
      ["Started the dry run", "error"],
    ]);
  });

  it("counts the points of a review while it is written, then names each of them", () => {
    const writing = [...call("design_critique_note", "a"), ...call("design_critique_note", "b")];
    expect(said(writing)).toEqual(["Noted 2 points so far"]);
    const rows = designActivity([
      ...writing,
      record("design.critique", {
        independent: true,
        items: [
          { ref: "SAP 12", text: "No smallest difference is set." },
          { ref: "REFORMS 5c", text: "The split leaks." },
        ],
      }),
      ...call("design_critique_note", "c"),
    ]);
    expect(rows.map((row) => row.said.text)).toEqual(["Read the plan and wrote 2 notes", "Noted 1 point so far"]);
    expect(rows[0].said.notes?.[1]).toEqual({ about: "REFORMS 5c", text: "The split leaks." });
  });

  it("names the risks and objections written in a row under one line each", () => {
    const point = (tool: string, call_id: string, text: string) => [
      record("tool.started", { tool, call_id, arguments: { text } }),
      record("exposure", { tool }),
      record("tool.finished", { tool, call_id, status: "ran" }),
    ];
    const rows = designActivity([
      ...point("step_note", "a", "The split leaks."),
      ...point("step_note", "b", "The sample is small."),
      ...point("step_challenge", "c", "The estimand differs."),
      record("tool.finished", { tool: "step_challenge", call_id: "d", status: "error" }),
      ...point("step_note", "e", "Units are missing."),
    ]);
    expect(rows.map((row) => row.said.text)).toEqual([
      "Noted 2 risks",
      "Raised an objection",
      "Raised an objection",
      "Noted a risk",
    ]);
    expect(rows[0].said.notes?.map((note) => note.text)).toEqual(["The split leaks.", "The sample is small."]);
    expect(rows[2].said.status).toBe("error");
    expect(said([...call("step_note", "f"), ...call("step_note", "g")])).toEqual(["Noted 2 risks"]);
  });
});
