import Link from "next/link";

import { cn } from "cn";
import { CircleDollarSign, Flag, FlaskConical, GitMerge, History, type LucideIcon } from "lucide-react";

import type { WorkspaceKind } from "@/lib/api/services/fetch-workspaces";
import { STAGE_NAME } from "@/lib/projects/stage-name";

import { timeAgo } from "../../../_components/dataset-format";
import { type ChipTone, INK } from "../../../_components/execution/step-parts";
import { RunStarter } from "../../../_components/run-starter";
import { BoardCardFoot, BoardCardTitle, boardCard, STAGE_ICON, StageBoard } from "../../../_components/stage-board";
import { byStage, type InboxColumn, type InboxSort, sortOf } from "./inbox-stages";
import type { InboxItem } from "./use-project-inbox";

const TONE: Record<InboxItem["state"], ChipTone> = {
  open: "amber",
  pending: "sky",
  approved: "emerald",
  rejected: "rose",
};

/** The colour of each sort, in the filter above the items and on their cards. */
export const SORT_TONE: Record<InboxSort, ChipTone> = { run: "amber", approval: "sky", resolved: "emerald" };
const TINT = { run: "amber", approval: "sky", resolved: null } as const;

const KIND: Record<InboxItem["kind"], { label: string; icon: LucideIcon }> = {
  decision: { label: "Run", icon: Flag },
  approval: { label: "Handoff", icon: GitMerge },
  design: { label: "Design", icon: FlaskConical },
  tokens: { label: "Token request", icon: CircleDollarSign },
};

const OWN_COLUMN: Partial<Record<InboxColumn, { title: string; icon: LucideIcon }>> = {
  tokens: { title: "Tokens", icon: CircleDollarSign },
  resolved: { title: "Resolved", icon: History },
};

/** Of what is resolved only the latest: the rest is one press away. */
const RESOLVED = 4;

function InboxCard({
  projectId,
  item,
  status,
  onReview,
}: {
  readonly projectId: string;
  readonly item: InboxItem;
  readonly status: string;
  readonly onReview: () => void;
}) {
  const sort = sortOf(item);
  const { label, icon: KindIcon } = KIND[item.kind];
  const look = boardCard(item.mine ? TINT[sort] : null);
  // decided in a dialog over this page
  const inPlace = item.kind === "approval" || item.kind === "tokens";
  const toAct = inPlace ? "Review" : "Open";
  // the stage and the number stand at the foot
  const detail = item.detail === `${item.workspaceName} → ${item.targetWorkspaceName}` ? null : item.detail;
  const body = (
    <>
      <span
        className={cn(
          "flex items-center gap-1.5 font-medium text-xs",
          sort === "resolved" ? "text-muted-foreground" : INK[SORT_TONE[sort]],
        )}
      >
        <KindIcon className="size-3.5 shrink-0" aria-hidden="true" />
        {label}
        {item.updatedAt && (
          <span className="ml-auto whitespace-nowrap font-normal text-muted-foreground">{timeAgo(item.updatedAt)}</span>
        )}
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <BoardCardTitle>{item.title}</BoardCardTitle>
        {detail && (
          <span className="line-clamp-3 text-muted-foreground text-xs [overflow-wrap:anywhere]">{detail}</span>
        )}
      </span>
      <BoardCardFoot
        tone={TONE[item.state]}
        state={status}
        source={`${item.workspaceName} ${item.runTag}`.trim()}
        action={sort === "resolved" ? "View" : toAct}
      />
    </>
  );
  return (
    <li className="flex min-w-0 flex-col gap-1">
      {inPlace ? (
        <button type="button" onClick={onReview} className={look}>
          {body}
        </button>
      ) : (
        <Link prefetch={false} href={item.href} className={look}>
          {body}
        </Link>
      )}
      {!item.mine && item.startedBy && (
        <RunStarter projectId={projectId} starterId={item.startedBy} className="px-1 text-muted-foreground text-xs" />
      )}
    </li>
  );
}

/** The items of Needs you under the stages they hold up. */
export function InboxBoard({
  projectId,
  items,
  resolved,
  statusOf,
  onReview,
  onAllResolved,
}: {
  readonly projectId: string;
  readonly items: readonly InboxItem[];
  /** Shown in a column of its own. */
  readonly resolved?: readonly InboxItem[];
  readonly statusOf: (item: InboxItem) => string;
  readonly onReview: (item: InboxItem) => void;
  readonly onAllResolved: () => void;
}) {
  return (
    <StageBoard
      columns={byStage(items, resolved).map(({ key, items: found }) => {
        const shown = key === "resolved" ? found.slice(0, RESOLVED) : found;
        return {
          key,
          ...(OWN_COLUMN[key] ?? { title: STAGE_NAME[key as WorkspaceKind], icon: STAGE_ICON[key as WorkspaceKind] }),
          count: found.length,
          cards: shown.map((item) => (
            <InboxCard
              key={item.id}
              projectId={projectId}
              item={item}
              status={statusOf(item)}
              onReview={() => onReview(item)}
            />
          )),
          more: found.length > shown.length && (
            <button
              type="button"
              onClick={onAllResolved}
              className="cursor-pointer rounded-sm px-1 text-left text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              {found.length - shown.length} more
            </button>
          ),
        };
      })}
    />
  );
}
