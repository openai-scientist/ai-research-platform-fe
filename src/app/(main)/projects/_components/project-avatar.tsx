import { cn } from "cn";

import { getInitials } from "@/lib/utils";

const AVATAR_PALETTE = [
  "bg-sky-600 text-white",
  "bg-orange-600 text-white",
  "bg-emerald-600 text-white",
  "bg-violet-600 text-white",
  "bg-teal-600 text-white",
  "bg-rose-600 text-white",
  "bg-indigo-600 text-white",
  "bg-amber-600 text-white",
  "bg-cyan-600 text-white",
] as const;

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function getProjectAvatarTone(projectId: string): string {
  return AVATAR_PALETTE[hashString(projectId) % AVATAR_PALETTE.length];
}

export function getProjectAvatarLabel(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return getInitials(trimmed);
  return trimmed.slice(0, 2).toUpperCase();
}

export function ProjectAvatar({
  projectId,
  name,
  size = "md",
  className,
}: {
  readonly projectId: string;
  readonly name: string;
  readonly size?: "sm" | "md";
  readonly className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 select-none items-center justify-center rounded-full font-bold tracking-wide",
        size === "sm" ? "size-6 text-[9.5px]" : "size-8 text-[11.5px]",
        getProjectAvatarTone(projectId),
        className,
      )}
    >
      {getProjectAvatarLabel(name)}
    </span>
  );
}
