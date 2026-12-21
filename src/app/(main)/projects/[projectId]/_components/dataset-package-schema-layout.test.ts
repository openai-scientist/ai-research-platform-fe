import { describe, expect, it } from "vitest";

import { buildRelationDiagramModel, type PackageRelationSuggestion } from "@/lib/api/services/dataset-package-schemas";

import {
  buildSchemaDiagramLayout,
  formatJoinKeyPair,
  type SchemaBox,
  shouldShowPackageSchemaDiagram,
  wrapTableLabel,
} from "./dataset-package-schema-layout";

function boxesOverlap(a: SchemaBox, b: SchemaBox): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

describe("formatJoinKeyPair", () => {
  it("shows a single column name when both sides use the same name", () => {
    expect(formatJoinKeyPair("patient_id")).toBe("patient_id");
    expect(formatJoinKeyPair("patient_id", "patient_id")).toBe("patient_id");
    expect(formatJoinKeyPair("patient_id -> patient_id")).toBe("patient_id");
  });

  it("shows `a → b` when the two sides differ", () => {
    expect(formatJoinKeyPair("order_customer_id", "customer_id")).toBe("order_customer_id → customer_id");
    expect(formatJoinKeyPair("zip_prefix -> geolocation_zip_code_prefix")).toBe(
      "zip_prefix → geolocation_zip_code_prefix",
    );
  });

  it("returns a fallback label when no key is provided", () => {
    expect(formatJoinKeyPair(null)).toBe("key not set");
    expect(formatJoinKeyPair("   ")).toBe("key not set");
  });
});

describe("shouldShowPackageSchemaDiagram", () => {
  it("hides the diagram when only the primary table is in the combination (with or without reference files)", () => {
    expect(shouldShowPackageSchemaDiagram([{ role: "primary" }])).toBe(false);
    expect(shouldShowPackageSchemaDiagram([{ role: "primary" }, { role: "aside" }])).toBe(false);
    expect(shouldShowPackageSchemaDiagram([{ role: "aside" }])).toBe(false);
    expect(shouldShowPackageSchemaDiagram([{ role: "primary" }, { role: "lookup" }], { status: "unconfigured" })).toBe(
      false,
    );
  });

  it("shows the diagram when there is a primary table plus at least one lookup or stack", () => {
    expect(shouldShowPackageSchemaDiagram([{ role: "primary" }, { role: "lookup" }])).toBe(true);
    expect(shouldShowPackageSchemaDiagram([{ role: "primary" }, { role: "stack" }])).toBe(true);
    expect(
      shouldShowPackageSchemaDiagram([{ role: "primary" }, { role: "lookup" }, { role: "aside" }], { status: "ok" }),
    ).toBe(true);
  });
});

describe("wrapTableLabel", () => {
  it("keeps short names on one line and wraps long snake_case names cleanly onto two lines", () => {
    expect(wrapTableLabel("customers")).toEqual(["customers"]);
    expect(wrapTableLabel("olist_order_items_dataset", 17)).toEqual(["olist_order_items", "dataset"]);
    const wrapped = wrapTableLabel("extremely_long_table_name_that_exceeds_two_lines", 16);
    expect(wrapped).toHaveLength(2);
    expect(wrapped[1].endsWith("…")).toBe(true);
  });
});

describe("buildSchemaDiagramLayout", () => {
  const commerceResources = [
    {
      name: "orders",
      filename: "orders.csv",
      format: "csv",
      role: "primary" as const,
      key: null,
      row_count: 100,
      column_names: ["order_id", "customer_id", "amount"],
    },
    {
      name: "orders-feb",
      filename: "orders_feb.csv",
      format: "csv",
      role: "stack" as const,
      key: null,
      row_count: 80,
      column_names: ["order_id", "customer_id", "amount"],
    },
    {
      name: "orders-mar",
      filename: "orders_mar.csv",
      format: "csv",
      role: "stack" as const,
      key: null,
      row_count: 90,
      column_names: ["order_id", "customer_id", "amount"],
    },
    {
      name: "customers",
      filename: "customers.csv",
      format: "csv",
      role: "lookup" as const,
      key: "customer_id",
      row_count: 40,
      column_names: ["customer_id", "segment", "region_id"],
    },
    {
      name: "regions",
      filename: "regions.csv",
      format: "csv",
      role: "lookup" as const,
      key: "region_id",
      row_count: 5,
      column_names: ["region_id", "region_name"],
    },
    {
      name: "order-notes",
      filename: "order_notes.csv",
      format: "csv",
      role: "lookup" as const,
      key: "order_id",
      row_count: 100,
      column_names: ["order_id", "priority"],
    },
    {
      name: "data-dictionary",
      filename: "data_dictionary.csv",
      format: "csv",
      role: "aside" as const,
      key: null,
      row_count: 12,
      column_names: ["column", "description"],
    },
  ];

  it("places primary in the centre, lookups on balanced wings with straight key-labelled arrows, stacks underneath labelled 'more rows', and keeps references out of SVG nodes", () => {
    const model = buildRelationDiagramModel(commerceResources);
    const layout = buildSchemaDiagramLayout(model, { orientation: "horizontal" });

    // Deterministic output across invocations
    expect(layout).toEqual(buildSchemaDiagramLayout(model, { orientation: "horizontal" }));

    // 6 combined tables in SVG; data_dictionary stays out of the SVG nodes (rendered as chip below)
    expect(layout.nodes).toHaveLength(6);
    expect(layout.nodes.find((n) => n.name === "data-dictionary")).toBeUndefined();

    const byName = new Map(layout.nodes.map((n) => [n.name, n]));
    const primary = byName.get("orders");
    const customers = byName.get("customers");
    const regions = byName.get("regions");
    const notes = byName.get("order-notes");
    const feb = byName.get("orders-feb");
    const mar = byName.get("orders-mar");

    expect(primary).toBeDefined();
    expect(customers).toBeDefined();
    expect(regions).toBeDefined();
    expect(notes).toBeDefined();
    expect(feb).toBeDefined();
    expect(mar).toBeDefined();

    if (primary && customers && regions && notes && feb && mar) {
      // Primary sits between left wing (customers + chained regions) and right wing (order-notes)
      expect(regions.cx).toBeLessThan(customers.cx);
      expect(customers.cx).toBeLessThan(primary.cx);
      expect(primary.cx).toBeLessThan(notes.cx);

      // Stacked files sit inside the "more rows" group strictly under the primary table
      expect(layout.stackGroup).not.toBeNull();
      expect(layout.stackGroup?.label).toBe("more rows");
      expect(layout.stackGroup?.box.y).toBeGreaterThan(primary.hitBox.y + primary.hitBox.height);
      expect(feb.cy).toBeGreaterThan(primary.cy);
      expect(mar.cy).toBeGreaterThan(primary.cy);

      // Distinct colors for primary vs lookup tables
      expect(new Set([primary.color, customers.color, regions.color, notes.color]).size).toBe(4);
    }

    // No two node hit boxes overlap
    for (let i = 0; i < layout.nodes.length; i++) {
      for (let j = i + 1; j < layout.nodes.length; j++) {
        expect(boxesOverlap(layout.nodes[i].hitBox, layout.nodes[j].hitBox)).toBe(false);
      }
    }

    // Straight 2-point arrows labelled by key column + "more rows" stack arrow
    const lookupEdges = layout.edges.filter((e) => e.kind === "lookup");
    expect(lookupEdges).toHaveLength(3);
    for (const edge of lookupEdges) {
      expect(edge.points).toHaveLength(2);
    }
    expect(lookupEdges.map((e) => ({ from: e.fromName, to: e.toName, label: e.label }))).toEqual(
      expect.arrayContaining([
        { from: "customers", to: "orders", label: "customer_id" },
        { from: "regions", to: "customers", label: "region_id" },
        { from: "order-notes", to: "orders", label: "order_id" },
      ]),
    );
    expect(layout.edges.find((e) => e.kind === "stack")?.label).toBe("more rows");

    // Accessible aria-label + visually hidden relations list cover lookups, stacks, and references
    expect(layout.ariaLabel).toContain("Main table orders");
    expect(layout.ariaLabel).toContain("3 lookup tables");
    expect(layout.ariaLabel).toContain("2 stacked files");
    expect(layout.ariaLabel).toContain("1 reference file");
    expect(layout.relations.some((r) => r.kind === "reference" && r.resourceName === "data-dictionary")).toBe(true);
  });

  it("produces a compact phone-readable vertical layout with zero overlapping nodes", () => {
    const model = buildRelationDiagramModel(commerceResources);
    const layout = buildSchemaDiagramLayout(model, { orientation: "vertical" });

    expect(layout.orientation).toBe("vertical");
    expect(layout.width).toBeLessThanOrEqual(360);
    expect(layout.nodes).toHaveLength(6);
    expect(layout.stackGroup?.label).toBe("more rows");

    const primary = layout.nodes.find((n) => n.name === "orders");
    const customers = layout.nodes.find((n) => n.name === "customers");
    const regions = layout.nodes.find((n) => n.name === "regions");
    expect(primary).toBeDefined();
    expect(customers).toBeDefined();
    expect(regions).toBeDefined();
    if (primary && customers && regions) {
      expect(customers.cy).toBeGreaterThan(primary.cy);
      expect(regions.cy).toBeGreaterThan(customers.cy);
    }

    for (let i = 0; i < layout.nodes.length; i++) {
      for (let j = i + 1; j < layout.nodes.length; j++) {
        expect(boxesOverlap(layout.nodes[i].hitBox, layout.nodes[j].hitBox)).toBe(false);
      }
    }
  });

  it("hides unapplied check-level suggestions in read-only mode and includes them when includeSuggestions is true", () => {
    const resources = [
      {
        name: "orders",
        format: "csv",
        role: "primary" as const,
        key: null,
        row_count: 100,
        column_names: ["order_id", "seller_id"],
      },
      {
        name: "sellers",
        format: "csv",
        role: "aside" as const,
        key: null,
        row_count: 10,
        column_names: ["seller_id", "seller_name"],
      },
    ];
    const suggestion: PackageRelationSuggestion = {
      primary: "orders",
      resources: [
        {
          name: "orders",
          role: "primary",
          key: null,
          via: null,
          cardinality: null,
          coverage: null,
          unique_on_lookup: null,
          confidence: "none",
          reason: null,
        },
        {
          name: "sellers",
          role: "aside",
          key: "seller_id",
          via: "orders",
          cardinality: "many-to-one",
          coverage: 0.9,
          unique_on_lookup: true,
          confidence: "check",
          reason: "Needs review",
        },
      ],
      stacks: [],
      sampled: false,
    };

    const model = buildRelationDiagramModel(resources, suggestion);
    const readOnly = buildSchemaDiagramLayout(model, { includeSuggestions: false });
    expect(readOnly.nodes.map((n) => n.name)).toEqual(["orders"]);
    expect(readOnly.edges).toHaveLength(0);

    const editable = buildSchemaDiagramLayout(model, { includeSuggestions: true });
    expect(editable.nodes.map((n) => n.name)).toEqual(["orders", "sellers"]);
    expect(editable.edges).toHaveLength(1);
    expect(editable.edges[0]).toMatchObject({
      fromName: "sellers",
      toName: "orders",
      label: "seller_id",
      suggested: true,
    });
  });

  it("handles an empty or primary-less model without throwing", () => {
    const emptyModel = buildRelationDiagramModel([]);
    const layout = buildSchemaDiagramLayout(emptyModel);
    expect(layout.nodes).toEqual([]);
    expect(layout.edges).toEqual([]);
    expect(layout.stackGroup).toBeNull();
  });
});
