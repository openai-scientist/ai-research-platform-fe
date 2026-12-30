import { describe, expect, it } from "vitest";

import { addedColumns, cardSchema, publishedVersionOf } from "./card-schema";

const schema = (names: string[]) => ({
  dataset_version_id: "v",
  rows: 10,
  column_count: names.length,
  columns: names.map((name) => ({ name, type: "string" })),
});
const flag = { state: "approved" as const, columns: ["order_id", "late_flag"] };

describe("the columns a Data Card shows", () => {
  it("are the published table's once the run published one", () => {
    const published = schema(["order_id", "late_flag", "other"]);
    expect(cardSchema(schema(["order_id"]), published, [flag])).toBe(published);
  });

  it("include what approved steps add, before publication", () => {
    const card = cardSchema(schema(["order_id"]), undefined, [flag, { state: "proposed", columns: ["maybe"] }]);
    expect(card?.columns.map((column) => column.name)).toEqual(["order_id", "late_flag"]);
    expect(card?.column_count).toBe(2);
  });

  it("are the opened table's when no step adds a column", () => {
    const opened = schema(["order_id"]);
    expect(cardSchema(opened, undefined, [])).toBe(opened);
    expect(addedColumns(undefined, [flag])).toEqual([]);
  });

  it("follow the last version the run published", () => {
    expect(publishedVersionOf({ outputs: { published_datasets: [{ version_id: "a" }, { version_id: "b" }] } })).toBe(
      "b",
    );
    expect(publishedVersionOf({ outputs: null })).toBeNull();
  });
});
