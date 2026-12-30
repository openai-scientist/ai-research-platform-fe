import { describe, expect, it } from "vitest";

import type { StudyRecordItem } from "@/lib/api/services/fetch-design";
import type { WorkspaceLinkRecord } from "@/lib/api/services/hsw";

import {
  type Handed,
  handedRecords,
  handFamilies,
  handOnPlan,
  isRequested,
  type RunDesign,
  requestForDesign,
} from "./hand-on-model";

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

const plan = (designs: RunDesign[], handed: Handed[], links: WorkspaceLinkRecord[], runOpen: boolean) => {
  const families = handFamilies(designs, handed, links);
  return handOnPlan({ families, chosen: families.map((f) => f.key), runOpen, links });
};

describe("one family", () => {
  const designs = [design("a", "2026-12-24T01:00:00Z")];

  it("hands off, finishes and asks, in one go", () => {
    const next = plan(designs, [], [], true);
    expect(next.handOn.map((f) => f.key)).toEqual(["a"]);
    expect(next.finish).toBe(true);
    expect(next.requests[0]?.key).toBe("a");
  });

  it("goes on after the hand-on without repeating it", () => {
    const next = plan(designs, handedRecords([record("a", "o1")]), [], true);
    expect(next.handOn).toEqual([]);
    expect(next.finish).toBe(true);
    expect(next.requests[0]?.key).toBe("a");
  });

  it("only asks once the run is finished", () => {
    const next = plan(designs, handedRecords([record("a", "o1")]), [], false);
    expect(next).toMatchObject({ handOn: [], finish: false });
    expect(next.requests[0]?.key).toBe("a");
  });

  it("has nothing left once asked, and shows the accepted request", () => {
    const handed = handedRecords([record("a", "o1")]);
    const links = [link("o1", "accepted")];
    expect(plan(designs, handed, links, false).requests).toEqual([]);
    const [family] = handFamilies(designs, handed, links);
    expect(family.link?.status).toBe("accepted");
    expect(isRequested(family)).toBe(true);
  });

  it("stays with Execution when a later request for the same plan was withdrawn", () => {
    const handed = handedRecords([record("a", "o1")]);
    const links = [link("o1", "withdrawn", "2026-12-27T01:00:00Z"), link("o1", "accepted")];
    expect(handFamilies(designs, handed, links)[0].link?.status).toBe("accepted");
    expect(plan(designs, handed, links, false).requests).toEqual([]);
  });

  it("asks again after a rejection", () => {
    const handed = handedRecords([record("a", "o1")]);
    expect(plan(designs, handed, [link("o1", "rejected")], false).requests[0]?.key).toBe("a");
  });

  it("hands off again a plan locked anew, and cannot after the run finished", () => {
    const handed = handedRecords([record("a", "o1", 1, 9)]);
    expect(plan(designs, handed, [], true).handOn.map((f) => f.key)).toEqual(["a"]);
    expect(plan(designs, handed, [], false)).toMatchObject({ handOn: [], requests: [] });
  });

  it("waits for every design of the family to be locked", () => {
    const family = [design("a", "1", { familyKey: "f" }), design("b", "", { familyKey: "f", status: "draft" })];
    expect(plan(family, [], [], true)).toMatchObject({ handOn: [], finish: false, requests: [] });
  });
});

describe("several families", () => {
  const designs = [design("late", "2026-12-24T02:00:00Z"), design("early", "2026-12-24T01:00:00Z")];

  it("hands every chosen one on before finishing, and sends them in the order they were locked", () => {
    const next = plan(designs, [], [], true);
    expect(next.handOn.map((f) => f.key)).toEqual(["early", "late"]);
    expect(next.requests[0]?.key).toBe("early");
  });

  const handed = handedRecords([record("early", "o1"), record("late", "o2")]);

  it("asks for nothing while a request is open", () => {
    for (const status of ["submitted", "changes_requested", "approved"])
      expect(plan(designs, handed, [link("o1", status)], false).requests).toEqual([]);
  });

  it("asks for the next once the open one is accepted", () => {
    expect(plan(designs, handed, [link("o1", "accepted")], false).requests[0]?.key).toBe("late");
  });
});

describe("the request of one design in the list", () => {
  const sent = (status: string, hash: string, requested_at: string) =>
    ({
      id: `${status}-${hash}`,
      status,
      requested_at,
      source: { run_id: "run" },
      items: [{ object_id: hash, version: 1, preview: { members: [{ lock_hash: hash }] } }],
    }) as unknown as WorkspaceLinkRecord;
  const links = [
    sent("withdrawn", "a", "2026-12-27T03:00:00Z"),
    sent("accepted", "a", "2026-12-26T03:00:00Z"),
    sent("withdrawn", "b", "2026-12-27T04:00:00Z"),
  ];

  it("is the accepted one, whatever was withdrawn later or for another design", () => {
    expect(requestForDesign("run", "a", links)?.status).toBe("accepted");
    expect(requestForDesign("run", "b", links)?.status).toBe("withdrawn");
    expect(requestForDesign("run", "c", links)).toBeNull();
    expect(requestForDesign("other", "a", links)).toBeNull();
  });
});
