import { describe, expect, it } from "vitest";

import type { ProjectMemberItem } from "@/lib/api/services/fetch-members";

import { starterName } from "./run-starter-name";

const members = [{ user_id: "a", display_name: "Ada", email: "ada@example.com" }] as ProjectMemberItem[];
const base = { currentUserId: "me", members, complete: true };

describe("who started a run", () => {
  it("says You for the signed-in person", () => {
    expect(starterName({ ...base, starterId: "me" })).toBe("You");
  });

  it("names a member", () => {
    expect(starterName({ ...base, starterId: "a" })).toBe("Ada");
  });

  it("says Former member only when the whole member list is known", () => {
    expect(starterName({ ...base, starterId: "gone" })).toBe("Former member");
    expect(starterName({ ...base, starterId: "gone", complete: false })).toBeNull();
    expect(starterName({ ...base, starterId: "gone", members: undefined })).toBeNull();
  });

  it("shows nothing when no starter is known", () => {
    expect(starterName({ ...base, starterId: null })).toBeNull();
    expect(starterName({ ...base, starterId: undefined })).toBeNull();
  });
});
