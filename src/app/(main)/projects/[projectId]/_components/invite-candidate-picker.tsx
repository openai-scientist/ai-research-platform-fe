"use client";

import { type UIEvent, useEffect, useRef } from "react";

import { cn } from "cn";
import { MailPlus, Search } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import type { InviteCandidate } from "@/lib/api/services/fetch-members";
import { resolveAvatarUrl } from "@/lib/auth/avatar";
import { getInitials } from "@/lib/utils";

export const FULL_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Someone the search does not know, picked by the address typed; they have no account here yet. */
export const NEW_PERSON = "new";
export const newPerson = (email: string): InviteCandidate => ({
  id: NEW_PERSON,
  email,
  display_name: null,
  avatar_url: null,
});

/**
 * Find a person the way GitHub's "Add people" does: a large search field with the people below it. Choosing one
 * turns the field into that person, with a button to pick someone else.
 */
export function InviteCandidatePicker({
  search,
  onSearchChange,
  users,
  loading,
  refreshing,
  loadingMore,
  hasMore,
  failed,
  nextPageFailed,
  disabled,
  selected,
  onSelect,
  onClear,
  loadMore,
  retry,
}: {
  search: string;
  onSearchChange: (value: string) => void;
  users: InviteCandidate[];
  loading: boolean;
  /** A new search is on its way: the list stays, a little dimmer. */
  refreshing: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  failed: boolean;
  nextPageFailed: boolean;
  disabled: boolean;
  selected: InviteCandidate | null;
  onSelect: (user: InviteCandidate) => void;
  onClear: () => void;
  loadMore: () => Promise<unknown>;
  retry: () => Promise<unknown>;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const previousSearch = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (previousSearch.current === search) return;
    previousSearch.current = search;
    const viewport = scrollRef.current?.querySelector("[data-slot=scroll-area-viewport]");
    if (viewport) viewport.scrollTop = 0;
  }, [search]);
  // Up to two characters the Platform is not asked: the people already loaded are filtered here instead.
  const term = search.trim().toLowerCase();
  const shown =
    term.length > 0 && term.length < 3
      ? users.filter((user) => `${user.display_name ?? ""} ${user.email}`.toLowerCase().includes(term))
      : users;
  const typed = search.trim();
  const newEmail =
    FULL_EMAIL.test(typed) && !refreshing && !shown.some((user) => user.email.toLowerCase() === term) ? typed : null;
  const scroll = (event: UIEvent<HTMLDivElement>) => {
    const viewport = event.target;
    if (!(viewport instanceof HTMLElement) || viewport.dataset.slot !== "scroll-area-viewport") return;
    if (
      hasMore &&
      !nextPageFailed &&
      !loadingMore &&
      !disabled &&
      viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 80
    )
      void loadMore();
  };

  if (selected) {
    const name = selected.display_name ?? selected.email;
    return (
      <div className="flex items-center gap-3 rounded-lg border bg-muted/40 px-4 py-3">
        <Avatar className="size-11">
          <AvatarImage src={resolveAvatarUrl(selected.avatar_url)} alt="" crossOrigin="use-credentials" />
          <AvatarFallback>
            {selected.id === NEW_PERSON ? <MailPlus className="size-4" aria-hidden="true" /> : getInitials(name)}
          </AvatarFallback>
        </Avatar>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium">{name}</span>
          <span className="truncate text-muted-foreground text-sm">
            {selected.id === NEW_PERSON ? "The email says how to sign in the first time" : selected.email}
          </span>
        </div>
        <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={onClear}>
          Change
        </Button>
      </div>
    );
  }

  let results: React.ReactNode;
  if (loading) {
    results = (
      <div className="flex flex-col gap-px p-1" role="status" aria-label="Loading available users">
        {[0, 1, 2, 3].map((row) => (
          <Skeleton key={row} className="h-14 w-full rounded-md" />
        ))}
      </div>
    );
  } else if (failed) {
    results = (
      <div className="grid h-60 place-items-center">
        <Button variant="outline" type="button" onClick={() => void retry()}>
          Reload users
        </Button>
      </div>
    );
  } else {
    results = (
      <ScrollArea
        ref={scrollRef}
        className="max-h-72 [&_[data-slot=scroll-area-viewport]>div]:block! [&_[data-slot=scroll-area-viewport]]:max-h-72"
        onScrollCapture={scroll}
      >
        <ul className="flex flex-col divide-y" aria-label="People you can invite">
          {shown.map((user) => (
            <li key={user.id}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onSelect(user)}
                className="flex w-full items-center gap-3 px-4 py-3 text-left outline-none transition-colors hover:bg-muted focus-visible:bg-muted disabled:opacity-50"
              >
                <Avatar className="size-9">
                  <AvatarImage src={resolveAvatarUrl(user.avatar_url)} alt="" crossOrigin="use-credentials" />
                  <AvatarFallback>{getInitials(user.display_name ?? user.email)}</AvatarFallback>
                </Avatar>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium text-sm">{user.display_name ?? user.email}</span>
                  <span className="truncate text-muted-foreground text-xs">{user.email}</span>
                </div>
              </button>
            </li>
          ))}
        </ul>
        {newEmail && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onSelect(newPerson(newEmail))}
            className="flex w-full items-center gap-3 px-4 py-3 text-left outline-none transition-colors hover:bg-muted focus-visible:bg-muted disabled:opacity-50"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
              <MailPlus className="size-4" aria-hidden="true" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium text-sm">Invite {newEmail}</span>
              <span className="text-muted-foreground text-xs">They sign in with this email, then accept.</span>
            </span>
          </button>
        )}
        {shown.length === 0 && !newEmail && (
          <p className="px-4 py-12 text-center text-muted-foreground text-sm">
            {search.trim()
              ? "No one found. To invite someone new, type their full email."
              : "Type the full email of the person to invite, or the name of someone you have worked with."}
          </p>
        )}
        {loadingMore && (
          <div className="flex justify-center py-3" role="status" aria-label="Loading more users">
            <Spinner />
          </div>
        )}
        {nextPageFailed ? (
          <Button variant="ghost" type="button" className="w-full rounded-none" onClick={() => void loadMore()}>
            Retry loading more users
          </Button>
        ) : (
          hasMore &&
          !loadingMore && (
            <Button
              variant="ghost"
              type="button"
              className="w-full rounded-none"
              disabled={disabled}
              onClick={() => void loadMore()}
            >
              Load more people
            </Button>
          )
        )}
      </ScrollArea>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <InputGroup className="h-11">
        <InputGroupAddon align="inline-start">
          <Search aria-hidden="true" />
        </InputGroupAddon>
        <InputGroupInput
          id="candidate-search"
          type="search"
          autoComplete="off"
          value={search}
          maxLength={120}
          disabled={disabled}
          placeholder="Search by full email or name"
          aria-label="Person to invite"
          onChange={(event) => onSearchChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            // Enter picks the person whose full email is typed instead of sending a form with nobody in it.
            event.preventDefault();
            const known = refreshing ? undefined : shown.find((user) => user.email.toLowerCase() === term);
            if (known) onSelect(known);
            else if (newEmail) onSelect(newPerson(newEmail));
          }}
        />
      </InputGroup>
      <div
        className={cn("min-h-32 overflow-hidden rounded-lg border transition-opacity", refreshing && "opacity-60")}
        aria-busy={refreshing}
      >
        {results}
      </div>
      {term.length > 0 && term.length < 3 && (
        <p className="text-muted-foreground text-xs">Type at least 3 characters to search.</p>
      )}
    </div>
  );
}
