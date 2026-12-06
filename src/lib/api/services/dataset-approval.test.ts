import { describe, expect, it } from "vitest";

import { type DatasetApproval, datasetApproval } from "./fetch-datasets";

const pending: DatasetApproval = { status: "pending", decided_by: null, decided_at: null, note: null };

describe("datasetApproval", () => {
  it("reads a dataset from a backend without approvals as approved", () => {
    expect(datasetApproval({}).status).toBe("approved");
  });

  it("returns the approval the backend sent", () => {
    expect(datasetApproval({ approval: pending })).toBe(pending);
    const rejected: DatasetApproval = {
      status: "rejected",
      decided_by: { user_id: "u1", display_name: "Lan" },
      decided_at: "2026-12-01T10:00:00Z",
      note: "No consent for this use.",
    };
    expect(datasetApproval({ approval: rejected })).toBe(rejected);
  });
});
