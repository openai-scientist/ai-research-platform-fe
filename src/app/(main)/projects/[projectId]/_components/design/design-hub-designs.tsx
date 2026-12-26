"use client";

import Link from "next/link";

import { cn } from "cn";
import { ArrowRight, Plus, UserPlus } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { Assignment } from "@/lib/api/services/fetch-design";
import type { WorkspaceLinkRecord } from "@/lib/api/services/hsw";
import type { StageRun } from "@/lib/api/services/stage-runs";
import {
  type DesignGroup,
  designGroup,
  latestDesign,
  type ProjectDesign,
  questionGroup,
  readOnlyReason,
  runLabel,
} from "@/lib/design-runs";
import { projectRefOf } from "@/lib/projects/project-ref";
import { listedDesignUrl, NO_RUN } from "@/lib/projects/project-url";

import { useProjectLinks } from "../../workspaces/_components/data-studio/use-handoffs";
import { RunStarter } from "../run-starter";
import { ListState } from "../workspace-ui";
import { FeaturedDesign, FeaturedDesignSkeleton } from "./design-hub-featured";
import { HUB_COLUMNS, HUB_LIST, HubEmpty, HubListSkeleton, StatusBadge } from "./design-hub-shared";
import { currentStage, designTone, facts, STAGE_TONE, stagesOf } from "./design-hub-status";
import { QUESTION_TYPES } from "./design-labels";
import { type HandOn, handOnNow, type Viewer } from "./design-steps";

/** The latest request a run's designs were sent to Execution with; null when it has none. */
const latestOf = (links: readonly WorkspaceLinkRecord[], runId: string) =>
  links
    .filter((l) => l.source?.run_id === runId)
    .sort((a, b) => (b.requested_at ?? "").localeCompare(a.requested_at ?? ""))[0] ?? null;

export type DesignFilter = "all" | DesignGroup;

const FILTERS: { value: DesignFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "draft", label: "Not submitted" },
  { value: "waiting", label: "Waiting for approval" },
  { value: "returned", label: "Returned" },
  { value: "locked", label: "Locked" },
];

export function designFilters(designs: readonly ProjectDesign[]) {
  return FILTERS.map((item) => ({
    ...item,
    count: item.value === "all" ? designs.length : designs.filter((d) => designGroup(d.status) === item.value).length,
  }));
}

const COLUMNS = "lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.15fr)_minmax(7rem,0.55fr)_9.5rem_5.5rem]";

export function DesignsTab({
  projectId,
  designs,
  filter,
  search,
  pending,
  failed,
  retry,
  assignments,
  memberName,
  canWrite,
  canManage,
  runs,
  onAssign,
  onNewRun,
}: {
  projectId: string;
  designs: readonly ProjectDesign[];
  filter: DesignFilter;
  search: string;
  pending: boolean;
  /** Some or all of the designs could not be read. */
  failed: boolean;
  retry: () => unknown;
  assignments: readonly Assignment[] | undefined;
  memberName: (userId: string) => string;
  canWrite: boolean;
  canManage: boolean;
  runs: readonly StageRun[];
  /** Only for a manager. */
  onAssign?: (question: { key: string; text: string }) => void;
  /** Missing where no run can be started. */
  onNewRun?: () => void;
}) {
  const links = useProjectLinks(projectId).data?.data;
  const term = search.trim().toLocaleLowerCase();
  const narrowed = Boolean(term) || filter !== "all";

  // named against every design, not only those a filter leaves visible
  const hrefOf = (design: ProjectDesign) => listedDesignUrl(projectRefOf(projectId), design, designs);
  const viewerOf = (design: ProjectDesign): Viewer => {
    const closed = readOnlyReason(design.run?.id ?? NO_RUN, runs) !== null;
    // handing a plan on finishes its run: a locked one in an open run still has to go
    let handOn: HandOn = null;
    if (design.status === "committed" && design.run)
      handOn = closed ? handOnNow("handed", null, links && latestOf(links, design.run.id)) : "due";
    return { canEdit: canWrite, canManage, closed, handOn, canHandOn: canWrite };
  };

  if (pending)
    return (
      <>
        {!narrowed && <FeaturedDesignSkeleton />}
        <HubListSkeleton label="Loading designs" />
      </>
    );

  const visible = designs.filter(
    (d) =>
      (filter === "all" || designGroup(d.status) === filter) &&
      (!term || [d.title, d.question.text, d.run ? runLabel(d.run) : ""].join(" ").toLocaleLowerCase().includes(term)),
  );
  const latest = narrowed ? undefined : latestDesign(designs);
  const groups = new Map<string, ProjectDesign[]>();
  for (const design of visible) groups.set(design.question.key, [...(groups.get(design.question.key) ?? []), design]);

  return (
    <>
      <ListState pending={false} failed={failed} empty={false} title="Designs" retry={retry} />
      {visible.length === 0 && !(failed && designs.length === 0) && (
        <HubEmpty
          title={narrowed ? "No matching designs" : "No designs yet"}
          description={
            narrowed
              ? "Try adjusting your search query or status filter."
              : "Start a run to choose a hypothesis from the Hypothesis stage and design its test."
          }
        >
          {!narrowed && onNewRun && (
            <Button size="sm" onClick={onNewRun}>
              <Plus data-icon="inline-start" />
              New run
            </Button>
          )}
        </HubEmpty>
      )}
      {latest && (
        <FeaturedDesign projectId={projectId} href={hrefOf(latest)} design={latest} viewer={viewerOf(latest)} />
      )}
      {[...groups.entries()].map(([key, items]) => {
        const shared = questionGroup(designs.filter((d) => d.question.key === key));
        const text = shared.text ?? "Hypotheses from one handoff";
        const given = assignments?.find((a) => a.question_key === key);
        return (
          <section key={key} className="flex min-w-0 flex-col gap-2">
            <header className="flex flex-wrap items-end gap-x-3 gap-y-1">
              <div className="flex min-w-0 flex-1 basis-60 flex-col gap-0.5">
                <h2 className="line-clamp-2 break-words font-semibold text-sm leading-snug" title={text}>
                  {text}
                </h2>
                <p className="text-muted-foreground text-xs">
                  {shared.type ? (QUESTION_TYPES[shared.type]?.label ?? "Question") : "Mixed question types"} ·{" "}
                  {items.length} {items.length === 1 ? "design" : "designs"}
                  {given && ` · assigned to ${memberName(given.assignee_user_id)}`}
                  {given?.due ? `, due ${given.due}` : ""}
                </p>
              </div>
              {/* the work happens in an open run: once every one ended there is nothing left to give */}
              {onAssign && designs.some((d) => d.question.key === key && !viewerOf(d).closed) && (
                <Button variant="ghost" size="sm" onClick={() => onAssign({ key, text })}>
                  <UserPlus data-icon="inline-start" />
                  Assign
                </Button>
              )}
            </header>
            <div className={HUB_LIST}>
              <div className={cn(HUB_COLUMNS, COLUMNS)} aria-hidden>
                <span>Design</span>
                <span>Plan</span>
                <span>Progress</span>
                <span>Status</span>
                <span className="text-right">Action</span>
              </div>
              {items.map((design) => (
                <DesignRow
                  key={design.id}
                  projectId={projectId}
                  href={hrefOf(design)}
                  design={design}
                  viewer={viewerOf(design)}
                  showQuestion={shared.text === null}
                />
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}

function DesignRow({
  projectId,
  href,
  design,
  viewer,
  showQuestion,
}: {
  projectId: string;
  href: string;
  design: ProjectDesign;
  viewer: Viewer;
  /** The heading above cannot say this design's question. */
  showQuestion: boolean;
}) {
  const stages = stagesOf(design, viewer);
  const at = currentStage(stages, design.status);
  const summary = facts(design);
  return (
    <article className={cn("grid grid-cols-1 items-center gap-3 px-4 py-3 hover:bg-muted/25 lg:gap-4", COLUMNS)}>
      <div className="min-w-0">
        <h3 className="line-clamp-2 break-words font-semibold text-[13px] leading-snug" title={design.title}>
          <Link
            href={href}
            className="hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {design.title}
          </Link>
        </h3>
        {showQuestion && (
          <p className="truncate text-xs" title={design.question.text}>
            {design.question.text}
          </p>
        )}
        <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 font-mono text-[10.5px] text-muted-foreground">
          <span>v{design.version}</span>
          {design.run && <span>· {runLabel(design.run)}</span>}
          <RunStarter projectId={projectId} starterId={design.created_by} verb="Created" />
        </div>
      </div>
      <p className="line-clamp-2 min-w-0 break-words text-muted-foreground text-xs" title={summary}>
        {summary}
      </p>
      <div
        className="flex min-w-0 flex-col gap-1.5"
        role="img"
        aria-label={stages.map((s) => `${s.label}: ${STAGE_TONE[s.state].word}`).join(", ")}
      >
        <span className="truncate text-[11px] text-muted-foreground">{stages[at].label}</span>
        <span className="flex gap-1">
          {stages.map((s) => (
            <span key={s.label} className={cn("h-1.5 flex-1 rounded-full", STAGE_TONE[s.state].bar)} />
          ))}
        </span>
      </div>
      <div className="flex items-center">
        <StatusBadge tone={designTone(design.status)} />
      </div>
      <div className="flex justify-end">
        <Button asChild variant="outline" size="xs" className="h-6.5 whitespace-nowrap">
          <Link href={href} aria-label={`Open ${design.title}`}>
            Open
            <ArrowRight data-icon="inline-end" className="size-3" />
          </Link>
        </Button>
      </div>
    </article>
  );
}
