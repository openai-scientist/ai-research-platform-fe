"use client";

import { User } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useMembersQuery } from "@/hooks/use-members-query";
import { resolveAvatarUrl } from "@/lib/auth/avatar";
import { getInitials } from "@/lib/utils";

/** The picture of the member who asked a question, on its node of the rail; a person glyph when unknown. */
export function AskerAvatar({ projectId, userId }: { projectId: string; userId: string | null | undefined }) {
  const members = useMembersQuery(projectId);
  const member = userId ? members.data?.data.find((item) => item.user_id === userId) : undefined;
  if (!member) {
    return (
      <span className="grid size-5 place-items-center rounded-full bg-background text-muted-foreground ring-1 ring-border">
        <User className="size-3" aria-hidden="true" />
      </span>
    );
  }
  const name = member.display_name ?? member.email;
  return (
    <Avatar className="size-5 ring-2 ring-background" title={name}>
      <AvatarImage src={resolveAvatarUrl(member.avatar_url)} alt={name} crossOrigin="use-credentials" />
      <AvatarFallback className="bg-muted font-medium text-[8px] text-foreground">{getInitials(name)}</AvatarFallback>
    </Avatar>
  );
}
