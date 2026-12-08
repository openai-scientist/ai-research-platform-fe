"use client";

import { type FormEvent, useState } from "react";

import { useRouter } from "next/navigation";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { useCreateWorkspaceMutation } from "@/hooks/use-workspaces-query";
import {
  isWorkspaceKind,
  WORKSPACE_KIND_INFO,
  WORKSPACE_KINDS,
  type WorkspaceKind,
} from "@/lib/api/services/fetch-workspaces";

import { workspaceUrl } from "./workspace-links";

/** Names a new workspace of one stage and opens it. The kind is fixed when it was chosen before the dialog. */
export function CreateWorkspaceDialog({
  projectId,
  kind: fixedKind,
  open,
  onOpenChange,
}: {
  projectId: string;
  kind: WorkspaceKind | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const create = useCreateWorkspaceMutation(projectId);
  const [kind, setKind] = useState<WorkspaceKind>(fixedKind ?? "data");
  const [name, setName] = useState("");
  const chosen = fixedKind ?? kind;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return void toast.error("Name the workspace.");
    try {
      const workspace = await create.mutateAsync({ kind: chosen, name: trimmed });
      toast.success("Workspace created", { description: workspace.name });
      onOpenChange(false);
      setName("");
      router.push(workspaceUrl(projectId, workspace.id));
    } catch {
      // The mutation hook already showed the error.
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (create.isPending ? undefined : onOpenChange(next))}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>
              {fixedKind ? `New ${WORKSPACE_KIND_INFO[fixedKind].label} workspace` : "New workspace"}
            </DialogTitle>
            <DialogDescription>A workspace is one stage of this study, with a studio of its own.</DialogDescription>
          </DialogHeader>
          {!fixedKind && (
            <Field>
              <FieldLabel htmlFor="new-workspace-kind">Stage</FieldLabel>
              <Select value={kind} onValueChange={(value) => isWorkspaceKind(value) && setKind(value)}>
                <SelectTrigger id="new-workspace-kind" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {WORKSPACE_KINDS.map((item) => (
                    <SelectItem key={item} value={item}>
                      {WORKSPACE_KIND_INFO[item].label} · {WORKSPACE_KIND_INFO[item].stage}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldDescription>{WORKSPACE_KIND_INFO[kind].description}</FieldDescription>
            </Field>
          )}
          <Field>
            <FieldLabel htmlFor="new-workspace-name">Name</FieldLabel>
            <Input
              id="new-workspace-name"
              value={name}
              maxLength={120}
              autoComplete="off"
              placeholder={`${WORKSPACE_KIND_INFO[chosen].label} workspace`}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending && <Spinner data-icon="inline-start" />}
              Create
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
