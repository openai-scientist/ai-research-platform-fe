import { describe, expect, it } from "vitest";

import type { DesignListItem } from "@/lib/api/services/fetch-design";

import { currentStage, STAGE_TONE, stagesOf } from "./design-hub-status";
import type { Viewer } from "./design-steps";

const design = (status: DesignListItem["status"], steps: DesignListItem["steps"]) =>
  ({ status, steps }) as unknown as DesignListItem;

const researcher: Viewer = { canEdit: true, canManage: false, closed: false };
const manager: Viewer = { canEdit: false, canManage: true, closed: false };
const finished: Viewer = { canEdit: false, canManage: false, closed: true };

const words = (d: DesignListItem, viewer: Viewer) => stagesOf(d, viewer).map((s) => STAGE_TONE[s.state].word);

const draft = design("draft", ["done", "open", "waiting", "waiting"]);
const proposed = design("proposed", ["done", "done", "open", "done"]);

describe("stagesOf", () => {
  it("asks only someone who can act", () => {
    expect(words(draft, researcher)).toEqual(["Needs you", "Upcoming", "Upcoming"]);
    expect(words(draft, manager)[0]).toBe("Not done");
    expect(words(draft, finished)[0]).toBe("Not done");
  });

  it("says who the approval waits for", () => {
    expect(words(proposed, manager)[2]).toBe("Needs you");
    expect(words(proposed, researcher)[2]).toBe("Waiting for PM");
    expect(words(proposed, finished)[2]).toBe("Not done");
  });
});

describe("currentStage", () => {
  it("stands at the last stage once the design waits for approval", () => {
    expect(currentStage(stagesOf(proposed, researcher), "proposed")).toBe(2);
    expect(currentStage(stagesOf(draft, researcher), "draft")).toBe(0);
  });
});
