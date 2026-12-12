import { describe, expect, it } from "vitest";

import { type ProjectFileItem, parseDocumentClassification } from "@/lib/api/services/fetch-project-files";

import { appendDocumentReview } from "./use-document-review-queue";

function file(id: string, kind: ProjectFileItem["kind"]): ProjectFileItem {
  return {
    id,
    kind,
    project_id: "project",
    filename: `${id}.pdf`,
    content_type: "application/pdf",
    size_bytes: 10,
    sha256: "hash",
    created_by_user_id: "user",
    created_at: "2026-01-01T00:00:00Z",
  };
}

describe("document upload review queue", () => {
  it("keeps each classifiable successful upload in order without duplicates", () => {
    const first = file("first", "pdf");
    const second = file("second", "docx");
    let queue = appendDocumentReview([], first);
    queue = appendDocumentReview(queue, file("table", "csv"));
    queue = appendDocumentReview(queue, {
      ...file("confirmed", "pdf"),
      classification: parseDocumentClassification({ confirmed_type: "paper" }),
    });
    queue = appendDocumentReview(queue, { ...file("existing", "pdf"), uploadReused: true });
    queue = appendDocumentReview(queue, first);
    queue = appendDocumentReview(queue, second);
    expect(queue.map((item) => item.id)).toEqual(["first", "second"]);
    expect(queue.slice(1).map((item) => item.id)).toEqual(["second"]);
  });
});
