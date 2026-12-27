import { useMembersQuery } from "@/hooks/use-members-query";
import { useAppSelector } from "@/lib/redux/hooks";
import { selectAuth } from "@/lib/redux/slices/auth-slice";

export type PersonOf = (userId: string | null) => string;

/** Names the people of the record for the one who reads it. The reader's own acts are "You". */
export function usePersonOf(projectId: string): PersonOf {
  const me = useAppSelector(selectAuth).user?.id;
  const members = useMembersQuery(projectId, { limit: 100, status: "active" }, { silentErrorCodes: ["ROLE_REQUIRED"] });
  return (id) => {
    if (!id || id === me) return "You";
    const member = members.data?.data.find((m) => m.user_id === id);
    return member?.display_name?.trim() || "The researcher";
  };
}
