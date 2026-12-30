"use client";

import { BadgeCheck, LogOut } from "lucide-react";

import { AccountHelpItems } from "@/components/auth/account-help-items";
import { AccountSecurityDialog } from "@/components/auth/account-security-dialog";
import { useAccountMenu } from "@/components/auth/use-account-menu";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { resolveAvatarUrl } from "@/lib/auth/avatar";
import { getInitials } from "@/lib/utils";

export function AccountSwitcher({
  users,
}: {
  readonly users: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly email: string;
    readonly avatar: string;
    readonly role: string;
  }>;
}) {
  const { user: account, loggingOut, securityOpen, setSecurityOpen, handleLogout } = useAccountMenu();
  const displayedUsers = users.map((user) =>
    account && user.email === account.email
      ? {
          ...user,
          name: account.display_name ?? account.email,
          avatar: account.avatar_url ?? "",
        }
      : user,
  );
  const activeUser = displayedUsers[0];

  if (!activeUser) {
    return null;
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Open account menu"
            className="rounded-lg focus-visible:outline-2 focus-visible:outline-ring"
          >
            <Avatar className="size-8 rounded-lg">
              <AvatarImage
                src={resolveAvatarUrl(activeUser.avatar)}
                alt={activeUser.name}
                crossOrigin="use-credentials"
              />
              <AvatarFallback className="text-foreground">{getInitials(activeUser.name)}</AvatarFallback>
            </Avatar>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="min-w-56 space-y-1 rounded-lg" side="bottom" align="end" sideOffset={4}>
          <DropdownMenuLabel className="flex items-center gap-2 px-1 py-1.5 font-normal text-foreground">
            <Avatar className="size-9 rounded-lg">
              <AvatarImage
                src={resolveAvatarUrl(activeUser.avatar)}
                alt={activeUser.name}
                crossOrigin="use-credentials"
              />
              <AvatarFallback className="text-foreground">{getInitials(activeUser.name)}</AvatarFallback>
            </Avatar>
            <div className="grid min-w-0 flex-1 text-left text-sm leading-tight">
              <span className="truncate font-semibold">{activeUser.name}</span>
              <span className="truncate text-muted-foreground text-xs">{activeUser.email}</span>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem onSelect={() => setSecurityOpen(true)}>
              <BadgeCheck />
              Account
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <AccountHelpItems />
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem onSelect={() => void handleLogout()} disabled={loggingOut}>
              <LogOut />
              {loggingOut ? "Signing out..." : "Log out"}
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <AccountSecurityDialog open={securityOpen} onOpenChange={setSecurityOpen} />
    </>
  );
}
