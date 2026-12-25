"use client";

import { useState } from "react";

import { cn } from "cn";
import { ArrowRight, Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useMembersQuery } from "@/hooks/use-members-query";
import type { WorkspaceLinkRecord } from "@/lib/api/services/hsw";

import { HANDOFF_STATE, HANDOFF_TONE_CLASS, handoffView } from "../../workspaces/_components/data-studio/handoff-link";
import { LinkHandoffDialog } from "../../workspaces/_components/data-studio/link-handoff-dialog";
import { useHandoffViewer, type useProjectLinks } from "../../workspaces/_components/data-studio/use-handoffs";
import { ListState } from "../workspace-ui";
import { dateLabel, HUB_COLUMNS, HUB_LIST, HubEmpty, HubListSkeleton } from "./design-hub-shared";

const COLUMNS = "lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.2fr)_7rem_8rem_12rem]";

const STAGE_NAMES: Record<string, string> = {
  data: "Data",
  question: "Hypothesis",
  design: "Design",
  execution: "Execution",
};

function endName(end: WorkspaceLinkRecord["source"] | WorkspaceLinkRecord["target"]) {
  return STAGE_NAMES[end?.kind ?? ""] ?? "Workspace";
}

function sourceName(link: WorkspaceLinkRecord) {
  const number = link.source?.run_number;
  return `${endName(link.source)}${number ? ` run #${String(number).padStart(3, "0")}` : " handoff"}`;
}

function handed(link: WorkspaceLinkRecord) {
  const count = link.items?.length ?? 0;
  if (count > 0) return `${count} published ${count === 1 ? "item" : "items"}`;
  return `${endName(link.source)} publication`;
}

const sentAt = (link: WorkspaceLinkRecord) => link.response?.at ?? link.decision?.at ?? link.requested_at;

/** The handoffs that reach Design and those that leave it, each reviewed where it is listed. */
export function DesignHandoffs({
  projectId,
  workspaceId,
  links,
  canWrite,
  onNewRun,
  openRunId,
}: {
  projectId: string;
  workspaceId: string; // the design workspace
  links: ReturnType<typeof useProjectLinks>;
  canWrite: boolean;
  /** Missing where no run can be started. */
  onNewRun?: (linkId: string) => void;
  /** A run named by the address (from Needs you): its request opens at once. */
  openRunId?: string | null;
}) {
  const [picked, setOpenId] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const person = useHandoffViewer(projectId);
  const viewer = { ...person, canWrite: person.canWrite && canWrite };
  const members = useMembersQuery(projectId, { limit: 100 }, { silentErrorCodes: ["ROLE_REQUIRED"] });
  const nameOf = (userId: string | undefined) => {
    if (userId && userId === viewer.userId) return "you";
    return members.data?.data.find((m) => m.user_id === userId)?.display_name ?? "a team member";
  };

  if (links.isPending || person.isPending) return <HubListSkeleton label="Loading handoffs" />;
  if (!links.data) return <ListState pending={false} failed empty={false} title="Handoffs" retry={links.refetch} />;

  const incoming = links.data.data.filter((l) => l.target?.workspace_id === workspaceId);
  const outgoing = links.data.data.filter((l) => l.source?.workspace_id === workspaceId);
  const named = openRunId
    ? [...incoming, ...outgoing].find((l) => l.source?.run_id === openRunId && handoffView(l, viewer).actions.length)
    : undefined;
  // the request the address names is open until a dialog is closed
  const openId = picked ?? (dismissed ? undefined : named?.id);
  const opened = [...incoming, ...outgoing].find((l) => l.id === openId);
  const review = (link: WorkspaceLinkRecord, name: string) => {
    if (!link.source?.workspace_id || !link.source.run_id) return null;
    const acts = handoffView(link, viewer).actions.some((a) => a !== "request" && a !== "self_approve");
    return (
      <Button
        size="xs"
        variant={acts ? "default" : "outline"}
        className="h-6.5"
        aria-label={`${acts ? "Review" : "View"} ${name}`}
        onClick={() => setOpenId(link.id)}
      >
        {acts ? "Review" : "View"}
        <ArrowRight data-icon="inline-end" className="size-3" />
      </Button>
    );
  };

  return (
    <>
      {incoming.length === 0 ? (
        <HubEmpty
          title="No handoffs yet"
          description="A finished Hypothesis run that is handed off to Design shows up here."
        />
      ) : (
        <div className={HUB_LIST}>
          <HandoffColumns first="Source" />
          {incoming.map((link) => (
            <HandoffRow key={link.id} link={link} from={sourceName(link)} who={nameOf(link.requested_by)}>
              {onNewRun && link.status === "accepted" && link.source?.kind === "question" && (
                <Button size="xs" variant="outline" className="h-6.5" onClick={() => onNewRun(link.id)}>
                  <Plus data-icon="inline-start" className="size-3" />
                  New run
                </Button>
              )}
              {review(link, sourceName(link))}
            </HandoffRow>
          ))}
        </div>
      )}

      {outgoing.length > 0 && (
        <section className="flex min-w-0 flex-col gap-2">
          <h2 className="font-semibold text-sm">Handed on from Design</h2>
          <div className={HUB_LIST}>
            <HandoffColumns first="Destination" />
            {outgoing.map((link) => (
              <HandoffRow key={link.id} link={link} from={endName(link.target)} who={nameOf(link.requested_by)}>
                {review(link, sourceName(link))}
              </HandoffRow>
            ))}
          </div>
        </section>
      )}

      {opened?.source?.workspace_id && opened.source.run_id && (
        <LinkHandoffDialog
          projectId={projectId}
          link={opened}
          sourceKind={opened.source.kind === "design" ? "design" : "question"}
          label={sourceName(opened)}
          canWrite={canWrite}
          onClose={() => {
            setOpenId(null);
            setDismissed(true);
          }}
        />
      )}
    </>
  );
}

function HandoffColumns({ first }: { first: string }) {
  return (
    <div className={cn(HUB_COLUMNS, COLUMNS)} aria-hidden>
      <span>{first}</span>
      <span>Handed over</span>
      <span>Date & sender</span>
      <span>Status</span>
      <span className="text-right">Action</span>
    </div>
  );
}

function HandoffRow({
  link,
  from,
  who,
  children,
}: {
  link: WorkspaceLinkRecord;
  from: string;
  who: string;
  children?: React.ReactNode;
}) {
  const state = HANDOFF_STATE[link.status];
  return (
    <article className={cn("grid grid-cols-1 items-center gap-3 px-4 py-3 hover:bg-muted/25 lg:gap-4", COLUMNS)}>
      <div className="min-w-0">
        <h3 className="line-clamp-2 break-words font-semibold text-[13px] leading-snug" title={from}>
          {from}
        </h3>
        <p className="truncate text-[11px] text-muted-foreground">
          {link.source?.workspace_name ?? link.target?.workspace_name}
        </p>
      </div>
      <div className="min-w-0 text-xs">
        <p className="font-medium">{handed(link)}</p>
        {link.message && (
          <p className="line-clamp-2 break-words text-muted-foreground" title={link.message}>
            {link.message}
          </p>
        )}
      </div>
      <p className="min-w-0 font-mono text-[10.5px] text-muted-foreground">
        {dateLabel(sentAt(link))} · <span className="font-sans">{who}</span>
      </p>
      <div className="flex items-center">
        <Badge
          variant="outline"
          className={cn("h-auto min-h-5 whitespace-normal px-1.5 text-[10px]", HANDOFF_TONE_CLASS[state.tone])}
        >
          {state.label}
        </Badge>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-1.5 lg:flex-nowrap">{children}</div>
    </article>
  );
}
