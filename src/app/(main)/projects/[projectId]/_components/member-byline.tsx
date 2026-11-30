"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useMembersQuery } from "@/hooks/use-members-query";
import { resolveAvatarUrl } from "@/lib/auth/avatar";
import { getInitials } from "@/lib/utils";

import { RoleBadge } from "./member-badges";

/** A project member in a line of text: picture, name and role. Someone who left the project shows as such. */
export function MemberByline({ projectId, userId }: { projectId: string; userId: string }) {
  const members = useMembersQuery(projectId);
  const member = members.data?.data.find((item) => item.user_id === userId);
  if (!member) return <span className="text-muted-foreground">{members.isPending ? "…" : "a former member"}</span>;
  const name = member.display_name ?? member.email;
  return (
    <span className="inline-flex items-center gap-1.5 align-middle" title={member.email}>
      <Avatar className="size-5">
        <AvatarImage src={resolveAvatarUrl(member.avatar_url)} alt="" crossOrigin="use-credentials" />
        <AvatarFallback className="text-[9px]">{getInitials(name)}</AvatarFallback>
      </Avatar>
      <span className="font-medium text-foreground">{name}</span>
      <RoleBadge role={member.role} className="h-4 px-1.5 text-[10px]" />
    </span>
  );
}
