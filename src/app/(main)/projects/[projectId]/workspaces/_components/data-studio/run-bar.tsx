import Link from "next/link";

import { ChevronLeft, Minimize2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import { StatusPill } from "../../../_components/run-studio/run-bits";
import type { RunDisplay } from "./workspace-model";

/** The bar over a run: back to the workspace's run history, the run's title and state, and the way out to the gallery. */
export function RunBar({
  runLabel,
  title,
  status,
  historyHref,
  galleryHref,
}: {
  runLabel: string;
  title: string;
  status: RunDisplay;
  historyHref: string;
  galleryHref: string;
}) {
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b bg-card px-3">
      <Button asChild variant="ghost" size="sm" className="shrink-0 text-muted-foreground">
        <Link href={historyHref}>
          <ChevronLeft data-icon="inline-start" />
          Run history
        </Link>
      </Button>
      <span aria-hidden className="text-muted-foreground">
        /
      </span>
      <h1 className="min-w-0 truncate font-medium text-sm">
        {runLabel} · {title}
      </h1>
      <StatusPill status={status} className="shrink-0" />
      <Tooltip>
        <TooltipTrigger asChild>
          <Button asChild variant="outline" size="icon-sm" className="ml-auto shrink-0">
            <Link href={galleryHref} aria-label="Back to Data workspaces">
              <Minimize2 />
            </Link>
          </Button>
        </TooltipTrigger>
        <TooltipContent>Back to Data workspaces</TooltipContent>
      </Tooltip>
    </header>
  );
}
