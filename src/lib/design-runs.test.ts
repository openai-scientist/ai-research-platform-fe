import { describe, expect, it } from "vitest";

import type { DesignListItem } from "@/lib/api/services/fetch-design";
import type { StageRun } from "@/lib/api/services/stage-runs";

import {
  comparable,
  designGroup,
  finishPlan,
  latestDesign,
  mergeDesigns,
  questionGroup,
  readOnlyReason,
  runGroup,
} from "./design-runs";

const run = (id: string, status = "running") => ({ id, status, number: 1 }) as StageRun;
const design = (id: string, status: DesignListItem["status"] = "draft") => ({ id, status }) as DesignListItem;

const open = run("open");
const done = run("done", "completed");
const all = mergeDesigns([
  { run: done, designs: [design("a", "proposed"), design("b", "committed")] },
  { run: open, designs: [design("c"), design("d", "superseded")] },
  { run: null, designs: [design("e"), design("c")] },
  { run: run("unread"), designs: undefined },
]);

describe("designs across runs", () => {
  it("merges the lists, each design once with its run", () => {
    expect(all.map((d) => [d.id, d.run?.id ?? null])).toEqual([
      ["a", "done"],
      ["b", "done"],
      ["c", "open"],
      ["d", "open"],
      ["e", null],
    ]);
  });

  it("puts a design of an open run first", () => {
    expect(latestDesign(all)?.id).toBe("c");
  });

  it("offers to compare only designs that share a run", () => {
    expect(comparable(all).map((d) => d.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("stops a run with designs not locked, and completes it otherwise", () => {
    expect(finishPlan(all, "open")).toMatchObject({ status: "stopped", unlocked: [{ id: "c" }] });
    expect(finishPlan(all, "empty")).toEqual({ status: "completed", unlocked: [] });
  });

  it("reads only a finished run, or outside a run while one is open", () => {
    expect(readOnlyReason("done", [open, done])).toBe("finished");
    expect(readOnlyReason("open", [open, done])).toBeNull();
    expect(readOnlyReason("none", [open])).toBe("outside");
    expect(readOnlyReason("none", [done])).toBeNull();
  });
});

describe("hub filters", () => {
  it("lists each design status under one filter, superseded under none", () => {
    const statuses = ["draft", "proposed", "rejected", "approved", "committed", "superseded"] as const;
    expect(statuses.map(designGroup)).toEqual(["draft", "waiting", "returned", "locked", "locked", null]);
  });

  it("counts every run that is neither active nor completed as ended", () => {
    expect((["running", "completed", "stopped", "abandoned", "failed"] as const).map(runGroup)).toEqual([
      "active",
      "completed",
      "ended",
      "ended",
      "ended",
    ]);
  });
});

describe("question group", () => {
  const of = (text: string, question_type: DesignListItem["question_type"] = "predict") =>
    ({ question: { key: "q:1", text }, question_type }) as DesignListItem;

  it("is headed by the text and type its designs share", () => {
    expect(questionGroup([of("A"), of("A")])).toEqual({ text: "A", type: "predict" });
  });

  it("claims no text or type that only some designs have", () => {
    expect(questionGroup([of("A"), of("B", "describe")])).toEqual({ text: null, type: null });
    expect(questionGroup([of("A"), of("B")])).toEqual({ text: null, type: "predict" });
  });
});
