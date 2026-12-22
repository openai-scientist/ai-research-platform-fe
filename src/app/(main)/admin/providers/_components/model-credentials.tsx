"use client";

import { useState } from "react";

import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useApiMutation, useApiQuery } from "@/hooks/use-api";
import { adminKeys } from "@/lib/api/query-keys";
import { fetchAdmin, type ModelCredential, type ModelRole } from "@/lib/api/services/fetch-admin";

import { formatTimestamp } from "../../../projects/[projectId]/workspaces/_components/config-settings-shared";
import { RUN_MODEL_DETAILS } from "../../_components/run-models";
import { StatusChip } from "./connection-card";

const STATE = {
  active: { tone: "ok", label: "In use" },
  superseded: { tone: "muted", label: "Replaced" },
  revoked: { tone: "error", label: "Revoked" },
} as const;

function endOf(key: ModelCredential): string {
  if (key.revoked_at) return ` · revoked ${formatTimestamp(key.revoked_at)}`;
  if (key.superseded_at) return ` · replaced ${formatTimestamp(key.superseded_at)}`;
  return "";
}

/** Every key version of one role, newest first, and revoking the one in force. No value ever comes back. */
export function ModelCredentials({ role }: { readonly role: ModelRole }) {
  const [confirming, setConfirming] = useState(false);
  const title = RUN_MODEL_DETAILS[role].title;
  const keys = useApiQuery(
    adminKeys.modelCredentials(role),
    async (signal) => (await fetchAdmin.getModelCredentials(role, signal)).data,
  );
  // Invalidating the profiles also covers this history: its key sits under theirs.
  const revoke = useApiMutation(() => fetchAdmin.revokeModelCredential(role), [adminKeys.models()]);
  const inForce = keys.data?.[0]?.state === "active";

  return (
    <section aria-label={`${title} key history`} className="flex min-w-0 flex-col gap-2 border-t pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium text-sm">Key history</h3>
        {inForce && (
          <AlertDialog open={confirming} onOpenChange={setConfirming}>
            <AlertDialogTrigger asChild>
              <Button type="button" variant="destructive" size="sm">
                Revoke key
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Revoke the {title.toLowerCase()} key?</AlertDialogTitle>
                <AlertDialogDescription>
                  The key is wiped at once and cannot be brought back.{" "}
                  {role === "explore"
                    ? "Explore falls back to the Stage model until a new Explore key is saved."
                    : `No run starts with the ${title.toLowerCase()} until a new key is saved.`}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={revoke.isPending}>Cancel</AlertDialogCancel>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={revoke.isPending}
                  onClick={() =>
                    revoke.mutate(undefined, {
                      onSuccess: () => {
                        setConfirming(false);
                        toast.success(`${title} key revoked.`);
                      },
                    })
                  }
                >
                  {revoke.isPending && <Spinner data-icon="inline-start" />}
                  Revoke key
                </Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>
      {keys.isPending && <Skeleton className="h-12 w-full rounded-lg" />}
      {keys.data?.length === 0 && <p className="text-muted-foreground text-xs">No key has been saved.</p>}
      {keys.data && keys.data.length > 0 && (
        <ul className="max-h-40 divide-y overflow-y-auto rounded-lg border">
          {keys.data.map((key) => (
            <li key={key.version} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="min-w-0 text-xs">
                <span className="font-medium">Version {key.version}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · saved {formatTimestamp(key.created_at)}
                  {endOf(key)}
                </span>
              </span>
              <StatusChip tone={STATE[key.state].tone}>{STATE[key.state].label}</StatusChip>
            </li>
          ))}
        </ul>
      )}
      {keys.isError && (
        <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => void keys.refetch()}>
          Retry loading the key history
        </Button>
      )}
    </section>
  );
}
