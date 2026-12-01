"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useMembersQuery } from "@/hooks/use-members-query";
import { resolveAvatarUrl } from "@/lib/auth/avatar";
import { PROJECT_ROLE_LABELS } from "@/lib/auth/project-access";
import { getInitials } from "@/lib/utils";

import { RoleBadge } from "./member-badges";

/** A project member in a line of text: picture, name and role. Someone who left the project shows as such. */
export function MemberByline({
  projectId,
  userId,
  quiet = false,
}: {
  projectId: string;
  userId: string;
  /** In running text: a smaller picture, the name in the text's own colour, and the role in the tooltip only. */
  quiet?: boolean;
}) {
  const members = useMembersQuery(projectId);
  const member = members.data?.data.find((item) => item.user_id === userId);
  if (!member) return <span className="text-muted-foreground">{members.isPending ? "…" : "a former member"}</span>;
  const name = member.display_name ?? member.email;
  return (
    <span
      className="inline-flex items-center gap-1.5 align-middle"
      title={quiet ? `${name} · ${PROJECT_ROLE_LABELS[member.role]} · ${member.email}` : member.email}
    >
      <Avatar className={quiet ? "size-4" : "size-5"}>
        <AvatarImage src={resolveAvatarUrl(member.avatar_url)} alt="" crossOrigin="use-credentials" />
        <AvatarFallback className="text-[8px]">{getInitials(name)}</AvatarFallback>
      </Avatar>
      <span className={quiet ? "text-foreground" : "font-medium text-foreground"}>{name}</span>
      {!quiet && <RoleBadge role={member.role} className="h-4 px-1.5 text-[10px]" />}
    </span>
  );
}
