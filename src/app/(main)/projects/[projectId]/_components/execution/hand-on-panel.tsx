"use client";

import { type RefObject, useState } from "react";

import Link from "next/link";

import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowRight, Send } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Spinner } from "@/components/ui/spinner";
import { designKeys, studyKeys } from "@/lib/api/query-keys";
import { type Design, fetchDesign, type StudyRecordItem } from "@/lib/api/services/fetch-design";
import { defaultStageWorkspace, fetchWorkspaces } from "@/lib/api/services/fetch-workspaces";
import { workspaceLinksApi } from "@/lib/api/services/hsw";
import { type StageRun, stageRuns } from "@/lib/api/services/stage-runs";
import { runLabel } from "@/lib/design-runs";
import { projectRefOf } from "@/lib/projects/project-ref";
import { designUrl, stageRunUrl, stageUrl } from "@/lib/projects/project-url";

import { HANDOFF_STATE, HANDOFF_TONE_CLASS } from "../../workspaces/_components/data-studio/handoff-link";
import { handoffNext } from "../../workspaces/_components/data-studio/handoff-next";
import { LinkHandoffDialog } from "../../workspaces/_components/data-studio/link-handoff-dialog";
import { useHandoffViewer, useProjectLinks } from "../../workspaces/_components/data-studio/use-handoffs";
import { nextRunOf } from "../run-trail/trail-model";
import { useTrail } from "../run-trail/use-trail";
import { wholeTitle } from "./execution-model";
import {
  allRead,
  type Handed,
  type HandFamily,
  handedRecords,
  handFamilies,
  handOnPlan,
  isRequested,
  openRequest,
  type RunDesign,
} from "./hand-on-model";

/** Where the page scrolls to when someone asks for the way to Execution. */
export const HAND_ON_ID = "hand-on";

/** What a run made: its handed objects must all be in the record before anything is said of them. */
export function useRunOutputs(projectId: string, workspaceId: string, runId: string, enabled = true) {
  return useQuery({
    queryKey: ["stage-run-detail", projectId, workspaceId, runId, "hand-on"],
    queryFn: ({ signal }) => stageRuns.detail(projectId, workspaceId, runId, 0, signal, 1),
    refetchOnMount: "always",
    enabled,
  });
}

const REQUEST_MESSAGE = "Run the locked design as planned.";

const say = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);

/** Where one request stands, with the one button that opens it. */
function RequestLine({
  state,
  next,
  onOpen,
}: {
  state: keyof typeof HANDOFF_STATE;
  next: ReturnType<typeof handoffNext>;
  onOpen: () => void;
}) {
  const { label, tone } = HANDOFF_STATE[state];
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1">
        <Badge variant="outline" className={cn("self-start", HANDOFF_TONE_CLASS[tone])}>
          {label}
        </Badge>
        {next && <p className="text-muted-foreground text-sm">{next.text}</p>}
      </div>
      <Button size="sm" variant={next && !next.waiting ? "default" : "outline"} onClick={onOpen}>
        {next?.label ?? "See the request"}
        <ArrowRight data-icon="inline-end" />
      </Button>
    </div>
  );
}

/** A locked design leaves Design here: handed on, the run finished, and the Project Manager asked. */
export function HandOnPanel({
  projectId,
  workspaceId,
  design,
  run,
  records,
  canWrite,
  opener,
}: {
  projectId: string;
  workspaceId: string;
  design: Design;
  run: StageRun;
  records: StudyRecordItem[];
  canWrite: boolean;
  /** Filled with what opens the next sheet here (the question to hand on, or its request), for another button. */
  opener?: RefObject<(() => void) | null>;
}) {
  const client = useQueryClient();
  const runOpen = run.status === "running";
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [unchosen, setUnchosen] = useState<string[]>([]);
  const [first, setFirst] = useState<string>();
  // the request being read: it is decided in its dialog, never on the page
  const [reading, setReading] = useState<string | null>(null);
  const viewer = useHandoffViewer(projectId);

  const list = useQuery({
    queryKey: [...designKeys.list(projectId, workspaceId), run.id],
    queryFn: ({ signal }) => fetchDesign.list(projectId, workspaceId, run.id, signal),
    refetchOnMount: "always",
  });
  const locked = (list.data ?? []).filter((d) => d.status === "committed");
  const details = useQueries({
    queries: locked.map((d) => ({
      queryKey: ["design-hand-on", projectId, workspaceId, d.id, d.version],
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchDesign.get(projectId, workspaceId, d.id, signal, run.id),
    })),
  });
  const detail = useRunOutputs(projectId, workspaceId, run.id);
  const links = useProjectLinks(projectId);
  const workspaces = useQuery({
    queryKey: ["handoff-target-workspaces", projectId],
    queryFn: ({ signal }) => fetchWorkspaces.getList(projectId, signal),
  });
  const target = defaultStageWorkspace(workspaces.data?.data ?? [], "execution");
  const execution = nextRunOf(useTrail(projectId, "design", run.id).trail, "design");

  const handed = handedRecords(records);
  if (
    !list.data ||
    details.some((d) => !d.data) ||
    !detail.data ||
    !links.data ||
    !workspaces.data ||
    !allRead(detail.data.data, handed)
  ) {
    return <p className="text-muted-foreground text-sm">Reading where this design stands…</p>;
  }

  const runDesigns: RunDesign[] = list.data.map((item) => {
    const full = details.find((d) => d.data?.id === item.id)?.data;
    return {
      id: item.id,
      title: wholeTitle(item.title, item.question.text),
      status: item.status,
      version: item.version,
      familyKey: full?.family?.key ?? item.id,
      incomplete: full?.family?.members.some((m) => m.primary && !m.design_id),
      lockedAt: full?.versions.at(-1)?.created_at,
    };
  });
  // a draft carries no family key in the list: the locked designs' families name theirs
  for (const full of details.map((d) => d.data)) {
    for (const member of full?.family?.members ?? []) {
      const own = runDesigns.find((d) => d.id === member.design_id);
      if (own && full?.family) own.familyKey = full.family.key;
    }
  }
  const runLinks = links.data.data.filter((l) => l.source?.run_id === run.id && l.target?.workspace_id === target?.id);
  const families = handFamilies(runDesigns, handed, runLinks);
  const mine = families.find((f) => f.designs.some((d) => d.id === design.id));
  const offered = families.filter((f) => f.handed || (runOpen && f.ready));
  const chosen = offered.map((f) => f.key).filter((key) => !unchosen.includes(key));
  const plan = handOnPlan({ families, chosen, first, runOpen, links: runLinks });
  const drafts = runDesigns.filter((d) => d.status !== "committed" && d.status !== "superseded");
  // what still keeps this design's group from being handed on
  const unlocked = mine?.designs.filter((d) => d.status !== "committed") ?? [];
  const undesigned =
    details.find((d) => d.data?.id === design.id)?.data?.family?.members.filter((m) => m.primary && !m.design_id) ?? [];
  const several = offered.length > 1;
  const waitsFor = openRequest(runLinks);
  const shown = families.find((f) => f.link && f.link.id === reading);

  const refresh = () =>
    Promise.all(
      [
        ["project-links", projectId],
        ["project-link", projectId],
        ["stage-history", projectId],
        studyKeys.list(projectId),
        ["stage-run-detail", projectId, workspaceId, run.id],
        designKeys.list(projectId, workspaceId),
      ].map((queryKey) => client.invalidateQueries({ queryKey })),
    );

  /** Each step is done once: what an earlier attempt finished is not in the plan. */
  const perform = async (steps: { handOn: HandFamily[]; finish: boolean; request: HandFamily | null }) => {
    setBusy(true);
    try {
      const done = new Map<string, Pick<Handed, "objectId" | "version">>();
      for (const family of steps.handOn) {
        const object = await fetchDesign.handOn(projectId, workspaceId, family.key, run.id);
        done.set(family.key, { objectId: object.id, version: object.version });
      }
      if (steps.finish) await stageRuns.finish(projectId, workspaceId, run.id, "completed");
      const asked = steps.request;
      const object = asked && (done.get(asked.key) ?? asked.handed);
      if (asked && object) {
        const to = target?.id ?? (await fetchWorkspaces.create(projectId, "execution", "Execution")).data.id;
        await workspaceLinksApi.requestLink(projectId, {
          source_workspace_id: workspaceId,
          target_workspace_id: to,
          run_id: run.id,
          items: [{ object_id: object.objectId, version: object.version }],
          message: REQUEST_MESSAGE,
        });
        toast.success("Sent to the Project Manager", { description: asked.title });
      } else {
        toast.success("Design handed off", { description: wholeTitle(design.title, design.question.text) });
      }
      setOpen(false);
    } catch (error) {
      toast.error(say(error, "Could not hand this design on."));
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  const pending = runOpen && Boolean(plan.handOn.length || plan.finish);
  const accepted = families.some((f) => f.link?.status === "accepted");
  const canHandOn = canWrite && pending && Boolean(mine?.ready);
  const asked = mine?.link?.id;
  if (opener) {
    opener.current = null;
    if (canHandOn && !busy) opener.current = () => setOpen(true);
    else if (!runOpen && asked) opener.current = () => setReading(asked);
  }

  return (
    <section
      id={HAND_ON_ID}
      aria-label="Hand off to Execution"
      className="flex flex-col gap-3 rounded-2xl bg-card p-4 ring-1 ring-foreground/10"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-56">
          <h3 className="font-semibold text-sm">Execution</h3>
          <p className="text-muted-foreground text-sm">
            {runOpen
              ? "Hand this locked plan on so that Execution can run it."
              : mine?.handed
                ? "This plan was handed off from a finished run."
                : "The run finished without handing this design on, so it cannot be run."}
          </p>
        </div>
        {canHandOn && (
          <Button onClick={() => setOpen(true)} disabled={busy}>
            <Send data-icon="inline-start" />
            Hand off to Execution
          </Button>
        )}
        {accepted && (
          <Button asChild variant="outline">
            <Link
              href={
                execution
                  ? stageRunUrl(projectRefOf(projectId), execution)
                  : stageUrl(projectRefOf(projectId), "execution")
              }
            >
              {execution ? `Open Execution #${String(execution.number).padStart(3, "0")}` : "Open Execution"}
              <ArrowRight data-icon="inline-end" />
            </Link>
          </Button>
        )}
      </div>
      {runOpen && mine && !mine.ready && (
        <div className="flex flex-col gap-1 text-sm">
          <p>This group is handed off together, once every design in it is locked. Still missing:</p>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-muted-foreground">
            {unlocked.map((d) => (
              <li key={d.id}>
                <Link
                  href={designUrl(projectRefOf(projectId), d.id, run.id)}
                  className="text-foreground underline underline-offset-4"
                >
                  {d.title}
                </Link>
                {d.status === "proposed" ? " waits for the Project Manager's approval" : " is not locked yet"}
              </li>
            ))}
            {undesigned.map((m) => (
              <li key={m.hypothesis}>{m.statement} has no design yet</li>
            ))}
          </ul>
        </div>
      )}

      {families
        .filter((f) => f.handed && (!runOpen || f.link))
        .map((family) => (
          <div key={family.key} className="flex flex-col gap-2 rounded-xl bg-muted/50 p-3">
            {(families.length > 1 || family !== mine) && <p className="font-medium text-sm">{family.title}</p>}
            {family.link && family.handed ? (
              <RequestLine
                state={family.link.status}
                next={handoffNext(family.link, { ...viewer, canWrite: viewer.canWrite && canWrite }, "Execution")}
                onOpen={() => setReading(family.link?.id ?? null)}
              />
            ) : (
              <>
                <Badge variant="outline" className={cn("self-start", HANDOFF_TONE_CLASS.waiting)}>
                  {HANDOFF_STATE.none.label}
                </Badge>
                {waitsFor && (
                  <p className="text-muted-foreground text-xs">
                    Waits for the request above to be accepted or closed: one request from a run is open at a time.
                  </p>
                )}
                {canWrite && (
                  <Button
                    size="sm"
                    className="self-end"
                    disabled={busy || Boolean(waitsFor)}
                    onClick={() => void perform({ handOn: [], finish: false, request: family })}
                  >
                    {busy && <Spinner data-icon="inline-start" />}
                    Request approval
                  </Button>
                )}
              </>
            )}
          </div>
        ))}

      {shown?.link && shown.handed && (
        <LinkHandoffDialog
          projectId={projectId}
          link={shown.link}
          sourceKind="design"
          label={runLabel(run)}
          canWrite={canWrite && (!waitsFor || waitsFor.id === shown.link.id)}
          items={[{ object_id: shown.handed.objectId, version: shown.handed.version }]}
          onClose={() => setReading(null)}
        />
      )}

      <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Hand off to Execution?</DialogTitle>
            <DialogDescription>
              {runLabel(run)} will be finished and read-only afterwards. The Project Manager is then asked to approve.
            </DialogDescription>
          </DialogHeader>
          {several && (
            <FieldSet>
              <FieldLegend variant="label">Groups of designs to hand off</FieldLegend>
              <p className="text-muted-foreground text-sm">
                Several groups are sent to the Project Manager one after another. A group left out cannot be handed off
                later.
              </p>
              <RadioGroup value={plan.request?.key ?? ""} onValueChange={setFirst}>
                {offered.map((family) => (
                  <div key={family.key} className="flex flex-col gap-1.5 rounded-lg bg-muted/50 p-2.5">
                    <Field orientation="horizontal">
                      <Checkbox
                        id={`hand-${family.key}`}
                        checked={!unchosen.includes(family.key)}
                        disabled={Boolean(family.handed) || busy}
                        onCheckedChange={(on) =>
                          setUnchosen((keys) =>
                            on === true ? keys.filter((k) => k !== family.key) : [...keys, family.key],
                          )
                        }
                      />
                      <FieldLabel htmlFor={`hand-${family.key}`} className="font-normal">
                        {family.title}
                      </FieldLabel>
                    </Field>
                    {!unchosen.includes(family.key) && !isRequested(family) && !waitsFor && (
                      <Field orientation="horizontal" className="pl-6">
                        <RadioGroupItem id={`first-${family.key}`} value={family.key} disabled={busy} />
                        <FieldLabel
                          htmlFor={`first-${family.key}`}
                          className="font-normal text-muted-foreground text-xs"
                        >
                          Send first
                        </FieldLabel>
                      </Field>
                    )}
                  </div>
                ))}
              </RadioGroup>
            </FieldSet>
          )}
          {drafts.length > 0 && (
            <div className="flex flex-col gap-1 text-sm">
              <p>
                {drafts.length === 1 ? "This design is" : "These designs are"} still a draft and will stay unfinished:
              </p>
              <ul className="max-h-40 list-disc overflow-y-auto pl-5 text-muted-foreground">
                {drafts.map((d) => (
                  <li key={d.id}>{d.title}</li>
                ))}
              </ul>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={busy || !plan.finish} onClick={() => void perform(plan)}>
              {busy && <Spinner data-icon="inline-start" />}
              Hand off and finish the run
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
