"use client";

import Link from "next/link";

import { useQueries, useQuery } from "@tanstack/react-query";
import { Lock } from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import { designKeys } from "@/lib/api/query-keys";
import { fetchDesign } from "@/lib/api/services/fetch-design";
import type { WorkspaceLinkRecord } from "@/lib/api/services/hsw";
import { projectRefOf } from "@/lib/projects/project-ref";
import { designUrl } from "@/lib/projects/project-url";

import { useHandoffViewer } from "../../workspaces/_components/data-studio/use-handoffs";
import { DecisionSummary } from "../../workspaces/_components/decision-summary";
import { handedBrief } from "./design-brief";

/** The locked designs a request hands to Execution, and what is weak in them. */
export function HandedDesigns({ projectId, link }: { projectId: string; link: WorkspaceLinkRecord }) {
  const viewer = useHandoffViewer(projectId);
  const workspaceId = link.source?.workspace_id ?? "";
  const runId = link.source?.run_id ?? "";
  const list = useQuery({
    queryKey: [...designKeys.list(projectId, workspaceId), runId],
    queryFn: ({ signal }) => fetchDesign.list(projectId, workspaceId, runId, signal),
    enabled: Boolean(workspaceId && runId),
  });
  const locked = (list.data ?? []).filter((d) => d.status === "committed");
  const details = useQueries({
    queries: locked.map((d) => ({
      queryKey: ["design-hand-on", projectId, workspaceId, d.id, d.version],
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchDesign.get(projectId, workspaceId, d.id, signal, runId),
    })),
  });
  if (list.isPending || viewer.isPending || details.some((d) => d.isPending))
    return <Skeleton className="h-40 w-full rounded-xl" />;

  const families = new Set((link.items ?? []).map((item) => item.preview?.family_key).filter(Boolean));
  const read = details.flatMap((d) => (d.data ? [d.data] : []));
  const named = read.filter((d) => families.has(d.family?.key ?? d.id));
  // an older request does not name its designs in a way this page can match: then every locked one is shown
  const designs = named.length > 0 ? named : read;
  if (designs.length === 0) return null;
  const own = Boolean(viewer.userId) && link.requested_by === viewer.userId;
  // only a Project Manager with no other beside them approves what they asked for
  const alone = viewer.canManage && !viewer.otherManagers;
  const requester = own ? "you" : "requester";
  const byWhom = own && alone ? "at_once" : requester;
  return (
    <DecisionSummary
      brief={handedBrief(designs, link.status === "approved" ? "done" : byWhom)}
      yes={link.status === "approved" ? "accepted" : "approved"}
      decided={link.status === "accepted"}
    >
      <ul className="flex flex-col gap-1.5">
        {designs.map((design) => (
          <li key={design.id} className="flex items-start gap-2 leading-snug">
            <Lock className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <Link
              href={designUrl(projectRefOf(projectId), design.id, runId)}
              className="min-w-0 underline underline-offset-4 [overflow-wrap:anywhere]"
            >
              {design.question.text || design.title}
            </Link>
          </li>
        ))}
      </ul>
    </DecisionSummary>
  );
}
