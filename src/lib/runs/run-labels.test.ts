import { afterEach, describe, expect, it, vi } from "vitest";

import { isRunOnScreen, viewRun } from "./viewed-run";
import { waitingLabel } from "./waiting-label";

describe("waitingLabel", () => {
  it("says whose turn it is", () => {
    expect(waitingLabel(true, "Linh")).toBe("Waiting for you");
    expect(waitingLabel(false, "Linh")).toBe("Waiting for Linh");
    expect(waitingLabel(false)).toBe("Waiting");
  });
});

describe("the run on screen", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is the last one opened, while the page is visible", () => {
    const page = { visibilityState: "visible" };
    vi.stubGlobal("document", page);
    const leaveFirst = viewRun("a");
    const leaveSecond = viewRun("b");
    // the first page's clean-up comes late: it must not forget the second
    leaveFirst();
    expect([isRunOnScreen("a"), isRunOnScreen("b"), isRunOnScreen(null)]).toEqual([false, true, false]);
    page.visibilityState = "hidden";
    expect(isRunOnScreen("b")).toBe(false);
    leaveSecond();
    page.visibilityState = "visible";
    expect(isRunOnScreen("b")).toBe(false);
  });
});
