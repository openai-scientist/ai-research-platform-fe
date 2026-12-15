import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PackageVersionDetail } from "@/lib/api/services/dataset-package-schemas";

interface HookSlot {
  type: "state" | "ref" | "memo" | "effect";
  value: unknown;
  deps?: readonly unknown[];
  cleanup?: (() => void) | undefined;
}

const MAX_UPDATE_DEPTH = 50;

const runtime = vi.hoisted(() => {
  const state = {
    slots: [] as HookSlot[],
    cursor: 0,
    updateVersion: 0,
    renderCount: 0,
    pendingEffects: [] as { slotIndex: number; setup: () => undefined | (() => void); deps?: readonly unknown[] }[],
  };

  function depsChanged(prev: readonly unknown[] | undefined, next: readonly unknown[] | undefined): boolean {
    if (!prev || !next) return true;
    if (prev.length !== next.length) return true;
    for (let i = 0; i < prev.length; i++) {
      if (!Object.is(prev[i], next[i])) return true;
    }
    return false;
  }

  return {
    state,
    reset() {
      for (const slot of state.slots) {
        if (slot.type === "effect") slot.cleanup?.();
      }
      state.slots = [];
      state.cursor = 0;
      state.updateVersion = 0;
      state.renderCount = 0;
      state.pendingEffects = [];
    },
    useState<T>(initial: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void] {
      const idx = state.cursor++;
      if (!state.slots[idx]) {
        const initialValue = typeof initial === "function" ? (initial as () => T)() : initial;
        state.slots[idx] = { type: "state", value: initialValue };
      }
      const slot = state.slots[idx];
      const setState = (next: T | ((prev: T) => T)) => {
        const nextValue = typeof next === "function" ? (next as (prev: T) => T)(slot.value as T) : next;
        if (!Object.is(slot.value, nextValue)) {
          slot.value = nextValue;
          state.updateVersion += 1;
        }
      };
      return [slot.value as T, setState];
    },
    useRef<T>(initial: T): { current: T } {
      const idx = state.cursor++;
      if (!state.slots[idx]) {
        state.slots[idx] = { type: "ref", value: { current: initial } };
      }
      return state.slots[idx].value as { current: T };
    },
    useMemo<T>(factory: () => T, deps?: readonly unknown[]): T {
      const idx = state.cursor++;
      const existing = state.slots[idx];
      if (!existing || depsChanged(existing.deps, deps)) {
        const value = factory();
        state.slots[idx] = { type: "memo", value, deps };
        return value;
      }
      return existing.value as T;
    },
    useEffect(setup: () => undefined | (() => void), deps?: readonly unknown[]) {
      const idx = state.cursor++;
      const existing = state.slots[idx];
      if (!existing) {
        state.slots[idx] = { type: "effect", value: null, deps };
        state.pendingEffects.push({ slotIndex: idx, setup, deps });
      } else if (depsChanged(existing.deps, deps)) {
        state.pendingEffects.push({ slotIndex: idx, setup, deps });
      }
    },
    renderWithEffects<T>(renderFn: () => T): T {
      let depth = 0;
      let result!: T;
      let versionBefore = state.updateVersion;
      do {
        depth += 1;
        if (depth > MAX_UPDATE_DEPTH) {
          throw new Error("Maximum update depth exceeded");
        }
        versionBefore = state.updateVersion;
        state.cursor = 0;
        state.pendingEffects = [];
        state.renderCount += 1;
        result = renderFn();
        const effects = state.pendingEffects;
        state.pendingEffects = [];
        for (const eff of effects) {
          const slot = state.slots[eff.slotIndex];
          slot.cleanup?.();
          slot.deps = eff.deps;
          const cleanup = eff.setup();
          slot.cleanup = typeof cleanup === "function" ? cleanup : undefined;
        }
      } while (state.updateVersion !== versionBefore);
      return result;
    },
  };
});

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useState: runtime.useState,
  useRef: runtime.useRef,
  useMemo: runtime.useMemo,
  useEffect: runtime.useEffect,
}));

import {
  resolvePatchResources,
  type UsePackageBuilderDraftOptions,
  usePackageBuilderDraft,
} from "./dataset-package-builder";

function makeStackChainVersion(): PackageVersionDetail {
  return {
    id: "ver-stack-chain",
    dataset_id: "ds-1",
    version_number: 1,
    original_filename: "stack-chain.zip",
    size_bytes: 2048,
    sha256: "abc",
    package_sha256: "abc",
    descriptor_key: null,
    row_count: 8,
    column_names: ["sale_id", "product_id", "amount", "category_id", "category_name"],
    created_by_user_id: "u-1",
    created_at: "2026-12-10T12:00:00Z",
    layout: "package",
    resource_count: 4,
    descriptor: {
      name: "sales-pkg",
      title: "Sales Package",
      description: null,
      version: "1.0.0",
      licenses: [],
      contributors: [],
      sources: [],
      keywords: [],
      doi: null,
      homepage: null,
      resource_count: 4,
    },
    resources: [
      {
        id: "r-sales-2023",
        name: "sales-2023",
        path: "sales-2023.csv",
        original_filename: "sales-2023.csv",
        format: "csv",
        mediatype: "text/csv",
        bytes: 120,
        row_count: 4,
        column_names: ["sale_id", "product_id", "amount"],
        schema: null,
        role: "primary",
        key: null,
        position: 0,
        sha256: "1",
        md5: null,
      },
      {
        id: "r-sales-2024",
        name: "sales-2024",
        path: "sales-2024.csv",
        original_filename: "sales-2024.csv",
        format: "csv",
        mediatype: "text/csv",
        bytes: 120,
        row_count: 4,
        column_names: ["sale_id", "product_id", "amount"],
        schema: null,
        role: "stack",
        key: null,
        position: 1,
        sha256: "2",
        md5: null,
      },
      {
        id: "r-products",
        name: "products",
        path: "products.csv",
        original_filename: "products.csv",
        format: "csv",
        mediatype: "text/csv",
        bytes: 80,
        row_count: 2,
        column_names: ["product_id", "category_id"],
        schema: null,
        role: "lookup",
        key: "product_id",
        position: 2,
        sha256: "3",
        md5: null,
      },
      {
        id: "r-categories",
        name: "categories",
        path: "categories.csv",
        original_filename: "categories.csv",
        format: "csv",
        mediatype: "text/csv",
        bytes: 80,
        row_count: 2,
        column_names: ["category_id", "category_name"],
        schema: null,
        role: "lookup",
        key: "category_id",
        position: 3,
        sha256: "4",
        md5: null,
      },
    ],
    combine: {
      status: "ok",
      total_rows: 8,
      total_columns: 6,
      primary_resource: "sales-2023",
      contributions: [],
      refusals: [],
      approximate: false,
    },
    relations: null,
  };
}

describe("usePackageBuilderDraft interactive state transitions (REL-03, REL-04, REL-05)", () => {
  beforeEach(() => {
    runtime.reset();
  });

  it("toggles Auto -> Customize -> Auto without hitting Maximum update depth exceeded and keeps edits (REL-04)", () => {
    const baseVersion = makeStackChainVersion();
    // Simulate a parent that omits initialFiles (or passes fresh references) on every render,
    // and simulates React Query returning a fresh detail object reference for the same version ID.
    const renderDraft = (overrides?: Partial<UsePackageBuilderDraftOptions>) =>
      runtime.renderWithEffects(() =>
        usePackageBuilderDraft({
          open: true,
          initialVersion: { ...baseVersion, resources: [...baseVersion.resources] },
          datasetName: "Sales",
          singleZip: false,
          ...overrides,
        }),
      );

    let draft = renderDraft();
    expect(draft.viewMode).toBe("auto");
    expect(runtime.state.renderCount).toBeLessThanOrEqual(2);

    // Clicking Customize switches to customize mode without resetting back to auto.
    draft.toggleViewMode();
    draft = renderDraft();
    expect(draft.viewMode).toBe("customize");

    // Even if a parent passes a brand-new empty initialFiles array on re-render, it stays in Customize without looping.
    draft = renderDraft({ initialFiles: [] });
    expect(draft.viewMode).toBe("customize");

    // Make an edit in Customize mode (move categories to aside).
    draft.updateResourceRoleByName("categories", "aside");
    draft = renderDraft();
    expect(draft.rolesEdited).toBe(true);
    expect(draft.rows.find((row) => row.name === "categories")?.role).toBe("aside");

    // Round-trip Customize -> Auto -> Customize keeps the edit.
    draft.toggleViewMode();
    draft = renderDraft();
    expect(draft.viewMode).toBe("auto");
    expect(draft.rows.find((row) => row.name === "categories")?.role).toBe("aside");

    draft.toggleViewMode();
    draft = renderDraft();
    expect(draft.viewMode).toBe("customize");
    expect(draft.rows.find((row) => row.name === "categories")?.role).toBe("aside");
  });

  it("sets a lookup as primary, demotes previous primary and incompatible stack to aside, recomputes combine preview, and prepares new PATCH roles (REL-05)", () => {
    const version = makeStackChainVersion();
    const renderDraft = () =>
      runtime.renderWithEffects(() =>
        usePackageBuilderDraft({
          open: true,
          initialVersion: version,
          datasetName: "Sales",
          singleZip: false,
        }),
      );

    let draft = renderDraft();
    expect(draft.primaryRow?.name).toBe("sales-2023");
    expect(draft.combineReport).toMatchObject({ status: "ok", total_rows: 8, total_columns: 6 });

    // Equivalent to clicking "Set as primary" in the products lookup popover.
    draft.updateResourceRoleByName("products", "primary");
    draft = renderDraft();

    expect(draft.rolesEdited).toBe(true);
    expect(draft.rows.filter((row) => row.role === "primary").map((row) => row.name)).toEqual(["products"]);
    expect(draft.rows.find((row) => row.name === "sales-2023")?.role).toBe("aside");
    expect(draft.rows.find((row) => row.name === "sales-2024")?.role).toBe("aside");
    expect(draft.rows.find((row) => row.name === "categories")).toMatchObject({
      role: "lookup",
      key: "category_id",
    });

    // Combine preview recomputes for the new primary + lookup (products: 2 rows, 2 cols + category_name = 3 cols).
    expect(draft.combineReport).toMatchObject({
      status: "ok",
      total_rows: 2,
      total_columns: 3,
      primary_resource: "products",
      refusals: [],
    });

    // PATCH payload sends the new roles with topological positions.
    const patchResources = resolvePatchResources(draft.rows, version);
    expect(patchResources).toEqual([
      { name: "products", role: "primary", key: null, position: 0 },
      { name: "categories", role: "lookup", key: "category_id", position: 1 },
      { name: "sales-2023", role: "aside", key: null, position: 2 },
      { name: "sales-2024", role: "aside", key: null, position: 3 },
    ]);
  });

  it("applies a check-level candidate as a lookup with its key and position and recomputes combine preview (REL-03)", () => {
    const olistCheckVersion: PackageVersionDetail = {
      id: "ver-olist-apply",
      dataset_id: "ds-1",
      version_number: 1,
      original_filename: "olist.zip",
      size_bytes: 4096,
      sha256: "abc",
      package_sha256: "abc",
      descriptor_key: null,
      row_count: 112650,
      column_names: ["order_id", "product_id", "seller_id", "price"],
      created_by_user_id: "u-1",
      created_at: "2026-12-10T12:00:00Z",
      layout: "package",
      resource_count: 3,
      descriptor: null,
      resources: [
        {
          id: "r-items",
          name: "olist-order-items-dataset",
          path: "olist-order-items-dataset.csv",
          original_filename: "olist-order-items-dataset.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 1000,
          row_count: 112650,
          column_names: ["order_id", "product_id", "seller_id", "price"],
          schema: null,
          role: "primary",
          key: null,
          position: 0,
          sha256: "a",
          md5: null,
        },
        {
          id: "r-sellers",
          name: "olist-sellers-dataset",
          path: "olist-sellers-dataset.csv",
          original_filename: "olist-sellers-dataset.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 400,
          row_count: 3095,
          column_names: ["seller_id", "seller_city", "seller_state"],
          schema: null,
          role: "aside",
          key: null,
          position: 1,
          sha256: "b",
          md5: null,
        },
        {
          id: "r-payments",
          name: "olist-order-payments-dataset",
          path: "olist-order-payments-dataset.csv",
          original_filename: "olist-order-payments-dataset.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 500,
          row_count: 103886,
          column_names: ["order_id", "payment_type"],
          schema: null,
          role: "aside",
          key: null,
          position: 2,
          sha256: "c",
          md5: null,
        },
      ],
      combine: {
        status: "ok",
        total_rows: 112650,
        total_columns: 4,
        primary_resource: "olist-order-items-dataset",
        contributions: [],
        refusals: [],
        approximate: false,
      },
      relations: {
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
            name: "olist-sellers-dataset",
            role: "aside",
            key: "seller_id",
            via: "olist-order-items-dataset",
            cardinality: "many-to-one",
            coverage: 1.0,
            unique_on_lookup: true,
            confidence: "check",
            reason: null,
          },
          {
            name: "olist-order-payments-dataset",
            role: "aside",
            key: "order_id",
            via: "olist-order-items-dataset",
            cardinality: "one-to-many",
            coverage: 1.0,
            unique_on_lookup: false,
            confidence: "none",
            reason: "order_id repeats in olist-order-payments-dataset",
          },
        ],
        stacks: [],
        sampled: false,
      },
    };

    const renderDraft = () =>
      runtime.renderWithEffects(() =>
        usePackageBuilderDraft({
          open: true,
          initialVersion: olistCheckVersion,
          datasetName: "Olist",
          singleZip: false,
        }),
      );

    let draft = renderDraft();
    expect(draft.rows.find((row) => row.name === "olist-sellers-dataset")?.role).toBe("aside");

    // Clicking "Apply" on the check-level seller suggestion promotes it to lookup with seller_id.
    draft.applySuggestionByName("olist-sellers-dataset", "lookup", "seller_id");
    draft = renderDraft();

    expect(draft.rolesEdited).toBe(true);
    expect(draft.rows.find((row) => row.name === "olist-sellers-dataset")).toMatchObject({
      role: "lookup",
      key: "seller_id",
    });
    expect(draft.combineReport).toMatchObject({
      status: "ok",
      total_rows: 112650,
      total_columns: 6,
      refusals: [],
    });

    const patchResources = resolvePatchResources(draft.rows, olistCheckVersion, olistCheckVersion.relations);
    expect(patchResources).toEqual([
      { name: "olist-order-items-dataset", role: "primary", key: null, position: 0 },
      { name: "olist-sellers-dataset", role: "lookup", key: "seller_id", position: 1 },
      { name: "olist-order-payments-dataset", role: "aside", key: null, position: 2 },
    ]);
  });
});
