import { describe, expect, it } from "vitest";

import type { Design, StudyRecordItem } from "@/lib/api/services/fetch-design";

import { criticState, decisionWaits, designSteps, nextStop, stepTurn, type Viewer } from "./design-steps";

const design = (status: Design["status"], steps: { step: string; state: string }[] = []) =>
  ({ status, steps, protocol: {}, plan_hash: "a", reviews: { plan: { plan_hash: "a" } } }) as unknown as Design;

const researcher: Viewer = { canEdit: true, canManage: false, closed: false };
const manager: Viewer = { canEdit: false, canManage: true, closed: false };
const reader: Viewer = { canEdit: false, canManage: false, closed: false };
const finished: Viewer = { canEdit: false, canManage: false, closed: true };

const of = (d: Design, key: string, viewer: Viewer) => designSteps(d, viewer).find((s) => s.key === key);

const draft = design("draft", [
  { step: "dry_run", state: "running" },
  { step: "lock", state: "open" },
]);
const proposed = design("proposed");

describe("designSteps", () => {
  it("maps the states of the design to the shared statuses", () => {
    expect(of(draft, "draft", researcher)?.status).toBe("done");
    expect(of(draft, "check", researcher)?.status).toBe("in_progress");
    expect(of(draft, "review", researcher)?.status).toBe("needs_you");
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
    expect(decisionWaits(draft, researcher)).toBe(true);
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

  it("does not count a step a locked plan left out", () => {
    const locked = design("committed");
    expect(designSteps(locked, reader).every((s) => s.status === "done" || s.status === "not_applicable")).toBe(true);
  });
});
