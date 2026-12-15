"use client";

import Link from "next/link";

import { AlertCircle, ArrowUpRight } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

import type { StudioErrorAction, StudioInlineError } from "./data-studio-errors";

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
      <AlertTitle className="flex flex-wrap items-center gap-2">
        <span>{error.title}</span>
        {error.code && (
          <code className="rounded bg-destructive/15 px-1.5 py-0.5 font-mono font-normal text-[10px] text-destructive">
            {error.code}
          </code>
        )}
      </AlertTitle>
      <AlertDescription className="flex flex-col gap-2">
        <p className="text-foreground/90 text-xs leading-relaxed">{error.message}</p>
        {error.actions.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {error.actions.map((action) =>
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
            )}
          </div>
        )}
      </AlertDescription>
    </Alert>
  );
}
