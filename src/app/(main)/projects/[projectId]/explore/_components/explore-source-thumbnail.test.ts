import { createElement } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { PaperIndexItem } from "@/lib/api/services/fetch-papers";
import type { ProjectFileItem } from "@/lib/api/services/fetch-project-files";

import { canPreviewSourceRows } from "./explore-model";
import { ExploreSourceThumbnail } from "./explore-source-thumbnail";

describe("ExploreSourceThumbnail", () => {
  it("only loads row previews for readable unsealed raw files", () => {
    const source = { source_kind: "raw", readable: true, sealed_in: [] };
    expect(canPreviewSourceRows(source)).toBe(true);
    for (const kind of ["intake", "published", "unknown"]) {
      expect(canPreviewSourceRows({ ...source, source_kind: kind })).toBe(false);
    }
    expect(canPreviewSourceRows({ ...source, layout: "package" })).toBe(false);
    expect(canPreviewSourceRows({ ...source, readable: false })).toBe(false);
    expect(canPreviewSourceRows({ ...source, sealed_in: [{ workspace_id: "ws", workspace_name: "Workspace" }] })).toBe(
      false,
    );
  });

  it("renders noninteractive paper fallback without invented metadata", () => {
    const html = renderToStaticMarkup(
      createElement(ExploreSourceThumbnail, { projectId: "p", kind: "paper", paper: {} as PaperIndexItem }),
    );
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toMatch(/<button|<img|<table/);
  });

  it("renders a document fallback before it is visible", () => {
    const document = { id: "f", kind: "pdf", size_bytes: 100 } as ProjectFileItem;
    const html = renderToStaticMarkup(
      createElement(ExploreSourceThumbnail, { projectId: "p", kind: "document", document }),
    );
    expect(html).not.toContain("<img");
    expect(html).toContain("svg");
  });
});
