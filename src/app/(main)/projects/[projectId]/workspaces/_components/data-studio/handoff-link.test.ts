import { describe, expect, it } from "vitest";

import type { WorkspaceLinkRecord, WorkspaceLinkStatus } from "@/lib/api/services/hsw";

import {
  focusTargetId,
  handoffLabel,
  handoffView,
  isMyLink,
  isOwnOrUnknown,
  linkForTarget,
  runLink,
  shownLink,
} from "./handoff-link";

const researcher = { userId: "res", canManage: false, canWrite: true, otherManagers: true };
const manager = { userId: "pm", canManage: true, canWrite: true, otherManagers: false };
const second = { ...manager, otherManagers: true };
const other = { userId: "other", canManage: false, canWrite: true, otherManagers: true };

const link = (status: WorkspaceLinkStatus, requestedBy = "res", target = "h1", id = status): WorkspaceLinkRecord => ({
  id,
  version: 1,
  status,
  requested_by: requestedBy,
  source: { run_id: "run" },
  target: { workspace_id: target },
});

describe("handoffView", () => {
  it.each([
    ["no link, Researcher", undefined, researcher, "none", ["request"]],
    ["no link, Project Manager", undefined, manager, "none", ["self_approve"]],
    ["submitted, requester", link("submitted"), researcher, "submitted", ["withdraw"]],
    ["submitted, another Researcher", link("submitted"), other, "submitted", []],
    ["submitted, Project Manager", link("submitted"), manager, "submitted", ["approve", "request_changes", "reject"]],
    [
      "own submitted, Project Manager",
      link("submitted", "pm"),
      manager,
      "submitted",
      ["approve", "request_changes", "reject"],
    ],
    ["no link, one of two Project Managers", undefined, second, "none", ["request"]],
    ["own submitted, one of two Project Managers", link("submitted", "pm"), second, "submitted", ["withdraw"]],
    [
      "submitted, one of two Project Managers",
      link("submitted"),
      second,
      "submitted",
      ["approve", "request_changes", "reject"],
    ],
    [
      "changes requested, requester",
      link("changes_requested"),
      researcher,
      "changes_requested",
      ["revise", "withdraw"],
    ],
    ["changes requested, Project Manager", link("changes_requested"), manager, "changes_requested", ["close"]],
    ["approved, requester", link("approved"), researcher, "approved", ["accept", "decline"]],
    ["approved, Project Manager", link("approved"), manager, "approved", ["close"]],
    ["approved, another Researcher", link("approved"), other, "approved", []],
    ["accepted, requester", link("accepted"), researcher, "accepted", []],
    ["rejected, Researcher", link("rejected"), researcher, "rejected", ["request"]],
    ["declined, another Researcher", link("declined"), other, "declined", ["request"]],
    ["withdrawn, Project Manager", link("withdrawn"), manager, "withdrawn", ["self_approve"]],
  ] as const)("%s", (_, current, viewer, state, actions) => {
    expect(handoffView(current, viewer)).toEqual({ state, actions });
  });

  it("does not ask who turned a request down to approve it, but still lets another ask", () => {
    const refused = { ...link("rejected"), decision: { decision: "reject" as const, by: "pm" } };
    expect(handoffView(refused, manager)).toEqual({ state: "rejected", actions: [] });
    expect(handoffView(refused, researcher)).toEqual({ state: "rejected", actions: ["request"] });
    expect(handoffView({ ...refused, requested_by: "pm" }, manager).actions).toEqual(["self_approve"]);
  });

  it("offers a reader nothing", () => {
    expect(handoffView(undefined, { ...researcher, canWrite: false }).actions).toEqual([]);
    expect(handoffView(link("approved"), { ...researcher, canWrite: false }).actions).toEqual([]);
  });

  it("does not count a link whose publication was replaced", () => {
    expect(handoffView(link("accepted"), researcher, true)).toEqual({ state: "replaced", actions: [] });
    expect(handoffView(link("approved"), researcher, true)).toEqual({ state: "replaced", actions: ["withdraw"] });
    expect(handoffView(link("approved"), manager, true)).toEqual({ state: "replaced", actions: ["close"] });
  });
});

describe("per target state", () => {
  it("does not mark another Hypothesis workspace accepted", () => {
    const links = [link("accepted", "res", "h1")];
    expect(runLink(links, "run", ["h1", "h2"])?.status).toBe("accepted");
    expect(linkForTarget(links, "run", "h2")).toBeUndefined();
    expect(runLink(links, "run", ["h2"])).toBeUndefined();
  });

  it("shows the target with an open request first, and the open link before a closed one", () => {
    const links = [link("rejected", "res", "h2", "old" as WorkspaceLinkStatus), link("submitted", "res", "h2")];
    expect(focusTargetId(links, "run", ["h1", "h2"])).toBe("h2");
    expect(linkForTarget(links, "run", "h2")?.status).toBe("submitted");
  });
});

describe("Mine", () => {
  it("counts submitted links for a Project Manager and answers for the requester", () => {
    expect(isMyLink(link("submitted"), manager)).toBe(true);
    expect(isMyLink(link("submitted"), researcher)).toBe(false);
    expect(isMyLink(link("submitted", "pm"), second)).toBe(false);
    expect(isMyLink(link("submitted"), second)).toBe(true);
    expect(isMyLink(link("changes_requested"), researcher)).toBe(true);
    expect(isMyLink(link("approved"), researcher)).toBe(true);
    expect(isMyLink(link("approved"), manager)).toBe(false);
  });

  it("treats a run with no known starter as everyone's", () => {
    expect(isOwnOrUnknown(null, researcher)).toBe(true);
    expect(isOwnOrUnknown("res", researcher)).toBe(true);
    expect(isOwnOrUnknown("other", researcher)).toBe(false);
  });
});

describe("handoffLabel", () => {
  it("tells the person it waits for that it is their turn, and the others whom it waits for", () => {
    expect(handoffLabel("submitted", link("submitted"), manager)).toBe("Waiting for you");
    expect(handoffLabel("submitted", link("submitted"), researcher)).toBe("Waiting for Project Manager");
    expect(handoffLabel("approved", link("approved"), researcher)).toBe("Waiting for you to accept");
    expect(handoffLabel("approved", link("approved"), manager)).toBe("Waiting to accept");
    expect(handoffLabel("replaced", link("submitted"), manager)).toBe("Publication replaced");
    expect(handoffLabel("none", undefined, manager)).toBe("Not requested");
  });
});

describe("shownLink", () => {
  const links = [link("rejected"), link("accepted")];

  it("shows the request that was opened, as history once a later one took its place", () => {
    expect(shownLink(links, "run", "h1", "rejected")).toEqual({ link: links[0], past: true });
    expect(runLink(links, "run", ["h1"], "rejected")?.status).toBe("rejected");
  });

  it("keeps a turned down request open to ask again when another plan of the run was accepted", () => {
    const of = (status: WorkspaceLinkStatus, object: string) => ({
      ...link(status),
      items: [{ object_id: object, version: 1 }],
    });
    const two = [of("withdrawn", "b"), of("accepted", "a")];
    expect(shownLink(two, "run", "h1", "withdrawn").past).toBe(false);
    expect(shownLink([of("withdrawn", "a"), of("accepted", "a")], "run", "h1", "withdrawn").past).toBe(true);
    expect(shownLink([...two, of("submitted", "c")], "run", "h1", "withdrawn").past).toBe(true);
  });

  it("shows where the run stands when no request, the current one or an unknown one is named", () => {
    for (const id of [undefined, "accepted", "gone"]) {
      expect(shownLink(links, "run", "h1", id)).toEqual({ link: links[1], past: false });
    }
  });
});
