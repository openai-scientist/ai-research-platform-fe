"use client";

import Link from "next/link";

import { CircleHelp, MessageSquareWarning } from "lucide-react";

import { DropdownMenuGroup, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { APP_CONFIG } from "@/config/app-config";

/** Opens an email with the page's address filled in. Its query is left out: it can hold what the person searched. */
function reportProblem() {
  const subject = encodeURIComponent(`Problem in ${APP_CONFIG.name}`);
  const body = [
    "What did you do?",
    "",
    "What did you expect?",
    "",
    "What happened instead?",
    "",
    `Page: ${window.location.origin}${window.location.pathname}`,
    `Version: ${APP_CONFIG.version}`,
  ].join("\r\n");
  window.location.href = `mailto:${APP_CONFIG.contactEmail}?subject=${subject}&body=${encodeURIComponent(body)}`;
}

/** The help entries both account menus share. */
export function AccountHelpItems() {
  return (
    <DropdownMenuGroup>
      <DropdownMenuItem asChild>
        <Link href="/contact" target="_blank" prefetch={false}>
          <CircleHelp />
          Help
        </Link>
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={reportProblem}>
        <MessageSquareWarning />
        Report a problem
      </DropdownMenuItem>
    </DropdownMenuGroup>
  );
}
