import { describe, expect, it } from "vitest";

import { canPublishRevision, type PublicationReview, type PublishPreviewResponse } from "./handoff";

const review: PublicationReview = {
  code: null,
  pending_rechecks: 0,
  open_blockers: 0,
  requires_restatement: false,
};

const preview: PublishPreviewResponse = {
  publication_review: review,
  revision: 4,
  output_sha256: null,
  integrity_errors: [],
  limitations: [],
  claim_level: "exploratory",
  seal: null,
  looks: 0,
  looks_before_seal: 0,
  label: "Ready for exploration",
};

describe("Data Studio publication", () => {
  it("requires explicit review clearance even for exploratory publication", () => {
    expect(canPublishRevision(undefined, "")).toBe(false);
    expect(canPublishRevision({ ...preview, publication_review: undefined }, "")).toBe(false);
    const pending = { ...review, code: "REVIEW_RECHECK_REQUIRED" as const, pending_rechecks: 3 };
    expect(canPublishRevision({ ...preview, publication_review: pending }, "Reviewed")).toBe(false);
    expect(canPublishRevision(preview, "")).toBe(true);
  });

  it("requires a restatement when requested and preserves integrity checks", () => {
    const stale = { ...preview, publication_review: { ...review, requires_restatement: true } };
    expect(canPublishRevision(stale, "  ")).toBe(false);
    expect(canPublishRevision(stale, "Reviewed repairs")).toBe(true);
    const errors = [{ code: "INTEGRITY", message: "Revision changed" }];
    expect(canPublishRevision({ ...preview, integrity_errors: errors }, "Reviewed")).toBe(false);
  });
});
