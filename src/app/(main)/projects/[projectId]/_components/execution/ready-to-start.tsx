"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import { useQueryClient } from "@tanstack/react-query";
import { Play } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { fetchExecution } from "@/lib/api/services/fetch-execution";
import type { WorkspaceLinkRecord } from "@/lib/api/services/hsw";
import { projectRefOf } from "@/lib/projects/project-ref";
import { runUrl } from "@/lib/projects/project-url";

import { familyTitle, handedMembers, keptAsideRows, shortText, wholeTitle } from "./execution-model";
import { type HandedDesign, useHandedDesigns } from "./use-handed-designs";

/** The title of the family's main design, whole: from the design itself once it is read. */
export function handedTitle(link: WorkspaceLinkRecord, handed: HandedDesign) {
  const members = handedMembers(link);
  const main = members.find((m) => m.primary !== false) ?? members[0];
  return handed.designs.find((d) => d.lockHash === main?.lock_hash)?.title ?? wholeTitle(familyTitle(members));
}

/** The accepted handoffs no run works on yet: one button each, the title is the design's. */
export function ReadyToStart({
  projectId,
  workspaceId,
  links,
  canStart,
}: {
  projectId: string;
  workspaceId: string;
  links: WorkspaceLinkRecord[];
  canStart: boolean;
}) {
  const router = useRouter();
  const client = useQueryClient();
  const [starting, setStarting] = useState<string | null>(null);
  const handed = useHandedDesigns(projectId, links);
  if (!links.length) return null;

  const start = async (link: WorkspaceLinkRecord, full: string) => {
    // the run keeps this title: whole words only
    const title = shortText(full, 119);
    setStarting(link.id);
    try {
      const run = await fetchExecution.start(projectId, workspaceId, { title, handoff_link_id: link.id });
      toast.success("Run started", { description: title });
      void client.invalidateQueries({ queryKey: ["stage-history", projectId] });
      router.push(
        runUrl(projectRefOf(projectId), {
          id: run.id,
          workspaceId,
          number: run.number,
          kind: "execution",
          primary: true,
        }),
      );
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : "Could not start the run.");
      setStarting(null);
      void client.invalidateQueries({ queryKey: ["stage-history", projectId] });
    }
  };

  return (
    <section aria-label="Ready to start" className="flex flex-col gap-2">
      <h2 className="font-semibold text-sm">Ready to start</h2>
      {links.map((link, i) => {
        const members = handedMembers(link);
        const design = handed[i];
        const kept = keptAsideRows(link);
        const facts = [
          design.designRun && `Design run #${String(design.designRun).padStart(3, "0")}`,
          design.designs[0] && `version ${design.designs[0].version}`,
          `${members.length} ${members.length === 1 ? "hypothesis" : "hypotheses"}`,
          design.rows && `${design.rows.toLocaleString("en-US")} rows`,
          kept && `${kept} rows kept aside`,
        ].filter(Boolean);
        return (
          <article
            key={link.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-card p-4"
          >
            <div className="min-w-0 flex-1 basis-64">
              <h3 className="font-medium text-sm">{handedTitle(link, design)}</h3>
              <p className="mt-0.5 text-muted-foreground text-xs">{facts.join(" · ")}</p>
            </div>
            {canStart && (
              <Button
                size="sm"
                className="max-sm:ml-auto"
                disabled={starting !== null}
                onClick={() => void start(link, handedTitle(link, design))}
              >
                {starting === link.id ? <Spinner data-icon="inline-start" /> : <Play data-icon="inline-start" />}
                Start run
              </Button>
            )}
          </article>
        );
      })}
    </section>
  );
}
