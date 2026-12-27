"use client";

import { useEffect, useRef, useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, FlaskConical, Play } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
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
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { showApiError, useApiErrorToast, useApiQuery } from "@/hooks/use-api";
import { useCurrentUserQuery } from "@/hooks/use-auth-query";
import { useMembersQuery } from "@/hooks/use-members-query";
import { designKeys } from "@/lib/api/query-keys";
import { fetchDesign, type HandoffDraft } from "@/lib/api/services/fetch-design";
import { type StageRun, stageRuns } from "@/lib/api/services/stage-runs";
import { isOpenRun, type ProjectDesign, runLabel } from "@/lib/design-runs";
import { projectRefOf } from "@/lib/projects/project-ref";
import { designUrl, stageUrl } from "@/lib/projects/project-url";
import { ApiError } from "@/types/api";

import { useProjectLinks } from "../../workspaces/_components/data-studio/use-handoffs";
import { WizardStepper } from "../../workspaces/_components/wizard-stepper";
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
import { CheckAndStart } from "./new-run-check";
import { HandoffCards } from "./new-run-handoffs";
import { handoffCards } from "./new-run-model";

const STEPS = ["Choose what to test", "Check and start"] as const;

type OpenedRun = Pick<StageRun, "id" | "number" | "title">;
/** What was already created from one handoff: kept so a retry never creates it again. */
type Made = { runId: string; designs: Map<string, { id: string }> };

/**
 * Starts a Design run as the other stages do: choose what to test, check it, start. Given `boundRun`, the designs
 * go into that run instead.
 */
export function NewRunDialog({
  open,
  onOpenChange,
  projectId,
  workspaceId,
  runs,
  designs,
  boundRun,
  initialLinkId,
  onShowHandoffs,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  workspaceId: string; // the design workspace
  runs: readonly StageRun[];
  designs: readonly ProjectDesign[];
  boundRun?: StageRun;
  initialLinkId?: string; // the accepted handoff to have selected
  onShowHandoffs: () => void;
}) {
  const router = useRouter();
  const client = useQueryClient();
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [fromFile, setFromFile] = useState(false);
  const [picked, setPicked] = useState("");
  const [checked, setChecked] = useState<readonly string[] | null>(null); // null: as offered
  const [typed, setTyped] = useState<{ key: string; form: DraftForm; asked: string[] } | null>(null);
  const [typedTitle, setTypedTitle] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<string | null>(null);
  const [doc, setDoc] = useState<{ name: string; body: StandardInput } | null>(null);
  const [fileHypothesis, setFileHypothesis] = useState("");
  const [openedRun, setOpenedRun] = useState<OpenedRun | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const made = useRef(new Map<string, Made>());
  /** The run this state was made for: "" for a new one. */
  const madeFor = useRef("");

  function reset() {
    setStep(0);
    setDir(1);
    setFromFile(false);
    setPicked("");
    setChecked(null);
    setTyped(null);
    setTypedTitle(null);
    setInvalid(null);
    setDoc(null);
    setFileHypothesis("");
    setOpenedRun(null);
    made.current.clear();
  }

  /** Something was created and not all of it: closing keeps it, so trying again never makes it twice. */
  const partial = () => Boolean(openedRun) || made.current.size > 0;

  // what was kept belongs to one run, and to a run that is still open
  // biome-ignore lint/correctness/useExhaustiveDependencies: looked at once, on each opening
  useEffect(() => {
    if (!open) return;
    const bound = boundRun?.id ?? "";
    const kept = openedRun?.id ?? [...made.current.values()][0]?.runId;
    const run = runs.find((r) => r.id === kept);
    if (kept && (madeFor.current !== bound || (run && !isOpenRun(run)))) reset();
    madeFor.current = bound;
  }, [open]);

  // a handoff asked for is selected, also when something else was chosen last time
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open && initialLinkId) {
      setPicked("");
      setChecked(null);
      setStep(0);
      setFromFile(false);
    }
  }

  function close() {
    if (busyRef.current) return;
    if (!partial()) reset();
    onOpenChange(false);
  }

  const linksQuery = useProjectLinks(projectId);
  useApiErrorToast(["project-links", projectId], linksQuery.error);
  const incoming = (linksQuery.data?.data ?? []).filter(
    (l) => l.source?.kind === "question" && l.target?.workspace_id === workspaceId,
  );
  // newest first
  const links = incoming
    .filter((l) => l.status === "accepted")
    .sort((a, b) => (b.response?.at ?? "").localeCompare(a.response?.at ?? ""));
  const waiting = incoming.filter((l) => l.status === "submitted" || l.status === "approved");

  const offered = handoffCards(links, designs);
  const fallback =
    offered.find((c) => c.linkId === initialLinkId) ??
    offered.find((c) => boundRun && c.usedIn.includes(boundRun.number)) ??
    offered[0];
  const pickedLink = picked.split(":")[0];
  const wantedLink = links.some((l) => l.id === pickedLink) ? pickedLink : fallback?.linkId;

  const draftQuery = useApiQuery(
    ["design-handoff-draft", projectId, workspaceId, wantedLink ?? ""],
    (signal) => fetchDesign.handoffDraft(projectId, workspaceId, wantedLink ?? "", signal),
    { enabled: open && Boolean(wantedLink), staleTime: 60_000, refetchOnWindowFocus: false },
  );
  const drafts = wantedLink ? (draftQuery.data ?? []) : [];
  const cards = handoffCards(links, designs, { linkId: wantedLink ?? "", shas: drafts.map((d) => d.sha256) });
  const card = cards.find((c) => c.id === picked) ?? cards.find((c) => c.id === fallback?.id);
  const draft: HandoffDraft | undefined = card
    ? (drafts.find((d) => d.sha256 === card.sha) ?? drafts[card.part])
    : undefined;

  const inRun = (hypothesisId: string) => {
    const statement = draft?.hypotheses.find((h) => h.id === hypothesisId)?.statement;
    return designs.some(
      (d) =>
        boundRun && d.run?.id === boundRun.id && d.question.key === card?.questionKey && d.question.text === statement,
    );
  };
  const ids = draft?.fields.hypotheses.map((h) => h.id) ?? [];
  const isRival = (id: string) => draft?.hypotheses.find((h) => h.id === id)?.rival === true;
  // a rival is told apart inside the design of the hypothesis it rivals: a design of its own is a choice
  const onlyRivals = ids.every((id) => isRival(id) || inRun(id));
  const chosen = ids.filter((id) => (checked ? checked.includes(id) : !inRun(id) && (onlyRivals || !isRival(id))));
  const outdated = draft?.current === false;
  const ready = Boolean(draft?.fields.data) && !outdated && chosen.length > 0;

  const key = draft ? `${card?.linkId}:${draft.sha256}` : "";
  const work = typed?.key === key ? typed : draft ? { key, form: initialForm(draft), asked: [] as string[] } : null;
  const already = made.current.get(key);
  const alreadyLabels =
    draft && already ? chosen.filter((id) => already.designs.has(id)).map((id) => hypothesisLabel(draft, id)) : [];
  const asked = draft && work && ready ? missingFields(draft, work.form, chosen, work.asked) : [];

  const run: OpenedRun | undefined = boundRun ?? openedRun ?? undefined;
  const statementTitle = draft && chosen.length ? defaultTitle(draft, chosen) : "";
  const title = openedRun?.title ?? typedTitle ?? statementTitle;
  const fileTitle = openedRun?.title ?? typedTitle ?? doc?.name.replace(/\.json$/i, "").slice(0, TITLE_MAX) ?? "";

  const current = useCurrentUserQuery();
  const members = useMembersQuery(projectId, { limit: 100 }, { silentErrorCodes: ["ROLE_REQUIRED"], enabled: open });
  const acceptedLine = ({ acceptedBy, acceptedAt }: { acceptedBy: string | null; acceptedAt: string | null }) => {
    const who =
      acceptedBy && acceptedBy === current.data?.user.id
        ? "you"
        : (members.data?.data.find((m) => m.user_id === acceptedBy)?.display_name ?? "a team member");
    const when = acceptedAt
      ? new Date(acceptedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })
      : "";
    return `Accepted by ${who}${when ? ` on ${when}` : ""}`;
  };

  function move(to: number) {
    setDir(to > step ? 1 : -1);
    setStep(to);
  }

  function edit(form: DraftForm) {
    if (!work) return;
    setInvalid(null);
    // what is asked now stays asked, however the answer reads
    setTyped({ key, form, asked: [...new Set([...work.asked, ...asked])] });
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

  /** The bound run, the one opened on an earlier try, or a new one: never a second new one. */
  async function ensureRun(runTitle: string, purpose?: string): Promise<OpenedRun> {
    if (run) return run;
    const started = (await stageRuns.start(projectId, workspaceId, { title: runTitle, purpose })).data;
    setOpenedRun(started);
    void client.invalidateQueries({ queryKey: ["stage-history", projectId] });
    return started;
  }

  function finish(designId: string, target: OpenedRun, count: number) {
    const designsMade = count === 1 ? "1 design" : `${count} designs`;
    if (boundRun) toast.success(`${designsMade} added to ${runLabel(boundRun)}.`);
    else toast.success("Run started", { description: `${target.title} · ${designsMade}` });
    reset();
    onOpenChange(false);
    router.push(designUrl(projectRefOf(projectId), designId, target.id));
  }

  function markField(field: string) {
    setInvalid(field);
    window.setTimeout(() => document.getElementById(`nd-${field}`)?.focus(), 80);
  }

  /** Asks for the answer a refusal names as missing. */
  function markIncomplete(error: unknown, hypothesisId: string) {
    if (!work || !(error instanceof ApiError) || error.code !== "INPUT_INCOMPLETE") return;
    const field = error.details.map((d) => problemField(d.field, hypothesisId)).find(Boolean);
    if (!field) return;
    setTyped({ key, form: work.form, asked: [...new Set([...work.asked, ...asked, field])] });
    markField(field);
  }

  function createFromDraft() {
    if (!draft || !work || !ready || !card) return;
    const problem =
      run || title.trim()
        ? formProblems(draft, work.form, chosen)[0]
        : { field: "title", message: "Give the run a title." };
    if (problem) {
      toast.error(problem.message);
      markField(problem.field);
      return;
    }
    void once(async () => {
      setInvalid(null);
      // a retry sends the same choice, whatever the refreshed lists would offer
      setChecked(chosen);
      const jobs = designJobs(draft, work.form, chosen, boundRun ? statementTitle : title);
      if (!run) {
        // nothing is opened for designs that cannot be made: a refusal would leave an empty run
        const { sha256, fields } = jobs[0].body;
        try {
          await fetchDesign.checkInput(projectId, workspaceId, {
            hypothesis_ids: chosen,
            link_id: card.linkId,
            sha256,
            fields,
          });
        } catch (error) {
          showApiError(error);
          markIncomplete(error, chosen[0]);
          if (error instanceof ApiError && error.code === "HANDOFF_STALE") {
            void draftQuery.refetch();
            move(0);
          }
          return;
        }
      }
      // the title is cut to fit; what the run is for is kept whole
      const statements = chosen.flatMap((id) => draft.hypotheses.find((h) => h.id === id)?.statement ?? []);
      const target = await ensureRun(title.trim().slice(0, TITLE_MAX), statements.join(" ").slice(0, 2000));
      const record: Made = made.current.get(key) ?? { runId: target.id, designs: new Map() };
      const failed = await createInOrder(
        jobs,
        record.designs,
        (job) => fetchDesign.createFromHandoff(projectId, workspaceId, card.linkId, job.body, target.id),
        (error) => error instanceof ApiError && error.code.startsWith("HANDOFF_"),
      );
      if (record.designs.size) made.current.set(key, record);
      await refresh();

      if (!failed.length) {
        const first = record.designs.get(chosen[0]);
        if (first) finish(first.id, target, chosen.length);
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
      markIncomplete(error, job.hypothesisId);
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
    if (!doc) {
      toast.error("Choose the Hypothesis stage's handoff file.");
      return;
    }
    if (!run && !fileTitle.trim()) {
      toast.error("Give the run a title.");
      return;
    }
    void once(async () => {
      const input = doc.body as Record<string, unknown>;
      const label = (id: string) => `H${doc.body.hypotheses.findIndex((h) => h.id === id) + 1}`;
      const only = fileHypothesis || (doc.body.hypotheses[0]?.id ?? "");
      if (!run) {
        const wanted = fileHypothesis === ALL ? doc.body.hypotheses.map((h) => h.id).slice(0, 20) : [only];
        await fetchDesign.checkInput(projectId, workspaceId, { hypothesis_ids: wanted, input });
      }
      const target = await ensureRun(fileTitle.trim());
      const statement = doc.body.hypotheses.find((h) => h.id === only)?.statement ?? doc.name;
      const designTitle = (boundRun ? statement : fileTitle).trim().slice(0, TITLE_MAX);
      if (fileHypothesis === ALL) {
        const family = await fetchDesign.createFamilyFromInput(
          projectId,
          workspaceId,
          { title: boundRun ? doc.name.replace(/\.json$/i, "").slice(0, TITLE_MAX) : designTitle, input },
          target.id,
        );
        await refresh();
        if (family.refused.length)
          toast.warning(`${family.refused.length} hypothesis not designed yet`, {
            description: family.refused.map((r) => `${label(r.hypothesis)}: ${r.message}`).join(" "),
          });
        finish(family.created[0].id, target, family.created.length);
        return;
      }
      const design = await fetchDesign.createFromInput(
        projectId,
        workspaceId,
        { title: designTitle, hypothesis_id: only, input },
        target.id,
      );
      await refresh();
      finish(design.id, target, 1);
    });
  }

  function toggle(id: string, on: boolean) {
    const next = ids.filter((other) => (other === id ? on : chosen.includes(other)));
    if (!next.length) {
      toast.error("Choose at least one hypothesis.");
      return;
    }
    setInvalid(null);
    setChecked(next);
  }

  const onCheck = !fromFile && step === 1 && draft && work && ready;
  const empty = linksQuery.isSuccess && links.length === 0;
  let startLabel = boundRun ? "Add to run" : "Start run";
  if (busy) startLabel = boundRun ? "Adding…" : "Starting…";

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="flex h-fit max-h-[min(760px,calc(100dvh-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="shrink-0 gap-1 px-5.5 pt-5">
          <DialogTitle className="flex items-center gap-2.5 text-base">
            <span className="grid size-7 shrink-0 place-items-center rounded-lg border border-teal-600/25 bg-teal-500/10 text-teal-700 dark:border-teal-400/30 dark:text-teal-300">
              <FlaskConical className="size-3.5" aria-hidden />
            </span>
            <span>{boundRun ? `Add to Design ${runLabel(boundRun).toLowerCase()}` : "New design run"}</span>
          </DialogTitle>
          <DialogDescription>
            {boundRun
              ? "Choose what to test in this run. Each hypothesis gets its own design."
              : "Choose what to test from the Hypothesis stage. Each hypothesis gets its own design."}
          </DialogDescription>
          {openedRun && (
            <div
              role="status"
              className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-900 text-xs dark:border-amber-400/30 dark:text-amber-200"
            >
              <span className="min-w-0 flex-1 leading-relaxed">
                Continuing Design run #{String(openedRun.number).padStart(3, "0")}, which is already started.
              </span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={busy}
                onClick={reset}
                className="h-7 shrink-0 bg-background text-foreground"
              >
                Start fresh
              </Button>
            </div>
          )}
          {!fromFile && <WizardStepper steps={STEPS} step={step} disabled={busy} onMove={move} />}
        </DialogHeader>

        <div className="min-h-0 flex-initial overflow-y-auto overflow-x-hidden px-5.5 py-5">
          <AnimatePresence mode="wait" initial={false} custom={dir}>
            <motion.div
              key={fromFile ? "file" : step}
              custom={dir}
              initial={{ opacity: 0, x: dir * 18 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: dir * -18 }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col gap-4.5"
            >
              {fromFile && (
                <FileInputFields
                  title={boundRun ? null : fileTitle}
                  doc={doc}
                  hypothesis={fileHypothesis}
                  disabled={busy}
                  onTitle={setTypedTitle}
                  onFile={(file) => void read(file)}
                  onHypothesis={setFileHypothesis}
                />
              )}

              {!fromFile && step === 0 && (
                <>
                  {linksQuery.isPending && <Skeleton className="h-28 w-full rounded-xl" />}
                  {linksQuery.isError && (
                    <Button variant="outline" className="self-start" onClick={() => void linksQuery.refetch()}>
                      Try again
                    </Button>
                  )}
                  {empty && (
                    <Empty className="border p-6">
                      <EmptyHeader>
                        <EmptyTitle>No accepted handoff yet</EmptyTitle>
                        <EmptyDescription>
                          Finish a Hypothesis run, hand it off to Design, have it approved, then accept it. It shows up
                          here.
                        </EmptyDescription>
                      </EmptyHeader>
                      <EmptyContent>
                        <Button asChild variant="outline">
                          <Link href={stageUrl(projectRefOf(projectId), "question")}>Go to Hypothesis</Link>
                        </Button>
                      </EmptyContent>
                    </Empty>
                  )}
                  {empty && waiting.length > 0 && (
                    <p className="text-amber-900 text-xs dark:text-amber-200">
                      {waiting.length === 1 ? "1 handoff is" : `${waiting.length} handoffs are`} still waiting for
                      approval.{" "}
                      <Button
                        type="button"
                        variant="link"
                        className="h-auto p-0 align-baseline text-xs"
                        onClick={() => {
                          close();
                          onShowHandoffs();
                        }}
                      >
                        Open Handoffs
                      </Button>
                    </p>
                  )}
                  {cards.length > 0 && (
                    <HandoffCards
                      cards={cards}
                      selected={card?.id ?? ""}
                      focusSelected={dir < 0}
                      acceptedLine={acceptedLine}
                      disabled={busy}
                      onSelect={(id) => {
                        setPicked(id);
                        setChecked(null);
                        setInvalid(null);
                      }}
                      onToggle={toggle}
                      hypotheses={ids.map((id) => ({
                        id,
                        label: draft ? hypothesisLabel(draft, id) : "",
                        statement: draft?.hypotheses.find((h) => h.id === id)?.statement ?? "",
                        checked: chosen.includes(id),
                        inRun: inRun(id),
                        rival: isRival(id),
                      }))}
                    >
                      {draftQuery.isPending && (
                        <p className="flex items-center gap-2 text-muted-foreground text-xs">
                          <Spinner /> Reading the handoff
                        </p>
                      )}
                      {draftQuery.isError && (
                        <Button variant="outline" className="self-start" onClick={() => void draftQuery.refetch()}>
                          Try again
                        </Button>
                      )}
                      {draft && !draft.fields.data && (
                        <p className="text-xs">This handoff has no published data, so it cannot start a design.</p>
                      )}
                      {outdated && (
                        <p className="text-amber-900 text-xs leading-relaxed dark:text-amber-200">
                          The study changed after this handoff was approved, so no design can start from it. Hand the
                          study off again from Hypothesis, have it approved, then accept the new handoff.{" "}
                          <Link
                            href={stageUrl(projectRefOf(projectId), "question")}
                            className="font-medium underline underline-offset-4"
                          >
                            Go to Hypothesis
                          </Link>
                        </p>
                      )}
                    </HandoffCards>
                  )}
                </>
              )}

              {onCheck && (
                <CheckAndStart
                  draft={draft}
                  form={work.form}
                  chosen={chosen}
                  asked={asked}
                  invalid={invalid}
                  disabled={busy}
                  title={boundRun ? null : title}
                  titleLocked={Boolean(openedRun)}
                  onTitle={(next) => {
                    setInvalid(null);
                    setTypedTitle(next);
                  }}
                  onChange={edit}
                />
              )}
              {onCheck && alreadyLabels.length > 0 && (
                <p className="text-muted-foreground text-xs">
                  Already created: {alreadyLabels.join(", ")}. Changing answers now means the rest are not linked to
                  them.
                </p>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        <DialogFooter className="m-0 shrink-0 flex-row flex-wrap items-center gap-2.5 max-sm:gap-1.5 border-t bg-muted/40 px-5.5 py-3.5 sm:justify-between">
          <Button
            key={fromFile || step === 1 ? "back" : "cancel"}
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              if (fromFile) {
                setDir(-1);
                setFromFile(false);
              } else if (step === 1) move(0);
              else close();
            }}
          >
            {fromFile || step === 1 ? "Back" : "Cancel"}
          </Button>
          {!fromFile && step === 0 && (
            <Button
              type="button"
              variant="ghost"
              className="text-muted-foreground"
              onClick={() => {
                setDir(1);
                setFromFile(true);
              }}
            >
              Start from a file
            </Button>
          )}
          {!fromFile && (
            <span className="ml-auto text-muted-foreground text-xs max-sm:hidden">
              Step {step + 1} of {STEPS.length}
            </span>
          )}
          {busy && (
            <span role="status" className="text-muted-foreground text-xs max-sm:w-full max-sm:order-last">
              Creating each design reads the data; this can take a few minutes. Keep this window open.
            </span>
          )}
          {!fromFile && step === 0 ? (
            <Button key="continue" type="button" className="max-sm:ml-auto" disabled={!ready} onClick={() => move(1)}>
              Continue
              <ArrowRight />
            </Button>
          ) : (
            <Button
              key="start"
              type="button"
              className="max-sm:ml-auto"
              disabled={busy || (!fromFile && !ready)}
              onClick={fromFile ? createFromFile : createFromDraft}
            >
              {busy ? <Spinner data-icon="inline-start" /> : <Play data-icon="inline-start" />}
              {startLabel}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
