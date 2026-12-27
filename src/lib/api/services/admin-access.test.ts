import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/types/api";
import { PlatformRole } from "@/types/enums";

import apiService from "../core";
import { setAdminAccess } from "./admin-access";

const PLATFORM = "/users/u1/platform-role";
const TENANT = "/tenants/own/members/u1/role";

describe("setAdminAccess", () => {
  let memberRole: "admin" | "member";
  let refused: Record<string, ApiError>;
  let puts: [string, unknown][];

  beforeEach(() => {
    memberRole = "member";
    refused = {};
    puts = [];
    vi.spyOn(apiService, "get").mockImplementation(async (url: string) => {
      if (url === "/admin/tenants") return { data: { data: [{ id: "other" }, { id: "own" }] } } as never;
      if (url === "/tenants/own/members") return { data: { data: [{ user_id: "u1", role: memberRole }] } } as never;
      throw new ApiError(403, "ROLE_REQUIRED", "Tenant Admin role is required");
    });
    vi.spyOn(apiService, "put").mockImplementation(async (url: string, body?: unknown) => {
      puts.push([url, body]);
      if (refused[url]) throw refused[url];
      return { data: { data: { id: "u1" } } } as never;
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it("grants the admin area and user management together", async () => {
    await setAdminAccess("u1", PlatformRole.PlatformAdmin);
    expect(puts).toEqual([
      [PLATFORM, { role: "platform_admin" }],
      [TENANT, { role: "admin" }],
    ]);
  });

  it("takes the admin area back when user management is refused", async () => {
    refused[TENANT] = new ApiError(403, "ROLE_REQUIRED", "Refused");
    await expect(setAdminAccess("u1", PlatformRole.PlatformAdmin)).rejects.toBe(refused[TENANT]);
    expect(puts.at(-1)).toEqual([PLATFORM, { role: "user" }]);
  });

  it("removes both, user management first", async () => {
    memberRole = "admin";
    await setAdminAccess("u1", PlatformRole.User);
    expect(puts).toEqual([
      [TENANT, { role: "member" }],
      [PLATFORM, { role: "user" }],
    ]);
  });

  it("changes nothing when the last person who manages users would be removed", async () => {
    refused[TENANT] = new ApiError(409, "CONFLICT", "The tenant must keep a Tenant Admin");
    await expect(setAdminAccess("u1", PlatformRole.User)).rejects.toBe(refused[TENANT]);
    expect(puts).toHaveLength(1);
  });

  it("gives user management back when the platform role cannot be removed", async () => {
    memberRole = "admin";
    refused[PLATFORM] = new ApiError(409, "LAST_PLATFORM_ADMIN", "Refused");
    await expect(setAdminAccess("u1", PlatformRole.User)).rejects.toBe(refused[PLATFORM]);
    expect(puts.at(-1)).toEqual([TENANT, { role: "admin" }]);
  });
});
