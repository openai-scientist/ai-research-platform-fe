"use client";

import { useState } from "react";

import Link from "next/link";

import { Flag, ShieldCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ProjectItem } from "@/lib/api/services/fetch-project";

import { useCanWrite } from "../use-can-write";
import { HandoffApprovalDialog } from "./handoff-approval-dialog";
import { dswTone } from "./studio-tone";
import { type InboxItem, useProjectInbox } from "./use-project-inbox";

type Filter = "all" | "mine" | "approvals" | "resolved";
const FILTERS: readonly { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "mine", label: "Assigned to me" },
  { value: "approvals", label: "Approvals" },
  { value: "resolved", label: "Resolved" },
];
const isOpen = (item: InboxItem) => item.state === "open" || item.state === "pending";

export function pick(items: readonly InboxItem[], filter: Filter) {
  if (filter === "resolved") return items.filter((item) => !isOpen(item));
  const open = items.filter(isOpen);
  if (filter === "mine") return open.filter((item) => item.kind === "decision");
  if (filter === "approvals") return open.filter((item) => item.kind === "approval");
  return open;
}

export function NeedsYouView({
  projectId,
  items,
  loading,
  canWrite,
}: {
  projectId: string;
  items: readonly InboxItem[];
  loading: boolean;
  canWrite: boolean;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [approving, setApproving] = useState<InboxItem | null>(null);
  const shown = pick(items, filter);
  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-3xl tracking-tight">Needs you</h1>
        <p className="text-muted-foreground text-sm">Decisions and approvals waiting across this project.</p>
      </header>
      <Tabs value={filter} onValueChange={(value) => setFilter(value as Filter)}>
        <TabsList variant="line" aria-label="Filter">
          {FILTERS.map((entry) => (
            <TabsTrigger key={entry.value} value={entry.value}>
              {entry.label}
              <span className="text-muted-foreground tabular-nums">{pick(items, entry.value).length}</span>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {loading ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
        </div>
      ) : shown.length === 0 ? (
        <Empty className="border-y">
          <EmptyHeader>
            <EmptyTitle>{filter === "resolved" ? "Nothing resolved yet" : "You are all caught up"}</EmptyTitle>
            <EmptyDescription>
              {filter === "resolved"
                ? "Decided approvals appear here. Answered run decisions stay in each run's timeline."
                : "Nothing is waiting for you right now."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="flex flex-col divide-y border-y">
          {shown.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-3 px-2 py-3.5">
              {item.kind === "decision" ? (
                <Flag aria-hidden className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
              ) : (
                <ShieldCheck aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              )}
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <p className="break-words font-medium text-sm">{item.title}</p>
                <p className="text-muted-foreground text-xs">
                  {item.workspaceName} · {item.detail}
                </p>
              </div>
              {isOpen(item) ? (
                <>
                  <Badge variant="secondary" className={dswTone.attention}>
                    {item.kind === "decision" ? "Decision" : "Approval"}
                  </Badge>
                  {item.kind === "decision" ? (
                    <Button asChild size="sm">
                      <Link href={item.href}>Open</Link>
                    </Button>
                  ) : (
                    <Button size="sm" onClick={() => setApproving(item)}>
                      Review
                    </Button>
                  )}
                </>
              ) : (
                <Badge variant="outline" className={item.state === "approved" ? dswTone.complete : dswTone.rejected}>
                  {item.state === "approved" ? "Approved" : "Rejected"}
                </Badge>
              )}
            </li>
          ))}
        </ul>
      )}
      {approving && (
        <HandoffApprovalDialog
          projectId={projectId}
          runId={approving.runId}
          title={approving.title}
          detail={`${approving.workspaceName} · ${approving.detail}`}
          canWrite={canWrite}
          open
          onOpenChange={(open) => !open && setApproving(null)}
        />
      )}
    </div>
  );
}

export function NeedsYouPage({ project }: { project: ProjectItem }) {
  const canWrite = useCanWrite(project);
  const { items, isPending } = useProjectInbox(project.id);
  return <NeedsYouView projectId={project.id} items={items} loading={isPending} canWrite={canWrite} />;
}
