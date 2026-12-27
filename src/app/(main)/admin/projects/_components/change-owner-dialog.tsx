"use client";

import { useEffect, useState } from "react";

import { Check } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useGiveProjectOwnerMutation, useUsersQuery } from "@/hooks/use-admin-query";
import type { ProjectUsageItem, UserAdminItem } from "@/lib/api/services/fetch-admin";
import { useAppSelector } from "@/lib/redux/hooks";
import { selectAuth } from "@/lib/redux/slices/auth-slice";
import { UserStatus } from "@/types/enums";

const nameOf = (user: UserAdminItem) => user.display_name?.trim() || user.email;

/** Gives a project a new owner, for when the one who runs it left. The admin still cannot open the project. */
export function ChangeOwnerDialog({ project }: { project: ProjectUsageItem }) {
  const me = useAppSelector(selectAuth).user?.id;
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<UserAdminItem | null>(null);
  const give = useGiveProjectOwnerMutation();

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const users = useUsersQuery(
    { q: query || undefined, status: UserStatus.Active, email_verified: true, limit: 20 },
    { enabled: open },
  );
  const people = (users.data?.data ?? []).filter((user) => user.id !== me);
  const waiting = users.isFetching || search.trim() !== query;

  const handleOpenChange = (next: boolean) => {
    if (give.isPending) return;
    setOpen(next);
    if (!next) {
      setSearch("");
      setQuery("");
      setChosen(null);
    }
  };

  const save = () => {
    if (!chosen || give.isPending) return;
    give.mutate(
      { projectId: project.project_id, userId: chosen.id },
      {
        onSuccess: () => {
          toast.success("Project owner changed", {
            description: `${nameOf(chosen)} now owns ${project.project_name}.`,
          });
          setOpen(false);
          setSearch("");
          setQuery("");
          setChosen(null);
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" aria-label={`Change owner of ${project.project_name}`}>
          Change owner
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md" showCloseButton={!give.isPending}>
        <DialogHeader>
          <DialogTitle>Change the project owner</DialogTitle>
          <DialogDescription className="[overflow-wrap:anywhere]">
            Choose who takes over {project.project_name}. They become its owner and a Project Manager. The former owner
            stays a Project Manager until the new owner changes that.
          </DialogDescription>
        </DialogHeader>
        <Command shouldFilter={false} className="h-72 rounded-lg border">
          <CommandInput
            value={search}
            onValueChange={setSearch}
            placeholder="Search by name or email…"
            aria-label="Search people"
            disabled={give.isPending}
          />
          <CommandList className="max-h-none flex-1">
            <CommandEmpty>{waiting ? "Searching…" : "No active person matches."}</CommandEmpty>
            {people.length > 0 && (
              <CommandGroup>
                {people.map((user) => (
                  <CommandItem
                    key={user.id}
                    value={user.id}
                    disabled={give.isPending}
                    onSelect={() => setChosen(user)}
                    aria-label={`${nameOf(user)}${chosen?.id === user.id ? ", chosen" : ""}`}
                  >
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-medium">{nameOf(user)}</span>
                      {user.display_name && (
                        <span className="truncate text-muted-foreground text-xs">{user.email}</span>
                      )}
                    </span>
                    {chosen?.id === user.id && <Check aria-hidden="true" />}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
        <p className="truncate text-muted-foreground text-sm" aria-live="polite">
          {chosen ? `New owner: ${nameOf(chosen)}` : "No one chosen yet"}
        </p>
        <DialogFooter className="flex-row justify-end">
          <DialogClose asChild>
            <Button variant="outline" disabled={give.isPending}>
              Cancel
            </Button>
          </DialogClose>
          <Button disabled={!chosen || give.isPending} onClick={save}>
            {give.isPending ? "Changing…" : "Change owner"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
