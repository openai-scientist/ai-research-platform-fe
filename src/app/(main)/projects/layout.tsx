import type { ReactNode } from "react";

import { redirect } from "next/navigation";

import { canAccessProjects, getRoleHomePath } from "@/lib/auth/auth-config";
import { getAuthenticatedUser, loginAddress } from "@/server/auth";

export default async function Layout({ children }: Readonly<{ children: ReactNode }>) {
  const user = await getAuthenticatedUser();

  if (!user) {
    redirect(await loginAddress());
  }

  if (!canAccessProjects(user.platform_role)) {
    redirect(getRoleHomePath(user.platform_role));
  }

  return children;
}
