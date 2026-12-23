"use client";

import { cn } from "cn";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useMembersQuery } from "@/hooks/use-members-query";
import { resolveAvatarUrl } from "@/lib/auth/avatar";
import { useAppSelector } from "@/lib/redux/hooks";
import { selectAuth } from "@/lib/redux/slices/auth-slice";
import { getInitials } from "@/lib/utils";

import { starterName } from "./run-starter-name";

// The API's largest page; a project with more members shows nothing for those past it.
const MEMBERS = { limit: 100, status: "active" } as const;

/** Small byline for a run or design: who opened it. Renders nothing when that is not known. */
export function RunStarter({
  projectId,
  starterId,
  verb = "Started",
  className,
}: {
  projectId: string;
  starterId: string | null | undefined;
  verb?: "Started" | "Created";
  className?: string;
}) {
  const { user } = useAppSelector(selectAuth);
  const members = useMembersQuery(projectId, MEMBERS, { enabled: Boolean(starterId) });
  const list = members.data?.data;
  const name = starterName({
    starterId,
    currentUserId: user?.id,
    members: list,
    complete: Boolean(list) && (list?.length ?? 0) < MEMBERS.limit,
  });
  if (!name) return null;
  const member = list?.find((item) => item.user_id === starterId);
  return (
    <span
      className={cn("inline-flex min-w-0 items-center gap-1 align-middle font-sans", className)}
      title={`${verb} by ${name}`}
    >
      <Avatar aria-hidden className="size-4">
        <AvatarImage src={resolveAvatarUrl(member?.avatar_url)} alt="" crossOrigin="use-credentials" />
        <AvatarFallback className="text-[8px]">
          {getInitials(member?.display_name || member?.email || name)}
        </AvatarFallback>
      </Avatar>
      <span className="sr-only">{verb} by </span>
      <span className="truncate">{name}</span>
    </span>
  );
}
