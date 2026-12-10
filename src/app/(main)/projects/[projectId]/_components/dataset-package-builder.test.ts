import { createElement, type ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { PackageVersionDetail } from "@/lib/api/services/dataset-package-schemas";

vi.mock("radix-ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("radix-ui")>();
  return {
    ...actual,
    Dialog: {
      ...actual.Dialog,
      Portal: ({ children }: { children?: ReactNode }) => children ?? null,
    },
  };
});

import { DatasetPackageBuilderDialog } from "./dataset-package-builder";

function renderDialog(props: Parameters<typeof DatasetPackageBuilderDialog>[0]): string {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, createElement(DatasetPackageBuilderDialog, props)),
  );
}

function classListForSlot(html: string, slot: string): string[] {
  const match: RegExpExecArray | null = new RegExp(`data-slot="${slot}"[^>]*class="([^"]*)"`).exec(html);
  return match ? match[1].split(/\s+/).filter(Boolean) : [];
}

function assertSharedScrollableDialogLayout(html: string) {
  const contentClasses = classListForSlot(html, "dialog-content");
  const headerClasses = classListForSlot(html, "dialog-header");
  const bodyClasses = classListForSlot(html, "package-builder-body");
  const footerClasses = classListForSlot(html, "dialog-footer");

  // DialogContent keeps shared p-4 padding (never p-0) so DialogFooter's -mx-4 -mb-4 sits inside the rounded border
  expect(contentClasses).toContain("p-4");
  expect(contentClasses).not.toContain("p-0");
  expect(contentClasses).toContain("flex");
  expect(contentClasses).toContain("flex-col");
  expect(contentClasses).toContain("overflow-hidden");
  expect(contentClasses).toContain("max-h-[min(90dvh,calc(100dvh-2rem))]");

  // Header stays pinned with clearance for the close button
  expect(headerClasses).toContain("shrink-0");
  expect(headerClasses).toContain("pr-8");

  // Body scrolls vertically when tall
  expect(bodyClasses).toContain("min-h-0");
  expect(bodyClasses).toContain("flex-1");
  expect(bodyClasses).toContain("overflow-y-auto");

  // Footer stays pinned and uses the shared DialogFooter styling (responsive stack on 390px, row on sm+)
  expect(footerClasses).toContain("shrink-0");
  expect(footerClasses).toContain("-mx-4");
  expect(footerClasses).toContain("-mb-4");
  expect(footerClasses).toContain("p-4");
  expect(footerClasses).toContain("rounded-b-xl");
  expect(footerClasses).toContain("border-t");
  expect(footerClasses).toContain("bg-muted/50");
  expect(footerClasses).toContain("flex-col-reverse");
  expect(footerClasses).toContain("sm:flex-row");
}

describe("DatasetPackageBuilderDialog layout", () => {
  it("keeps header, scrollable body, and shared footer inside the dialog on the zip archive step", () => {
    const zipFile = new File(["zip-bytes"], "bank+marketing.zip", { type: "application/zip" });
    const html = renderDialog({
      open: true,
      onOpenChange: () => undefined,
      projectId: "proj-1",
      initialFiles: [zipFile],
    });

    expect(html).toContain("Upload data package archive");
    expect(html).toContain("bank+marketing.zip");
    expect(html).toContain("Cancel");
    expect(html).toContain("Upload &amp; inspect zip");
    assertSharedScrollableDialogLayout(html);
  });

  it("uses the same shared dialog padding, scroll body, and pinned footer on the multi-file step", () => {
    const fileA = new File(["id,amount\n1,10\n"], "orders.csv", { type: "text/csv" });
    const fileB = new File(["id,region\n1,North\n"], "stores.csv", { type: "text/csv" });
    const html = renderDialog({
      open: true,
      onOpenChange: () => undefined,
      projectId: "proj-1",
      initialFiles: [fileA, fileB],
    });

    expect(html).toContain("Create a data package");
    expect(html).toContain("Resources &amp; combine");
    expect(html).toContain("Metadata");
    expect(html).toContain("Create package");
    assertSharedScrollableDialogLayout(html);
  });

  it("uses the same shared dialog padding, scroll body, and pinned footer on the edit resources/roles step", () => {
    const version: PackageVersionDetail = {
      id: "ver-1",
      dataset_id: "ds-1",
      version_number: 2,
      original_filename: "bank+marketing.zip",
      size_bytes: 1024,
      sha256: "abc123",
      package_sha256: "abc123",
      descriptor_key: null,
      row_count: 100,
      column_names: ["id", "y"],
      created_by_user_id: "u-1",
      created_at: "2026-12-10T10:00:00Z",
      layout: "package",
      resource_count: 2,
      descriptor: {
        name: "bank-marketing",
        title: "Bank Marketing",
        description: "Campaign archive",
        version: "1.0.0",
        licenses: [],
        contributors: [],
        sources: [],
        keywords: [],
        doi: null,
        homepage: null,
        resource_count: 2,
      },
      resources: [
        {
          id: "r-1",
          name: "bank_full",
          path: "bank-full.csv",
          original_filename: "bank-full.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 800,
          row_count: 100,
          column_names: ["id", "y"],
          schema: null,
          role: "primary",
          key: null,
          position: 0,
          sha256: "aaa",
          md5: null,
        },
        {
          id: "r-2",
          name: "regions",
          path: "regions.csv",
          original_filename: "regions.csv",
          format: "csv",
          mediatype: "text/csv",
          bytes: 224,
          row_count: 10,
          column_names: ["id", "region"],
          schema: null,
          role: "lookup",
          key: "id",
          position: 1,
          sha256: "bbb",
          md5: null,
        },
      ],
      combine: null,
    };

    const html = renderDialog({
      open: true,
      onOpenChange: () => undefined,
      projectId: "proj-1",
      datasetId: "ds-1",
      datasetName: "Bank Marketing",
      initialVersion: version,
    });

    expect(html).toContain("Edit data package");
    expect(html).toContain("Resources &amp; combine");
    expect(html).toContain("Save package");
    assertSharedScrollableDialogLayout(html);
  });
});
