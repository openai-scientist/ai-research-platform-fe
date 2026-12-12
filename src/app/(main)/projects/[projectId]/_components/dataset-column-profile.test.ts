import { describe, expect, it } from "vitest";

import { profileSchema } from "./dataset-column-profile";

describe("column profile compatibility", () => {
  it("preserves unavailable masked counts and accepts older unmasked responses", () => {
    const base = { sample_rows: 1, total_rows: 1, sampled: false, method: "prefix" };
    const masked = {
      name: "email",
      availability: "masked",
      reason: "personal_data",
      null_count: null,
      valid_count: null,
      distinct_count: null,
      kind: "unknown",
      numeric: null,
      categories: [],
    };
    const result = profileSchema.parse({ ...base, masking_applied: true, columns: [masked] });
    expect(result.columns[0].null_count).toBeNull();
    expect(result.columns[0].availability).toBe("masked");
    const old = profileSchema.parse({
      ...base,
      columns: [{ ...masked, availability: undefined, null_count: 0, valid_count: 1, distinct_count: 1 }],
    });
    expect(old.columns[0].availability).toBe("available");
  });
});
