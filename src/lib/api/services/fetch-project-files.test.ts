import { beforeEach, describe, expect, it, vi } from "vitest";

const upload = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/core", () => ({ default: { upload } }));

import { fetchProjectFiles } from "./fetch-project-files";

describe("document upload duplicate metadata", () => {
  beforeEach(() => upload.mockReset());

  it.each([true, false, undefined])("exposes duplicate=%s without inventing it on older servers", async (duplicate) => {
    upload.mockResolvedValue({
      data: { data: { id: "existing", filename: "paper.pdf" }, meta: duplicate === undefined ? {} : { duplicate } },
    });
    const response = await fetchProjectFiles.upload("p", new File(["content"], "paper.pdf"));
    expect(response.data.uploadReused).toBe(duplicate);
  });
});
