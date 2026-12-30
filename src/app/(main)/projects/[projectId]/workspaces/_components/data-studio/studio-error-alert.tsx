"use client";

import { useEffect } from "react";

import Link from "next/link";

import { ArrowUpRight } from "lucide-react";
import { toast } from "sonner";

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

/** The same error shown in two places is one toast. */
export function toastStudioError({ title, message }: Pick<StudioInlineError, "title" | "message">) {
  toast.error(title, { id: `studio-error:${title}:${message}`, description: message });
}

/** Says an error once, in a toast. What the person can do about it stays on the page as buttons. */
export function StudioErrorAlert({
  error: { title, message, actions },
  onAction,
}: {
  error: StudioInlineError;
  onAction?: (action: StudioErrorAction) => void;
}) {
  useEffect(() => toastStudioError({ title, message }), [title, message]);
  // there is nothing left on the page to dismiss
  const useful = actions.filter((action) => action.label !== "Dismiss");
  if (!useful.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <StudioErrorActions actions={useful} onAction={onAction} />
    </div>
  );
}
