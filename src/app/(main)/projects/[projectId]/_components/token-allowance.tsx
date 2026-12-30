"use client";

import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";

import { SidebarMenu, SidebarMenuItem } from "@/components/ui/sidebar";
import { shouldRetryApiQuery } from "@/hooks/use-api";
import { workspaceKeys } from "@/lib/api/query-keys";
import { fetchWorkspaceSettings } from "@/lib/api/services/fetch-workspace-settings";

import { allowanceWords } from "./token-allowance-words";
import { usageBarClass } from "./usage-tone";

/** What is left of the project's tokens this month, for everyone who works in it. Hidden until the month is counted. */
export function TokenAllowance({ projectId }: { projectId: string }) {
  // A small extra: when it cannot be read it stays away, without a toast on every page.
  const allowance = useQuery({
    queryKey: workspaceKeys.allowance(projectId),
    queryFn: ({ signal }) => fetchWorkspaceSettings.allowance(projectId, signal),
    retry: shouldRetryApiQuery,
    refetchInterval: 60_000,
  });
  const words = allowance.data && allowanceWords(allowance.data);
  if (!words) return null;

  return (
    <SidebarMenu className="group-data-[collapsible=icon]:hidden">
      <SidebarMenuItem className="flex flex-col gap-1.5 px-2 py-1.5 text-xs" title={words.detail}>
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-muted-foreground">Tokens this month</span>
          <span className="shrink-0 font-medium tabular-nums">{words.left}</span>
        </div>
        <div
          role="progressbar"
          aria-label="Tokens used this month"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={words.percent}
          aria-valuetext={words.detail}
          className="h-1 overflow-hidden rounded-full bg-muted"
        >
          <div
            className={cn("h-full rounded-full", usageBarClass(words.percent))}
            style={{ width: `${words.percent}%` }}
          />
        </div>
        <span className="text-muted-foreground">{words.resets}</span>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
