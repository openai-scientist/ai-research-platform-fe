import { createElement } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { PaperIndexItem } from "@/lib/api/services/fetch-papers";

import { ExploreSourcePicker } from "./explore-source-picker";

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

function renderPicker(query = "", canAsk = true) {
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
      onLoadVersion: () => undefined,
      onRemoveVersion: () => undefined,
      onLoadPaper: () => undefined,
      onRemovePaper: () => undefined,
    }),
  );
}

describe("Explore source picker rows", () => {
  it("shows title before filename, falls back to the filename, and exposes selection and disabled state", () => {
    const html = renderPicker();
    expect(html.indexOf(">A Study of Attention</span>")).toBeLessThan(html.indexOf(">first.pdf</span>"));
    expect(html).toContain(">fallback.pdf</span>");
    expect(html).toMatch(/role="checkbox" aria-checked="true"[^>]*aria-label="Select paper A Study of Attention"/);
    expect(html).toMatch(/role="checkbox" aria-checked="false"[^>]*disabled=""[^>]*aria-label="Select paper Pending"/);
    expect(renderPicker("", false)).toMatch(
      /role="checkbox" aria-checked="true"[^>]*disabled=""[^>]*aria-label="Select paper A Study of Attention"/,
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
});
