"use client";

import { useEffect, useState } from "react";

import Link from "next/link";

import { ArrowRight, FolderCheck, Search } from "lucide-react";
import { toast } from "sonner";

import { ListRowsSkeleton } from "@/app/(main)/_components/content-skeletons";
import { PageNav, useFitPageSize, useServerPages } from "@/components/page-nav";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { useAnswerInvitationMutation } from "@/hooks/use-invitations-query";
import { invitationKeys } from "@/lib/api/query-keys";
import { fetchInvitations, type InvitationItem } from "@/lib/api/services/fetch-invitations";
import { projectUrl } from "@/lib/projects/project-url";
import { useAppSelector } from "@/lib/redux/hooks";
import { selectAuth } from "@/lib/redux/slices/auth-slice";
import { ApiError } from "@/types/api";

import { ProjectInvitationCard } from "./project-invitation-card";

export function ProjectInvitations({
  embedded = false,
  onBusyChange,
}: {
  embedded?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [accepted, setAccepted] = useState<{ id: string; name: string } | null>(null);
  const auth = useAppSelector(selectAuth);
  // An invitation is a card of about this height; the heading, search bar and page bar come with the dialog.
  const fit = useFitPageSize({ rowHeight: 150, chrome: 340, min: 2 });
  const answer = useAnswerInvitationMutation();
  const validSearch = q.length <= 120;
  const changing = search.trim() !== q;
  const { paged, query } = useServerPages<InvitationItem>({
    queryKey: [...invitationKeys.all, { q }],
    fetchPage: (page, signal) => fetchInvitations.getList({ ...page, ...(q ? { q } : {}) }, signal),
    pageSize: fit.size,
    resetKey: q,
    enabled: validSearch && auth.initialized && auth.isAuthenticated,
  });
  const rows = paged.rows;
  useEffect(() => {
    onBusyChange?.(answer.isPending);
  }, [answer.isPending, onBusyChange]);
  useEffect(() => {
    if (search.trim() === q) return;
    const timer = window.setTimeout(() => {
      const next = search.trim();
      setQ(next);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [search, q]);
  async function respond(invitation: InvitationItem, action: "accept" | "decline") {
    if (answer.isPending || changing || !validSearch) return;
    try {
      const result = await answer.mutateAsync({ id: invitation.id, action });
      toast.success(result.message);
      if (action === "accept") setAccepted({ id: result.data.project_id, name: result.data.project_name });
    } catch (error) {
      if (error instanceof ApiError && ["NOT_FOUND", "INVITE_EXPIRED", "PROJECT_ARCHIVED"].includes(error.code))
        void query.refetch();
    }
  }
  return (
    <div ref={fit.ref} className="flex min-w-0 flex-col gap-4">
      {!embedded && (
        <div>
          <h2 className="font-medium text-lg">Project invitations</h2>
          <p className="text-muted-foreground text-sm">
            Accept an invitation to access a project with the assigned role.
          </p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <InputGroup className="min-w-0 flex-1">
          <InputGroupAddon>
            <Search aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            value={search}
            maxLength={120}
            disabled={answer.isPending}
            placeholder="Search by project or inviter"
            aria-label="Search invitations by project or inviter"
            onChange={(event) => setSearch(event.target.value)}
          />
        </InputGroup>
        <Button
          variant="outline"
          disabled={changing || !validSearch || query.isFetching || answer.isPending}
          onClick={() => void query.refetch()}
        >
          Refresh
        </Button>
      </div>
      {accepted && (
        <Card size="sm" role="status">
          <CardHeader>
            <CardTitle className="flex min-w-0 items-center gap-2">
              <FolderCheck className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="wrap-anywhere">{accepted.name}</span>
            </CardTitle>
            <CardDescription>Invitation accepted. You're ready to collaborate.</CardDescription>
            <CardAction className="col-start-1 row-span-1 row-start-3 justify-self-start sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:self-center sm:justify-self-end">
              <Button asChild size="sm">
                <Link href={projectUrl(accepted)}>
                  Open project
                  <ArrowRight data-icon="inline-end" />
                </Link>
              </Button>
            </CardAction>
          </CardHeader>
        </Card>
      )}
      {changing || (validSearch && (query.isPending || fit.size === null)) ? (
        <ListRowsSkeleton rows={4} label="Loading project invitations" />
      ) : !validSearch ? null : query.isError && !query.data ? (
        <Button variant="outline" className="self-start" onClick={() => void query.refetch()}>
          Reload invitations
        </Button>
      ) : rows.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{q ? "No matching invitations" : "No pending invitations"}</EmptyTitle>
            <EmptyDescription>
              {q ? "Try another project or inviter name." : "Invitations from a project manager will appear here."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <ul className="flex flex-col gap-3 py-1" aria-label="Project invitations">
            {rows.map((invitation) => (
              <li key={invitation.id}>
                <ProjectInvitationCard
                  invitation={invitation}
                  disabled={answer.isPending || changing}
                  action={
                    answer.isPending && answer.variables?.id === invitation.id ? answer.variables.action : undefined
                  }
                  onAnswer={(item, action) => void respond(item, action)}
                />
              </li>
            ))}
          </ul>
          <PageNav paged={paged} noun="invitations" />
        </>
      )}
    </div>
  );
}
