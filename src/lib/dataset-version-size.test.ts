import { describe, expect, it } from "vitest";

import { versionShape } from "./dataset-version-size";

describe("versionShape", () => {
  it("counts the rows and columns of one table", () => {
    expect(versionShape({ size_bytes: 1, row_count: 1423, column_names: ["a"] })).toBe("1,423 rows · 1 column");
  });

  it("counts the tables that are not joined instead of saying 0 rows", () => {
    const version = { size_bytes: 1, row_count: 0, column_names: [], layout: "package", resource_count: 2 };
    expect(versionShape(version)).toBe("2 tables");
    expect(versionShape({ ...version, resource_count: null })).toBe("Several tables");
    expect(versionShape({ ...version, row_count: 20, table_columns: 4 })).toBe("20 rows · 4 columns");
  });
});
