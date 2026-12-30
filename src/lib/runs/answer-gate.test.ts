import { describe, expect, it, vi } from "vitest";

import { createAnswerGate, needsConfirmation, sendKeepingDraft } from "./answer-gate";

const run = { runId: "run-1", starterId: "linh", viewerId: "me" };

describe("needsConfirmation", () => {
  it("does not ask on one's own run or when the starter is unknown", () => {
    expect(needsConfirmation({ ...run, starterId: "me" }, new Set())).toBe(false);
    expect(needsConfirmation({ ...run, starterId: null }, new Set())).toBe(false);
    expect(needsConfirmation({ ...run, starterId: undefined, sealed: true }, new Set())).toBe(false);
  });

  it("asks once on another person's run, and every time for sealed rows", () => {
    expect(needsConfirmation(run, new Set())).toBe(true);
    expect(needsConfirmation(run, new Set(["run-1"]))).toBe(false);
    expect(needsConfirmation({ ...run, sealed: true }, new Set(["run-1"]))).toBe(true);
  });
});

describe("createAnswerGate", () => {
  it("lets the second answer through after the first was confirmed", async () => {
    const show = vi.fn();
    const gate = createAnswerGate<string>(new Set(), show);
    const first = gate.ask(run, "first");
    gate.answer(true);
    await expect(first).resolves.toBe(true);
    await expect(gate.ask(run, "second")).resolves.toBe(true);
    expect(show.mock.calls).toEqual([["first"], [null]]);
  });

  it("asks again after a cancel, and refuses a second question while one is open", async () => {
    const gate = createAnswerGate<string>(new Set(), vi.fn());
    const first = gate.ask(run, "first");
    await expect(gate.ask(run, "meanwhile")).resolves.toBe(false);
    gate.answer(false);
    await expect(first).resolves.toBe(false);
    const again = gate.ask(run, "again");
    gate.answer(true);
    await expect(again).resolves.toBe(true);
  });
});

describe("sendKeepingDraft", () => {
  it("puts the text back only when the person cancelled", async () => {
    const restore = vi.fn();
    await sendKeepingDraft(async () => true, restore);
    await sendKeepingDraft(() => undefined, restore);
    expect(restore).not.toHaveBeenCalled();
    await sendKeepingDraft(async () => false, restore);
    expect(restore).toHaveBeenCalledOnce();
  });
});
