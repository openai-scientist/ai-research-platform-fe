import { getAvatarTone } from "@/app/(main)/dashboard/users/_components/users-columns";
import { Avatar, AvatarFallback, AvatarGroup, AvatarGroupCount, AvatarImage } from "@/components/ui/avatar";
import type { ProjectProgress } from "@/lib/api/services/fetch-project";
import { resolveAvatarUrl } from "@/lib/auth/avatar";
import { getInitials } from "@/lib/utils";

/** The first few members of a project as faces, and how many more there are. */
export function ProjectPeople({ people, people_count: count }: Pick<ProjectProgress, "people" | "people_count">) {
  const shown = people.slice(0, count > 4 ? 3 : 4);
  const more = count - shown.length;
  const names = shown.map((person) => person.display_name).join(", ");
  return (
    <AvatarGroup title={more > 0 ? `${names} and ${more} more` : names}>
      {shown.map((person) => (
        <Avatar key={person.user_id} size="sm" className={getAvatarTone(person.display_name)}>
          <AvatarImage
            src={resolveAvatarUrl(person.avatar_url)}
            alt={person.display_name}
            crossOrigin="use-credentials"
          />
          <AvatarFallback>{getInitials(person.display_name)}</AvatarFallback>
        </Avatar>
      ))}
      {more > 0 && <AvatarGroupCount className="text-[10px]">+{more}</AvatarGroupCount>}
    </AvatarGroup>
  );
}
