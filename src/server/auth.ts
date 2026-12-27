import { cache } from "react";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { getServerApiBaseUrl } from "@/lib/api/server-config";
import {
  AUTH_COOKIE_NAME,
  type AuthUser,
  LOGIN_PATH,
  ONBOARDING_PATH,
  REQUEST_PATH_HEADER,
  SESSION_INVALID_CODES,
  toAuthUser,
} from "@/lib/auth/auth-config";
import type { CurrentUser } from "@/lib/auth/types";
import { ApiError, type ApiResponse } from "@/types/api";

/**
 * Null only when nobody is signed in. A server that does not answer throws instead, so a restart shows the error
 * page and does not send a signed-in person to the sign-in form.
 */
export const getCurrentSession = cache(async (): Promise<CurrentUser | null> => {
  const session = (await cookies()).get(AUTH_COOKIE_NAME)?.value;
  if (!session) return null;

  try {
    const response = await fetch(`${getServerApiBaseUrl()}/auth/me`, {
      headers: { Cookie: `${AUTH_COOKIE_NAME}=${session}` },
      credentials: "include",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    const body: ApiResponse<CurrentUser> = await response.json();
    if (!body.success) {
      if (SESSION_INVALID_CODES.includes(body.error.code)) return null;
      throw new ApiError(response.status, body.error.code, body.message, body.error.details, body.meta.request_id);
    }
    if (!response.ok) throw new Error("Unable to validate session");
    return body.data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new Error("The session could not be checked: the server did not answer.", { cause: error });
  }
});

/** The sign-in form, which brings the person back to the page they opened. */
export async function loginAddress(): Promise<string> {
  const next = (await headers()).get(REQUEST_PATH_HEADER);
  return next ? `${LOGIN_PATH}?${new URLSearchParams({ next })}` : LOGIN_PATH;
}

export async function getAuthenticatedUser(projectId?: string): Promise<AuthUser | null> {
  const current = await getCurrentSession();
  if (current && !current.user.onboarded) {
    // Back to the page they opened once they have a name; `destination()` checks it is one of ours.
    const next = (await headers()).get(REQUEST_PATH_HEADER);
    redirect(next ? `${ONBOARDING_PATH}?${new URLSearchParams({ next })}` : ONBOARDING_PATH);
  }
  return current ? toAuthUser(current, projectId) : null;
}
