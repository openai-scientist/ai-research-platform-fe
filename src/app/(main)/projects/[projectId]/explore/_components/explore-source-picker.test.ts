import { createElement } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { ExploreSource } from "@/lib/api/services/fetch-explore";
import type { PaperIndexItem } from "@/lib/api/services/fetch-papers";
import type { ProjectFileItem } from "@/lib/api/services/fetch-project-files";

import { ExploreSourcePicker } from "./explore-source-picker";

vi.mock("./explore-source-thumbnail", () => ({
  ExploreSourceThumbnail: ({ kind }: { kind: string }) => createElement("div", { "data-thumbnail": kind }),
}));

function paper(overrides: Partial<PaperIndexItem>): PaperIndexItem {
  return {
    id: "one",
    project_id: "project",
    project_file_id: "file-one",
    filename: "first.pdf",
    title: "A Study of Attention",
    doi: null,
    sha256: null,
    ragflow_dataset_id: null,
    ragflow_document_id: null,
    status: "ready",
    progress: null,
    error: null,
    chunk_count: 1,
    indexed_at: null,
    created_at: "2026-01-01",
    updated_at: "2026-01-01",
    ...overrides,
  };
}

const papers = [
  paper({ sha256: "same-hash" }),
  paper({ id: "two", project_file_id: "file-two", filename: "second.pdf", title: "Second Study", sha256: "same-hash" }),
  paper({ id: "three", project_file_id: "file-three", filename: "fallback.pdf", title: null }),
  paper({ id: "four", project_file_id: "file-four", filename: "pending.pdf", title: "Pending", status: "parsing" }),
];

function renderPicker(
  query = "",
  canAsk = true,
  options: {
    viewMode?: "grid" | "list";
    libraryFilter?: "all" | "selected" | "review";
    projectDocuments?: ProjectFileItem[];
    sources?: ExploreSource[];
    section?: "all" | "datasets" | "documents";
  } = {},
) {
  return renderToStaticMarkup(
    createElement(ExploreSourcePicker, {
      projectId: "project",
      papersEnabled: true,
      sources: [],
      sourcesLoading: false,
      loadedVersionIds: [],
      papers,
      papersLoading: false,
      loadedPaperFileIds: ["file-one"],
      canAsk,
      externalQuery: query,
      section: "documents",
      ...options,
      onLoadVersion: () => undefined,
      onRemoveVersion: () => undefined,
      onLoadPaper: () => undefined,
      onRemovePaper: () => undefined,
      onPreviewDataset: () => undefined,
      onPreviewPaper: () => undefined,
      onIndexDocument: () => undefined,
    }),
  );
}

describe("Explore source picker rows", () => {
  it("shows title before filename, falls back to the filename, and exposes selection and disabled state", () => {
    const html = renderPicker();
    expect(html.indexOf(">A Study of Attention</span>")).toBeLessThan(html.indexOf(">first.pdf</span>"));
    expect(html).toContain(">fallback.pdf</span>");
    expect(html).toMatch(/role="checkbox" aria-checked="true"[^>]*aria-label="Select document A Study of Attention"/);
    expect(html).toMatch(
      /role="checkbox" aria-checked="false"[^>]*disabled=""[^>]*aria-label="Select document Pending"/,
    );
    expect(renderPicker("", false)).toMatch(
      /role="checkbox" aria-checked="true"[^>]*disabled=""[^>]*aria-label="Select document A Study of Attention"/,
    );
  });

  it("offers indexing only to writers and explains unsupported and oversized tables", () => {
    const base = {
      project_id: "project",
      kind: "text",
      content_type: "text/plain",
      sha256: "",
      created_by_user_id: "",
      created_at: "2026-01-01",
    } as ProjectFileItem;
    const docs = [
      { ...base, id: "codebook", filename: "codebook.csv", size_bytes: 100 },
      { ...base, id: "large", filename: "large.xlsx", size_bytes: 5 * 1024 * 1024 + 1 },
      { ...base, id: "old", filename: "old.xls", size_bytes: 100 },
    ];
    const html = renderPicker("", true, { projectDocuments: docs });
    expect(html).toContain('aria-label="Index document codebook.csv"');
    expect(html).toContain("Table references must be 5 MiB or smaller");
    expect(html).toContain("XLS files can be converted");
    expect(renderPicker("", false, { projectDocuments: docs })).not.toContain(
      'aria-label="Index document codebook.csv"',
    );
  });

  it("finds papers by title and filename without hiding hash-matched duplicates", () => {
    const html = renderPicker();
    expect(html.match(/Possible duplicate file/g)).toHaveLength(2);
    expect(html).toContain("Second Study");
    const byTitle = renderPicker("attention");
    expect(byTitle).toContain("A Study of Attention");
    expect(byTitle).not.toContain("Second Study");
    expect(byTitle).toContain("Possible duplicate file");
    const byFilename = renderPicker("SECOND.PDF");
    expect(byFilename).toContain("Second Study");
    expect(byFilename).not.toContain("A Study of Attention");
    expect(renderPicker("fallback.pdf")).toContain("fallback.pdf");
  });

  it("filters selected papers by file ID and renders gallery thumbnails only in grid mode", () => {
    const grid = renderPicker("", true, { viewMode: "grid", libraryFilter: "selected" });
    expect(grid).toContain("A Study of Attention");
    expect(grid).not.toContain("Second Study");
    expect(grid).toContain('data-thumbnail="paper"');
    expect(renderPicker()).not.toContain("data-thumbnail=");
  });

  it("uses the matching authorized PDF for paper thumbnails, falling back when no file ID matches", () => {
    const document: ProjectFileItem = {
      id: "file-one",
      project_id: "project",
      filename: "first.pdf",
      kind: "pdf",
      content_type: "application/pdf",
      size_bytes: 100,
      sha256: "",
      created_by_user_id: "",
      created_at: "2026-01-01",
    };
    const html = renderPicker("", true, { viewMode: "grid", projectDocuments: [document] });
    expect(html.match(/data-thumbnail="document"/g)).toHaveLength(1);
    expect(html.match(/data-thumbnail="paper"/g)).toHaveLength(3);
  });

  it("places review files and indexed papers in one responsive grid", () => {
    const projectDocuments: ProjectFileItem[] = [
      {
        id: "codebook",
        project_id: "project",
        filename: "C05 Wine Codebook.txt",
        kind: "text",
        content_type: "text/plain",
        size_bytes: 512,
        sha256: "",
        created_by_user_id: "",
        created_at: "2026-01-01",
      },
    ];
    const grid = renderPicker("", true, { viewMode: "grid", projectDocuments });
    expect(grid).toContain('data-documents-layout="grid"');
    expect(grid).toContain('class="contents" data-slot="checkbox-group"');
    expect(grid).toContain('class="contents" data-documents-review-group="true"');
    expect(grid).toContain("C05 Wine Codebook.txt");
    expect(grid).toContain("A Study of Attention");
    const list = renderPicker("", true, { viewMode: "list", projectDocuments });
    expect(list).toContain('class="flex flex-col gap-1" data-documents-review-group="true"');
  });

  it("does not show indexed papers in the review filter", () => {
    const html = renderPicker("", true, { libraryFilter: "review" });
    expect(html).not.toContain("A Study of Attention");
    expect(html).toContain("No documents need review.");
  });

  it("places gallery selection and preview controls over thumbnails and keeps full-width source text", () => {
    const source: ExploreSource = {
      dataset_id: "dataset",
      dataset_name: "A long dataset title for analysis",
      version_id: "v1",
      version_label: "raw v1",
      rows: 4521,
      columns: 17,
      source_kind: "raw",
      readable: true,
      reason: null,
      sealed_in: [],
    };
    const dataset = renderPicker("", true, { viewMode: "grid", section: "datasets", sources: [source] });
    expect(dataset).toContain("A long dataset title for analysis");
    expect(dataset).toContain("4,521 rows");
    expect(dataset).toContain("17 cols");
    expect(dataset).toMatch(
      /class="[^"]*absolute[^"]*"[^>]*aria-label="Select dataset A long dataset title for analysis"/,
    );
    expect(dataset).toMatch(
      /class="[^"]*absolute[^"]*"[^>]*aria-label="View details for A long dataset title for analysis"/,
    );
    expect(dataset).toContain("line-clamp-2");
    const paperGrid = renderPicker("", true, { viewMode: "grid" });
    expect(paperGrid).toMatch(/class="[^"]*absolute[^"]*"[^>]*aria-label="View details for A Study of Attention"/);
    expect(paperGrid).toContain("line-clamp-2");
    expect(renderPicker()).toContain(">Details</button>");
  });
});
