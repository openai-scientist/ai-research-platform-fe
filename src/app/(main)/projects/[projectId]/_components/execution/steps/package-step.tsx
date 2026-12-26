"use client";

import { type FormEvent, useState } from "react";

import { useIsMutating, useMutation, useQuery } from "@tanstack/react-query";
import { Download, LoaderCircle, PackageCheck } from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { RunAnswerNotice, useRunAnswerGate } from "@/components/run-answer-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { showApiError } from "@/hooks/use-api";
import { fetchExecution } from "@/lib/api/services/fetch-execution";
import { ApiError } from "@/types/api";

import {
  anyRunning,
  byHypothesis,
  fileSize,
  openConclusions,
  openPointsText,
  plain,
  stoppedEarly,
} from "../execution-model";
import { HypothesisGroup } from "../hypothesis-group";
import { readZip } from "../package-files";
import { PackageReader } from "../package-reader";
import { undecidedRounds } from "../round-two";
import { Chip, ExecutionRingCard, Facts, Note, Panel } from "../step-parts";
import type { StepProps } from "./step-props";

/** The request gave up, not the server: the package is still being made. */
const stillWorking = (error: unknown) =>
  error instanceof ApiError && (error.code === "TIMEOUT" || error.status === 504);

/** Assemble the files of the run, download them and close the run. */
export function PackageStep({
  projectId,
  workspaceId,
  runId,
  runTitle,
  state,
  contents,
  canWrite,
  refresh,
  refreshRun,
  finished,
  reviewing,
  changed,
  onRead,
}: StepProps & {
  runTitle: string;
  finished: boolean;
  refreshRun(): Promise<unknown>;
  /** The independent reviewer is reading the work now, whoever asked for it. */
  reviewing: boolean;
  /** A conclusion or an approval came after the package was assembled. */
  changed: boolean;
  /** Goes to the results, where the reviewer's points are. */
  onRead(): void;
}) {
  const pack = state.package;
  const [title, setTitle] = useState<string | null>(null);
  // the version asked for when the request timed out: it is waited for, never asked twice
  const [awaited, setAwaited] = useState<number | null>(null);
  const [confirm, setConfirm] = useState(false);
  const name = title ?? pack?.title ?? contents?.title ?? "";

  const assemble = useMutation({
    // the studio's header reads this too, also while another step is shown
    mutationKey: ["execution-assemble", runId],
    mutationFn: () => fetchExecution.assemble(projectId, workspaceId, runId, name.trim()),
    onSuccess: (made) => toast.success(`Package version ${made.version} assembled.`),
    onError: (error) => {
      if (stillWorking(error)) setAwaited((pack?.version ?? 0) + 1);
      else showApiError(error);
    },
    onSettled: refresh,
  });
  const elsewhere = useIsMutating({ mutationKey: ["execution-assemble", runId] }) > 0;
  const own = assemble.isPending || elsewhere || (awaited !== null && (pack?.version ?? 0) < awaited);
  // before the conclusions are written the reviewer reads the drafts: assembling is not offered twice after
  const waiting = own || (reviewing && openConclusions(state).length === 0);
  useQuery({
    queryKey: ["execution", projectId, workspaceId, runId, "package-wait", awaited],
    queryFn: async () => {
      await refresh();
      return null;
    },
    enabled: waiting && !assemble.isPending && !elsewhere,
    refetchInterval: 5000,
  });

  // the server gives the files only as a zip: it is read once, and the download reuses it
  const zip = useQuery({
    queryKey: ["execution-package-files", projectId, workspaceId, runId, pack?.version],
    queryFn: async ({ signal }) => {
      const blob = await fetchExecution.packageZip(projectId, workspaceId, runId, signal);
      return { blob, files: readZip(new Uint8Array(await blob.arrayBuffer())) };
    },
    enabled: Boolean(pack) && !waiting,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const download = useMutation({
    mutationFn: async () => zip.data?.blob ?? (await fetchExecution.packageZip(projectId, workspaceId, runId)),
    onSuccess: (blob) => {
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "research-package.zip";
      link.click();
      URL.revokeObjectURL(url);
    },
    onError: showApiError,
  });
  const finish = useMutation({
    mutationFn: () => fetchExecution.finish(projectId, workspaceId, runId),
    onSuccess: () => toast.success("Run finished.", { description: runTitle }),
    onError: showApiError,
    onSettled: () => Promise.all([refresh(), refreshRun()]),
  });

  const gate = useRunAnswerGate();
  async function submit(event: FormEvent) {
    event.preventDefault();
    const length = name.trim().length;
    if (length < 3 || length > 300) return void toast.error("Give the package a title of 3 to 300 characters.");
    if (await gate.confirm(`a package to assemble, titled "${name.trim()}"`)) assemble.mutate();
  }

  const early = stoppedEarly(state);
  if (!state.reading && !early)
    return (
      <Panel title="Not ready yet" aside={<Chip tone="muted">Waiting</Chip>}>
        <p className="text-muted-foreground text-sm leading-relaxed">
          A package is assembled once the results have been read.
        </p>
      </Panel>
    );

  const open = openConclusions(state).length;
  const points = openPointsText(state);
  const figures = contents?.figures ?? [];
  const running = anyRunning(state);
  const reviewFailed = state.reviews.at(-1)?.state === "failed";
  const isStale = Boolean(pack?.stale.length) || changed;

  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      {waiting && (
        <Note tone="info" hideIcon>
          <span className="flex items-start gap-2.5" role="status">
            <LoaderCircle className="mt-0.5 size-4 shrink-0 animate-spin text-sky-700 dark:text-sky-300" aria-hidden />
            <span>
              {own
                ? "Assembling the package. This takes about a minute: a reviewer reads the conclusions first. You can stay or come back later."
                : "A reviewer is reading the work, as happens before the package is assembled. This screen updates by itself."}
            </span>
          </span>
        </Note>
      )}

      {points && !waiting && (
        <Note tone="warn">
          <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <span className="min-w-0 flex-1 basis-56">
              {finished
                ? `${points} They are part of what limits this work.`
                : `${points} Weigh them before you ${pack ? "finish the run" : "assemble the package"}: a point may change your conclusion.`}
            </span>
            <Button size="xs" variant="outline" className="ml-auto" onClick={onRead}>
              Read the points
            </Button>
          </span>
        </Note>
      )}

      {pack && (
        <>
          <ExecutionRingCard
            passed={isStale || reviewFailed ? 1 : 2}
            total={2}
            centerLabel={`v${pack.version}`}
            tone={isStale || reviewFailed ? "amber" : "teal"}
            title={
              <span className="flex flex-wrap items-center gap-2">
                <span>{pack.title}</span>
                {isStale ? (
                  <Chip tone="amber" className="h-5 px-2 text-[10.5px]">
                    Out of date
                  </Chip>
                ) : (
                  <Chip tone="emerald" className="h-5 px-2 text-[10.5px]">
                    Version {pack.version} · Up to date
                  </Chip>
                )}
                {pack.unopened && (
                  <Chip tone="amber" className="h-5 px-2 text-[10.5px]">
                    Not confirmed
                  </Chip>
                )}
              </span>
            }
            subtitle="Everything needed to audit or repeat this work, bundled in one archive."
            action={
              <Button size="sm" disabled={download.isPending || waiting} onClick={() => download.mutate()}>
                <Download data-icon="inline-start" /> Download ZIP
              </Button>
            }
          />

          {isStale && (
            <Note tone="warn">
              Something changed after version {pack.version} was made. Assemble a new version so the files match.
            </Note>
          )}
          {reviewFailed && !waiting && (
            <Note tone="warn">
              The independent review did not finish, so the work is not reviewed. Assemble a new version to ask for it
              again. If the AI service was busy, wait a few minutes first.
            </Note>
          )}

          <Facts
            facts={[
              ["Version", `v${pack.version}`],
              ["Files", zip.data?.files.length ?? "—"],
              ["Archive size", zip.data ? fileSize(zip.data.blob.size) : "—"],
              ["Figures", figures.length || "—"],
            ]}
          />
        </>
      )}

      {!pack && figures.length > 0 && (
        <Panel
          title={
            <span className="flex flex-wrap items-center gap-2">
              <span>Figures the package will hold</span>
              <span className="rounded bg-secondary px-1.5 py-px font-mono font-normal text-[11px] text-muted-foreground tabular-nums">
                {figures.length} {figures.length === 1 ? "figure" : "figures"}
              </span>
            </span>
          }
          note="Generated directly from the locked sandbox outputs."
        >
          <div className="flex flex-col gap-4">
            {byHypothesis(figures, (f) => f.design, state.family?.members ?? [], contents).map((group) => (
              <HypothesisGroup key={group.tag ?? "all"} tag={group.tag} title={group.title}>
                <ul className="grid @xl:grid-cols-2 grid-cols-1 gap-3">
                  {group.items.map((f) => (
                    <li
                      key={`${f.design}-${f.id}`}
                      className="flex flex-col gap-1.5 rounded-xl border border-border/75 bg-muted/20 p-3.5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant="outline"
                          className="h-5 border-border/80 bg-background px-1.5 font-mono font-normal text-[10px] text-muted-foreground tabular-nums"
                        >
                          {group.tag ? `${group.tag} · ` : ""}
                          {f.id}
                        </Badge>
                        <p className="font-medium text-foreground text-xs leading-snug">{plain(f.title)}</p>
                      </div>
                      <p className="text-muted-foreground text-xs leading-relaxed">{plain(f.shows)}</p>
                    </li>
                  ))}
                </ul>
              </HypothesisGroup>
            ))}
          </div>
        </Panel>
      )}

      {canWrite && (!pack || isStale || reviewFailed || title !== null) && !waiting && (
        <Panel
          title={pack ? "Assemble a new version" : "Assemble the package"}
          note="Bundles the locked plan, sandbox outputs, figures, and written conclusions."
        >
          {open > 0 && (
            <Note tone="warn">
              {open === 1 ? "One hypothesis has" : `${open} hypotheses have`} no conclusion yet. You can write it first,
              in Read the results.
            </Note>
          )}
          {early && (
            <Note>
              The rows kept aside are still closed. The report will open by saying that this is a first answer, not
              confirmed.
            </Note>
          )}
          <form onSubmit={submit} noValidate>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="package-title">Title</FieldLabel>
                <Input id="package-title" value={name} maxLength={300} onChange={(e) => setTitle(e.target.value)} />
                <FieldDescription>It takes about a minute.</FieldDescription>
              </Field>
              <RunAnswerNotice />
              <Button type="submit" className="self-end" disabled={assemble.isPending}>
                <PackageCheck data-icon="inline-start" /> Assemble package
              </Button>
            </FieldGroup>
          </form>
        </Panel>
      )}

      {pack && canWrite && !finished && (
        <Panel title="Finish the run" note="When nothing more is needed. The run becomes read only and cannot reopen.">
          {undecidedRounds(state).length > 0 && (
            <Note tone="warn">
              A second round is suggested and not decided yet. If you want one, approve it in Read the results before
              you finish: afterwards it can no longer be recorded.
            </Note>
          )}
          {running && <Note>This waits until every run has stopped.</Note>}
          <RunAnswerNotice />
          <Button
            variant="outline"
            className="self-end"
            disabled={running || waiting || finish.isPending}
            onClick={() => setConfirm(true)}
          >
            Finish run
          </Button>
          <ConfirmDialog
            open={confirm}
            onOpenChange={setConfirm}
            title="Finish this run?"
            description="The run becomes read only. This cannot be undone, and no other run can take the same designs."
            confirmLabel="Finish run"
            onConfirm={async () => {
              if (await gate.confirm("finish this run")) finish.mutate();
            }}
          />
        </Panel>
      )}

      {pack && (
        <PackageReader
          key={pack.version}
          packageId={`${pack.object_id}:${pack.version}`}
          title={pack.title}
          version={pack.version}
          files={zip.data?.files}
          failed={zip.isError}
          onRetry={() => void zip.refetch()}
          members={state.family?.members ?? []}
          contents={contents}
        />
      )}
    </div>
  );
}
