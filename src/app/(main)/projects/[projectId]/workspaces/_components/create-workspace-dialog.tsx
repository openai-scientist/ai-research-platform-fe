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
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useCreateWorkspaceMutation } from "@/hooks/use-workspaces-query";
import { type ProjectWorkspace, WORKSPACE_KIND_INFO, type WorkspaceKind } from "@/lib/api/services/fetch-workspaces";

import { workspaceUrl } from "./workspace-links";

/** Names a new workspace (name-only) and opens its studio directly. Defaults to kind `data`. */
export function CreateWorkspaceDialog({
  projectId,
  kind: fixedKind,
  open,
  onOpenChange,
  onCreated,
}: {
  projectId: string;
  kind: WorkspaceKind | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (workspace: ProjectWorkspace) => void;
}) {
  const router = useRouter();
  const create = useCreateWorkspaceMutation(projectId);
  const [name, setName] = useState("");
  const chosen: WorkspaceKind = fixedKind ?? "data";
  const label = WORKSPACE_KIND_INFO[chosen].label;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return void toast.error("Name the workspace.");
    try {
      const workspace = await create.mutateAsync({ kind: chosen, name: trimmed });
      toast.success("Workspace created", { description: workspace.name });
      onCreated?.(workspace);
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
            <DialogTitle>{`New ${label} workspace`}</DialogTitle>
            <DialogDescription>
              {chosen === "data"
                ? "Name it and open it. You add the data inside the workspace."
                : "Name it and open it."}
            </DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="new-workspace-name">Name</FieldLabel>
              <Input
                id="new-workspace-name"
                value={name}
                maxLength={120}
                autoComplete="off"
                autoFocus
                placeholder={chosen === "data" ? "Wine exploration" : `${label} workspace`}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={create.isPending} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={create.isPending || !name.trim()}>
              {create.isPending && <Spinner data-icon="inline-start" />}
              Create and open
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
