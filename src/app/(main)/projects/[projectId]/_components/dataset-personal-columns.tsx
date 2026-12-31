"use client";

import { useState } from "react";

import { ShieldAlert } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { usePersonalColumnsQuery, useSavePersonalColumnsMutation } from "@/hooks/use-datasets-query";
import type { DatasetItem, PersonalColumn } from "@/lib/api/services/fetch-datasets";

import { columnsToSave, pendingChanges, unconfirmedCount } from "./personal-columns";
import { perform } from "./workspace-ui";

const SOURCE_WORDS: Record<PersonalColumn["source"], string> = {
  confirmed: "Confirmed",
  detected: "Detected",
  unread: "Not checked",
};

/**
 * Which columns hold personal data. The preview hides a column marked personal and shows one marked
 * otherwise; a column nobody decided on is still guessed from its header and its cells.
 */
export function PersonalColumnsButton({
  dataset,
  projectId,
  open: controlledOpen,
  onOpenChange,
  onSaved,
}: {
  dataset: Pick<DatasetItem, "id" | "name">;
  projectId: string;
  /** Opened from elsewhere, such as a menu item: the dialog is then shown without a button of its own. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onSaved?: () => void;
}) {
  const [ownOpen, setOwnOpen] = useState(false);
  const controlled = controlledOpen !== undefined;
  const open = controlled ? controlledOpen : ownOpen;
  const setOpen = controlled ? (next: boolean) => onOpenChange?.(next) : setOwnOpen;
  const [edits, setEdits] = useState<Record<string, boolean>>({});
  const query = usePersonalColumnsQuery(projectId, dataset.id, open);
  const save = useSavePersonalColumnsMutation(projectId, dataset.id);
  const columns = query.data?.data.columns ?? [];
  const canEdit = Boolean(query.data?.data.can_edit);
  const changes = pendingChanges(columns, edits);
  const unconfirmed = unconfirmedCount(columns);

  return (
    <>
      {!controlled && (
        <Button variant="outline" onClick={() => setOpen(true)}>
          <ShieldAlert data-icon="inline-start" />
          Personal data
        </Button>
      )}
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setEdits({});
        }}
      >
        <DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
          <DialogHeader className="border-b px-5 py-4 pr-12">
            <DialogTitle>Personal data in {dataset.name}</DialogTitle>
            <DialogDescription>
              {canEdit
                ? "Mark the columns that identify a person. Previews hide them, whoever opens the dataset."
                : "Columns marked personal are hidden in previews. The member who uploaded the dataset or a Project Manager can change this."}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
            {query.isPending && (
              <div className="flex flex-col gap-2">
                {[0, 1, 2, 3].map((row) => (
                  <Skeleton key={row} className="h-9 w-full" />
                ))}
              </div>
            )}
            {query.isError && (
              <Button variant="outline" onClick={() => void query.refetch()}>
                Reload columns
              </Button>
            )}
            <ul className="flex flex-col divide-y">
              {columns.map((column) => {
                const personal = edits[column.column] ?? column.personal;
                const id = `personal-${column.column}`;
                const changed = column.column in edits && edits[column.column] !== column.personal;
                return (
                  <li key={column.column} className="flex min-w-0 items-center gap-3 py-2.5">
                    <label htmlFor={id} className="min-w-0 flex-1 truncate font-mono text-sm" title={column.column}>
                      {column.column}
                    </label>
                    <Badge variant="outline" className="shrink-0 font-normal text-muted-foreground">
                      {changed ? "Changed" : SOURCE_WORDS[column.source]}
                    </Badge>
                    <Switch
                      id={id}
                      checked={personal}
                      disabled={!canEdit || save.isPending}
                      aria-label={`${column.column} holds personal data`}
                      onCheckedChange={(checked) => setEdits((current) => ({ ...current, [column.column]: checked }))}
                    />
                  </li>
                );
              })}
            </ul>
            {unconfirmed > 0 && (
              <p className="pt-3 text-muted-foreground text-xs">
                {unconfirmed} of {columns.length} columns wait for you to confirm. Until then the assistant may not read
                them.
              </p>
            )}
          </div>
          <DialogFooter className="m-0 items-center border-t bg-muted/50 px-5 py-3">
            {canEdit && (
              <Button
                disabled={save.isPending || (changes.length === 0 && unconfirmed === 0)}
                onClick={async () => {
                  const done = await perform(
                    () => save.mutateAsync(columnsToSave(columns, edits)),
                    `Personal data columns saved for "${dataset.name}".`,
                  );
                  if (done) {
                    setEdits({});
                    setOpen(false);
                    onSaved?.();
                  }
                }}
              >
                {changes.length ? "Save changes" : "Confirm as shown"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
