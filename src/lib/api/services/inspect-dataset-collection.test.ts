import { describe, expect, it } from "vitest";

import { type CollectionInspection, collectionReviewSummary } from "./inspect-dataset-collection";

describe("collectionReviewSummary", () => {
  it("counts both endpoints of suggested links and stack groups, not the number of edges", () => {
    const resources = ["orders", "customers", "products", "translations", "extra"].map((name) => ({
      name,
      path: `${name}.csv`,
      format: "csv",
      row_count: 10,
      column_names: ["id"],
    }));
    const link = {
      name: "customers",
      role: "lookup" as const,
      key: "id",
      via: "orders",
      cardinality: null,
      coverage: null,
      unique_on_lookup: null,
      confidence: "high" as const,
      reason: null,
    };
    const inspection: CollectionInspection = {
      resources,
      suggestions: {
        primary: "orders",
        sampled: true,
        resources: [link],
        stacks: [{ head: "products", resources: ["products", "translations"] }],
      },
    };
    expect(collectionReviewSummary(inspection)).toMatchObject({
      links: [link],
      stackLinks: [{ head: "products", member: "translations" }],
      unlinkedCount: 1,
    });
  });

  it("does not count missing endpoints or non-tabular files as linked tables", () => {
    const inspection: CollectionInspection = {
      resources: [
        { name: "one", path: "one.csv", format: "csv", row_count: 1, column_names: [] },
        { name: "notes", path: "notes.txt", format: "txt", row_count: null, column_names: null },
      ],
      suggestions: {
        primary: "one",
        sampled: false,
        stacks: [],
        resources: [
          {
            name: "one",
            role: "lookup",
            key: "id",
            via: "missing",
            cardinality: null,
            coverage: null,
            unique_on_lookup: null,
            confidence: "check",
            reason: null,
          },
        ],
      },
    };
    expect(collectionReviewSummary(inspection)).toMatchObject({ links: [], unlinkedCount: 1 });
  });
});
