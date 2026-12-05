"use client";

import { cn } from "cn";

import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { PROJECT_ROLE_LABELS } from "@/lib/auth/project-access";
import { ProjectRole } from "@/types/enums";

const ROLE_TEXT: Record<ProjectRole, string> = {
  [ProjectRole.ProjectManager]: "Runs the project: members, settings, budget and archiving.",
  [ProjectRole.Researcher]: "Does the research: uploads data, starts runs and answers their stage decisions.",
  [ProjectRole.Reviewer]: "Reads everything and leaves comments. Changes nothing.",
};

/** The role to give, as one list with a title and a line for each, in the way GitHub asks for a collaborator's role. */
export function InviteRoleList({
  roles,
  value,
  onChange,
  disabled,
}: {
  roles: readonly ProjectRole[];
  value: ProjectRole;
  onChange: (role: ProjectRole) => void;
  disabled: boolean;
}) {
  return (
    <RadioGroup
      value={value}
      onValueChange={(next) => {
        const role = roles.find((item) => item === next);
        if (role) onChange(role);
      }}
      disabled={disabled}
      aria-label="Role for the new member"
      className="gap-0 divide-y overflow-hidden rounded-lg border"
    >
      {roles.map((role) => {
        const id = `invite-role-${role}`;
        return (
          <label
            key={role}
            htmlFor={id}
            className={cn(
              "flex cursor-pointer items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/50",
              "has-[[aria-checked=true]]:bg-muted/50",
              "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-inset",
              disabled && "cursor-not-allowed opacity-60",
            )}
          >
            <RadioGroupItem id={id} value={role} className="mt-0.5" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="font-medium text-sm">{PROJECT_ROLE_LABELS[role]}</span>
              <span className="text-pretty text-muted-foreground text-xs leading-relaxed">{ROLE_TEXT[role]}</span>
            </span>
          </label>
        );
      })}
    </RadioGroup>
  );
}
