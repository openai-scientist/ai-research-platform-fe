"use client";

import Link from "next/link";

import { AlertCircle, ArrowUpRight } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

import type { StudioErrorAction, StudioInlineError } from "./data-studio-errors";

/** What the person can do about an error, as buttons. */
export function StudioErrorActions({
  actions,
  onAction,
}: {
  actions: StudioInlineError["actions"];
  onAction?: (action: StudioErrorAction) => void;
}) {
  return actions.map((action) =>
    action.kind === "upload_dataset" ? (
      <Button key={`${action.kind}:${action.href}`} asChild size="xs" variant="outline">
        <Link href={action.href}>
          {action.label}
          <ArrowUpRight data-icon="inline-end" />
        </Link>
      </Button>
    ) : (
      <Button
        key={`${action.kind}:${action.label}`}
        type="button"
        size="xs"
        variant="outline"
        onClick={() => onAction?.(action)}
      >
        {action.label}
      </Button>
    ),
  );
}

export function StudioErrorAlert({
  error,
  onAction,
}: {
  error: StudioInlineError;
  onAction?: (action: StudioErrorAction) => void;
}) {
  return (
    <Alert variant="destructive" className="border-destructive/40 bg-destructive/5">
      <AlertCircle />
      <AlertTitle>{error.title}</AlertTitle>
      <AlertDescription className="flex flex-col gap-2">
        <p className="text-foreground/90 text-xs leading-relaxed">{error.message}</p>
        {error.actions.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <StudioErrorActions actions={error.actions} onAction={onAction} />
          </div>
        )}
      </AlertDescription>
    </Alert>
  );
}
