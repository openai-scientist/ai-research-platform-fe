import type { ProjectMemberItem } from "@/lib/api/services/fetch-members";

/**
 * Who to name as the person that started something: "You", the member's name, or "Former member".
 * Null when nobody is known, or while the member list cannot say for certain.
 */
export function starterName({
  starterId,
  currentUserId,
  members,
  complete,
}: {
  starterId: string | null | undefined;
  currentUserId: string | undefined;
  members: readonly ProjectMemberItem[] | undefined;
  /** The list holds every active member, so someone missing from it has left the project. */
  complete: boolean;
}): string | null {
  if (!starterId) return null;
  if (starterId === currentUserId) return "You";
  const member = members?.find((item) => item.user_id === starterId);
  if (member) return member.display_name?.trim() || member.email;
  return members && complete ? "Former member" : null;
}
