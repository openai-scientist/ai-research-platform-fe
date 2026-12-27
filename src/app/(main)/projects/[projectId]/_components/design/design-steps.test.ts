import { describe, expect, it } from "vitest";

import type { Design, StudyRecordItem } from "@/lib/api/services/fetch-design";

import {
  changedSinceRead,
  criticState,
  decisionWaits,
  designSteps,
  handOnNow,
  handOnState,
  nextStop,
  stepTurn,
  untouchedReturn,
  type Viewer,
} from "./design-steps";

const design = (status: Design["status"], steps: { step: string; state: string }[] = []) =>
  ({
    status,
    steps,
    protocol: {},
    plan_hash: "a",
    reviews: { plan: { plan_hash: "a" } },
    critique: { runs: 0, budget: 1 },
    submit_blockers: [],
  }) as unknown as Design;

const researcher: Viewer = { canEdit: true, canManage: false, closed: false };
const manager: Viewer = { canEdit: false, canManage: true, closed: false };
const reader: Viewer = { canEdit: false, canManage: false, closed: false };
const finished: Viewer = { canEdit: false, canManage: false, closed: true };

const of = (d: Design, key: string, viewer: Viewer) => designSteps(d, viewer).find((s) => s.key === key);

const draft = design("draft", [
  { step: "dry_run", state: "running" },
  { step: "lock", state: "open" },
]);
const checked = design("draft", [
  { step: "dry_run", state: "done" },
  { step: "lock", state: "open" },
]);
const proposed = design("proposed");

describe("designSteps", () => {
  it("maps the states of the design to the shared statuses", () => {
    expect(of(draft, "draft", researcher)?.status).toBe("done");
    expect(of(draft, "check", researcher)?.status).toBe("in_progress");
    // the review is asked for once the check before it is done
    expect(of(draft, "review", researcher)?.status).toBe("not_started");
    expect(of(checked, "review", researcher)?.status).toBe("needs_you");
    expect(of(draft, "approve", researcher)?.status).toBe("not_started");
    expect(of(draft, "plan", researcher)?.status).toBe("not_started");
  });

  it("tells the Project Manager's turn from waiting for them", () => {
    expect(of(proposed, "approve", manager)?.status).toBe("needs_you");
    expect(of(proposed, "approve", researcher)).toMatchObject({
      status: "not_started",
      note: "Waiting for the Project Manager",
    });
  });

  it("asks for the open part of the plan first, and counts the review as done once the plan is submitted", () => {
    const asked = design("draft", [
      { step: "estimand", state: "open" },
      { step: "dry_run", state: "open" },
      { step: "lock", state: "open" },
    ]);
    expect(nextStop(asked, researcher)).toMatchObject({ view: "draft", lead: "Next for you" });
    const built = design("draft", [
      { step: "estimand", state: "done" },
      { step: "dry_run", state: "open" },
      { step: "lock", state: "open" },
    ]);
    expect(nextStop(built, researcher)?.view).toBe("check");
    const sent = design("proposed", [{ step: "lock", state: "waiting" }]);
    expect(of(sent, "review", researcher)?.status).toBe("done");
  });

  it("names nobody's turn for someone who cannot act", () => {
    expect(stepTurn(draft, "review", reader)).toBe("open");
    expect(stepTurn(draft, "review", manager)).toBe("open");
    expect(stepTurn(draft, "draft", finished)).toBe("done");
    expect(stepTurn(draft, "check", finished)).toBe("open");
    expect(stepTurn(proposed, "approve", finished)).toBe("open");
    expect(designSteps(draft, finished).some((s) => s.status === "needs_you")).toBe(false);
  });
});

describe("decisionWaits", () => {
  it("counts only what this viewer can decide", () => {
    expect(decisionWaits(proposed, researcher)).toBe(false);
    expect(decisionWaits(proposed, manager)).toBe(true);
    expect(decisionWaits(checked, researcher)).toBe(true);
    expect(decisionWaits(draft, reader)).toBe(false);
    expect(decisionWaits(draft, finished)).toBe(false);
  });
});

describe("nextStop", () => {
  it("says for you only when it is", () => {
    expect(nextStop(proposed, manager)?.lead).toBe("Next for you");
    expect(nextStop(proposed, researcher)).toMatchObject({ lead: "Waiting for", pm: true });
    expect(nextStop(draft, reader)?.lead).toBe("Next step");
    expect(nextStop(draft, finished)?.lead).toBe("Not done");
  });
});

describe("a locked plan on its way to Execution", () => {
  const plan = { id: "d", status: "committed" as const, version: 4 };
  const went = [{ members: [{ designId: "d", version: 4 }] }];
  const lockedPlan = design("committed");
  const due: Viewer = { canEdit: false, canManage: false, closed: false, handOn: "due", canHandOn: true };

  it("is still to be handed off while its run is open", () => {
    expect(handOnState(plan, true, [])).toBe("due");
    expect(handOnState(plan, false, went)).toBe("handed");
    expect(handOnState({ ...plan, version: 5 }, false, went)).toBe("missed");
    expect(handOnState(plan, undefined, [])).toBeNull();
    // not called "never handed on" before all that was handed on is read
    expect(handOnState(plan, false, [], false)).toBe("reading");
    expect(handOnState(plan, false, went, false)).toBe("handed");
    expect(handOnState({ ...plan, status: "proposed" }, true, [])).toBeNull();
  });

  it("keeps the step open and names the act as the next one", () => {
    expect(of(lockedPlan, "approve", due)).toMatchObject({ status: "needs_you", note: "Locked, not handed off yet" });
    expect(nextStop(lockedPlan, due)).toMatchObject({ view: "approve", title: "Hand off to Execution" });
    expect(decisionWaits(lockedPlan, due)).toBe(true);
    expect(decisionWaits(lockedPlan, { ...due, canHandOn: false })).toBe(false);
  });

  it("is done once handed off, and says when it never was", () => {
    expect(of(lockedPlan, "approve", { ...due, handOn: "handed" })?.status).toBe("done");
    expect(nextStop(lockedPlan, { ...due, handOn: "handed" })).toBeNull();
    expect(of(lockedPlan, "approve", { ...finished, handOn: "missed" })?.note).toBe("Locked, never handed off");
  });
});

describe("a locked plan with its request and the designs handed off with it", () => {
  const lockedPlan = design("committed");
  const family = (status: "committed" | "draft") => ({
    key: "k",
    members: [
      { hypothesis: "a", statement: "", primary: true, design_id: "d", status: "committed" as const },
      { hypothesis: "b", statement: "", primary: true, design_id: "e", status },
    ],
  });

  it("waits for the designs that go with it", () => {
    expect(handOnNow("due", null, null)).toBe("due");
    expect(handOnNow("due", family("committed"), null)).toBe("due");
    expect(handOnNow("due", family("draft"), null)).toBe("held");
    expect(nextStop(lockedPlan, { ...finished, handOn: "held" })?.title).toBe(
      "Lock the other designs of this question",
    );
  });

  it("is with Execution only once the request is accepted", () => {
    const now = (status: string) => handOnNow("handed", null, { status });
    expect(now("accepted")).toBe("handed");
    expect([now("submitted"), now("approved"), now("changes_requested")]).toEqual(["asked", "asked", "asked"]);
    expect([now("withdrawn"), now("rejected"), now("declined")]).toEqual(["stopped", "stopped", "stopped"]);
    expect(handOnNow("handed", null, null)).toBe("stopped");
    expect(handOnNow("handed", null, undefined)).toBe("reading");
    expect(handOnNow("missed", null, null)).toBe("missed");
  });

  it("does not count a turned down request as done", () => {
    const stopped: Viewer = { ...finished, handOn: "stopped", canHandOn: true };
    expect(of(lockedPlan, "approve", stopped)?.status).toBe("not_started");
    expect(nextStop(lockedPlan, stopped)?.title).toBe("Ask again to hand it off");
    expect(nextStop(lockedPlan, { ...stopped, canHandOn: false })).toBeNull();
    expect(decisionWaits(lockedPlan, stopped)).toBe(false);
  });
});

describe("a returned plan", () => {
  const back = design("rejected", [
    { step: "dry_run", state: "done" },
    { step: "lock", state: "open" },
  ]);
  const record = (seq: number, kind: string) => ({ seq, kind, object_id: "d" }) as unknown as StudyRecordItem;

  it("sends its designer to the plan and tells the Project Manager whom it waits for", () => {
    const next = nextStop(back, { ...researcher, returned: true });
    expect(next).toMatchObject({
      view: "draft",
      lead: "Next for you",
      title: "Fix what the Project Manager returned",
    });
    const pm: Viewer = { canEdit: true, canManage: true, closed: false, owner: "Linh", returned: true };
    expect(nextStop(back, pm)?.lead).toBe("Waiting for Linh or you");
    expect(decisionWaits(back, pm)).toBe(false);
    expect(nextStop(back, { ...pm, returned: false })).toMatchObject({
      view: "review",
      lead: "Waiting for Linh or you",
    });
  });

  it("is sent to where it is signed again when nothing in it is open, though the count of readings starts over", () => {
    const whole = {
      ...back,
      submit_blockers: [],
      critique: { runs: 0, budget: 1, stale: false },
      protocol: { critique: { items: [], independent: true, model: "critic", note: "" } },
    } as unknown as Design;
    const returned: Viewer = { ...researcher, returned: true };
    expect(nextStop(whole, returned)).toMatchObject({ view: "review", title: "Read why it was returned" });
    expect(stepTurn(whole, "draft", returned)).toBe("done");
    const outdated = { ...whole, critique: { runs: 0, budget: 1, stale: true } } as unknown as Design;
    expect(nextStop(outdated, returned)).toMatchObject({ view: "draft" });
  });

  it("is being worked on from the first change after the return", () => {
    expect(untouchedReturn("rejected", [record(1, "design.decided"), record(2, "object.rejected")], "d")).toBe(true);
    expect(untouchedReturn("rejected", [record(2, "object.rejected"), record(3, "design.decided")], "d")).toBe(false);
    expect(untouchedReturn("draft", [record(2, "object.rejected")], "d")).toBe(false);
  });
});

describe("the critic at work", () => {
  const at = Date.parse("2026-12-24T10:00:00Z");
  const record = (seq: number, kind: string, payload: Record<string, unknown>) =>
    ({ seq, kind, payload, object_id: "d", created_at: "2026-12-24T10:00:00Z" }) as unknown as StudyRecordItem;
  const started = record(1, "turn.started", { turn_id: "t", role: "critic", text: "[design d]\nProtocol:\n{}" });
  const ended = (status: string) => record(2, "turn.finished", { turn_id: "t", status });

  it("is working until its turn ends, and failed when nothing was saved", () => {
    expect(criticState([started], "d", at)).toBe("working");
    expect(criticState([started, ended("interrupted")], "d", at)).toBe("failed");
    expect(criticState([started, ended("done")], "d", at)).toBeNull();
    expect(criticState([started], "other", at)).toBeNull();
  });

  it("gives nobody a turn while it reads", () => {
    const reading: Viewer = { ...researcher, critic: "working" };
    expect(of(draft, "review", reading)?.status).toBe("in_progress");
    expect(designSteps(draft, reading).some((s) => s.status === "needs_you")).toBe(false);
    expect(nextStop(draft, reading)?.lead).toBe("The critic is reading the plan");
  });

  it("asks for no later step while the agents read the plan", () => {
    const reading: Viewer = { ...researcher, reading: true };
    expect(designSteps(draft, reading).some((s) => s.status === "needs_you")).toBe(false);
    expect(nextStop(draft, reading)).toMatchObject({ view: "improve", lead: "The agents are reading the plan" });
  });

  it("keeps a step open while its decision or its readers are not done, and asks for one step at a time", () => {
    const deciding: Viewer = { ...researcher, deciding: true, reading: true };
    expect(of(draft, "draft", deciding)?.status).toBe("needs_you");
    expect(of(draft, "improve", deciding)?.status).toBe("in_progress");
    expect(designSteps(draft, deciding).filter((s) => s.status === "needs_you")).toHaveLength(1);
  });

  it("does not count a step a locked plan left out", () => {
    const locked = design("committed");
    expect(designSteps(locked, reader).every((s) => s.status === "done" || s.status === "not_applicable")).toBe(true);
  });

  it("says the plan changed only when what it says was changed after the agents read it", () => {
    const at = (seq: number, kind: string) => ({ seq, kind, object_id: "d" }) as StudyRecordItem;
    const read = at(5, "design.review_started");
    expect(changedSinceRead([at(4, "design.decided"), read, at(6, "design.dry_run")], "d")).toBe(false);
    expect(changedSinceRead([read, at(7, "design.decided")], "d")).toBe(true);
  });
});
