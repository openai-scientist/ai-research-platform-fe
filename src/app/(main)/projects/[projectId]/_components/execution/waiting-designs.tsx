"use client";

import { useState } from "react";

import { cn } from "cn";
import { ArrowRight } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { WorkspaceLinkRecord } from "@/lib/api/services/hsw";

import { HANDOFF_TONE_CLASS, handoffLabel } from "../../workspaces/_components/data-studio/handoff-link";
import { handoffNext } from "../../workspaces/_components/data-studio/handoff-next";
import { LinkHandoffDialog } from "../../workspaces/_components/data-studio/link-handoff-dialog";
import { useHandoffViewer } from "../../workspaces/_components/data-studio/use-handoffs";
import { handedTitle } from "./ready-to-start";
import { useHandedDesigns } from "./use-handed-designs";

const runLabel = (link: WorkspaceLinkRecord) =>
  link.source?.run_number ? `Design run #${String(link.source.run_number).padStart(3, "0")}` : "Design run";

/** The designs handed off to Execution that no run can start from yet: who each waits for, answered in place. */
export function WaitingDesigns({
  projectId,
  links,
  canWrite,
}: {
  projectId: string;
  links: WorkspaceLinkRecord[];
  canWrite: boolean;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const person = useHandoffViewer(projectId);
  const viewer = { ...person, canWrite: person.canWrite && canWrite };
  const handed = useHandedDesigns(projectId, links);
  if (!links.length || person.isPending) return null;
  // once answered it leaves the list, and its dialog with it
  const opened = links.find((link) => link.id === openId);

  return (
    <section aria-label="Waiting for approval" className="flex flex-col gap-2">
      <h2 className="font-semibold text-sm">Not ready to start yet</h2>
      {links.map((link, i) => {
        const next = handoffNext(link, viewer, "Execution");
        const title = handedTitle(link, handed[i]);
        return (
          <article
            key={link.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-card p-4"
          >
            <div className="flex min-w-0 flex-1 basis-64 flex-col items-start gap-1">
              <Badge variant="outline" className={cn("h-auto whitespace-normal", HANDOFF_TONE_CLASS.waiting)}>
                {handoffLabel(link.status, link, viewer)}
              </Badge>
              <h3 className="font-medium text-sm">{title}</h3>
              <p className="text-muted-foreground text-xs">
                {runLabel(link)}
                {next && ` · ${next.text}`}
              </p>
            </div>
            <Button
              size="sm"
              variant={next && !next.waiting ? "default" : "outline"}
              className="max-sm:ml-auto"
              aria-label={`${next?.label ?? "See the request"}: ${title}`}
              onClick={() => setOpenId(link.id)}
            >
              {next?.label ?? "See the request"}
              <ArrowRight data-icon="inline-end" />
            </Button>
          </article>
        );
      })}
      {opened && (
        <LinkHandoffDialog
          projectId={projectId}
          link={opened}
          sourceKind="design"
          label={runLabel(opened)}
          canWrite={canWrite}
          onClose={() => setOpenId(null)}
        />
      )}
    </section>
  );
}
