"use client";

import type { ReactNode } from "react";

import { Inbox } from "lucide-react";
import { toast } from "sonner";

import { ListRowsSkeleton } from "@/app/(main)/_components/content-skeletons";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { PROJECT_ROLE_LABELS } from "@/lib/auth/project-access";
import { DATASET_FILE_TYPES, type DatasetFileType, datasetFileRejection } from "@/lib/dataset-file";
import { ProjectRole } from "@/types/enums";

export interface WorkspaceProps {
  project: ProjectItem;
  canWrite: boolean;
  canManage: boolean;
  userId: string;
}

// Shared hooks own API error toasts; event handlers must also consume rejected promises.
/** A success toast: one line, or a short title with the long part (a name, an email) below it. */
export type SuccessMessage = string | { title: string; description: string };

export async function perform<T>(action: () => Promise<T>, success?: SuccessMessage): Promise<T | undefined> {
  try {
    const result = await action();
    if (typeof success === "string") toast.success(success);
    else if (success) toast.success(success.title, { description: success.description });
    return result;
  } catch {
    return undefined;
  }
}

const emptyDescriptions: Record<string, string> = {
  Runs: "Save a research question and upload a dataset, then start your first run.",
  Datasets: "Upload a CSV dataset to prepare your research.",
  Designs: "A design plans how one hypothesis will be tested. Execution runs it once it is approved.",
  Comments: "Add a comment to start the discussion.",
};

export function ListState({
  pending,
  failed,
  empty,
  title,
  retry,
  loading,
}: {
  pending: boolean;
  failed: boolean;
  empty: boolean;
  title: string;
  retry: () => unknown;
  /** What stands in while it loads, shaped like the content; rows of a list by default. */
  loading?: ReactNode;
}) {
  if (pending) return loading ?? <ListRowsSkeleton label={`Loading ${title.toLowerCase()}`} />;
  if (failed)
    return (
      <Button variant="outline" onClick={() => void retry()}>
        Reload {title.toLowerCase()}
      </Button>
    );
  if (!empty) return null;
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Inbox />
        </EmptyMedia>
        <EmptyTitle>No {title.toLowerCase()} yet</EmptyTitle>
        <EmptyDescription>{emptyDescriptions[title] ?? "Records will appear here when available."}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

export function LoadMore({
  visible,
  pending,
  onClick,
}: {
  visible: boolean;
  pending: boolean;
  onClick: () => unknown;
}) {
  return visible ? (
    <Button variant="outline" disabled={pending} onClick={() => void onClick()}>
      Load more
    </Button>
  ) : null;
}

export function ConfirmAction({
  title,
  description,
  disabled,
  onConfirm,
}: {
  title: string;
  description: string;
  disabled?: boolean;
  onConfirm: () => unknown;
}) {
  return (
    <ConfirmDialog
      title={`${title}?`}
      description={description}
      onConfirm={() => void onConfirm()}
      trigger={
        <Button variant="outline" disabled={disabled}>
          {title}
        </Button>
      }
    />
  );
}

/** What each role lets that person do. */
export const ROLE_DESCRIPTIONS: Record<ProjectRole, string> = {
  [ProjectRole.ProjectManager]: "Manages members and settings, and approves datasets and handoffs.",
  [ProjectRole.Researcher]: "Uploads data, starts research runs and works on the results.",
};

/** The roles a Project Manager can give someone who is already a member; inviting offers fewer. */
const MEMBER_ROLES = [ProjectRole.ProjectManager, ProjectRole.Researcher] as const;

/** A role picker whose options say what the role allows; the closed trigger shows the name only. */
export function RoleSelect({
  value,
  onChange,
  disabled,
  label,
  className,
}: {
  value: ProjectRole;
  onChange: (role: ProjectRole) => void;
  disabled?: boolean;
  label: string;
  className?: string;
}) {
  return (
    <Select
      value={value}
      onValueChange={(role) => {
        const next = MEMBER_ROLES.find((item) => item === role);
        if (next) onChange(next);
      }}
      disabled={disabled}
    >
      <SelectTrigger aria-label={label} className={className}>
        <SelectValue>{PROJECT_ROLE_LABELS[value]}</SelectValue>
      </SelectTrigger>
      <SelectContent className="max-w-72">
        <SelectGroup>
          {MEMBER_ROLES.map((role) => (
            <SelectItem key={role} value={role} className="items-start py-2">
              <span className="flex flex-col gap-0.5">
                <span>{PROJECT_ROLE_LABELS[role]}</span>
                <span className="whitespace-normal text-muted-foreground text-xs">{ROLE_DESCRIPTIONS[role]}</span>
              </span>
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

export function ActionRow({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2">{children}</div>;
}

export function validateDatasetFile(
  file: File | null,
  types: readonly DatasetFileType[] = DATASET_FILE_TYPES,
): file is File {
  const reason = datasetFileRejection(file, types);
  if (reason) {
    toast.error(reason);
    return false;
  }
  return true;
}
