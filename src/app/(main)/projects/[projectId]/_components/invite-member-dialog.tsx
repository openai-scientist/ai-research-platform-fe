"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";

import { useRouter } from "next/navigation";

import { Clock } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useInfiniteInviteCandidates } from "@/hooks/use-infinite-invite-candidates";
import { useAddMemberMutation } from "@/hooks/use-members-query";
import { useProjectAccess } from "@/hooks/use-project-access";
import { useProjectDetailQuery } from "@/hooks/use-projects-query";
import type { InviteCandidate } from "@/lib/api/services/fetch-members";
import type { ProjectAccessContext } from "@/lib/api/services/fetch-project-access";
import { PROJECT_ROLE_LABELS } from "@/lib/auth/project-access";
import { formatLifetime } from "@/lib/format-lifetime";
import { ApiError } from "@/types/api";
import type { ProjectRole } from "@/types/enums";

import { FULL_EMAIL, InviteCandidatePicker, newPerson } from "./invite-candidate-picker";
import { InviteRoleList } from "./invite-role-list";

/** The shortest text the Platform searches for. */
const MIN_SEARCH = 3;

/** Pick a person and a role on one screen, then send. */
export function InviteMemberDialog({
  projectId,
  defaults,
  onClose,
}: {
  projectId: string;
  defaults: NonNullable<ProjectAccessContext["invitation"]>;
  onClose: () => void;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<InviteCandidate | null>(null);
  const [role, setRole] = useState<ProjectRole>(defaults.default_role as ProjectRole);
  const access = useProjectAccess(projectId);
  const project = useProjectDetailQuery(projectId);
  const allowed = defaults.allowed_roles.includes(role);
  const invite = useAddMemberMutation(projectId);
  const ended = useCallback(() => {
    onClose();
    void access.refetch();
    router.refresh();
  }, [onClose, router, access.refetch]);
  const candidates = useInfiniteInviteCandidates(projectId, q, ended);
  const valid = q.length <= 120;
  // The Platform searches from three characters and refuses less (422): shorter text only filters the loaded list.
  const term = search.trim();
  const wanted = term.length >= MIN_SEARCH ? term : "";
  const typedEmail = FULL_EMAIL.test(term);
  const changing = wanted !== q;
  useEffect(() => {
    if (wanted === q) return;
    const timer = window.setTimeout(() => setQ(wanted), 180);
    return () => window.clearTimeout(timer);
  }, [wanted, q]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) {
      // A full email is typed: go on with that person, and show the role to choose.
      if (typedEmail)
        setSelected(
          candidates.users.find((user) => user.email.toLowerCase() === term.toLowerCase()) ?? newPerson(term),
        );
      return;
    }
    if (!allowed || invite.isPending || candidates.ended) return;
    try {
      const response = await invite.mutateAsync({ email: selected.email, role });
      toast.success(`Invited as ${PROJECT_ROLE_LABELS[role]}`, { description: selected.email });
      if (response.data.invite_email_sent === false)
        toast.info(
          "The invitation was created, but its email was not sent. The user can respond in Projects → Invitations.",
        );
      onClose();
    } catch (error) {
      if (
        error instanceof ApiError &&
        ["INVITE_NOT_ALLOWED", "ROLE_REQUIRED", "PROJECT_ARCHIVED", "NOT_FOUND"].includes(error.code)
      )
        ended();
      else {
        void access.refetch();
        setSelected(null);
        candidates.refresh();
      }
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !invite.isPending) onClose();
      }}
    >
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl"
        showCloseButton={!invite.isPending}
        onEscapeKeyDown={(event) => {
          if (invite.isPending) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (invite.isPending) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>Invite to {project.data?.data.name ?? "this project"}</DialogTitle>
          <DialogDescription>They get an email and a notification, and join once they accept.</DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={submit} className="flex min-w-0 flex-col gap-5" aria-busy={invite.isPending}>
          <InviteCandidatePicker
            search={search}
            onSearchChange={setSearch}
            users={valid ? candidates.users : []}
            loading={valid && candidates.isPending}
            refreshing={changing || candidates.isPlaceholderData}
            loadingMore={candidates.isFetchingNextPage}
            hasMore={Boolean(candidates.hasNextPage)}
            failed={candidates.isError && !candidates.data}
            nextPageFailed={candidates.isFetchNextPageError}
            disabled={candidates.ended || invite.isPending}
            selected={selected}
            onSelect={setSelected}
            onClear={() => setSelected(null)}
            loadMore={candidates.loadMore}
            retry={candidates.refetch}
          />
          {selected && (
            <section className="flex flex-col gap-2" aria-label="Role">
              <h3 className="font-medium text-sm">Role</h3>
              <InviteRoleList
                roles={defaults.allowed_roles}
                value={role}
                onChange={setRole}
                disabled={invite.isPending}
              />
            </section>
          )}
          <DialogFooter className="items-center sm:justify-between">
            <p className="flex items-center gap-1.5 text-muted-foreground text-xs">
              <Clock className="size-3.5 shrink-0" aria-hidden="true" />
              <span>
                {defaults.allowed_domains.length > 0 && `Allowed domains: ${defaults.allowed_domains.join(", ")}. `}
                Expires in {formatLifetime(defaults.effective_ttl_hours)}
              </span>
            </p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <DialogClose asChild>
                <Button type="button" variant="outline" disabled={invite.isPending}>
                  Cancel
                </Button>
              </DialogClose>
              <Button
                type="submit"
                disabled={(selected ? !allowed : !typedEmail) || invite.isPending || candidates.ended}
              >
                {invite.isPending && "Sending…"}
                {!invite.isPending && (selected ? "Send invitation" : "Continue")}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
