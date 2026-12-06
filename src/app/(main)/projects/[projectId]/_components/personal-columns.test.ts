import { describe, expect, it } from "vitest";

import type { PersonalColumn } from "@/lib/api/services/fetch-datasets";

import { pendingChanges, unconfirmedCount } from "./personal-columns";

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
  });
});
