"use client";

import { useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { cn } from "cn";
import { ArrowRight, ChevronRight, CircleCheck, FlaskConical, GitCompare, Lock, Plus, UserPlus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useApiMutation } from "@/hooks/use-api";
import {
  useAssignmentsQuery,
  useDesignListQuery,
  useOpenDesignWorkspace,
  useProjectWorkspacesQuery,
} from "@/hooks/use-design-query";
import { useMembersQuery } from "@/hooks/use-members-query";
import { designKeys } from "@/lib/api/query-keys";
import { type Assignment, type DesignListItem, fetchDesign } from "@/lib/api/services/fetch-design";

import { RunStarter } from "../run-starter";
import { PulseDot } from "../run-studio/run-bits";
import { ListState, type WorkspaceProps } from "../workspace-ui";
import { AssignDialog, CompareDialog } from "./design-history";
import { QUESTION_TYPES, STATUS, words } from "./design-labels";
import { STAGES } from "./design-meta";

/** The part of a design input file the dialog reads before sending it whole. */
type StandardInput = {
  schema?: string;
  data?: { rows?: number };
  hypotheses: { id: string; statement: string }[];
};

/** The Design sidebar: every design of the project, grouped by the question it answers (the design history). */
export function DesignSection({ project, canWrite, canManage }: WorkspaceProps) {
  const workspaces = useProjectWorkspacesQuery(project.id);
  const designWorkspace = workspaces.data?.find((w) => w.kind === "design");
  const dataWorkspaces = (workspaces.data ?? []).filter((w) => w.kind === "data");
  const list = useDesignListQuery(project.id, designWorkspace?.id);
  const open = useOpenDesignWorkspace(project.id);
  const [creating, setCreating] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [assigning, setAssigning] = useState<{ key: string; text: string } | null>(null);
  const assignments = useAssignmentsQuery(project.id, designWorkspace?.id);
  const members = useMembersQuery(project.id, undefined, { enabled: canManage || Boolean(assignments.data?.length) });
  const memberName = (userId: string) => {
    const m = members.data?.data.find((x) => x.user_id === userId);
    return m?.display_name ?? m?.email ?? "a member";
  };

  if (workspaces.isPending || workspaces.isError)
    return (
      <ListState
        pending={workspaces.isPending}
        failed={workspaces.isError}
        empty={false}
        title="Design"
        retry={workspaces.refetch}
      />
    );

  if (!designWorkspace)
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FlaskConical />
          </EmptyMedia>
          <EmptyTitle>No design workspace yet</EmptyTitle>
          <EmptyDescription>
            Plan each experiment before it runs: what is compared, how it is measured, how the test stays fair, and when
            you will call the result.
          </EmptyDescription>
        </EmptyHeader>
        {canWrite && (
          <EmptyContent>
            <Button
              disabled={open.isPending}
              onClick={() => open.mutate("Design", { onSuccess: () => toast.success("Design workspace opened.") })}
            >
              Open the design workspace
            </Button>
          </EmptyContent>
        )}
      </Empty>
    );

  const designs = list.data ?? [];
  const latest =
    designs.find((d) => d.status === "proposed") ??
    designs.find((d) => d.status === "draft" || d.status === "rejected") ??
    designs[0];
  const groups = new Map<string, { text: string; designs: DesignListItem[] }>();
  for (const design of list.data ?? []) {
    const group = groups.get(design.question.key) ?? { text: design.question.text, designs: [] };
    group.designs.push(design);
    groups.set(design.question.key, group);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted-foreground text-sm">
          {designs.length > 0 &&
            `${designs.length === 1 ? "1 design" : `${designs.length} designs`}. A design sent back for changes stays in this list.`}
        </p>
        <div className="flex flex-wrap gap-2">
          {(list.data?.length ?? 0) >= 2 && (
            <Button variant="outline" onClick={() => setComparing(true)}>
              <GitCompare data-icon="inline-start" />
              Compare
            </Button>
          )}
          {canWrite && (
            <Button onClick={() => setCreating(true)} disabled={dataWorkspaces.length === 0}>
              <Plus data-icon="inline-start" />
              New design
            </Button>
          )}
        </div>
      </div>
      {canWrite && dataWorkspaces.length === 0 && (
        <p className="text-muted-foreground text-sm">
          A design starts from the published data of a data workspace. Publish one first.
        </p>
      )}
      <ListState
        pending={list.isPending}
        failed={list.isError}
        empty={(list.data?.length ?? 0) === 0}
        title="Designs"
        retry={list.refetch}
      />
      {latest && (
        <LatestDesign projectId={project.id} design={latest} href={`/projects/${project.id}/design/${latest.id}`} />
      )}
      {[...groups.entries()].map(([key, group]) => (
        <section key={key} className="flex flex-col gap-2.5">
          <header className="flex flex-wrap items-end gap-x-3 gap-y-1">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <h2 className="font-semibold text-[15px] leading-snug">{group.text}</h2>
              <p className="text-muted-foreground text-xs">
                {QUESTION_TYPES[group.designs[0].question_type]?.label ?? "Question"} · {group.designs.length}{" "}
                {group.designs.length === 1 ? "design" : "designs"}
                <AssignedLine given={assignments.data?.find((a) => a.question_key === key)} name={memberName} />
              </p>
            </div>
            {canManage && (
              <Button variant="ghost" size="sm" onClick={() => setAssigning({ key, text: group.text })}>
                <UserPlus data-icon="inline-start" />
                Assign
              </Button>
            )}
          </header>
          <ol className="flex flex-col divide-y overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
            {group.designs.map((design) => (
              <DesignRow
                key={design.id}
                projectId={project.id}
                design={design}
                href={`/projects/${project.id}/design/${design.id}`}
              />
            ))}
          </ol>
        </section>
      ))}
      {comparing && list.data && (
        <CompareDialog
          open={comparing}
          onOpenChange={setComparing}
          projectId={project.id}
          workspaceId={designWorkspace.id}
          designs={list.data}
        />
      )}
      {assigning && (
        <AssignDialog
          open
          onOpenChange={(o) => !o && setAssigning(null)}
          projectId={project.id}
          workspaceId={designWorkspace.id}
          questionKey={assigning.key}
          questionText={assigning.text}
          members={members.data?.data ?? []}
        />
      )}
      <NewDesignDialog
        open={creating}
        onOpenChange={setCreating}
        projectId={project.id}
        workspaceId={designWorkspace.id}
        dataWorkspaces={dataWorkspaces}
      />
    </div>
  );
}

const TONE: Record<DesignListItem["status"], { chip: string; dot: string }> = {
  draft: { chip: "bg-muted text-foreground/80", dot: "bg-foreground/50" },
  proposed: { chip: "bg-amber-500/15 text-amber-900 dark:text-amber-200", dot: "bg-amber-500" },
  approved: { chip: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300", dot: "bg-emerald-500" },
  rejected: { chip: "bg-rose-500/12 text-rose-800 dark:text-rose-300", dot: "bg-rose-500" },
  committed: { chip: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300", dot: "bg-emerald-500" },
  superseded: { chip: "bg-muted text-muted-foreground", dot: "bg-muted-foreground" },
};

function StatusChip({ status }: { status: DesignListItem["status"] }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 font-medium text-xs",
        TONE[status].chip,
      )}
    >
      {status === "committed" ? (
        <Lock className="size-3" aria-hidden />
      ) : (
        <PulseDot className={TONE[status].dot} pulse={status === "proposed"} />
      )}
      {STATUS[status].label}
    </span>
  );
}

type StageState = "done" | "needs" | "working" | "upcoming";

/** The four stages of a design from its seven step states and its status, as the run shows its stages. */
function stagesOf(design: DesignListItem): { label: string; state: StageState }[] {
  const of = (from: number, to: number): StageState => {
    const part = design.steps.slice(from, to);
    if (part.every((s) => s === "done")) return "done";
    if (part.some((s) => s === "running")) return "working";
    if (part.some((s) => s === "open")) return "needs";
    return "upcoming";
  };
  let lock: StageState = "upcoming";
  if (design.status === "committed" || design.status === "approved") lock = "done";
  else if (design.status === "proposed") lock = "needs";
  // the server's steps of the standard: every one but the last two makes the plan; the last two check it
  const n = design.steps.length;
  return STAGES.map((stage, i) => ({ label: stage.label, state: [of(0, n - 2), of(n - 2, n), lock][i] }));
}

const STAGE_TONE: Record<StageState, { bar: string; word: string; text: string }> = {
  done: { bar: "bg-foreground", word: "Done", text: "text-muted-foreground" },
  needs: { bar: "bg-amber-500", word: "Needs you", text: "text-amber-700 dark:text-amber-300" },
  working: { bar: "bg-sky-500", word: "Working", text: "text-sky-700 dark:text-sky-300" },
  upcoming: { bar: "bg-muted", word: "Upcoming", text: "text-muted-foreground" },
};

function facts(design: DesignListItem): string {
  return [
    design.level ? words(design.level) : null,
    design.metric ? `decides by ${words(design.metric)}` : null,
    design.runs ? `${design.runs} configurations` : null,
    design.dry_run ? `dry run ${design.dry_run}` : "no dry run yet",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The design that needs attention first, shown the way Research flow shows its latest run. */
function LatestDesign({ projectId, design, href }: { projectId: string; design: DesignListItem; href: string }) {
  const stages = stagesOf(design);
  const current = stages.findIndex((s) => s.state !== "done");
  const at = current === -1 ? stages.length - 1 : current;
  return (
    <section className="flex flex-col gap-4 rounded-xl bg-card p-5 ring-1 ring-foreground/10">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <span className="font-semibold text-sm">{design.title}</span>
        <StatusChip status={design.status} />
        <span className="text-muted-foreground text-xs">
          {QUESTION_TYPES[design.question_type].label} · v{design.version}
        </span>
        <RunStarter
          projectId={projectId}
          starterId={design.created_by}
          verb="Created"
          className="text-muted-foreground text-xs"
        />
        <Button asChild size="sm" variant="outline" className="ml-auto">
          <Link href={href}>
            Open design
            <ArrowRight data-icon="inline-end" />
          </Link>
        </Button>
      </div>
      <p className="font-(family-name:--font-lora) text-[21px] leading-snug">{design.question.text}</p>
      <div className="flex flex-col gap-2">
        <div className="flex justify-between text-muted-foreground text-xs">
          <span>Design stages</span>
          <span>
            Stage {at + 1} of {stages.length} · <b className="font-medium text-foreground">{stages[at].label}</b>
          </span>
        </div>
        <ol className="grid grid-cols-4 gap-2">
          {stages.map((s, i) => (
            <li key={s.label} className="flex min-w-0 flex-col gap-1.5">
              <span className={cn("h-1 rounded-full", STAGE_TONE[s.state].bar)} />
              <span className="flex items-center gap-1.5 text-sm">
                {s.state === "done" && <CircleCheck className="size-3.5 shrink-0 text-emerald-600" aria-hidden />}
                <span className="font-mono text-muted-foreground text-xs">{STAGES[i].number}</span>
                <span className={cn("truncate", s.state === "upcoming" ? "text-muted-foreground" : "font-medium")}>
                  {s.label}
                </span>
              </span>
              <span className={cn("text-xs", STAGE_TONE[s.state].text)}>{STAGE_TONE[s.state].word}</span>
            </li>
          ))}
        </ol>
      </div>
      <p className="text-muted-foreground text-sm">{facts(design)}</p>
    </section>
  );
}

/** One design as a row, the way Research flow lists its past runs. */
function DesignRow({ projectId, design, href }: { projectId: string; design: DesignListItem; href: string }) {
  const stages = stagesOf(design);
  return (
    <li>
      <Link
        href={href}
        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 px-4 py-3.5 transition-colors hover:bg-muted/50 focus-visible:outline-2 sm:grid-cols-[5rem_10rem_minmax(0,1fr)_9rem_auto]"
      >
        <span className="font-semibold text-sm">
          {design.title} <span className="font-mono font-normal text-muted-foreground text-xs">v{design.version}</span>
        </span>
        <span className="justify-self-end sm:justify-self-start">
          <StatusChip status={design.status} />
        </span>
        <span className="flex min-w-0 flex-col gap-0.5 text-muted-foreground text-sm max-sm:col-span-2">
          <span className="truncate">{facts(design)}</span>
          <RunStarter projectId={projectId} starterId={design.created_by} verb="Created" className="text-xs" />
        </span>
        <span
          className="flex gap-1 max-sm:hidden"
          role="img"
          aria-label={stages.map((s) => `${s.label}: ${STAGE_TONE[s.state].word}`).join(", ")}
        >
          {stages.map((s) => (
            <span key={s.label} className={cn("h-1 flex-1 rounded-full", STAGE_TONE[s.state].bar)} />
          ))}
        </span>
        <ChevronRight className="size-4 text-muted-foreground max-sm:hidden" aria-hidden />
      </Link>
    </li>
  );
}

function AssignedLine({ given, name }: { given: Assignment | undefined; name: (userId: string) => string }) {
  if (!given) return null;
  return (
    <>
      {" "}
      · assigned to {name(given.assignee_user_id)}
      {given.due ? `, due ${given.due}` : ""}
    </>
  );
}

/** The choice of every hypothesis of the file, read together. */
const ALL = "__all__";

function NewDesignDialog({
  open,
  onOpenChange,
  projectId,
  workspaceId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  workspaceId: string;
  dataWorkspaces: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [doc, setDoc] = useState<{ name: string; body: StandardInput } | null>(null);
  const [hypothesisId, setHypothesisId] = useState("");
  const fromInput = useApiMutation(
    () =>
      fetchDesign.createFromInput(projectId, workspaceId, {
        title: title.trim(),
        hypothesis_id: hypothesisId || doc?.body.hypotheses?.[0]?.id || "",
        input: (doc?.body ?? {}) as Record<string, unknown>,
      }),
    [designKeys.list(projectId, workspaceId)],
  );
  const fromFamily = useApiMutation(
    () =>
      fetchDesign.createFamilyFromInput(projectId, workspaceId, {
        title: title.trim(),
        input: (doc?.body ?? {}) as Record<string, unknown>,
      }),
    [designKeys.list(projectId, workspaceId)],
  );

  async function read(file: File | undefined) {
    if (!file) return;
    try {
      const body = JSON.parse(await file.text()) as StandardInput;
      if (body.schema !== "logos.design-input/1.0" || !Array.isArray(body.hypotheses)) {
        toast.error("This file is not a design input (logos.design-input/1.0).");
        return;
      }
      setDoc({ name: file.name, body });
      setHypothesisId(body.hypotheses.length > 1 ? ALL : (body.hypotheses[0]?.id ?? ""));
    } catch {
      toast.error("The file is not valid JSON.");
    }
  }
  function submit() {
    if (!title.trim() || !doc) {
      toast.error("Give the design a title and choose the Hypothesis stage's handoff file.");
      return;
    }
    if (hypothesisId === ALL) {
      fromFamily.mutate(undefined, {
        onSuccess: (made) => {
          toast.success(`${made.created.length} designs created from ${doc.name}.`, {
            description: made.created.map((c) => c.hypothesis).join(", "),
          });
          if (made.refused.length)
            toast.warning(`${made.refused.length} hypothesis not designed yet`, {
              description: made.refused.map((r) => `${r.hypothesis}: ${r.message}`).join(" "),
            });
          onOpenChange(false);
          router.push(`/projects/${projectId}/design/${made.created[0].id}`);
        },
      });
      return;
    }
    fromInput.mutate(undefined, {
      onSuccess: (design) => {
        toast.success(`Design "${design.title}" created from ${doc.name}.`);
        onOpenChange(false);
        router.push(`/projects/${projectId}/design/${design.id}`);
      },
    });
  }

  const pending = fromInput.isPending || fromFamily.isPending;
  let createLabel = "Create design";
  if (pending) createLabel = "Creating...";
  else if (hypothesisId === ALL) createLabel = `Create ${doc?.body.hypotheses.length ?? 0} designs`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New design</DialogTitle>
          <DialogDescription>
            A design starts from a hypothesis the Hypothesis stage handed on, already worked out on the dataset.
          </DialogDescription>
        </DialogHeader>
        <FieldGroup className="gap-4">
          <Field className="gap-1.5">
            <FieldLabel htmlFor="design-title-input">Title</FieldLabel>
            <Input
              id="design-title-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. H1·a"
              maxLength={120}
            />
          </Field>
          <Field className="gap-1.5">
            <FieldLabel htmlFor="design-input-file">The Hypothesis stage's handoff</FieldLabel>
            <Input
              id="design-input-file"
              type="file"
              accept="application/json,.json"
              onChange={(e) => void read(e.target.files?.[0])}
            />
            <FieldDescription>
              {doc
                ? `${doc.name}: ${doc.body.hypotheses.length} hypothesis${doc.body.hypotheses.length === 1 ? "" : "es"}, ${doc.body.data?.rows ?? "?"} rows`
                : "The JSON file the Hypothesis stage hands on (logos.design-input/1.0): its hypotheses and the data version they were worked out on."}
            </FieldDescription>
          </Field>
          {doc && doc.body.hypotheses.length > 1 && (
            <Field className="gap-1.5">
              <FieldLabel htmlFor="design-hypothesis">Hypothesis</FieldLabel>
              <NativeSelect
                id="design-hypothesis"
                value={hypothesisId}
                onChange={(e) => setHypothesisId(e.target.value)}
              >
                <NativeSelectOption value={ALL}>
                  All {doc.body.hypotheses.length} hypotheses, read together
                </NativeSelectOption>
                {doc.body.hypotheses.map((h) => (
                  <NativeSelectOption key={h.id} value={h.id}>
                    {h.id} only: {h.statement}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <FieldDescription>
                {hypothesisId === ALL
                  ? "One design per hypothesis, linked: the study's conclusion reads them together."
                  : "One design for this hypothesis; the others can be designed later."}
              </FieldDescription>
            </Field>
          )}
        </FieldGroup>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button onClick={submit} disabled={pending}>
            {createLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
