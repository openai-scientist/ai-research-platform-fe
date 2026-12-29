"use client";

import { type ReactNode, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useProjectAdminDetails } from "@/hooks/use-admin-query";
import type { AdminProjectDetails, ProjectUsageItem } from "@/lib/api/services/fetch-admin";

import { formatCompactTokens, formatJoinedDate } from "../../_components/admin-api-utils";
import { ChangeOwnerDialog } from "./change-owner-dialog";
import { TokenCeilingDialog } from "./token-ceiling-dialog";

const STATUS: Record<string, string> = {
  archived: "Archived",
  draft: "Just started",
  data_ready: "Data ready",
  researching: "Researching",
  needs_review: "Waiting for approval",
  completed: "Completed",
};

const count = (n: number, one: string) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;

function formatBytes(bytes: number) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  const at = bytes > 0 ? Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1) : 0;
  return `${(bytes / 1024 ** at).toLocaleString("en-US", { maximumFractionDigits: at > 1 ? 1 : 0 })} ${units[at]}`;
}

function tokenWords({ tokens }: AdminProjectDetails) {
  if (tokens.tokens_used === null) return "Not counted this month";
  const used = formatCompactTokens(tokens.tokens_used);
  return `${used} of ${formatCompactTokens(tokens.token_limit)} used`;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-6 py-2.5">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

function Details({ details }: { details: AdminProjectDetails }) {
  const { owner } = details;
  return (
    <dl className="divide-y text-sm">
      <Row label="Owner">
        <span className="font-medium">{owner.display_name}</span>
        {!owner.active && (
          <Badge variant="destructive" className="ml-2">
            No access
          </Badge>
        )}
        <span className="block text-muted-foreground text-xs">{owner.email}</span>
      </Row>
      <Row label="People">
        {count(details.managers, "Project Manager")}, {count(details.researchers, "Researcher")}
        {details.invited > 0 && <span className="block text-muted-foreground text-xs">{details.invited} invited</span>}
      </Row>
      <Row label="Stage">{STATUS[details.status] ?? details.status}</Row>
      <Row label="Tokens this month">{tokenWords(details)}</Row>
      <Row label="Token ceiling">
        {formatCompactTokens(details.token_ceiling)} a month
        <span className="block text-muted-foreground text-xs">
          {details.own_token_ceiling === null ? "The platform's default" : "Set for this project"}
        </span>
      </Row>
      <Row label="Work">
        {count(details.datasets, "dataset")}, {count(details.runs, "run")}
      </Row>
      <Row label="Storage">{formatBytes(details.storage_bytes)}</Row>
      <Row label="Last activity">
        {details.last_activity_at ? formatJoinedDate(details.last_activity_at) : "None yet"}
      </Row>
      <Row label="Created">{formatJoinedDate(details.created_at)}</Row>
    </dl>
  );
}

/** How a project is run: who, how big and what it uses. Its research stays with its members. */
export function ProjectDetailsDialog({ project }: { project: ProjectUsageItem }) {
  const [open, setOpen] = useState(false);
  const details = useProjectAdminDetails(project.project_id, open);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="w-full" aria-label={`View details of ${project.project_name}`}>
          View details
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="pr-6 [overflow-wrap:anywhere]">{project.project_name}</DialogTitle>
          <DialogDescription>How the project is run. Its research is only open to its members.</DialogDescription>
        </DialogHeader>
        {details.data && <Details details={details.data} />}
        {details.isPending && (
          <div role="status" aria-label="Loading details" className="flex flex-col gap-4 py-2">
            {["owner", "people", "stage", "tokens", "work", "storage"].map((row) => (
              <Skeleton key={row} className="h-5 w-full" />
            ))}
          </div>
        )}
        {details.isError && !details.data && (
          <Button
            variant="outline"
            className="self-start"
            disabled={details.isFetching}
            onClick={() => void details.refetch()}
          >
            Load again
          </Button>
        )}
        <DialogFooter className="flex-row justify-end">
          {details.data && <TokenCeilingDialog project={details.data} />}
          <ChangeOwnerDialog project={project} />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
