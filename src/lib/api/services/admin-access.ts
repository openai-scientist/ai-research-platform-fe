import { ApiError, type ApiResult } from "@/types/api";
import { PlatformRole } from "@/types/enums";

import apiService from "../core";
import { fetchAdmin, type UserDetailResponse } from "./fetch-admin";

type TenantRole = "admin" | "member";

interface TenantItem {
  id: string;
}

interface TenantMemberItem {
  user_id: string;
  role: TenantRole;
}

const membersPath = (tenantId: string) => `/tenants/${encodeURIComponent(tenantId)}/members`;

const setTenantRole = (tenantId: string, userId: string, role: TenantRole) =>
  apiService.put<ApiResult<TenantMemberItem>>(`${membersPath(tenantId)}/${encodeURIComponent(userId)}/role`, { role });

/** The organisation the signed-in admin manages the user in, with the role the user has there now. */
async function findTenantRole(userId: string): Promise<{ tenantId: string; role: TenantRole }> {
  const tenants = await apiService.get<ApiResult<TenantItem[]>>("/admin/tenants");
  for (const { id } of tenants.data.data) {
    try {
      const members = await apiService.get<ApiResult<TenantMemberItem[]>>(membersPath(id));
      const member = members.data.data.find((item) => item.user_id === userId);
      if (member) return { tenantId: id, role: member.role };
    } catch (error) {
      // Only the admin's own organisation lists its people; the others refuse.
      if (!(error instanceof ApiError && error.code === "ROLE_REQUIRED")) throw error;
    }
  }
  throw new ApiError(403, "ROLE_REQUIRED", "You can't change admin access for this user.");
}

/** Runs the second change; when it fails, takes the first one back and reports why the second failed. */
async function orUndo<T>(change: () => Promise<T>, undo: () => Promise<unknown>): Promise<T> {
  try {
    return await change();
  } catch (error) {
    await undo().catch(() => undefined);
    throw error;
  }
}

/**
 * Grants or removes admin access as one thing. The backend keeps two roles: Platform Admin opens the admin
 * area, and Tenant Admin manages its users. With only the first, the Users page refuses the new admin.
 */
export async function setAdminAccess(userId: string, role: PlatformRole): Promise<UserDetailResponse> {
  const { tenantId, role: before } = await findTenantRole(userId);
  const setPlatformRole = (next: PlatformRole) => fetchAdmin.updatePlatformRole(userId, { role: next });

  if (role === PlatformRole.PlatformAdmin) {
    const result = await setPlatformRole(role);
    await orUndo(
      () => setTenantRole(tenantId, userId, "admin"),
      () => setPlatformRole(PlatformRole.User),
    );
    return result;
  }

  // User management goes first: the last person who has it is refused here, before anything changed.
  await setTenantRole(tenantId, userId, "member");
  return orUndo(
    () => setPlatformRole(role),
    () => setTenantRole(tenantId, userId, before),
  );
}
