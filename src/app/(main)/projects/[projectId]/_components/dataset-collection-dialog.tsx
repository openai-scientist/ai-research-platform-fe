"use client";

import { useRef } from "react";

import { cn } from "cn";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Spinner } from "@/components/ui/spinner";
import type { CollectionInspection } from "@/lib/api/services/inspect-dataset-collection";

import { DatasetCollectionReview } from "./dataset-collection-review";
import { formatSize } from "./dataset-format";
import { FileUploadQueue, type FileUploadQueueItem } from "./file-upload-queue";

type Props = {
  stage: "choose" | "review";
  mode: "collection" | "separate";
  setMode: (mode: "collection" | "separate") => void;
  separateAvailable: boolean;
  files: FileUploadQueueItem[];
  totalBytes: number;
  accept: string;
  onAdd: (files: FileList) => void;
  onRemove: (id: string) => void;
  name: string;
  setName: (name: string) => void;
  inspection: CollectionInspection | null;
  inspectionUnavailable: boolean;
  inspecting: boolean;
  inspectProgress: number | null;
  collectionPhase: "idle" | "uploading" | "processing";
  collectionProgress: number | null;
  onContinue: () => void;
  onCreate: () => void;
  onBack: () => void;
  onClose: () => void;
  onCancelTransfer: () => void;
};

export function DatasetCollectionDialog(props: Props) {
  const addInput = useRef<HTMLInputElement>(null);
  const busy = props.inspecting || props.collectionPhase !== "idle";
  const progress = props.inspecting ? props.inspectProgress : props.collectionProgress;
  const transferring = props.inspecting ? progress === null || progress < 100 : props.collectionPhase === "uploading";
  const progressLabel = props.inspecting
    ? transferring
      ? "Uploading files for inspection"
      : "Inspecting files"
    : transferring
      ? "Uploading files to create collection"
      : "Creating collection";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) props.onClose();
      }}
    >
      <DialogContent
        showCloseButton={!busy}
        className={cn(
          "flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0",
          props.stage === "review" ? "sm:max-w-5xl" : "sm:max-w-2xl",
        )}
      >
        <DialogHeader className="border-b px-5 py-4 pr-12">
          <DialogTitle>{props.stage === "choose" ? "Import datasets" : "Review data collection"}</DialogTitle>
          <DialogDescription>
            {props.stage === "choose"
              ? `${props.files.length} files selected · ${formatSize(props.totalBytes)}`
              : "Review the inspection before creating your collection."}
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-5 py-4">
          {props.stage === "choose" ? (
            <>
              <RadioGroup
                value={props.mode}
                onValueChange={(value) => props.setMode(value as Props["mode"])}
                disabled={busy}
                aria-label="Import method"
              >
                <label
                  htmlFor="collection-import"
                  className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 has-data-checked:border-primary"
                >
                  <RadioGroupItem id="collection-import" value="collection" className="mt-0.5" />
                  <span className="flex flex-col gap-1">
                    <span className="font-medium text-sm">Create a collection</span>
                    <span className="text-muted-foreground text-xs">
                      Keep tables together and inspect possible relationships. Tables remain independent.
                    </span>
                  </span>
                </label>
                <label
                  htmlFor="separate-import"
                  className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 has-data-checked:border-primary has-disabled:opacity-50"
                >
                  <RadioGroupItem
                    id="separate-import"
                    value="separate"
                    disabled={!props.separateAvailable}
                    className="mt-0.5"
                  />
                  <span className="flex flex-col gap-1">
                    <span className="font-medium text-sm">Import separately</span>
                    <span className="text-muted-foreground text-xs">
                      Create independent datasets that can be explored individually.
                    </span>
                  </span>
                </label>
              </RadioGroup>
              <p className="text-muted-foreground text-xs">
                For a collection, files are sent once for inspection and again when you create it.
              </p>
              <div className="flex items-center justify-between gap-3">
                <span className="font-medium text-sm">Selected files</span>
                <Button variant="outline" size="sm" disabled={busy} onClick={() => addInput.current?.click()}>
                  Add files
                </Button>
              </div>
              <input
                ref={addInput}
                type="file"
                accept={props.accept}
                multiple
                className="hidden"
                onChange={(event) => {
                  if (event.target.files) props.onAdd(event.target.files);
                  event.target.value = "";
                }}
              />
              <div className="max-h-48 overflow-y-auto rounded-lg border">
                <FileUploadQueue title="Files" items={props.files} onRemove={busy ? undefined : props.onRemove} />
              </div>
            </>
          ) : (
            <>
              <label htmlFor="collection-name" className="flex flex-col gap-1.5 text-sm font-medium">
                Collection name
                <Input
                  id="collection-name"
                  value={props.name}
                  onChange={(event) => props.setName(event.target.value)}
                  disabled={busy}
                  maxLength={160}
                />
              </label>
              {props.inspection ? (
                <DatasetCollectionReview inspection={props.inspection} />
              ) : props.inspectionUnavailable ? (
                <p className="text-muted-foreground text-sm">
                  Inspection is unavailable on this server. You can still create a collection; its tables will remain
                  independent.
                </p>
              ) : null}
            </>
          )}
          {busy && (
            <div role="status" className="flex flex-col gap-2 text-sm">
              <span>
                {progressLabel}
                {transferring && progress !== null ? ` · ${progress}%` : "…"}
              </span>
              {transferring && progress !== null && <Progress value={progress} aria-label={progressLabel} />}
            </div>
          )}
          {props.stage === "review" && props.collectionPhase !== "idle" && (
            <FileUploadQueue title="Files" items={props.files} />
          )}
        </div>
        <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none px-5 py-3">
          {busy ? (
            <Button
              variant="outline"
              disabled={!props.inspecting && props.collectionPhase === "processing"}
              onClick={props.onCancelTransfer}
            >
              Cancel upload
            </Button>
          ) : (
            <Button variant="outline" onClick={props.stage === "review" ? props.onBack : props.onClose}>
              {props.stage === "review" ? "Back" : "Cancel"}
            </Button>
          )}
          <Button
            disabled={busy || (props.stage === "review" && props.name.trim().length < 2)}
            onClick={props.stage === "choose" ? props.onContinue : props.onCreate}
          >
            {busy && <Spinner data-icon="inline-start" />}
            {props.stage === "choose" ? "Continue" : "Create collection"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
