"use client";

import { useRef, useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { showApiError, useApiErrorToast, useApiQuery } from "@/hooks/use-api";
import { designKeys } from "@/lib/api/query-keys";
import { fetchDesign, type HandoffDraft } from "@/lib/api/services/fetch-design";
import { type StageRun, stageRuns } from "@/lib/api/services/stage-runs";
import { ApiError } from "@/types/api";

import { useProjectLinks } from "../../workspaces/_components/data-studio/use-handoffs";
import { stageUrl } from "../../workspaces/_components/workspace-links";
import { designUrl } from "./design-links";
import {
  createInOrder,
  type DraftForm,
  defaultTitle,
  designJobs,
  formProblems,
  hypothesisLabel,
  initialForm,
  missingFields,
  problemField,
  TITLE_MAX,
} from "./new-design-draft";
import { ALL, FileInputFields, type StandardInput } from "./new-design-file";
import { type Editing, NameAndRun, NEW_RUN, type RunChoice } from "./new-design-name";
import { TestPlan } from "./new-design-plan";
import { MissingQuestions } from "./new-design-questions";

/** What was already created from one handoff: kept so a retry never creates it again. */
type Made = { runId: string; designs: Map<string, { id: string }> };

export function NewDesignDialog({
  open,
  onOpenChange,
  projectId,
  workspaceId,
  openRuns,
  initialLinkId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  workspaceId: string; // the design workspace
  openRuns: readonly StageRun[]; // open Design runs, newest first
  initialLinkId?: string; // the accepted handoff to open with
}) {
  const router = useRouter();
  const client = useQueryClient();
  const [fromFile, setFromFile] = useState(false);
  const [pickedLink, setPickedLink] = useState("");
  const [pickedSha, setPickedSha] = useState("");
  const [dropped, setDropped] = useState<readonly string[]>([]); // hypotheses unchecked
  const [editing, setEditing] = useState<Editing>(null);
  const [pickedRun, setPickedRun] = useState("");
  const [openedRun, setOpenedRun] = useState<RunChoice | null>(null);
  const [typed, setTyped] = useState<{ key: string; form: DraftForm; title: string | null; asked: string[] } | null>(
    null,
  );
  const [invalid, setInvalid] = useState<string | null>(null);
  const [fileTitle, setFileTitle] = useState("");
  const [doc, setDoc] = useState<{ name: string; body: StandardInput } | null>(null);
  const [fileHypothesis, setFileHypothesis] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const made = useRef(new Map<string, Made>());

  // Each opening chooses anew: a choice made last time is not carried into this one.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setFromFile(false);
      setPickedLink(initialLinkId ?? "");
      setPickedSha("");
      setDropped([]);
      setEditing(null);
      setInvalid(null);
    }
  }

  const linksQuery = useProjectLinks(projectId);
  useApiErrorToast(["project-links", projectId], linksQuery.error);
  // newest first: it is the one opened when none was asked for
  const links = (linksQuery.data?.data ?? [])
    .filter((l) => l.status === "accepted" && l.source?.kind === "question" && l.target?.workspace_id === workspaceId)
    .sort((a, b) => (b.response?.at ?? "").localeCompare(a.response?.at ?? ""));
  const linkId = links.some((l) => l.id === pickedLink) ? pickedLink : (links[0]?.id ?? "");

  const draftQuery = useApiQuery(
    ["design-handoff-draft", projectId, workspaceId, linkId],
    (signal) => fetchDesign.handoffDraft(projectId, workspaceId, linkId, signal),
    { enabled: open && Boolean(linkId), staleTime: 60_000, refetchOnWindowFocus: false },
  );
  const drafts = linkId ? (draftQuery.data ?? []) : [];
  const draft: HandoffDraft | undefined = drafts.find((d) => d.sha256 === pickedSha) ?? drafts[0];
  const ids = draft?.fields.hypotheses.map((h) => h.id) ?? [];
  const remaining = ids.filter((id) => !dropped.includes(id));
  const chosen = remaining.length ? remaining : ids;
  const ready = Boolean(draft?.fields.data) && chosen.length > 0;

  const key = draft ? `${linkId}:${draft.sha256}` : "";
  const fresh = draft ? { key, form: initialForm(draft), title: null, asked: [] } : null;
  const work = typed?.key === key ? typed : fresh;
  const title = work?.title ?? (draft ? defaultTitle(draft, chosen) : "");
  const already = made.current.get(key);
  const alreadyLabels =
    draft && already ? chosen.filter((id) => already.designs.has(id)).map((id) => hypothesisLabel(draft, id)) : [];

  // Once a run was opened here it is used again: a failed try never opens another.
  const runs = openRuns.map(runOf);
  if (openedRun && !runs.some((r) => r.id === openedRun.id)) runs.unshift(openedRun);
  const fallbackRun = openedRun?.id ?? runs[0]?.id ?? NEW_RUN;
  let runChoice = runs.some((r) => r.id === pickedRun) ? pickedRun : fallbackRun;
  if (pickedRun === NEW_RUN && !openedRun) runChoice = NEW_RUN;

  const asked = draft && work && ready ? missingFields(draft, work.form, chosen, work.asked) : [];

  function edit(patch: { form?: DraftForm; title?: string }) {
    if (!work) return;
    setInvalid(null);
    // what is asked now stays asked, however the answer reads
    setTyped({ ...work, asked: [...new Set([...work.asked, ...asked])], ...patch });
  }

  function reset() {
    setFromFile(false);
    setPickedLink("");
    setPickedSha("");
    setDropped([]);
    setEditing(null);
    setPickedRun("");
    setOpenedRun(null);
    setTyped(null);
    setInvalid(null);
    setFileTitle("");
    setDoc(null);
    setFileHypothesis("");
    made.current.clear();
  }

  function refresh() {
    return Promise.all(
      [designKeys.list(projectId, workspaceId), ["stage-history", projectId]].map((queryKey) =>
        client.invalidateQueries({ queryKey }),
      ),
    );
  }

  /** Runs one submit at a time. */
  async function once(work: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await work();
    } catch (error) {
      showApiError(error);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function ensureRun(runTitle: string): Promise<string> {
    if (runChoice !== NEW_RUN) return runChoice;
    const run = (await stageRuns.start(projectId, workspaceId, { title: runTitle })).data;
    setOpenedRun(runOf(run));
    setPickedRun(run.id);
    void client.invalidateQueries({ queryKey: ["stage-history", projectId] });
    return run.id;
  }

  function finish(designId: string, runId: string, message: string, description: string) {
    toast.success(message, { description });
    reset();
    onOpenChange(false);
    router.push(designUrl(projectId, designId, runId));
  }

  function markField(field: string) {
    setInvalid(field);
    if (field === "title") setEditing("name");
    // a question or the name opens first
    window.setTimeout(() => document.getElementById(`nd-${field}`)?.focus(), 80);
  }

  function createFromDraft() {
    if (!draft || !work || !ready) return;
    const problem = title.trim()
      ? formProblems(draft, work.form, chosen)[0]
      : { field: "title", message: "Give the design a title." };
    if (problem) {
      toast.error(problem.message);
      markField(problem.field);
      return;
    }
    void once(async () => {
      setInvalid(null);
      const before = made.current.get(key);
      const runId = before?.runId ?? (await ensureRun(title.trim().slice(0, TITLE_MAX)));
      const record: Made = before ?? { runId, designs: new Map() };
      const jobs = designJobs(draft, work.form, chosen, title);
      const failed = await createInOrder(
        jobs,
        record.designs,
        (job) => fetchDesign.createFromHandoff(projectId, workspaceId, linkId, job.body, runId),
        (error) => error instanceof ApiError && error.code.startsWith("HANDOFF_"),
      );
      if (record.designs.size) made.current.set(key, record);
      await refresh();

      if (!failed.length) {
        const first = record.designs.get(chosen[0]);
        if (!first) return;
        const count = chosen.length === 1 ? "Design created." : `${chosen.length} designs created.`;
        finish(first.id, runId, count, title.trim());
        return;
      }

      const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong.");
      const created = chosen.filter((id) => record.designs.has(id)).map((id) => hypothesisLabel(draft, id));
      const note = created.length ? `Created: ${created.join(", ")}.` : "";
      const [{ job, error }] = failed;
      if (jobs.length === 1 || (error instanceof ApiError && error.code.startsWith("HANDOFF_"))) {
        toast.error(messageOf(error), { description: note || undefined });
      } else {
        const reasons = failed.map((f) => `${f.job.label}: ${messageOf(f.error)}`).join(" ");
        toast.error(`Not created: ${failed.map((f) => f.job.label).join(", ")}.`, {
          description: `${note} ${reasons}`.trim(),
        });
      }
      if (error instanceof ApiError && error.code === "INPUT_INCOMPLETE") {
        const field = error.details.map((d) => problemField(d.field, job.hypothesisId)).find(Boolean);
        if (field) {
          setTyped({ ...work, asked: [...new Set([...work.asked, ...asked, field])] });
          markField(field);
        }
      }
    });
  }

  async function read(file: File | undefined) {
    if (!file) return;
    try {
      const body = JSON.parse(await file.text()) as StandardInput;
      if (body.schema !== "logos.design-input/1.0" || !Array.isArray(body.hypotheses)) {
        toast.error("This file is not a design input (logos.design-input/1.0).");
        return;
      }
      setDoc({ name: file.name, body });
      setFileHypothesis(body.hypotheses.length > 1 ? ALL : (body.hypotheses[0]?.id ?? ""));
    } catch {
      toast.error("The file is not valid JSON.");
    }
  }

  function createFromFile() {
    if (!fileTitle.trim() || !doc) {
      toast.error("Give the design a title and choose the Hypothesis stage's handoff file.");
      return;
    }
    void once(async () => {
      const input = doc.body as Record<string, unknown>;
      const runId = await ensureRun(fileTitle.trim());
      const label = (id: string) => `H${doc.body.hypotheses.findIndex((h) => h.id === id) + 1}`;
      if (fileHypothesis === ALL) {
        const family = await fetchDesign.createFamilyFromInput(
          projectId,
          workspaceId,
          { title: fileTitle.trim(), input },
          runId,
        );
        await refresh();
        if (family.refused.length)
          toast.warning(`${family.refused.length} hypothesis not designed yet`, {
            description: family.refused.map((r) => `${label(r.hypothesis)}: ${r.message}`).join(" "),
          });
        finish(family.created[0].id, runId, `${family.created.length} designs created.`, doc.name);
        return;
      }
      const design = await fetchDesign.createFromInput(
        projectId,
        workspaceId,
        {
          title: fileTitle.trim(),
          hypothesis_id: fileHypothesis || (doc.body.hypotheses[0]?.id ?? ""),
          input,
        },
        runId,
      );
      await refresh();
      finish(design.id, runId, "Design created.", design.title);
    });
  }

  let createLabel = "Create design";
  const fileCount = fileHypothesis === ALL ? (doc?.body.hypotheses.length ?? 0) : 1;
  const count = fromFile ? fileCount : chosen.length;
  if (busy) createLabel = "Creating...";
  else if (count > 1) createLabel = `Create ${count} designs`;

  const planned = !fromFile && draft && work && ready;

  return (
    <Dialog open={open} onOpenChange={(next) => (next || !busyRef.current) && onOpenChange(next)}>
      <DialogContent
        className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-2xl"
        // Escape in the name or run input closes only that input
        onEscapeKeyDown={(e) => editing && e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>New design</DialogTitle>
          <DialogDescription>Test a hypothesis from the Hypothesis stage.</DialogDescription>
        </DialogHeader>

        <div className="-mx-4 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden px-4 py-1">
          {fromFile ? (
            <FileInputFields
              title={fileTitle}
              doc={doc}
              hypothesis={fileHypothesis}
              runs={runs}
              runChoice={runChoice}
              canStart={!openedRun}
              disabled={busy}
              onTitle={setFileTitle}
              onFile={(file) => void read(file)}
              onHypothesis={setFileHypothesis}
              onRun={setPickedRun}
            />
          ) : (
            <>
              {linksQuery.isPending && (
                <p className="flex items-center gap-2 text-muted-foreground">
                  <Spinner /> Looking for handoffs
                </p>
              )}
              {linksQuery.isError && (
                <Button variant="outline" className="self-start" onClick={() => void linksQuery.refetch()}>
                  Try again
                </Button>
              )}
              {linksQuery.isSuccess && links.length === 0 && (
                <div className="flex flex-col gap-2">
                  <p className="font-medium">No accepted handoff yet</p>
                  <p className="text-muted-foreground">
                    Finish a Hypothesis run, hand it off to Design, have it approved, then accept it. It shows up here.
                  </p>
                  <Button asChild variant="outline" className="self-start">
                    <Link href={stageUrl(projectId, "question")}>Go to Hypothesis</Link>
                  </Button>
                </div>
              )}
              {links.length > 1 && (
                <Field className="gap-1.5">
                  <FieldLabel htmlFor="nd-handoff">Handoff</FieldLabel>
                  <NativeSelect
                    id="nd-handoff"
                    className="w-full"
                    value={linkId}
                    disabled={busy}
                    onChange={(e) => {
                      setPickedLink(e.target.value);
                      setPickedSha("");
                      setDropped([]);
                      setTyped(null);
                      setInvalid(null);
                    }}
                  >
                    {links.map((link) => (
                      <NativeSelectOption key={link.id} value={link.id}>
                        {[
                          link.source?.run_number
                            ? `Hypothesis run #${String(link.source.run_number).padStart(3, "0")}`
                            : "Hypothesis handoff",
                          link.source?.workspace_name,
                          acceptedOn(link.response?.at),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>
              )}
              {linkId && draftQuery.isPending && (
                <p className="flex items-center gap-2 text-muted-foreground">
                  <Spinner /> Reading the handoff
                </p>
              )}
              {linkId && draftQuery.isError && (
                <Button variant="outline" className="self-start" onClick={() => void draftQuery.refetch()}>
                  Try again
                </Button>
              )}
              {drafts.length > 1 && draft && (
                <Field className="gap-1.5">
                  <FieldLabel htmlFor="nd-part">Part of the handoff</FieldLabel>
                  <NativeSelect
                    id="nd-part"
                    className="w-full"
                    value={draft.sha256}
                    disabled={busy}
                    onChange={(e) => {
                      setPickedSha(e.target.value);
                      setDropped([]);
                      setInvalid(null);
                    }}
                  >
                    {drafts.map((d, index) => (
                      <NativeSelectOption key={d.sha256} value={d.sha256}>
                        {index + 1}: {d.hypotheses[0]?.statement}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>
              )}
              {draft && !draft.fields.data && <p>This handoff has no published data, so it cannot start a design.</p>}
              {planned && (
                <>
                  <TestPlan
                    draft={draft}
                    form={work.form}
                    chosen={chosen}
                    asked={asked}
                    invalid={invalid}
                    disabled={busy}
                    onChoose={(next) => {
                      setInvalid(null);
                      setDropped(ids.filter((id) => !next.includes(id)));
                    }}
                    onChange={(form) => edit({ form })}
                  />
                  <MissingQuestions
                    draft={draft}
                    form={work.form}
                    chosen={chosen}
                    fields={asked}
                    invalid={invalid}
                    disabled={busy}
                    onChange={(form) => edit({ form })}
                  />
                  <NameAndRun
                    title={title}
                    several={chosen.length > 1}
                    runs={runs}
                    runChoice={runChoice}
                    canStart={!openedRun}
                    locked={busy || Boolean(already)}
                    editing={editing}
                    onEditing={setEditing}
                    onTitle={(next) => edit({ title: next })}
                    onRun={setPickedRun}
                  />
                </>
              )}
              <Button
                variant="link"
                size="sm"
                className="self-start px-0 text-muted-foreground"
                disabled={busy}
                onClick={() => setFromFile(true)}
              >
                Use a design input file instead
              </Button>
            </>
          )}
        </div>

        {planned && alreadyLabels.length > 0 && (
          <p className="text-muted-foreground text-xs">
            Already created: {alreadyLabels.join(", ")}. Changing answers now means the rest are not linked to them.
          </p>
        )}

        <DialogFooter className="flex-row justify-end">
          {fromFile ? (
            <Button variant="outline" disabled={busy} onClick={() => setFromFile(false)}>
              Back
            </Button>
          ) : (
            <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
          )}
          <Button disabled={busy || (!fromFile && !ready)} onClick={fromFile ? createFromFile : createFromDraft}>
            {busy && <Spinner data-icon="inline-start" />}
            {createLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function runOf(run: { id: string; number: number; title: string }): RunChoice {
  const number = String(run.number).padStart(3, "0");
  return { id: run.id, number, label: `Run #${number} · ${run.title}` };
}

function acceptedOn(at: string | undefined): string {
  return at ? `accepted ${new Date(at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}` : "";
}
