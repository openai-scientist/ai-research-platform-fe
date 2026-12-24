"use client";

import { useState } from "react";

import Link from "next/link";

import { Check, Copy, FlaskConical } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { DatasetVersionUsage } from "@/lib/api/services/fetch-datasets";
import { projectRefOf } from "@/lib/projects/project-ref";
import { researchRunUrl } from "@/lib/projects/project-url";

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

/** The research runs that took this version as input, so a result can be traced back to its data. */
export function VersionRuns({ projectId, usage }: { projectId: string; usage: DatasetVersionUsage | undefined }) {
  if (!usage) return null;
  if (usage.run_count === 0) return <p className="text-muted-foreground text-xs">Not used by any research run yet.</p>;
  const more = usage.run_count - usage.runs.length;
  return (
    <div className="relative z-10 flex min-w-0 flex-col gap-1 text-xs">
      <p className="flex items-center gap-1.5 text-muted-foreground">
        <FlaskConical className="size-3.5 shrink-0" aria-hidden="true" />
        Used by {usage.run_count} {usage.run_count === 1 ? "research run" : "research runs"}
      </p>
      <ul className="flex min-w-0 flex-col gap-0.5">
        {usage.runs.map((run) => (
          <li key={`${run.id}:${run.role}`} className="flex min-w-0 items-baseline gap-1.5">
            <Link
              prefetch={false}
              href={researchRunUrl(projectRefOf(projectId), run.id)}
              className="min-w-0 truncate underline-offset-4 hover:underline"
              title={run.label ?? "Research run"}
            >
              {run.label ?? "Research run"}
            </Link>
            <span className="shrink-0 text-muted-foreground">
              {run.role === "validation" ? "validation · " : ""}
              {run.status.replaceAll("_", " ")}
            </span>
          </li>
        ))}
        {more > 0 && <li className="text-muted-foreground">and {more} more</li>}
      </ul>
    </div>
  );
}
