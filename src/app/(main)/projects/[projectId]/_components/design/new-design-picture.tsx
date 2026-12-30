"use client";

import { cn } from "cn";
import { ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";

export const columnWords = (name: string) => name.replaceAll("_", " ");

export const chipId = (id: string, name: string) => `${id}-chip-${name}`;

/** What a prediction tests, as two groups of columns. A column moves to the other side when pressed. */
export function ComparisonPicture({
  id,
  columns,
  baseline,
  meanings,
  invalid,
  disabled,
  onMove,
}: {
  id: string;
  columns: readonly string[];
  baseline: readonly string[];
  meanings: ReadonlyMap<string, string>;
  invalid: boolean;
  disabled: boolean;
  onMove: (name: string) => void;
}) {
  const chips = (names: readonly string[], known: boolean) =>
    names.map((name) => (
      <li key={name} className="min-w-0 max-w-full">
        <Button
          id={chipId(id, name)}
          type="button"
          size="sm"
          variant={known ? "outline" : "default"}
          className="max-w-full"
          disabled={disabled}
          title={[name, meanings.get(name)].filter(Boolean).join(": ")}
          onClick={() => onMove(name)}
        >
          <span className="truncate">{columnWords(name)}</span>
        </Button>
      </li>
    ));
  const known = columns.filter((name) => baseline.includes(name));
  const added = columns.filter((name) => !baseline.includes(name));

  return (
    <div className="grid items-stretch gap-1.5 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
      <Side label="Already known" empty="Nothing: compared with a simple guess" count={known.length}>
        {chips(known, true)}
      </Side>
      <ArrowRight
        aria-hidden
        className="size-4 rotate-90 self-center justify-self-center text-muted-foreground sm:rotate-0"
      />
      <Side
        id={`nd-${id}.baseline`}
        label="Added to test"
        empty="Nothing yet"
        count={added.length}
        className={cn("border-primary/30 bg-primary/5", invalid && "border-destructive")}
      >
        {chips(added, false)}
      </Side>
    </div>
  );
}

function Side({
  id,
  label,
  empty,
  count,
  className,
  children,
}: {
  id?: string;
  label: string;
  empty: string;
  count: number;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <fieldset id={id} tabIndex={-1} className={cn("min-w-0 rounded-lg border p-2.5 outline-none", className)}>
      <legend className="sr-only">{label}</legend>
      <p aria-hidden className="mb-2 font-medium text-muted-foreground text-xs">
        {label}
      </p>
      {count ? (
        <ul className="flex flex-wrap gap-1.5">{children}</ul>
      ) : (
        <p className="text-muted-foreground text-xs">{empty}</p>
      )}
    </fieldset>
  );
}
