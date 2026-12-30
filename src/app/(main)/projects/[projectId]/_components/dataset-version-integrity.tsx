"use client";

import { useState } from "react";

import { Check, Copy } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import { MemberByline } from "./member-byline";

const SHORT_HASH = 12;

export function shortHash(hash: string): string {
  return hash.slice(0, SHORT_HASH);
}

/** The file's SHA-256: short on the page, whole on hover, and one click to copy it. */
export function VersionHash({ hash }: { hash: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative z-10 flex min-w-0 items-center gap-1 text-muted-foreground text-xs">
      <span className="shrink-0">SHA-256</span>
      <Tooltip>
        <TooltipTrigger asChild>
          <code className="min-w-0 cursor-default truncate font-mono">{shortHash(hash)}…</code>
        </TooltipTrigger>
        <TooltipContent className="max-w-[calc(100vw-2rem)] break-all font-mono">{hash}</TooltipContent>
      </Tooltip>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="size-6 shrink-0 text-muted-foreground hover:text-foreground"
        aria-label={copied ? "SHA-256 copied" : "Copy SHA-256"}
        onClick={() =>
          navigator.clipboard.writeText(hash).then(
            () => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 2000);
            },
            () => toast.error("Couldn't copy to the clipboard."),
          )
        }
      >
        {copied ? <Check className="text-emerald-600" /> : <Copy />}
      </Button>
    </div>
  );
}

/** Who uploaded the version and when. */
export function VersionUploader({
  projectId,
  userId,
  createdAt,
}: {
  projectId: string;
  userId: string;
  createdAt: string;
}) {
  return (
    <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-muted-foreground text-xs">
      <span>Added by</span>
      <MemberByline projectId={projectId} userId={userId} />
      <time dateTime={createdAt}>
        {new Date(createdAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
      </time>
    </p>
  );
}
