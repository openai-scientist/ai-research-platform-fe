"use client";

import { useEffect, useRef, useState } from "react";

import { Pencil } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

import { TITLE_MAX } from "./new-design-draft";

export type Editing = "name" | "run" | null;

/** The choice of a run that does not exist yet. */
export const NEW_RUN = "__new__";

export type RunChoice = { id: string; number: string; label: string };

/** The design's name and the run it goes into, in one quiet line. Either one opens in place. */
export function NameAndRun({
  title,
  several,
  runs,
  runChoice,
  canStart,
  locked,
  editing,
  onEditing,
  onTitle,
  onRun,
}: {
  title: string;
  several: boolean;
  runs: readonly RunChoice[];
  runChoice: string;
  canStart: boolean;
  /** Something was created already: the run stays, and nothing can be changed while creating. */
  locked: boolean;
  editing: Editing;
  onEditing: (editing: Editing) => void;
  onTitle: (title: string) => void;
  onRun: (run: string) => void;
}) {
  const before = useRef(title);
  const nameButton = useRef<HTMLButtonElement>(null);
  const runButton = useRef<HTMLButtonElement>(null);
  const [returnTo, setReturnTo] = useState<Editing>(null);
  useEffect(() => {
    if (editing || !returnTo) return;
    (returnTo === "name" ? nameButton : runButton).current?.focus();
    setReturnTo(null);
  }, [editing, returnTo]);

  function close(from: Editing) {
    setReturnTo(from);
    onEditing(null);
  }

  const run = runs.find((r) => r.id === runChoice);

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 text-muted-foreground">
      {editing === "name" ? (
        <div className="flex w-full flex-col gap-1">
          <Input
            id="nd-title"
            aria-label="Design name"
            autoFocus
            className="text-foreground"
            value={title}
            maxLength={TITLE_MAX}
            onFocus={() => {
              before.current = title;
            }}
            onChange={(e) => onTitle(e.target.value)}
            onBlur={() => onEditing(null)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== "Escape") return;
              e.preventDefault();
              if (e.key === "Escape") onTitle(before.current);
              close("name");
            }}
          />
          <p className="text-xs">
            Enter keeps it, Escape cancels.{several && " Each design's name starts with H1, H2 and so on."}
          </p>
        </div>
      ) : (
        <p className="flex min-w-0 max-w-full items-center gap-1">
          <span className="truncate text-foreground" title={title}>
            {title || "Untitled"}
          </span>
          <Button
            ref={nameButton}
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Rename"
            title="Rename"
            disabled={locked}
            onClick={() => onEditing("name")}
          >
            <Pencil />
          </Button>
        </p>
      )}

      {editing === "run" ? (
        <NativeSelect
          id="nd-run"
          aria-label="Design run"
          autoFocus
          className="w-full text-foreground"
          value={runChoice}
          onChange={(e) => onRun(e.target.value)}
          onBlur={() => onEditing(null)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== "Escape") return;
            e.preventDefault();
            close("run");
          }}
        >
          {runs.map((r) => (
            <NativeSelectOption key={r.id} value={r.id}>
              {r.label}
            </NativeSelectOption>
          ))}
          {canStart && <NativeSelectOption value={NEW_RUN}>Start a new run</NativeSelectOption>}
        </NativeSelect>
      ) : (
        <p className="flex items-center gap-1.5">
          {run ? `Goes into Run #${run.number}` : "A new run is started"}
          {runs.length > 0 && (
            <Button
              ref={runButton}
              type="button"
              variant="link"
              className="h-auto px-0"
              aria-label="Change the run"
              disabled={locked}
              onClick={() => onEditing("run")}
            >
              change
            </Button>
          )}
        </p>
      )}
    </div>
  );
}
