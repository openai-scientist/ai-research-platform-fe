import { describe, expect, it } from "vitest";

import type { StudyRecordItem } from "@/lib/api/services/fetch-design";
import type { WorkspaceLinkRecord } from "@/lib/api/services/hsw";

import { type Handed, handedRecords, handFamilies, handOnPlan, isRequested, type RunDesign } from "./hand-on-model";

// the record of design run #001 of the test project
const record = (familyKey: string, objectId: string, version = 1, designVersion = 10) =>
  ({
    kind: "object.committed",
    object_kind: "design.handed",
    object_id: objectId,
    version,
    payload: { data: { family_key: familyKey, members: [{ design_id: familyKey, version: designVersion }] } },
  }) as unknown as StudyRecordItem;

const design = (id: string, lockedAt: string, extra: Partial<RunDesign> = {}): RunDesign => ({
  id,
  title: id,
  status: "committed",
  version: 10,
  familyKey: id,
  lockedAt,
  ...extra,
});

const link = (objectId: string, status: string, requested_at = "2026-12-24T01:00:00Z") =>
  ({
    id: `link-${objectId}`,
    status,
    requested_at,
    items: [{ object_id: objectId, version: 1 }],
  }) as unknown as WorkspaceLinkRecord;

const plan = (
  designs: RunDesign[],
  handed: Handed[],
  links: WorkspaceLinkRecord[],
  runOpen: boolean,
  first?: string,
) => {
  const families = handFamilies(designs, handed, links);
  return handOnPlan({ families, chosen: families.map((f) => f.key), first, runOpen, links });
};

describe("one family", () => {
  const designs = [design("a", "2026-12-24T01:00:00Z")];

  it("hands off, finishes and asks, in one go", () => {
    const next = plan(designs, [], [], true);
    expect(next.handOn.map((f) => f.key)).toEqual(["a"]);
    expect(next.finish).toBe(true);
    expect(next.request?.key).toBe("a");
  });

  it("goes on after the hand-on without repeating it", () => {
    const next = plan(designs, handedRecords([record("a", "o1")]), [], true);
    expect(next.handOn).toEqual([]);
    expect(next.finish).toBe(true);
    expect(next.request?.key).toBe("a");
  });

  it("only asks once the run is finished", () => {
    const next = plan(designs, handedRecords([record("a", "o1")]), [], false);
    expect(next).toMatchObject({ handOn: [], finish: false });
    expect(next.request?.key).toBe("a");
  });

  it("has nothing left once asked, and shows the accepted request", () => {
    const handed = handedRecords([record("a", "o1")]);
    const links = [link("o1", "accepted")];
    expect(plan(designs, handed, links, false).request).toBeNull();
    const [family] = handFamilies(designs, handed, links);
    expect(family.link?.status).toBe("accepted");
    expect(isRequested(family)).toBe(true);
  });

  it("asks again after a rejection", () => {
    const handed = handedRecords([record("a", "o1")]);
    expect(plan(designs, handed, [link("o1", "rejected")], false).request?.key).toBe("a");
  });

  it("hands off again a plan locked anew, and cannot after the run finished", () => {
    const handed = handedRecords([record("a", "o1", 1, 9)]);
    expect(plan(designs, handed, [], true).handOn.map((f) => f.key)).toEqual(["a"]);
    expect(plan(designs, handed, [], false)).toMatchObject({ handOn: [], request: null });
  });

  it("waits for every design of the family to be locked", () => {
    const family = [design("a", "1", { familyKey: "f" }), design("b", "", { familyKey: "f", status: "draft" })];
    expect(plan(family, [], [], true)).toMatchObject({ handOn: [], finish: false, request: null });
  });
});

describe("several families", () => {
  const designs = [design("late", "2026-12-24T02:00:00Z"), design("early", "2026-12-24T01:00:00Z")];

  it("hands every chosen one on before finishing, and asks for the one locked first", () => {
    const next = plan(designs, [], [], true);
    expect(next.handOn.map((f) => f.key)).toEqual(["early", "late"]);
    expect(next.request?.key).toBe("early");
  });

  it("asks for the one the person picked", () => {
    expect(plan(designs, [], [], true, "late").request?.key).toBe("late");
  });

  const handed = handedRecords([record("early", "o1"), record("late", "o2")]);

  it("asks for nothing while a request is open", () => {
    for (const status of ["submitted", "changes_requested", "approved"])
      expect(plan(designs, handed, [link("o1", status)], false).request).toBeNull();
  });

  it("asks for the next once the open one is accepted", () => {
    expect(plan(designs, handed, [link("o1", "accepted")], false).request?.key).toBe("late");
  });
});
