"use client";

import { useEffect, useId, useState } from "react";

import Link from "next/link";

import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowRight, Check } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useMembersQuery } from "@/hooks/use-members-query";
import { useProjectDetailQuery } from "@/hooks/use-projects-query";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { workspaceLinksApi } from "@/lib/api/services/hsw";
import { stageRunUrl, stageUrl } from "@/lib/projects/project-url";

import { nextRunOf } from "../../../_components/run-trail/trail-model";
import { useNextStage, useTrail } from "../../../_components/run-trail/use-trail";
import { focusTargetId, HANDOFF_STATE, HANDOFF_TONE_CLASS, handoffLabel, handoffView, shownLink } from "./handoff-link";
import { type HandoffTurn, handoffTurns } from "./handoff-next";
import {
  HANDOFF_TARGETS,
  type HandoffSourceKind,
  useHandoffActions,
  useHandoffTargets,
  useHandoffViewer,
  useProjectLinks,
} from "./use-handoffs";

const REASON_FORM = {
  approve: { question: "Conditions, one per line", submit: "Approve with conditions" },
  request_changes: { question: "What should change?", submit: "Request changes" },
  reject: { question: "Why are you rejecting it?", submit: "Reject" },
  close: { question: "Why are you closing this request?", submit: "Close request" },
} as const;

/** One condition per line, without the dash or number a person puts before it. */
const conditionsOf = (text: string) =>
  text
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim())
    .filter(Boolean);

/**
 * The one row of buttons under a handoff: what leads elsewhere on the left, then closing the dialog and what the
 * person may decide, so a dialog never adds a second row of its own.
 */
export function HandoffActionBar({
  start,
  onClose,
  children,
}: {
  start?: React.ReactNode;
  /** Closes the dialog the panel is in; without it the panel is part of a page. */
  onClose?: () => void;
  children?: React.ReactNode;
}) {
  if (!start && !onClose && !children) return null;
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {start && <div className="mr-auto min-w-0">{start}</div>}
      <div className="flex flex-wrap justify-end gap-2">
        {onClose && (
          <Button type="button" size="sm" variant="outline" onClick={onClose}>
            Close
          </Button>
        )}
        {children}
      </div>
    </div>
  );
}

/** Where an accepted handoff leads: the run it can start, or the one already made from it. */
function AcceptedNext({ project, kind, runId }: { project: ProjectItem; kind: "data" | "question"; runId: string }) {
  const next = useNextStage(project, kind, runId);
  return (
    <Button asChild size="sm">
      <Link href={next.href}>
        {next.label}
        <ArrowRight data-icon="inline-end" />
      </Link>
    </Button>
  );
}

/** An accepted design leads to Execution: its first page has the design ready to start. */
function AcceptedDesign({ project, runId }: { project: ProjectItem; runId: string }) {
  const { trail } = useTrail(project.id, "design", runId);
  const run = nextRunOf(trail, "design");
  return (
    <Button asChild size="sm">
      <Link href={run ? stageRunUrl(project, run) : stageUrl(project, "execution")}>
        {run ? `Open Execution #${String(run.number).padStart(3, "0")}` : "Go to Execution"}
        <ArrowRight data-icon="inline-end" />
      </Link>
    </Button>
  );
}

/** The three turns of a request, side by side where they fit: who took each, and whom the next one waits for. */
function Turns({ turns }: { turns: readonly HandoffTurn[] }) {
  return (
    <div className="@container mb-1">
      <ol
        aria-label="How far this handoff is"
        className="flex flex-col gap-1.5 text-xs @md:grid @md:grid-cols-3 @md:gap-2"
      >
        {turns.map((turn, i) => (
          <li
            key={turn.label}
            aria-current={turn.now ? "step" : undefined}
            className={cn(
              "flex min-w-0 items-start gap-2 leading-4 @md:flex-wrap @md:gap-y-0.5",
              turn.done ? "text-foreground" : "text-muted-foreground",
              turn.now && "text-amber-800 dark:text-amber-300",
            )}
          >
            {turn.done ? (
              <Check className="mt-px size-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-label="Done" />
            ) : (
              <span aria-hidden className="w-3.5 shrink-0 text-center tabular-nums">
                {i + 1}
              </span>
            )}
            <span className="w-16 shrink-0 font-medium @md:w-auto">{turn.label}</span>
            {i < turns.length - 1 && (
              <span
                aria-hidden
                className={cn(
                  "mt-2 hidden h-px min-w-2 flex-1 @md:block",
                  turn.done ? "bg-emerald-700/40 dark:bg-emerald-400/40" : "bg-border",
                )}
              />
            )}
            <span
              className={cn(
                "min-w-0 [overflow-wrap:anywhere] @md:basis-full @md:pl-5.5",
                turn.done && "text-muted-foreground",
              )}
            >
              {turn.detail}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Where one finished run stands with one target workspace, and what the person may do about it. */
export function HandoffPanel({
  projectId,
  sourceWorkspaceId,
  sourceKind,
  runId,
  runCompleted,
  label,
  canWrite,
  linkId,
  items,
  messageShown = false,
  start,
  onClose,
}: {
  projectId: string;
  sourceWorkspaceId: string;
  sourceKind: HandoffSourceKind;
  runId: string;
  runCompleted: boolean;
  label: string;
  canWrite: boolean;
  /** The request the person opened; without it the panel shows where the run stands now. */
  linkId?: string;
  /** What a new request names; empty: what the run handed on last. */
  items?: Array<{ object_id: string; version: number }>;
  /** The dialog around the panel already shows what the sender wrote. */
  messageShown?: boolean;
  /** Shown at the left of the buttons. */
  start?: React.ReactNode;
  /** Closes the dialog the panel is in. */
  onClose?: () => void;
}) {
  const fieldId = useId();
  const person = useHandoffViewer(projectId);
  const viewer = { ...person, canWrite: person.canWrite && canWrite };
  const links = useProjectLinks(projectId);
  const { targets, isSuccess } = useHandoffTargets(projectId, sourceKind);
  const members = useMembersQuery(projectId, { limit: 100 }, { silentErrorCodes: ["ROLE_REQUIRED"] });
  const projectQuery = useProjectDetailQuery(projectId);
  const [picked, setPicked] = useState("");
  const [message, setMessage] = useState("");
  // The link as it was when the reason form opened, so the decision names the version the person read.
  const [openForm, setForm] = useState<{ decision: keyof typeof REASON_FORM; id: string; version: number } | null>(
    null,
  );
  const [reason, setReason] = useState("");
  const actions = useHandoffActions({ projectId, sourceWorkspaceId, sourceKind, runId, label, viewer, items });

  const allLinks = links.data?.data ?? [];
  const targetId =
    picked ||
    allLinks.find((item) => item.id === linkId)?.target?.workspace_id ||
    focusTargetId(
      allLinks,
      runId,
      targets.map((target) => target.id),
    );
  const { link, past } = shownLink(allLinks, runId, targetId, picked ? undefined : linkId);
  const detail = useQuery({
    queryKey: ["project-link", projectId, link?.id, link?.version],
    queryFn: ({ signal }) => workspaceLinksApi.getLink(projectId, link?.id ?? "", signal),
    enabled: Boolean(link),
  });
  const replaced = Boolean(
    detail.data?.data.items?.some((item) => item.current_status && item.current_status !== "committed"),
  );

  useEffect(() => {
    if (links.isError) toast.error("Could not load the handoff status.", { id: "handoff-links-error" });
  }, [links.isError]);

  if (!links.data || !isSuccess || person.isPending) {
    return (
      <div className="flex w-full min-w-0 flex-col gap-2.5">
        <p className="text-muted-foreground text-xs">{links.isError ? null : "Loading handoff status…"}</p>
        <HandoffActionBar start={start} onClose={onClose} />
      </div>
    );
  }
  if (!runCompleted) {
    return (
      <div className="flex w-full min-w-0 flex-col gap-2.5">
        <p className="text-muted-foreground text-xs">Finish this run before you hand it off.</p>
        <HandoffActionBar start={start} onClose={onClose} />
      </div>
    );
  }

  const project = projectQuery.data?.data;
  const view = handoffView(link, viewer, replaced);
  const can = (action: (typeof view.actions)[number]) => !past && view.actions.includes(action);
  // A reason belongs to the request it was written for: once that request moved on, its form is gone.
  const form =
    openForm && openForm.id === link?.id && openForm.version === link.version && can(openForm.decision)
      ? openForm
      : null;
  const startForm = (decision: keyof typeof REASON_FORM) => {
    if (!link) return;
    setReason("");
    setForm({ decision, id: link.id, version: link.version });
  };
  const state = HANDOFF_STATE[view.state];
  const nameOf = (userId: string | null | undefined) => {
    if (userId && userId === viewer.userId) return "you";
    return members.data?.data.find((member) => member.user_id === userId)?.display_name ?? "a team member";
  };
  const decision = link?.decision;
  const targetName = HANDOFF_TARGETS[sourceKind].name;

  const notes: string[] = [];
  if (link && view.state !== "replaced") {
    if (view.state === "submitted") {
      if (!messageShown && link.message?.trim()) notes.push(`Message: ${link.message}`);
      const before = link.previous_decision;
      if (before?.reason) notes.push(`Changes ${nameOf(before.by)} asked for before: ${before.reason}`);
    }
    if (view.state === "changes_requested" || view.state === "rejected") {
      if (decision?.reason) notes.push(`Reason: ${decision.reason}`);
    }
    if (view.state === "declined" && link.response?.note) notes.push(`Reason: ${link.response.note}`);
    if (view.state === "withdrawn" && link.withdrawn) {
      if (link.withdrawn.by) {
        const closed = link.withdrawn.by !== link.requested_by;
        notes.push(`${closed ? "Closed" : "Withdrawn"} by ${nameOf(link.withdrawn.by)}.`);
      }
      if (link.withdrawn.reason) notes.push(`Reason: ${link.withdrawn.reason}`);
    }
  }
  const conditions = (view.state === "approved" || view.state === "accepted" ? decision?.conditions : null) ?? [];
  if (past) notes.push("This is an earlier request. A later one took its place.");
  if (view.state === "replaced") notes.push("A newer version was published. Hand off the newer run instead.");
  if (can("self_approve")) {
    notes.push(`Approving sends this to ${targetName} now and is recorded as self-approved.`);
  }

  const submitReason = async () => {
    if (!form) return;
    if (!reason.trim()) {
      toast.error(form.decision === "approve" ? "Write a condition first." : "Write a reason first.");
      return;
    }
    let done = false;
    if (form.decision === "close") done = await actions.close(form, reason.trim());
    else if (form.decision !== "approve") done = await actions.decide(form, form.decision, reason.trim());
    else if (link) done = await actions.approveWith(link, conditionsOf(reason));
    if (done) {
      setForm(null);
      setReason("");
    }
  };

  const turns = link ? handoffTurns(view.state, link, nameOf) : null;
  const messageField = can("request") || can("revise");

  return (
    <section aria-label={`Handoff to ${targetName}`} className="flex w-full min-w-0 flex-col gap-2.5">
      {targets.length > 1 && (
        <Field>
          <FieldLabel htmlFor={`${fieldId}-target`}>{targetName} workspace</FieldLabel>
          <Select
            value={targetId}
            onValueChange={(value) => {
              setPicked(value);
              setForm(null);
            }}
            disabled={actions.saving}
          >
            <SelectTrigger id={`${fieldId}-target`} className="w-full">
              <SelectValue placeholder="Choose a destination" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {targets.map((target) => (
                  <SelectItem key={target.id} value={target.id}>
                    {target.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
      )}

      <div className="flex flex-col gap-1">
        {turns ? (
          <Turns turns={turns} />
        ) : view.state === "none" ? null : (
          <Badge
            variant="outline"
            className={cn("h-5 self-start px-1.5 text-[10.5px]", HANDOFF_TONE_CLASS[state.tone])}
          >
            {handoffLabel(view.state, link, viewer)}
          </Badge>
        )}
        {notes.map((note) => (
          <p key={note} className="wrap-break-word text-muted-foreground text-xs">
            {note}
          </p>
        ))}
        {conditions.length > 0 && (
          <div className="mt-1 rounded-lg bg-amber-500/10 px-3 py-2 text-sm">
            <p className="font-medium text-amber-900 text-xs dark:text-amber-200">
              {conditions.length === 1 ? "Condition" : "Conditions"} every run of {targetName} keeps to
            </p>
            <ul className="mt-1 flex max-h-32 list-disc flex-col gap-0.5 overflow-y-auto pl-4">
              {conditions.map((condition) => (
                <li key={condition} className="wrap-break-word">
                  {condition}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {messageField && (
        <Field>
          <FieldLabel htmlFor={`${fieldId}-message`}>Message to the Project Manager</FieldLabel>
          <Textarea
            id={`${fieldId}-message`}
            value={message}
            maxLength={4000}
            placeholder={
              can("revise")
                ? "What changed? Leave empty to keep your first message."
                : "Why is this ready to hand off? They read it before they decide. Required."
            }
            onChange={(event) => setMessage(event.target.value)}
          />
        </Field>
      )}

      {form ? (
        <>
          <Field>
            <FieldLabel htmlFor={`${fieldId}-reason`}>{REASON_FORM[form.decision].question}</FieldLabel>
            <Textarea
              id={`${fieldId}-reason`}
              value={reason}
              maxLength={4000}
              placeholder={form.decision === "approve" ? "e.g. Use only the rows from 2020 on." : undefined}
              onChange={(event) => setReason(event.target.value)}
            />
            {form.decision === "approve" && (
              <FieldDescription>
                {members.data?.data.find((member) => member.user_id === link?.requested_by)?.display_name ??
                  "The person who asked"}{" "}
                accepts them first. Then every run of {targetName} that reads this keeps to them.
              </FieldDescription>
            )}
          </Field>
          <HandoffActionBar start={start}>
            <Button type="button" size="sm" variant="outline" disabled={actions.saving} onClick={() => setForm(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              variant={form.decision === "reject" || form.decision === "close" ? "destructive" : "default"}
              disabled={actions.saving}
              onClick={() => void submitReason()}
            >
              {REASON_FORM[form.decision].submit}
            </Button>
          </HandoffActionBar>
        </>
      ) : past || view.actions.length === 0 ? (
        <HandoffActionBar start={start} onClose={onClose}>
          {!past && view.state === "accepted" && (sourceKind === "data" || sourceKind === "question") && project && (
            <AcceptedNext project={project} kind={sourceKind} runId={runId} />
          )}
          {!past && view.state === "accepted" && sourceKind === "design" && project && (
            <AcceptedDesign project={project} runId={runId} />
          )}
        </HandoffActionBar>
      ) : (
        // beside "Close request" a plain "Close" would read as the same thing: the dialog keeps its X
        <HandoffActionBar start={start} onClose={can("close") ? undefined : onClose}>
          {link && can("withdraw") && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={actions.saving}
              onClick={() => void actions.withdraw(link)}
            >
              Withdraw
            </Button>
          )}
          {link && can("close") && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={actions.saving}
              onClick={() => startForm("close")}
            >
              Close request
            </Button>
          )}
          {link && can("reject") && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={actions.saving}
              onClick={() => startForm("reject")}
            >
              Reject
            </Button>
          )}
          {link && can("request_changes") && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={actions.saving}
              onClick={() => startForm("request_changes")}
            >
              Request changes
            </Button>
          )}
          {/* a locked plan runs as it is, and nobody sets conditions for their own request */}
          {link && can("approve") && sourceKind !== "design" && link.requested_by !== viewer.userId && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={actions.saving}
              onClick={() => startForm("approve")}
            >
              Add conditions
            </Button>
          )}
          {link && can("approve") && (
            <Button type="button" size="sm" disabled={actions.saving} onClick={() => void actions.approve(link)}>
              Approve
            </Button>
          )}
          {link && can("decline") && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={actions.saving}
              onClick={() => void actions.respond(link, false)}
            >
              Decline
            </Button>
          )}
          {link && can("accept") && (
            <Button type="button" size="sm" disabled={actions.saving} onClick={() => void actions.respond(link, true)}>
              {conditions.length > 0 ? "Accept conditions" : "Accept"}
            </Button>
          )}
          {link && can("revise") && (
            <Button
              type="button"
              size="sm"
              disabled={actions.saving}
              onClick={() => void actions.revise(link, message.trim()).then((done) => done && setMessage(""))}
            >
              Send again
            </Button>
          )}
          {can("request") && (
            <Button
              type="button"
              size="sm"
              disabled={actions.saving}
              onClick={() => {
                if (!message.trim()) {
                  toast.error("Write a message for the Project Manager first.");
                  return;
                }
                void actions.request(targetId, message.trim()).then((done) => done && setMessage(""));
              }}
            >
              Hand off to {targetName}
            </Button>
          )}
          {can("self_approve") && (
            <Button
              type="button"
              size="sm"
              disabled={actions.saving}
              onClick={() => void actions.selfApprove(targetId)}
            >
              Hand off to {targetName}
            </Button>
          )}
        </HandoffActionBar>
      )}
    </section>
  );
}
