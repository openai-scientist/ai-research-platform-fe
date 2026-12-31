import { describe, expect, it } from "vitest";

import type { PersonalColumn } from "@/lib/api/services/fetch-datasets";

import { columnsToSave, pendingChanges, unconfirmedCount } from "./personal-columns";

const column = (name: string, personal: boolean, source: PersonalColumn["source"]): PersonalColumn => ({
  column: name,
  personal,
  source,
  decided_by_user_id: null,
  decided_at: null,
});

const columns = [column("name", true, "detected"), column("city", false, "detected"), column("id", true, "confirmed")];

describe("personal column edits", () => {
  it("sends only the columns whose answer changed", () => {
    expect(pendingChanges(columns, { name: true, city: true, id: false })).toEqual([
      { column: "city", personal: true },
      { column: "id", personal: false },
    ]);
  });

  it("sends nothing when nothing changed", () => {
    expect(pendingChanges(columns, {})).toEqual([]);
  });

  it("counts the columns nobody confirmed", () => {
    expect(unconfirmedCount(columns)).toBe(2);
    expect(unconfirmedCount([column("score", false, "unread")])).toBe(1);
  });

  it("confirms the columns nobody read yet along with a change, as they are shown", () => {
    const list = [column("student_id", true, "unread"), column("score", false, "unread"), columns[2]];
    expect(columnsToSave(list, {})).toEqual([
      { column: "student_id", personal: true },
      { column: "score", personal: false },
    ]);
    expect(columnsToSave(list, { score: true, id: false })).toEqual([
      { column: "student_id", personal: true },
      { column: "score", personal: true },
      { column: "id", personal: false },
    ]);
  });
});
