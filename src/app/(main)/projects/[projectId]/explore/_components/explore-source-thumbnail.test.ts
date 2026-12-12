import { createElement } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { PaperIndexItem } from "@/lib/api/services/fetch-papers";
import type { ProjectFileItem } from "@/lib/api/services/fetch-project-files";

import { ExploreSourceThumbnail } from "./explore-source-thumbnail";

describe("ExploreSourceThumbnail", () => {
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
