import { describe, expect, it } from "vitest";

import {
  applySinglePrimaryRole,
  buildRelationDiagramModel,
  type PackageRelationSuggestion,
} from "@/lib/api/services/dataset-package-schemas";

import {
  buildRelationFlowLayout,
  computeRanksepForLabels,
  estimateEdgeLabelWidth,
  type RelationFlowNode,
  resourceNodeId,
  stackGroupNodeId,
} from "./dataset-package-relations-layout";

function absoluteBox(node: RelationFlowNode, allNodes: readonly RelationFlowNode[]) {
  const parent = node.parentId ? allNodes.find((item) => item.id === node.parentId) : undefined;
  const x = node.position.x + (parent?.position.x ?? 0);
  const y = node.position.y + (parent?.position.y ?? 0);
  return {
    x,
    y,
    width: node.width ?? 0,
    height: node.height ?? 0,
  };
}

function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

describe("buildRelationFlowLayout (React Flow + Dagre)", () => {
  it("lays out Olist star-and-chain with primary in the middle, outward chains, provider-directed edges, and MiniMap", () => {
    const resources = [
      {
        name: "olist-order-items-dataset",
        format: "csv",
        role: "primary" as const,
        key: null,
        row_count: 112650,
        column_names: ["order_id", "product_id", "seller_id", "price"],
      },
      {
        name: "olist-orders-dataset",
        format: "csv",
        role: "lookup" as const,
        key: "order_id",
        row_count: 99441,
        column_names: ["order_id", "customer_id", "order_status"],
      },
      {
        name: "olist-customers-dataset",
        format: "csv",
        role: "lookup" as const,
        key: "customer_id",
        row_count: 99441,
        column_names: ["customer_id", "customer_city"],
      },
      {
        name: "olist-products-dataset",
        format: "csv",
        role: "lookup" as const,
        key: "product_id",
        row_count: 32951,
        column_names: ["product_id", "product_category_name"],
      },
      {
        name: "product-category-name-translation",
        format: "csv",
        role: "lookup" as const,
        key: "product_category_name",
        row_count: 71,
        column_names: ["product_category_name", "product_category_name_english"],
      },
      {
        name: "olist-sellers-dataset",
        format: "csv",
        role: "lookup" as const,
        key: "seller_id",
        row_count: 3095,
        column_names: ["seller_id", "seller_state"],
      },
      {
        name: "olist-geolocation-dataset",
        format: "csv",
        role: "aside" as const,
        key: null,
        row_count: 1000163,
        column_names: ["geolocation_zip_code_prefix", "lat", "lng"],
      },
      {
        name: "olist-order-payments-dataset",
        format: "csv",
        role: "aside" as const,
        key: null,
        row_count: 103886,
        column_names: ["order_id", "payment_type"],
      },
      {
        name: "olist-order-reviews-dataset",
        format: "csv",
        role: "aside" as const,
        key: null,
        row_count: 99224,
        column_names: ["order_id", "review_score"],
      },
    ];

    const suggestion: PackageRelationSuggestion = {
      primary: "olist-order-items-dataset",
      resources: [
        {
          name: "olist-order-items-dataset",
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
          name: "olist-orders-dataset",
          role: "lookup",
          key: "order_id",
          via: "olist-order-items-dataset",
          cardinality: "many-to-one",
          coverage: 1,
          unique_on_lookup: true,
          confidence: "high",
          reason: null,
        },
        {
          name: "olist-customers-dataset",
          role: "lookup",
          key: "customer_id",
          via: "olist-orders-dataset",
          cardinality: "many-to-one",
          coverage: 1,
          unique_on_lookup: true,
          confidence: "high",
          reason: null,
        },
        {
          name: "olist-products-dataset",
          role: "lookup",
          key: "product_id",
          via: "olist-order-items-dataset",
          cardinality: "many-to-one",
          coverage: 1,
          unique_on_lookup: true,
          confidence: "high",
          reason: null,
        },
        {
          name: "product-category-name-translation",
          role: "lookup",
          key: "product_category_name",
          via: "olist-products-dataset",
          cardinality: "many-to-one",
          coverage: 0.99,
          unique_on_lookup: true,
          confidence: "high",
          reason: null,
        },
        {
          name: "olist-sellers-dataset",
          role: "lookup",
          key: "seller_id",
          via: "olist-order-items-dataset",
          cardinality: "many-to-one",
          coverage: 1,
          unique_on_lookup: true,
          confidence: "high",
          reason: null,
        },
        {
          name: "olist-geolocation-dataset",
          role: "aside",
          key: null,
          via: null,
          cardinality: null,
          coverage: null,
          unique_on_lookup: null,
          confidence: "none",
          reason: "No sufficiently matching shared key with the combined table was found",
        },
        {
          name: "olist-order-payments-dataset",
          role: "aside",
          key: "order_id",
          via: "olist-order-items-dataset",
          cardinality: "one-to-many",
          coverage: 1,
          unique_on_lookup: false,
          confidence: "none",
          reason: "order_id repeats in olist-order-payments-dataset",
        },
        {
          name: "olist-order-reviews-dataset",
          role: "aside",
          key: "order_id",
          via: "olist-order-items-dataset",
          cardinality: "one-to-many",
          coverage: 0.99,
          unique_on_lookup: false,
          confidence: "none",
          reason: "order_id repeats in olist-order-reviews-dataset",
        },
      ],
      stacks: [],
      sampled: true,
    };

    const model = buildRelationDiagramModel(resources, suggestion);
    const layout = buildRelationFlowLayout(model);

    // 6 joined tables on canvas; 3 aside files stay out of the canvas (below in "Kept, not joined").
    expect(layout.nodes).toHaveLength(6);
    expect(layout.edges).toHaveLength(5);
    expect(layout.showMiniMap).toBe(true);
    expect(layout.canvasHeight).toBeGreaterThanOrEqual(460);
    expect(layout.nodes.find((n) => n.id === resourceNodeId("olist-geolocation-dataset"))).toBeUndefined();

    const byName = new Map(
      layout.nodes.filter((n) => n.type === "resource").map((n) => [n.data.node.name, absoluteBox(n, layout.nodes)]),
    );
    const primaryBox = byName.get("olist-order-items-dataset");
    const ordersBox = byName.get("olist-orders-dataset");
    const customersBox = byName.get("olist-customers-dataset");
    const productsBox = byName.get("olist-products-dataset");
    const translationBox = byName.get("product-category-name-translation");
    const sellersBox = byName.get("olist-sellers-dataset");

    expect(primaryBox).toBeDefined();
    expect(ordersBox).toBeDefined();
    expect(customersBox).toBeDefined();
    expect(productsBox).toBeDefined();
    expect(translationBox).toBeDefined();
    expect(sellersBox).toBeDefined();

    if (primaryBox && ordersBox && customersBox && productsBox && translationBox && sellersBox) {
      // Primary sits in the middle between left wing (orders+customers, sellers) and right wing (products+translation).
      expect(customersBox.x).toBeLessThan(ordersBox.x);
      expect(ordersBox.x).toBeLessThan(primaryBox.x);
      expect(sellersBox.x).toBeLessThan(primaryBox.x);
      expect(primaryBox.x).toBeLessThan(productsBox.x);
      expect(productsBox.x).toBeLessThan(translationBox.x);
    }

    // No two resource nodes overlap.
    const boxes = [...byName.values()];
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        expect(boxesOverlap(boxes[i], boxes[j])).toBe(false);
      }
    }

    // Edges go from each lookup -> table providing its key, with compact canvas labels and full hover/popover labels.
    expect(
      layout.edges.map((e) => ({
        source: e.source,
        target: e.target,
        label: e.data?.edgeLabel,
        compactLabel: e.data?.compactEdgeLabel,
        animated: Boolean(e.animated),
      })),
    ).toEqual(
      expect.arrayContaining([
        {
          source: resourceNodeId("olist-orders-dataset"),
          target: resourceNodeId("olist-order-items-dataset"),
          label: "order_id · many → 1 · 100% match",
          compactLabel: "order_id · N→1",
          animated: false,
        },
        {
          source: resourceNodeId("olist-customers-dataset"),
          target: resourceNodeId("olist-orders-dataset"),
          label: "customer_id · many → 1 · 100% match",
          compactLabel: "customer_id · N→1",
          animated: false,
        },
        {
          source: resourceNodeId("olist-sellers-dataset"),
          target: resourceNodeId("olist-order-items-dataset"),
          label: "seller_id · many → 1 · 100% match",
          compactLabel: "seller_id · N→1",
          animated: false,
        },
        {
          source: resourceNodeId("olist-products-dataset"),
          target: resourceNodeId("olist-order-items-dataset"),
          label: "product_id · many → 1 · 100% match",
          compactLabel: "product_id · N→1",
          animated: false,
        },
        {
          source: resourceNodeId("product-category-name-translation"),
          target: resourceNodeId("olist-products-dataset"),
          label: "product_category_name · many → 1 · 99% match",
          compactLabel: "product_category_name · N→1",
          animated: false,
        },
      ]),
    );
  });

  it("groups stack members under their primary head and recomputes layout cleanly when primary changes", () => {
    const rows = [
      {
        id: "r-s23",
        name: "sales-2023",
        format: "csv",
        role: "primary" as const,
        key: null,
        row_count: 4,
        column_names: ["sale_id", "product_id", "amount"],
      },
      {
        id: "r-s24",
        name: "sales-2024",
        format: "csv",
        role: "stack" as const,
        key: null,
        row_count: 4,
        column_names: ["sale_id", "product_id", "amount"],
      },
      {
        id: "r-prod",
        name: "products",
        format: "csv",
        role: "lookup" as const,
        key: "product_id",
        row_count: 2,
        column_names: ["product_id", "category_id"],
      },
      {
        id: "r-cat",
        name: "categories",
        format: "csv",
        role: "lookup" as const,
        key: "category_id",
        row_count: 2,
        column_names: ["category_id", "category_name"],
      },
    ];

    const initialModel = buildRelationDiagramModel(rows);
    const initialLayout = buildRelationFlowLayout(initialModel);
    const groupId = stackGroupNodeId("sales-2023");

    // Stack group parent node appears BEFORE its children.
    const groupIdx = initialLayout.nodes.findIndex((n) => n.id === groupId);
    const primaryIdx = initialLayout.nodes.findIndex((n) => n.id === resourceNodeId("sales-2023"));
    const stackIdx = initialLayout.nodes.findIndex((n) => n.id === resourceNodeId("sales-2024"));
    expect(groupIdx).toBe(0);
    expect(primaryIdx).toBeGreaterThan(groupIdx);
    expect(stackIdx).toBeGreaterThan(primaryIdx);

    const primaryNode = initialLayout.nodes[primaryIdx];
    const stackNode = initialLayout.nodes[stackIdx];
    expect(primaryNode?.parentId).toBe(groupId);
    expect(stackNode?.parentId).toBe(groupId);
    expect(stackNode?.position.y).toBeGreaterThan(primaryNode?.position.y ?? 0);
    expect(initialLayout.showMiniMap).toBe(false);

    // Stack edge attaches sales-2024 -> sales-2023; chained lookup attaches categories -> products -> sales-2023.
    const stackEdge = initialLayout.edges.find((e) => e.data?.kind === "stack");
    expect(stackEdge).toMatchObject({
      source: resourceNodeId("sales-2024"),
      target: resourceNodeId("sales-2023"),
    });
    expect(initialLayout.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: resourceNodeId("products"),
          target: resourceNodeId("sales-2023"),
        }),
        expect.objectContaining({
          source: resourceNodeId("categories"),
          target: resourceNodeId("products"),
        }),
      ]),
    );

    // Switching primary to `products` removes the stack group and recomputes fitKey and topology.
    const switchedRows = applySinglePrimaryRole(rows, "r-prod", "primary");
    const switchedLayout = buildRelationFlowLayout(buildRelationDiagramModel(switchedRows));
    expect(switchedLayout.nodes.some((n) => n.type === "stackGroup")).toBe(false);
    expect(switchedLayout.nodes.map((n) => n.id)).toEqual([resourceNodeId("products"), resourceNodeId("categories")]);
    expect(switchedLayout.edges).toEqual([
      expect.objectContaining({
        source: resourceNodeId("categories"),
        target: resourceNodeId("products"),
      }),
    ]);
    expect(switchedLayout.fitKey).not.toBe(initialLayout.fitKey);
  });

  it("emits dashed animated check-level edges and turns them solid when applied", () => {
    const resources = [
      {
        name: "orders",
        format: "csv",
        role: "primary" as const,
        key: null,
        row_count: 10,
        column_names: ["order_id", "category_id"],
      },
      {
        name: "categories",
        format: "csv",
        role: "aside" as const,
        key: null,
        row_count: 9,
        column_names: ["category_id", "label"],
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
          name: "categories",
          role: "aside",
          key: "category_id",
          via: "orders",
          cardinality: "one-to-one",
          coverage: 0.9,
          unique_on_lookup: true,
          confidence: "check",
          reason: "This relationship needs checking before joining.",
        },
      ],
      stacks: [],
      sampled: false,
    };

    const beforeLayout = buildRelationFlowLayout(buildRelationDiagramModel(resources, suggestion));
    expect(beforeLayout.edges).toHaveLength(1);
    expect(beforeLayout.edges[0]).toMatchObject({
      source: resourceNodeId("categories"),
      target: resourceNodeId("orders"),
      animated: true,
      data: expect.objectContaining({
        kind: "lookup",
        suggested: true,
        key: "category_id",
        edgeLabel: "category_id · 1 → 1 · 90% match",
      }),
    });

    // After applying the suggestion, the edge becomes solid (non-animated, suggested: false).
    const appliedResources = resources.map((r) =>
      r.name === "categories" ? { ...r, role: "lookup" as const, key: "category_id" } : r,
    );
    const afterLayout = buildRelationFlowLayout(buildRelationDiagramModel(appliedResources, suggestion));
    expect(afterLayout.edges[0]).toMatchObject({
      source: resourceNodeId("categories"),
      target: resourceNodeId("orders"),
      animated: false,
      data: expect.objectContaining({
        suggested: false,
        key: "category_id",
        edgeLabel: "category_id · 1 → 1 · 90% match",
      }),
    });
    expect(afterLayout.fitKey).not.toBe(beforeLayout.fitKey);
  });

  it("handles missing primary gracefully", () => {
    const layout = buildRelationFlowLayout(buildRelationDiagramModel([]));
    expect(layout.nodes).toEqual([]);
    expect(layout.edges).toEqual([]);
    expect(layout.showMiniMap).toBe(false);
  });

  it("reserves clear horizontal spacing around long relationship edge labels so labels never overlap node borders", () => {
    const resources = [
      {
        name: "olist-products-dataset",
        format: "csv",
        role: "primary" as const,
        key: null,
        row_count: 32972,
        column_names: ["product_id", "product_category_name"],
      },
      {
        name: "product-category-name-translation",
        format: "csv",
        role: "lookup" as const,
        key: "product_category_name",
        row_count: 71,
        column_names: ["product_category_name", "product_category_name_english"],
      },
    ];
    const layout = buildRelationFlowLayout(buildRelationDiagramModel(resources));
    expect(layout.nodes).toHaveLength(2);
    expect(layout.edges).toHaveLength(1);

    const primaryNode = layout.nodes.find((n) => n.id === resourceNodeId("olist-products-dataset"));
    const lookupNode = layout.nodes.find((n) => n.id === resourceNodeId("product-category-name-translation"));
    expect(primaryNode).toBeDefined();
    expect(lookupNode).toBeDefined();

    if (primaryNode && lookupNode) {
      const pBox = absoluteBox(primaryNode, layout.nodes);
      const lBox = absoluteBox(lookupNode, layout.nodes);
      const horizontalGap = lBox.x - (pBox.x + pBox.width);
      const labelWidth = estimateEdgeLabelWidth(layout.edges[0]?.data?.compactEdgeLabel ?? "");
      // Ensure clear connector line + arrowhead space on both sides of the edge label pill.
      expect(horizontalGap).toBeGreaterThanOrEqual(labelWidth + 72);
    }

    expect(computeRanksepForLabels(["id · N→1"])).toBe(224);
    expect(computeRanksepForLabels(["product_category_name · N→1"])).toBeGreaterThanOrEqual(300);
    expect(computeRanksepForLabels(["extremely_long_join_column_identifier_name_value · N→1"])).toBeLessThanOrEqual(
      328,
    );
  });
});
