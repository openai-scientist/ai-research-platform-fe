import { describe, expect, it } from "vitest";

import type { StudyRecordItem } from "@/lib/api/services/fetch-design";
import type { ExecutionState } from "@/lib/api/services/fetch-execution";

import { liveWork } from "./live-work";

let seq = 0;
const at = "2026-12-27T10:30:00Z";
const record = (kind: string, payload: Record<string, unknown> = {}) =>
  ({ id: `${++seq}`, seq, kind, payload, created_at: at, actor: { kind: "agent" } }) as unknown as StudyRecordItem;
const call = (turn: string, id: string, tool: string, more: Record<string, unknown> = {}) =>
  record("tool.started", { turn_id: turn, call_id: id, tool, title: tool, ...more });
const ended = (turn: string, id: string) => record("tool.finished", { turn_id: turn, call_id: id });

const state = (runs: object[] = [], more: object = {}) =>
  ({ family: { confirms: [] }, runs, reading: null, ...more }) as unknown as ExecutionState;
const ask = (more: Partial<Parameters<typeof liveWork>[0]>) =>
  liveWork({
    state: state(),
    records: [],
    live: {},
    turns: [],
    assembling: false,
    reviewing: false,
    now: Date.parse(at) + 2000,
    ...more,
  });
const marks = (work: ReturnType<typeof liveWork>) => work?.choreography.stages.map((s) => s.state);

describe("who works in the run", () => {
  it("is nobody when nothing runs", () => {
    expect(ask({})).toBeNull();
  });

  it("tells the sandbox by the stage the server gives, the test before its extra checks", () => {
    const work = ask({
      state: state([
        { status: "running", part: "development", fork: "other_seeds", stage: "scorer" },
        { status: "running", part: "development", stage: "harness" },
      ]),
    });
    expect(work?.home).toBe("run");
    expect(work?.choreography.action).toBe("Testing the models on the development rows");
    expect(marks(work)).toEqual(["done", "active", "pending"]);
  });

  it("tells what the assistant does and why, and ticks only what it did", () => {
    const records = [
      record("execution.turn_asked", { moment: "read" }),
      record("turn.started", { turn_id: "t", role: "assistant" }),
      call("t", "1", "execution_reading"),
      ended("t", "1"),
      call("t", "2", "execution_analyse", { why: "Check whether the gain depends on large errors." }),
    ];
    const work = ask({ records, turns: ["t"] });
    expect(work?.home).toBe("read");
    expect(work?.choreography).toMatchObject({
      actorName: "Assistant",
      action: "Running an extra check",
      detail: "Check whether the gain depends on large errors.",
    });
    expect(marks(work)).toEqual(["done", "active", "pending"]);
    expect(work?.check).toBe("Check whether the gain depends on large errors.");
    const after = ask({ records: [...records, ended("t", "2")], turns: ["t"] });
    expect(after?.choreography.action).toBe("Weighing what the check found");
    // the record is ahead of the session, which is asked for only now and then
    expect(ask({ records: [...records, record("turn.finished", { turn_id: "t" })], turns: ["t"] })).toBeNull();
  });

  it("ties a question of a person to no step", () => {
    const work = ask({ records: [record("turn.started", { turn_id: "q", role: "assistant" })], turns: ["q"] });
    expect(work?.home).toBeNull();
    expect(work?.choreography.stages.at(-1)?.label).toBe("Answer you");
  });

  it("counts the reviewer's points as they are written", () => {
    const work = ask({
      reviewing: true,
      records: [
        record("turn.started", { turn_id: "c", role: "critic" }),
        call("c", "1", "review_read"),
        ended("c", "1"),
        call("c", "2", "review_point", { arguments: { short: "The headline is too strong." } }),
        ended("c", "2"),
      ],
    });
    expect(work?.choreography).toMatchObject({
      actor: "critic",
      action: "Wrote 1 point so far",
      detail: "Latest: The headline is too strong.",
    });
    expect(marks(work)).toEqual(["done", "done", "active"]);
    expect(work?.points).toEqual(["The headline is too strong."]);
  });

  it("holds the bar between two workers, for a short while only", () => {
    const records = [record("execution.run_done"), record("execution.phase")];
    expect(ask({ records })?.choreography.actorName).toBe("Platform");
    expect(ask({ records, now: Date.parse(at) + 120_000 })).toBeNull();
    const read = [...records, record("execution.read")];
    expect(ask({ records: read })?.task).toBe("rules");
    expect(ask({ records: read, now: Date.parse(at) + 9000 })).toBeNull();
    expect(ask({ records: [...records, record("execution.turn_asked")] })?.choreography.actorName).toBe("Assistant");
  });
});
