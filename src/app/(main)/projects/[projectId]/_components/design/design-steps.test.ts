import { describe, expect, it } from "vitest";

import type { Design } from "@/lib/api/services/fetch-design";

import { decisionWaits, designSteps, nextStop, stepTurn, type Viewer } from "./design-steps";

const design = (status: Design["status"], steps: { step: string; state: string }[] = []) =>
  ({ status, steps, protocol: {}, plan_hash: "a", reviews: { plan: { plan_hash: "a" } } }) as unknown as Design;

const researcher: Viewer = { canEdit: true, canManage: false, closed: false };
const manager: Viewer = { canEdit: false, canManage: true, closed: false };
const reader: Viewer = { canEdit: false, canManage: false, closed: false };
const finished: Viewer = { canEdit: false, canManage: false, closed: true };

const of = (d: Design, key: string, viewer: Viewer) => designSteps(d, viewer).find((s) => s.key === key);

const draft = design("draft", [
  { step: "S8", state: "running" },
  { step: "S9", state: "open" },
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
